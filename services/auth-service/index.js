const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const app = express();

app.use(express.json());

const db = require('./db');
const { sendPasswordResetEmail } = require('../../shared/password-reset-email');
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
    console.error('JWT_SECRET is required');
    process.exit(1);
}
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '2h';
const PORT = process.env.PORT || 5001;

const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const isValidWebsite = (website) => {
    try {
        const url = new URL(website);
        return ['http:', 'https:'].includes(url.protocol) && Boolean(url.hostname);
    } catch {
        return false;
    }
};

const sanitizeUser = (user) => ({
    id: user.id,
    email: user.email,
    role: user.role === 'student' ? 'candidate' : (user.role || 'candidate'),
    name: user.name || '',
    phone: user.phone || '',
    website: user.website || '',
    university: user.university || '',
    fieldOfStudy: user.field_of_study || user.fieldOfStudy || '',
    location: user.location || '',
    createdAt: user.created_at || user.createdAt
});

async function createUser(email, password, role = 'candidate', profile = {}) {
    const hashedPassword = await bcrypt.hash(password, 10);
    const normalizedRole = role === 'student' ? 'candidate' : role;
    const { name = '', phone = '', website = '', university = '', fieldOfStudy = '', location = '' } = profile;

    if (db.isReady()) {
        const result = await db.query(
            'INSERT INTO users (email, password, role, name, phone, website, university, field_of_study, location) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id, email, role, name, phone, website, university, field_of_study, location, created_at',
            [email, hashedPassword, normalizedRole, name, phone, website, university, fieldOfStudy, location]
        );
        return result.rows[0];
    }

    const unavailable = new Error('Auth database is unavailable');
    unavailable.code = 'DB_UNAVAILABLE';
    throw unavailable;
}

async function findUserByEmail(email) {
    if (db.isReady()) {
        const result = await db.query('SELECT * FROM users WHERE email = $1', [email]);
        return result.rows[0];
    }

    const unavailable = new Error('Auth database is unavailable');
    unavailable.code = 'DB_UNAVAILABLE';
    throw unavailable;
}

app.get('/health', async (req, res) => {
    try {
        await db.query('SELECT 1');
        return res.json({ service: 'auth-service', status: 'ok', storage: 'postgres' });
    } catch {
        return res.status(503).json({ service: 'auth-service', status: 'down', storage: 'unavailable' });
    }
});

// Register
app.post('/auth/register', async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!isValidEmail(email)) {
        return res.status(400).json({ error: 'A valid email is required' });
    }

    if (password.length < 8) {
        return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }

    const rawRole = String(req.body.role || 'candidate').trim().toLowerCase();
    const role = (rawRole === 'student') ? 'candidate' : rawRole;
    if (!['candidate', 'company'].includes(role)) {
        return res.status(400).json({ error: 'Role must be candidate or company' });
    }

    const name = String(req.body.name || req.body.fullName || req.body.companyName || '').trim();
    const phone = String(req.body.phone || req.body.phoneNumber || '').trim();
    const website = String(req.body.website || req.body.officialWebsite || '').trim();
    const university = String(req.body.university || '').trim();
    const fieldOfStudy = String(req.body.fieldOfStudy || '').trim();
    const location = String(req.body.location || '').trim();

    // Specific validation for company
    if (role === 'company') {
        if (!website) {
            return res.status(400).json({ error: 'An official company website URL is required' });
        }
        if (!phone) {
            return res.status(400).json({ error: 'Official company contact/phone number is required' });
        }
        if (!name) {
            return res.status(400).json({ error: 'Company name is required' });
        }
        if (!isValidWebsite(website)) {
            return res.status(400).json({ error: 'Enter a valid official website URL, including https://' });
        }
    }

    try {
        const user = await createUser(email, password, role, { name, phone, website, university, fieldOfStudy, location });
        res.status(201).json({ message: 'User registered successfully', user: sanitizeUser(user) });
    } catch (err) {
        if (err.code === '23505') {
            return res.status(400).json({ error: 'Email already exists' });
        }
        console.error(err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Login
app.post('/auth/login', async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!isValidEmail(email) || !password) {
        return res.status(400).json({ error: 'Email and password are required' });
    }

    try {
        const user = await findUserByEmail(email);
        
        if (user && await bcrypt.compare(password, user.password)) {
            const userRole = user.role === 'student' ? 'candidate' : (user.role || 'candidate');
            const token = jwt.sign({ 
                userId: user.id, 
                email: user.email, 
                role: userRole,
                name: user.name || '',
                website: user.website || '',
                phone: user.phone || ''
            }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
            return res.json({ token, user: sanitizeUser(user) });
        }
        res.status(401).json({ error: 'Invalid credentials' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

app.post('/auth/forgot-password', async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) return res.status(400).json({ error: 'A valid email is required' });
    try {
        const user = await findUserByEmail(email);
        if (user) {
            const previous = await db.query('SELECT created_at FROM password_reset_codes WHERE email = $1', [email]);
            if (previous.rows[0] && Date.now() - new Date(previous.rows[0].created_at).getTime() < 60_000) {
                return res.status(429).json({ error: 'Please wait before requesting another code.' });
            }
            const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
            const codeHash = await bcrypt.hash(code, 10);
            await db.query("INSERT INTO password_reset_codes (email, code_hash, expires_at, attempts, created_at) VALUES ($1, $2, NOW() + INTERVAL '10 minutes', 0, NOW()) ON CONFLICT (email) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, attempts = 0, created_at = NOW()", [email, codeHash]);
            try {
                await sendPasswordResetEmail(email, code);
            } catch (error) {
                await db.query('DELETE FROM password_reset_codes WHERE email = $1', [email]);
                throw error;
            }
        }
        return res.json({ message: 'If an account exists for that email, a reset code has been sent.' });
    } catch (error) {
        console.error('Password reset email request failed:', error.message);
        return res.status(503).json({ error: 'Could not send the reset code. Please try again later.' });
    }
});

app.post('/auth/reset-password', async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const code = String(req.body.code || '').trim();
    const password = String(req.body.password || '');
    if (!isValidEmail(email) || !/^\d{6}$/.test(code)) return res.status(400).json({ error: 'A valid email and 6-digit code are required' });
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
    try {
        const result = await db.query('SELECT * FROM password_reset_codes WHERE email = $1 AND expires_at > NOW()', [email]);
        const reset = result.rows[0];
        if (!reset || reset.attempts >= 5) return res.status(400).json({ error: 'The code is invalid or expired. Request a new code.' });
        if (!await bcrypt.compare(code, reset.code_hash)) {
            await db.query('UPDATE password_reset_codes SET attempts = attempts + 1 WHERE email = $1', [email]);
            return res.status(400).json({ error: 'The code is invalid or expired. Request a new code.' });
        }
        const passwordHash = await bcrypt.hash(password, 10);
        const client = await db.pool.connect();
        try {
            await client.query('BEGIN');
            await client.query('UPDATE users SET password = $1 WHERE email = $2', [passwordHash, email]);
            await client.query('DELETE FROM password_reset_codes WHERE email = $1', [email]);
            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
        return res.json({ message: 'Password updated. You can now sign in.' });
    } catch (error) {
        console.error('Password reset failed:', error.message);
        return res.status(500).json({ error: 'Could not reset the password. Please try again.' });
    }
});

// Verify Token (Used by API Gateway)
app.get('/auth/verify', (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : authHeader;

    if (!token) {
        return res.status(401).json({ valid: false, error: 'Missing token' });
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        res.json({ valid: true, user: decoded });
    } catch (err) {
        res.status(401).json({ valid: false, error: 'Invalid or expired token' });
    }
});

db.initDb().then((ready) => {
    if (!ready) process.exit(1);
    app.listen(PORT, () => console.log(`Auth Service running on port ${PORT}`));
});
