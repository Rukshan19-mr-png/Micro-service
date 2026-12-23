const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const pdfParse = require('pdf-parse');
const { validatePdfPayload, extractSuggestedData } = require('../services/cv-service/helpers');
const { calculateMatch } = require('../services/matching-service/matching');
const {
    AssessmentError,
    assertAttemptInProgress,
    assertCandidateInvited,
    assertDeadlineOpen,
    calculateAttemptDeadline,
    deadlineHasPassed,
    ownsInternship,
    prepareSubmission,
    safeQuestions,
    validateAssessmentDraft
} = require('../services/assessment-service/assessment');
const {
    MockInterviewError,
    answerCurrentQuestion,
    createMockInterview,
    generateInterviewCoaching,
    mockInterviewView,
    reserveInterviewAIQuota
} = require('../services/assessment-service/mock-interview');
const {
    buildLearningTasks,
    findMissingSkills,
    findOwnedRoadmap,
    serializeRoadmap,
    updateTask,
    validateSkillRequirements,
    validateTargetRole
} = require('../services/matching-service/roadmap');
const { Pool } = require('pg');
const { createCorsMiddleware } = require('../shared/cors');
const { buildMetrics } = require('../services/analytics-service/metrics');
const { sendPasswordResetEmail } = require('../shared/password-reset-email');
const {
    buildGitHubAuthorizationUrl,
    inspectGitHubOAuthConfiguration,
    importGitHubPublicPortfolio
} = require('../shared/github-oauth');

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(createCorsMiddleware());
app.use(async (req, res, next) => {
    // Keep the health endpoint responsive when a database is unavailable. All
    // other routes still wait for the first initialization attempt so callers
    // receive the normal storage-specific 503 responses below.
    if (req.path === '/health' || req.path === '/api/health') return next();
    try {
        await Promise.all([ensurePgReady(), ensureMongoReady()]);
        next();
    } catch (error) {
        next(error);
    }
});

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '2h';
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/event_db';
const FRONTEND_URL = process.env.FRONTEND_URL
    || (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:5173');
const isValidWebsite = (website) => {
    try {
        const url = new URL(website);
        return ['http:', 'https:'].includes(url.protocol) && Boolean(url.hostname);
    } catch {
        return false;
    }
};

function validateInternshipListing({ title, category, location, description, duration, workMode, stipend, deadline, skills, requiredSkills }) {
    const missing = [];
    if (!String(title || '').trim()) missing.push('title');
    if (!String(category || '').trim()) missing.push('category');
    if (!String(location || '').trim()) missing.push('location');
    if (String(description || '').trim().length < 40) missing.push('responsibilities (description of at least 40 characters)');
    if (!String(duration || '').trim()) missing.push('duration');
    if (!String(workMode || '').trim()) missing.push('work arrangement');
    if (!String(stipend || '').trim()) missing.push('stipend information (or explicitly state unpaid)');
    if (!deadline || Number.isNaN(Date.parse(deadline))) missing.push('application deadline');
    const requirements = Array.isArray(requiredSkills) && requiredSkills.length ? requiredSkills : skills;
    if (!Array.isArray(requirements) || requirements.length === 0 || requirements.some((skill) => !String(skill || '').trim())) {
        missing.push('required skills');
    }
    return missing;
}

// ─── POSTGRESQL AUTH STORAGE ──────────────────────────────────────────────────
const pool = new Pool(process.env.DATABASE_URL
    ? { connectionString: process.env.DATABASE_URL }
    : {
        user: process.env.DB_USER || 'postgres',
        host: process.env.DB_HOST || 'localhost',
        database: process.env.DB_NAME || 'auth_db',
        password: process.env.DB_PASSWORD || 'password',
        port: process.env.DB_PORT || 5432,
    });

let pgReady = false;
let pgInitPromise = null;
const initPg = async () => {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS users (
                id SERIAL PRIMARY KEY,
                email VARCHAR(255) UNIQUE NOT NULL,
                password VARCHAR(255) NOT NULL,
                role VARCHAR(50) DEFAULT 'candidate',
                name VARCHAR(255),
                phone VARCHAR(100),
                website VARCHAR(255),
                university VARCHAR(255),
                field_of_study VARCHAR(255),
                location VARCHAR(255),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);
        await pool.query(`
            CREATE TABLE IF NOT EXISTS password_reset_codes (
                email VARCHAR(255) PRIMARY KEY REFERENCES users(email) ON DELETE CASCADE,
                code_hash VARCHAR(255) NOT NULL,
                expires_at TIMESTAMP NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
        `);
        try {
            await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS role VARCHAR(50) DEFAULT 'candidate';`);
            await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS name VARCHAR(255);`);
            await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(100);`);
            await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS website VARCHAR(255);`);
            await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS university VARCHAR(255);`);
            await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS field_of_study VARCHAR(255);`);
            await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS location VARCHAR(255);`);
        } catch (alterError) {
            console.warn('Could not alter users table:', alterError.message);
        }
        pgReady = true;
    } catch (e) {
        pgReady = false;
        console.error('Unified API PostgreSQL initialization failed:', e.message);
    }
    return pgReady;
};
const ensurePgReady = () => {
    if (pgReady) return Promise.resolve(true);
    if (!pgInitPromise) {
        pgInitPromise = initPg().finally(() => {
            pgInitPromise = null;
        });
    }
    return pgInitPromise;
};
ensurePgReady();

async function createUser(email, password, role = 'candidate', profile = {}) {
    const hashedPassword = await bcrypt.hash(password, 10);
    const normalizedRole = role === 'student' ? 'candidate' : role;
    const { name = '', phone = '', website = '', university = '', fieldOfStudy = '', location = '' } = profile;

    if (pgReady) {
        const result = await pool.query(
            'INSERT INTO users (email, password, role, name, phone, website, university, field_of_study, location) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id, email, role, name, phone, website, university, field_of_study, location, created_at',
            [email, hashedPassword, normalizedRole, name, phone, website, university, fieldOfStudy, location]
        );
        return result.rows[0];
    }
    throw new Error('Persistent PostgreSQL auth storage is unavailable');
}

async function findUserByEmail(email) {
    if (pgReady) {
        const result = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
        return result.rows[0];
    }
    throw new Error('Persistent PostgreSQL auth storage is unavailable');
}

const makeResetCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');
const sendResetCode = async (email) => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { status: 400, body: { error: 'A valid email is required' } };
    const user = await findUserByEmail(email);
    if (!user) return { status: 200, body: { message: 'If an account exists for that email, a reset code has been sent.' } };
    const count = await pool.query('SELECT created_at FROM password_reset_codes WHERE email = $1', [email]);
    if (count.rows[0] && Date.now() - new Date(count.rows[0].created_at).getTime() < 60_000) {
        return { status: 429, body: { error: 'Please wait before requesting another code.' } };
    }
    const code = makeResetCode();
    const codeHash = await bcrypt.hash(code, 10);
    await pool.query('INSERT INTO password_reset_codes (email, code_hash, expires_at, attempts, created_at) VALUES ($1, $2, NOW() + INTERVAL \'10 minutes\', 0, NOW()) ON CONFLICT (email) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, attempts = 0, created_at = NOW()', [email, codeHash]);
    try {
        await sendPasswordResetEmail(email, code);
    } catch (error) {
        await pool.query('DELETE FROM password_reset_codes WHERE email = $1', [email]);
        throw error;
    }
    return { status: 200, body: { message: 'If an account exists for that email, a reset code has been sent.' } };
};

const completePasswordReset = async (email, code, password) => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(code)) return { status: 400, body: { error: 'A valid email and 6-digit code are required' } };
    if (password.length < 8) return { status: 400, body: { error: 'Password must be at least 8 characters' } };
    const result = await pool.query('SELECT * FROM password_reset_codes WHERE email = $1 AND expires_at > NOW()', [email]);
    const reset = result.rows[0];
    if (!reset || reset.attempts >= 5) return { status: 400, body: { error: 'The code is invalid or expired. Request a new code.' } };
    if (!await bcrypt.compare(code, reset.code_hash)) {
        await pool.query('UPDATE password_reset_codes SET attempts = attempts + 1 WHERE email = $1', [email]);
        return { status: 400, body: { error: 'The code is invalid or expired. Request a new code.' } };
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const client = await pool.connect();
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
    return { status: 200, body: { message: 'Password updated. You can now sign in.' } };
};

// ─── MONGODB INTERNSHIP STORAGE ──────────────────────────────────────────────
const internshipSchema = new mongoose.Schema({
    id: { type: Number, unique: true, required: true },
    postedBy: { type: Number, default: null, index: true },
    title: { type: String, required: true },
    company: { type: String, required: true },
    category: { type: String, required: true },
    price: { type: Number, default: 0 },
    isForeignCompany: { type: Boolean, default: false },
    location: { type: String, required: true },
    workMode: { type: String, default: 'Onsite' },
    eligibleApplicants: { type: String, default: 'Open to all candidates' },
    stipend: { type: String, default: 'Competitive' },
    stipendCurrency: { type: String, default: 'LKR' },
    duration: { type: String, default: '6 Months' },
    deadline: { type: Date, default: null },
    country: { type: String, default: 'Sri Lanka' },
    city: { type: String, default: 'Colombo' },
    verified: { type: Boolean, default: false },
    featured: { type: Boolean, default: false },
    available: { type: Number, required: true },
    capacity: { type: Number, required: true },
    date: { type: String },
    skills: [String],
    requiredSkills: [String],
    preferredSkills: [String],
    description: { type: String, required: true },
    website: { type: String, default: '' },
    companyEmail: { type: String, default: '' },
    companyPhone: { type: String, default: '' },
    isVerifiedCompany: { type: Boolean, default: false }
}, { timestamps: true });

let Internship;
try {
    Internship = mongoose.model('Internship');
} catch (e) {
    Internship = mongoose.model('Internship', internshipSchema);
}

let mongoReady = false;
let mongoInitPromise = null;

const INITIAL_INTERNSHIPS = [
    { id: 1, title: 'Cloud Security & Middleware Intern', company: 'BlueOrbit Labs', category: 'Backend', price: 0, isForeignCompany: false, location: 'Colombo, Sri Lanka', workMode: 'Online (Remote)', eligibleApplicants: 'Global (Foreign & Local)', stipend: 'LKR 120,000 / mo ($400 USD)', stipendCurrency: 'LKR', duration: '6 Months', country: 'Sri Lanka', city: 'Colombo', verified: true, featured: true, available: 8, capacity: 8, date: '2026-09-18', skills: ['Java', 'Go', 'OAuth2', 'Kubernetes', 'Ballerina'], description: 'Contribute to open-source API management and identity platform projects.', website: 'https://blueorbit.example', companyEmail: 'careers@blueorbit.example', companyPhone: '+94 11 000 0001', isVerifiedCompany: true },
    { id: 2, title: 'Full Stack Java & React Intern', company: 'CedarPeak Software', category: 'Full Stack', price: 0, isForeignCompany: false, location: 'Colombo (Central District), Sri Lanka', workMode: 'Hybrid', eligibleApplicants: 'Local (Sri Lanka Only)', stipend: 'LKR 95,000 / mo', stipendCurrency: 'LKR', duration: '6 Months', country: 'Sri Lanka', city: 'Colombo', verified: true, featured: true, available: 12, capacity: 15, date: '2026-10-04', skills: ['Java', 'Spring Boot', 'React', 'TypeScript', 'AWS'], description: 'Build enterprise software platforms with modern microservices architecture and automated testing pipelines.', website: 'https://cedarpeak.example', companyEmail: 'careers@cedarpeak.example', companyPhone: '+94 11 000 0002', isVerifiedCompany: true },
    { id: 3, title: 'AI & Generative LLM Engineering Intern', company: 'LumenField AI', category: 'AI/ML', price: 0, isForeignCompany: false, location: 'Colombo, Sri Lanka', workMode: 'Online (Remote)', eligibleApplicants: 'Global (Foreign & Local)', stipend: '$600 USD / mo (LKR 180,000)', stipendCurrency: 'USD', duration: '6 Months', country: 'Sri Lanka', city: 'Colombo', verified: true, featured: true, available: 5, capacity: 5, date: '2026-08-12', skills: ['Python', 'PyTorch', 'LangChain', 'FastAPI', 'PostgreSQL'], description: 'Design generative AI agent tools and predictive engines.', website: 'https://lumenfield.example', companyEmail: 'careers@lumenfield.example', companyPhone: '+94 11 000 0003', isVerifiedCompany: true },
    { id: 4, title: 'Enterprise Cloud ERP Systems Intern', company: 'Northstar Systems', category: 'Backend', price: 0, isForeignCompany: false, location: 'Colombo, Sri Lanka', workMode: 'Onsite', eligibleApplicants: 'Local (Sri Lanka Only)', stipend: 'LKR 100,000 / mo', stipendCurrency: 'LKR', duration: '6 Months', country: 'Sri Lanka', city: 'Colombo', verified: true, featured: false, available: 6, capacity: 6, date: '2026-11-01', skills: ['C#', '.NET Core', 'PL/SQL', 'Docker', 'Azure'], description: 'Contribute to cloud native enterprise resource planning and asset management systems.', website: 'https://northstar.example', companyEmail: 'careers@northstar.example', companyPhone: '+94 11 000 0004', isVerifiedCompany: true },
    { id: 5, title: '5G Telecom Data Science & ML Intern', company: 'SignalSpring Networks', category: 'Data Science', price: 0, isForeignCompany: false, location: 'Colombo 02, Sri Lanka', workMode: 'Hybrid', eligibleApplicants: 'Local (Sri Lanka Only)', stipend: 'LKR 85,000 / mo', stipendCurrency: 'LKR', duration: '6 Months', country: 'Sri Lanka', city: 'Colombo', verified: true, featured: false, available: 4, capacity: 4, date: '2026-09-01', skills: ['Python', 'Pandas', 'Spark', 'BigQuery', 'TensorFlow'], description: 'Analyze mobile network telemetry, customer trends, and automated network optimization.', website: 'https://signalspring.example', companyEmail: 'careers@signalspring.example', companyPhone: '+94 11 000 0005', isVerifiedCompany: true },
    { id: 6, title: 'Dispatch Algorithm & Mobility Tech Intern', company: 'Wayfinder Mobility', category: 'Backend', price: 0, isForeignCompany: false, location: 'Colombo 05, Sri Lanka', workMode: 'Onsite', eligibleApplicants: 'Local (Sri Lanka Only)', stipend: 'LKR 90,000 / mo', stipendCurrency: 'LKR', duration: '6 Months', country: 'Sri Lanka', city: 'Colombo', verified: true, featured: true, available: 5, capacity: 5, date: '2026-09-15', skills: ['Go', 'Redis', 'Kafka', 'PostGIS', 'Node.js'], description: 'Optimize high-throughput fleet dispatch algorithms, spatial indexing, and routing systems.', website: 'https://wayfinder.example', companyEmail: 'careers@wayfinder.example', companyPhone: '+94 11 000 0006', isVerifiedCompany: true },
    { id: 7, title: 'Frontend UX & Micro-Frontends Intern', company: 'PixelHarbor Studio', category: 'Frontend', price: 0, isForeignCompany: false, location: 'Colombo, Sri Lanka', workMode: 'Online (Remote)', eligibleApplicants: 'Global (Foreign & Local)', stipend: '$450 USD / mo', stipendCurrency: 'USD', duration: '6 Months', country: 'Sri Lanka', city: 'Colombo', verified: true, featured: false, available: 7, capacity: 7, date: '2026-10-01', skills: ['React', 'Next.js', 'Tailwind CSS', 'TypeScript', 'Jest'], description: 'Build responsive web applications and reusable interface components for digital products.', website: 'https://pixelharbor.example', companyEmail: 'careers@pixelharbor.example', companyPhone: '+94 11 000 0007', isVerifiedCompany: true },
    { id: 8, title: 'Growth Tech & Full Stack Engineering Intern', company: 'BrightPath Digital', category: 'Full Stack', price: 0, isForeignCompany: false, location: 'Colombo, Sri Lanka', workMode: 'Online (Remote)', eligibleApplicants: 'Global (Foreign & Local)', stipend: 'LKR 110,000 / mo', stipendCurrency: 'LKR', duration: '6 Months', country: 'Sri Lanka', city: 'Colombo', verified: true, featured: false, available: 5, capacity: 5, date: '2026-08-30', skills: ['Node.js', 'Vue.js', 'GraphQL', 'MongoDB', 'AWS Lambda'], description: 'Develop analytics dashboards, marketing software, and web automation tools.', website: 'https://brightpath.example', companyEmail: 'careers@brightpath.example', companyPhone: '+94 11 000 0008', isVerifiedCompany: true }
];

for (const internship of INITIAL_INTERNSHIPS) {
    internship.verified = false;
    internship.isVerifiedCompany = false;
}

const memoryInternships = JSON.parse(JSON.stringify(INITIAL_INTERNSHIPS));

const initMongo = async () => {
    try {
        const timeoutMs = process.env.NODE_ENV === 'test' ? 1000 : 8000;
        await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: timeoutMs });
        const count = await Internship.countDocuments();
        if (count === 0) {
            await Internship.insertMany(INITIAL_INTERNSHIPS);
        }
        await Internship.updateMany({}, { $set: { verified: false, isVerifiedCompany: false } });
        await Promise.all([GitHubPortfolio.init(), GitHubOAuthState.init(), MockInterview.init(), MockInterviewAIUsage.init()]);
        mongoReady = true;
    } catch (e) {
        mongoReady = false;
        console.error('Unified API MongoDB initialization failed:', e.message);
    }
    return mongoReady;
};
const ensureMongoReady = () => {
    if (mongoReady && mongoose.connection.readyState === 1) return Promise.resolve(true);
    if (!mongoInitPromise) {
        mongoInitPromise = initMongo().finally(() => {
            mongoInitPromise = null;
        });
    }
    return mongoInitPromise;
};
ensureMongoReady();

const getInternships = async () => {
    if (mongoReady) {
        return await Internship.find().sort({ id: 1 }).lean();
    }
    throw new Error('Persistent MongoDB internship storage is unavailable');
};

const findInternship = async (id) => {
    const numericId = Number(id);
    if (mongoReady) {
        return await Internship.findOne({ id: numericId }).lean();
    }
    throw new Error('Persistent MongoDB internship storage is unavailable');
};

// ─── PERSISTENT APPLICATIONS & NOTIFICATIONS STORE ───────────────────────────
const Application = mongoose.models.Application || mongoose.model('Application', new mongoose.Schema({
    id: { type: Number, required: true, unique: true },
    eventId: Number,
    eventTitle: String,
    company: String,
    userId: Number,
    quantity: Number,
    totalAmount: { type: Number, default: 0 },
    status: String,
    transactionId: String,
    appliedAt: String,
    applicant: mongoose.Schema.Types.Mixed
}, { strict: true }));

const Notification = mongoose.models.Notification || mongoose.model('Notification', new mongoose.Schema({
    id: { type: Number, required: true, unique: true },
    userId: Number,
    message: String,
    status: String,
    timestamp: String
}, { strict: true }));

const CVMetadata = mongoose.models.CVMetadata || mongoose.model('CVMetadata', new mongoose.Schema({
    candidateId: { type: Number, required: true, index: true },
    originalName: { type: String, required: true },
    mimeType: { type: String, default: 'application/pdf' },
    fileSize: { type: Number, required: true },
    gridFsId: { type: mongoose.Schema.Types.ObjectId, required: true },
    processingStatus: { type: String, enum: ['processing', 'ready', 'failed'], default: 'processing' },
    suggestedData: { type: mongoose.Schema.Types.Mixed, default: {} },
    extractedTextLength: { type: Number, default: 0 },
    processingError: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now }
}, { strict: true }));

const CandidateProfile = mongoose.models.CandidateProfile || mongoose.model('CandidateProfile', new mongoose.Schema({
    candidateId: { type: Number, required: true, unique: true },
    fullName: { type: String, default: '' },
    education: { type: [String], default: [] },
    skills: { type: [String], default: [] },
    projects: { type: [String], default: [] },
    experience: { type: [String], default: [] },
    confirmedAt: { type: Date, default: null },
    updatedAt: { type: Date, default: Date.now }
}, { strict: true }));

const GitHubPortfolio = mongoose.models.GitHubPortfolio || mongoose.model('GitHubPortfolio', new mongoose.Schema({
    candidateId: { type: Number, required: true, unique: true },
    githubLogin: { type: String, required: true, maxlength: 100 },
    repositories: [{
        githubRepositoryId: { type: Number, required: true },
        name: { type: String, required: true, maxlength: 100 },
        fullName: { type: String, required: true, maxlength: 200 },
        description: { type: String, default: '', maxlength: 1000 },
        url: { type: String, required: true, maxlength: 500 },
        language: { type: String, default: '', maxlength: 100 },
        stars: { type: Number, default: 0 },
        selected: { type: Boolean, default: false },
        contributionDetails: { type: String, default: '', maxlength: 2000 }
    }]
}, { timestamps: true }));

const mockInterviewAIUsageSchema = new mongoose.Schema({
    candidateId: { type: Number, required: true },
    windowStart: { type: Date, required: true },
    requestCount: { type: Number, required: true, default: 0 }
});
mockInterviewAIUsageSchema.index({ candidateId: 1, windowStart: 1 }, { unique: true });
mockInterviewAIUsageSchema.index({ windowStart: 1 }, { expireAfterSeconds: 86400 });
const MockInterviewAIUsage = mongoose.models.MockInterviewAIUsage
    || mongoose.model('MockInterviewAIUsage', mockInterviewAIUsageSchema);

const GitHubOAuthState = mongoose.models.GitHubOAuthState || mongoose.model('GitHubOAuthState', new mongoose.Schema({
    stateHash: { type: String, required: true, unique: true },
    candidateId: { type: Number, required: true },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date, default: null }
}, { timestamps: true }));
GitHubOAuthState.schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const MatchResult = mongoose.models.MatchResult || mongoose.model('MatchResult', new mongoose.Schema({
    candidateId: { type: Number, required: true, index: true },
    internshipId: { type: Number, required: true },
    internshipTitle: { type: String, default: '' },
    company: { type: String, default: '' },
    profileConfirmed: { type: Boolean, default: false },
    score: { type: Number, default: null },
    matchedRequiredSkills: [String],
    missingRequiredSkills: [String],
    matchedPreferredSkills: [String],
    scoringExplanation: { type: String, required: true },
    algorithmVersion: { type: String, required: true },
    generatedAt: { type: Date, default: Date.now }
}, { timestamps: true }));

const roadmapTaskSchema = new mongoose.Schema({
    order: { type: Number, required: true },
    skill: { type: String, required: true },
    title: { type: String, required: true, maxlength: 160 },
    description: { type: String, required: true, maxlength: 2000 },
    projectSuggestion: { type: String, default: '', maxlength: 1000 },
    status: { type: String, enum: ['not_started', 'in_progress', 'completed'], default: 'not_started' },
    completedAt: { type: Date, default: null }
});

const LearningRoadmap = mongoose.models.LearningRoadmap || mongoose.model('LearningRoadmap', new mongoose.Schema({
    candidateId: { type: Number, required: true, index: true },
    sourceType: { type: String, enum: ['internship', 'target_role'], required: true },
    internshipId: { type: Number, default: null },
    targetRole: { type: String, required: true, maxlength: 120 },
    requiredSkills: { type: [String], default: [] },
    missingSkills: { type: [String], default: [] },
    tasks: { type: [roadmapTaskSchema], default: [] }
}, { timestamps: true }));

const assessmentQuestionSchema = new mongoose.Schema({
    type: { type: String, enum: ['multiple_choice', 'output_prediction', 'structured_sql'], required: true },
    prompt: { type: String, required: true, maxlength: 2000 },
    options: { type: [String], default: [] },
    correctOptionIndex: { type: Number, default: null },
    acceptedAnswers: { type: [String], default: [] },
    points: { type: Number, required: true, min: 1, max: 100 }
});

const Assessment = mongoose.models.Assessment || mongoose.model('Assessment', new mongoose.Schema({
    companyId: { type: Number, required: true, index: true },
    internshipId: { type: Number, required: true },
    candidateIds: { type: [Number], required: true, index: true },
    title: { type: String, required: true, maxlength: 120 },
    description: { type: String, default: '', maxlength: 2000 },
    deadlineAt: { type: Date, required: true },
    durationMinutes: { type: Number, min: 5, max: 240, default: 60 },
    questions: { type: [assessmentQuestionSchema], required: true }
}, { timestamps: true }));

const AssessmentAttempt = mongoose.models.AssessmentAttempt || mongoose.model('AssessmentAttempt', new mongoose.Schema({
    assessmentId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    candidateId: { type: Number, required: true, index: true },
    status: { type: String, enum: ['in_progress', 'submitted', 'expired'], default: 'in_progress' },
    startedAt: { type: Date, default: Date.now },
    deadlineAt: { type: Date, required: true },
    submittedAt: { type: Date, default: null },
    answers: [{ questionId: mongoose.Schema.Types.ObjectId, answer: String }],
    score: { type: Number, default: null },
    maxScore: { type: Number, default: null },
    questionResults: [{
        questionId: mongoose.Schema.Types.ObjectId,
        correct: Boolean,
        earnedPoints: Number,
        maxPoints: Number
    }]
}, { timestamps: true }));

AssessmentAttempt.schema.index({ assessmentId: 1, candidateId: 1 }, { unique: true });

const MockInterview = mongoose.models.MockInterviewPractice || mongoose.model('MockInterviewPractice', new mongoose.Schema({
    candidateId: { type: Number, required: true, index: true },
    targetRole: { type: String, required: true, maxlength: 120 },
    status: { type: String, enum: ['in_progress', 'completed'], default: 'in_progress' },
    currentQuestionIndex: { type: Number, default: 0 },
    questions: [{
        questionId: { type: String, required: true },
        competency: { type: String, required: true },
        prompt: { type: String, required: true },
        requiredConcepts: { type: [String], default: [] },
        topicsToPractice: { type: [String], default: [] },
        followUpPrompt: { type: String, default: '' },
        answer: { type: String, default: '' },
        feedback: { type: String, default: '' },
        feedbackSource: { type: String, default: '' },
        followUpQuestion: { type: String, default: '' },
        feedbackTopics: { type: [String], default: [] }
    }],
    completedAt: { type: Date, default: null }
}, { timestamps: true }));

// ─── MIDDLEWARE ──────────────────────────────────────────────────────────────
const authenticate = (req, res, next) => {
    if (!JWT_SECRET) {
        return res.status(503).json({ error: 'Authentication is unavailable because JWT_SECRET is not configured' });
    }
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : authHeader;

    if (!token) return res.status(401).json({ error: 'No token provided' });

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded;
        next();
    } catch (err) {
        res.status(401).json({ error: 'Invalid or expired token' });
    }
};

const requireRole = (...roles) => (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    if (!roles.includes(req.user.role)) {
        return res.status(403).json({ error: `Access denied. Required role: ${roles.join(' or ')}` });
    }
    next();
};

// ─── HEALTH & METRICS ROUTES ─────────────────────────────────────────────────
app.get(['/api/health', '/health'], async (req, res) => {
    const storage = {
        auth: pgReady ? 'postgres' : 'unavailable',
        mongo: mongoReady && mongoose.connection.readyState === 1 ? 'mongodb' : 'unavailable'
    };
    if (!pgReady || storage.mongo === 'unavailable') {
        return res.status(503).json({ service: 'skillbridge-unified-api', status: 'degraded', storage });
    }

    try {
        await pool.query('SELECT 1');
        const [list, applications, notifications] = await Promise.all([
            getInternships(),
            Application.countDocuments(),
            Notification.countDocuments()
        ]);
        return res.json({
            service: 'skillbridge-unified-api',
            status: 'ok',
            storage,
            counts: { internships: list.length, applications, notifications }
        });
    } catch (error) {
        console.error('Unified API health check failed:', error.message);
        return res.status(503).json({ service: 'skillbridge-unified-api', status: 'degraded', storage });
    }
});

app.get(['/api/metrics', '/metrics'], async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Persistent application storage unavailable' });
    const internships = await getInternships();
    const applications = await Application.find().lean();
    res.json(buildMetrics(internships, applications));
});

// ─── AUTH ROUTES ─────────────────────────────────────────────────────────────
app.post(['/api/auth/:action', '/auth/:action'], async (req, res) => {
    const action = req.params.action;
    if (!JWT_SECRET) {
        return res.status(503).json({ error: 'Authentication is unavailable because JWT_SECRET is not configured' });
    }
    if (!pgReady) return res.status(503).json({ error: 'Persistent PostgreSQL auth storage is unavailable' });

    if (action === 'forgot-password') {
        try {
            const result = await sendResetCode(String(req.body.email || '').trim().toLowerCase());
            return res.status(result.status).json(result.body);
        } catch (error) {
            console.error('Password reset email request failed:', error.message);
            return res.status(503).json({ error: 'Could not send the reset code. Please try again later.' });
        }
    }

    if (action === 'reset-password') {
        try {
            const result = await completePasswordReset(
                String(req.body.email || '').trim().toLowerCase(),
                String(req.body.code || '').trim(),
                String(req.body.password || '')
            );
            return res.status(result.status).json(result.body);
        } catch (error) {
            console.error('Password reset failed:', error.message);
            return res.status(500).json({ error: 'Could not reset the password. Please try again.' });
        }
    }
    
    if (action === 'register') {
        const email = String(req.body.email || '').trim().toLowerCase();
        const password = String(req.body.password || '');
        const rawRole = String(req.body.role || 'candidate').trim().toLowerCase();
        const role = (rawRole === 'student') ? 'candidate' : rawRole;

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({ error: 'A valid email is required' });
        }
        if (password.length < 8) {
            return res.status(400).json({ error: 'Password must be at least 8 characters' });
        }
        if (!['candidate', 'company'].includes(role)) {
            return res.status(400).json({ error: 'Role must be candidate or company' });
        }

        const name = String(req.body.name || req.body.fullName || req.body.companyName || '').trim();
        const phone = String(req.body.phone || req.body.phoneNumber || '').trim();
        const website = String(req.body.website || req.body.officialWebsite || '').trim();
        const university = String(req.body.university || '').trim();
        const fieldOfStudy = String(req.body.fieldOfStudy || '').trim();
        const location = String(req.body.location || '').trim();

        if (role === 'company') {
            if (!website) {
                return res.status(400).json({ error: 'Company website is required' });
            }
            if (!phone) {
                return res.status(400).json({ error: 'Company contact phone number is required' });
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
            return res.status(201).json({
                message: 'User registered successfully',
                user: { 
                    id: user.id, 
                    email: user.email, 
                    role: user.role, 
                    name: user.name, 
                    phone: user.phone, 
                    website: user.website,
                    university: user.university,
                    fieldOfStudy: user.fieldOfStudy,
                    location: user.location
                }
            });
        } catch (err) {
            if (err.code === '23505') return res.status(400).json({ error: 'Email already exists' });
            return res.status(500).json({ error: 'Internal server error' });
        }
    }

    if (action === 'login') {
        const email = String(req.body.email || '').trim().toLowerCase();
        const password = String(req.body.password || '');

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
                return res.json({ 
                    token, 
                    user: { 
                        id: user.id, 
                        email: user.email, 
                        role: userRole,
                        name: user.name || '',
                        website: user.website || '',
                        phone: user.phone || '',
                        university: user.university || '',
                        fieldOfStudy: user.field_of_study || user.fieldOfStudy || '',
                        location: user.location || ''
                    } 
                });
            }
            return res.status(401).json({ error: 'Invalid credentials' });
        } catch (err) {
            return res.status(500).json({ error: 'Internal server error' });
        }
    }

    res.status(404).json({ error: 'Unknown auth action' });
});

app.get(['/api/auth/verify', '/auth/verify'], authenticate, (req, res) => {
    res.json({ valid: true, user: req.user });
});

// ─── PROFILE / CV ROUTES ─────────────────────────────────────────────────────
app.get(['/api/profiles/me/cv', '/profiles/me/cv'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'CV storage unavailable' });
    const cv = await CVMetadata.find({ candidateId: req.user.userId }).sort({ createdAt: -1 }).lean();
    res.json(cv.map((item) => ({
        cvId: String(item._id),
        originalName: item.originalName,
        fileSize: item.fileSize,
        processingStatus: item.processingStatus,
        suggestedData: item.suggestedData,
        createdAt: item.createdAt
    })));
});

app.post(['/api/profiles/me/cv', '/profiles/me/cv'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'CV storage unavailable' });
    const validation = validatePdfPayload(req.body);
    if (!validation.valid) return res.status(validation.status).json({ error: validation.error });

    try {
        const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'candidate-cvs' });
        const upload = bucket.openUploadStream(String(req.body.fileName).trim(), {
            metadata: { candidateId: req.user.userId, mimeType: 'application/pdf' },
            contentType: 'application/pdf'
        });
        upload.end(validation.bytes);
        const gridFsId = await new Promise((resolve, reject) => {
            upload.once('finish', () => resolve(upload.id));
            upload.once('error', reject);
        });

        const metadata = await CVMetadata.create({
            candidateId: req.user.userId,
            originalName: String(req.body.fileName).trim(),
            fileSize: validation.bytes.length,
            gridFsId
        });

        try {
            const parsed = await pdfParse(validation.bytes);
            metadata.processingStatus = 'ready';
            metadata.suggestedData = extractSuggestedData(parsed.text);
            metadata.extractedTextLength = String(parsed.text || '').length;
            await metadata.save();
        } catch (error) {
            metadata.processingStatus = 'failed';
            metadata.processingError = 'PDF text extraction failed';
            await metadata.save();
        }

        res.status(201).json({
            cvId: String(metadata._id),
            originalName: metadata.originalName,
            fileSize: metadata.fileSize,
            processingStatus: metadata.processingStatus,
            suggestedData: metadata.suggestedData
        });
    } catch (error) {
        console.error('CV upload failed:', error.message);
        res.status(500).json({ error: 'CV upload failed' });
    }
});

app.get(['/api/profiles/me/cv/:cvId/download', '/profiles/me/cv/:cvId/download'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'CV storage unavailable' });
    if (!mongoose.Types.ObjectId.isValid(req.params.cvId)) return res.status(404).json({ error: 'CV not found' });
    const metadata = await CVMetadata.findOne({ _id: req.params.cvId, candidateId: req.user.userId }).lean();
    if (!metadata) return res.status(404).json({ error: 'CV not found or not owned by this candidate' });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${metadata.originalName.replace(/[^A-Za-z0-9_.-]/g, '_')}"`);
    new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'candidate-cvs' })
        .openDownloadStream(metadata.gridFsId)
        .on('error', () => res.status(404).json({ error: 'CV file not found' }))
        .pipe(res);
});

app.get(['/api/profiles/me', '/profiles/me'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Profile storage unavailable' });
    const profile = await CandidateProfile.findOne({ candidateId: req.user.userId }).lean();
    res.json(profile ? {
        candidateId: profile.candidateId,
        fullName: profile.fullName,
        education: profile.education,
        skills: profile.skills,
        projects: profile.projects,
        experience: profile.experience,
        confirmedAt: profile.confirmedAt
    } : {
        candidateId: req.user.userId,
        fullName: '',
        education: [],
        skills: [],
        projects: [],
        experience: [],
        confirmedAt: null
    });
});

app.patch(['/api/profiles/me', '/profiles/me'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Profile storage unavailable' });
    const toStringList = (value) => Array.isArray(value)
        ? [...new Set(value.map((item) => String(item).trim()).filter(Boolean))]
        : [];
    const update = {
        candidateId: req.user.userId,
        fullName: typeof req.body.fullName === 'string' ? req.body.fullName.trim().slice(0, 200) : '',
        education: toStringList(req.body.education).slice(0, 50),
        skills: toStringList(req.body.skills).slice(0, 100),
        projects: toStringList(req.body.projects).slice(0, 50),
        experience: toStringList(req.body.experience).slice(0, 50),
        confirmedAt: new Date(),
        updatedAt: new Date()
    };
    const profile = await CandidateProfile.findOneAndUpdate(
        { candidateId: req.user.userId },
        { $set: update },
        { upsert: true, new: true }
    ).lean();
    res.json(profile);
});

const githubConfiguration = () => inspectGitHubOAuthConfiguration({
    clientId: process.env.GITHUB_CLIENT_ID,
    clientSecret: process.env.GITHUB_CLIENT_SECRET,
    callbackUrl: process.env.GITHUB_OAUTH_CALLBACK_URL,
    frontendUrl: FRONTEND_URL,
    production: process.env.NODE_ENV === 'production'
});
const githubReturnUrl = (result) => {
    const url = new URL('/career-profile', FRONTEND_URL);
    url.searchParams.set('github', result);
    return url.toString();
};

app.get(['/api/github/status', '/github/status'], authenticate, requireRole('candidate'), (req, res) => {
    res.json({
        ...githubConfiguration(),
        callbackPath: '/api/github/oauth/callback',
        callbackUrl: process.env.GITHUB_OAUTH_CALLBACK_URL?.trim() || null
    });
});

app.get(['/api/github/connect', '/github/connect'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'GitHub portfolio storage unavailable' });
    const configuration = githubConfiguration();
    if (!configuration.configured) {
        return res.status(503).json({
            error: 'GitHub portfolio import is not configured correctly for this deployment',
            missing: configuration.missing,
            invalid: configuration.invalid
        });
    }
    try {
        const state = crypto.randomBytes(32).toString('hex');
        await GitHubOAuthState.create({
            stateHash: crypto.createHash('sha256').update(state).digest('hex'),
            candidateId: req.user.userId,
            expiresAt: new Date(Date.now() + 5 * 60 * 1000)
        });
        res.json({
            authorizationUrl: buildGitHubAuthorizationUrl(
                process.env.GITHUB_CLIENT_ID,
                process.env.GITHUB_OAUTH_CALLBACK_URL,
                state
            )
        });
    } catch (error) {
        console.error('Unable to create GitHub authorization state:', error.message);
        res.status(503).json({ error: 'Unable to start GitHub authorization' });
    }
});

app.get(['/api/github/oauth/callback', '/github/oauth/callback'], async (req, res) => {
    const configuration = githubConfiguration();
    if (!configuration.configured) {
        return res.status(503).json({
            error: 'GitHub OAuth is not configured correctly for this deployment',
            missing: configuration.missing,
            invalid: configuration.invalid
        });
    }
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    if (!state || state.length > 200) return res.redirect(githubReturnUrl('invalid'));
    try {
        const stateHash = crypto.createHash('sha256').update(state).digest('hex');
        const authorization = await GitHubOAuthState.findOneAndUpdate(
            { stateHash, expiresAt: { $gt: new Date() }, consumedAt: null },
            { $set: { consumedAt: new Date() } },
            { new: true }
        ).lean();
        if (!authorization) return res.redirect(githubReturnUrl('invalid'));
        if (req.query.error) return res.redirect(githubReturnUrl('denied'));
        const code = typeof req.query.code === 'string' ? req.query.code : '';
        if (!code || code.length > 2000) return res.redirect(githubReturnUrl('invalid'));

        const imported = await importGitHubPublicPortfolio(code, {
            clientId: process.env.GITHUB_CLIENT_ID,
            clientSecret: process.env.GITHUB_CLIENT_SECRET,
            callbackUrl: process.env.GITHUB_OAUTH_CALLBACK_URL
        });
        const existing = await GitHubPortfolio.findOne({ candidateId: authorization.candidateId }).lean();
        const previousRepositories = new Map((existing?.repositories || [])
            .map((repository) => [repository.githubRepositoryId, repository]));
        const repositories = imported.repositories.map((repository) => {
            const previous = previousRepositories.get(repository.githubRepositoryId);
            return previous ? {
                ...repository,
                selected: previous.selected,
                contributionDetails: previous.contributionDetails
            } : repository;
        });
        await GitHubPortfolio.findOneAndUpdate(
            { candidateId: authorization.candidateId },
            { $set: { githubLogin: imported.githubLogin, repositories } },
            { upsert: true, new: true, runValidators: true }
        );
        res.redirect(githubReturnUrl('connected'));
    } catch (error) {
        console.error('GitHub portfolio import failed:', error.message);
        res.redirect(githubReturnUrl('failed'));
    }
});

app.get(['/api/github/portfolio', '/github/portfolio'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'GitHub portfolio storage unavailable' });
    const portfolio = await GitHubPortfolio.findOne({ candidateId: req.user.userId }).lean();
    res.json(portfolio ? {
        githubLogin: portfolio.githubLogin,
        repositories: portfolio.repositories,
        updatedAt: portfolio.updatedAt
    } : null);
});

app.patch(['/api/github/portfolio/repositories/:repositoryId', '/github/portfolio/repositories/:repositoryId'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'GitHub portfolio storage unavailable' });
    const repositoryId = Number(req.params.repositoryId);
    const { selected, contributionDetails } = req.body || {};
    if (!Number.isSafeInteger(repositoryId) || repositoryId < 1
        || typeof selected !== 'boolean'
        || typeof contributionDetails !== 'string'
        || contributionDetails.length > 2000) {
        return res.status(400).json({ error: 'Repository selection or contribution details are invalid' });
    }
    const portfolio = await GitHubPortfolio.findOne({ candidateId: req.user.userId });
    if (!portfolio) return res.status(404).json({ error: 'GitHub portfolio not found' });
    const repository = portfolio.repositories.find((item) => item.githubRepositoryId === repositoryId);
    if (!repository) return res.status(404).json({ error: 'Repository not found in your portfolio' });
    repository.selected = selected;
    repository.contributionDetails = contributionDetails.trim();
    await portfolio.save();
    res.json({
        githubLogin: portfolio.githubLogin,
        repositories: portfolio.repositories,
        updatedAt: portfolio.updatedAt
    });
});

app.delete(['/api/github/portfolio', '/github/portfolio'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'GitHub portfolio storage unavailable' });
    await GitHubPortfolio.deleteOne({ candidateId: req.user.userId });
    res.status(204).end();
});

// ─── DETERMINISTIC MATCHING ROUTES ───────────────────────────────────────────
app.post(['/api/matches', '/matches'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Matching storage unavailable' });
    const internshipId = Number(req.body.internshipId);
    if (!Number.isInteger(internshipId) || internshipId < 1) {
        return res.status(400).json({ error: 'A valid internshipId is required' });
    }

    const internship = await findInternship(internshipId);
    if (!internship) return res.status(404).json({ error: 'Internship not found' });
    const profile = await CandidateProfile.findOne({ candidateId: req.user.userId }).lean();
    const profileConfirmed = Boolean(profile?.confirmedAt);
    const confirmedSkills = profileConfirmed && Array.isArray(profile.skills) ? profile.skills : [];
    const requiredSkills = Array.isArray(internship.requiredSkills)
        ? internship.requiredSkills
        : (Array.isArray(internship.skills) ? internship.skills : []);
    const preferredSkills = Array.isArray(internship.preferredSkills) ? internship.preferredSkills : [];
    const result = calculateMatch(confirmedSkills, requiredSkills, preferredSkills, profileConfirmed);

    const saved = await MatchResult.create({
        candidateId: req.user.userId,
        internshipId,
        internshipTitle: internship.title || '',
        company: internship.company || '',
        profileConfirmed,
        ...result
    });
    res.status(201).json({
        id: String(saved._id),
        candidateId: saved.candidateId,
        internshipId: saved.internshipId,
        internshipTitle: saved.internshipTitle,
        company: saved.company,
        profileConfirmed: saved.profileConfirmed,
        score: saved.score,
        matchedRequiredSkills: saved.matchedRequiredSkills,
        missingRequiredSkills: saved.missingRequiredSkills,
        matchedPreferredSkills: saved.matchedPreferredSkills,
        scoringExplanation: saved.scoringExplanation,
        algorithmVersion: saved.algorithmVersion,
        generatedAt: saved.generatedAt
    });
});

app.get(['/api/matches/me', '/matches/me'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Matching storage unavailable' });
    const results = await MatchResult.find({ candidateId: req.user.userId }).sort({ generatedAt: -1 }).lean();
    res.json(results.map((match) => ({
        id: String(match._id),
        candidateId: match.candidateId,
        internshipId: match.internshipId,
        internshipTitle: match.internshipTitle,
        company: match.company,
        profileConfirmed: match.profileConfirmed,
        score: match.score,
        matchedRequiredSkills: match.matchedRequiredSkills,
        missingRequiredSkills: match.missingRequiredSkills,
        matchedPreferredSkills: match.matchedPreferredSkills,
        scoringExplanation: match.scoringExplanation,
        algorithmVersion: match.algorithmVersion,
        generatedAt: match.generatedAt
    })));
});

app.get(['/api/roadmaps/me', '/roadmaps/me'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Learning roadmap storage unavailable' });
    const roadmaps = await LearningRoadmap.find({ candidateId: req.user.userId }).sort({ createdAt: -1 }).lean();
    res.json(roadmaps.map(serializeRoadmap));
});

app.post(['/api/roadmaps', '/roadmaps'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Learning roadmap storage unavailable' });
    const profile = await CandidateProfile.findOne({ candidateId: req.user.userId }).lean();
    if (!profile?.confirmedAt) {
        return res.status(409).json({ error: 'Confirm your career profile skills before creating a personalized roadmap' });
    }

    const { internshipId, targetRole, requiredSkills } = req.body;
    const fromInternship = internshipId !== undefined && internshipId !== null;
    if (fromInternship && (!Number.isInteger(Number(internshipId)) || Number(internshipId) < 1)) {
        return res.status(400).json({ error: 'A valid internshipId is required' });
    }
    if (!fromInternship && !validateTargetRole(targetRole)) {
        return res.status(400).json({ error: 'A target role between 1 and 120 characters is required' });
    }
    if (!fromInternship && !validateSkillRequirements(requiredSkills, { allowEmpty: false })) {
        return res.status(400).json({ error: 'A target role must include 1 to 50 required skills, each no longer than 100 characters' });
    }

    let sourceRole = fromInternship ? '' : targetRole.trim();
    let sourceSkills = requiredSkills;
    const normalizedInternshipId = fromInternship ? Number(internshipId) : null;
    if (fromInternship) {
        const internship = await findInternship(normalizedInternshipId);
        if (!internship) return res.status(404).json({ error: 'Internship not found' });
        sourceRole = String(internship.title || `Internship ${normalizedInternshipId}`).slice(0, 120);
        sourceSkills = Array.isArray(internship.requiredSkills)
            ? internship.requiredSkills
            : (Array.isArray(internship.skills) ? internship.skills : []);
        if (sourceSkills.every((skill) => typeof skill === 'string')) {
            sourceSkills = sourceSkills.filter((skill) => skill.trim());
        }
    }
    if (!validateSkillRequirements(sourceSkills)) {
        return res.status(422).json({ error: 'Role requirements exceed roadmap limits' });
    }

    const missingSkills = findMissingSkills(sourceSkills, profile.skills || []);
    const saved = await LearningRoadmap.create({
        candidateId: req.user.userId,
        sourceType: fromInternship ? 'internship' : 'target_role',
        internshipId: normalizedInternshipId,
        targetRole: sourceRole,
        requiredSkills: sourceSkills,
        missingSkills,
        tasks: buildLearningTasks(missingSkills)
    });
    res.status(201).json(serializeRoadmap(saved));
});

app.patch([
    '/api/roadmaps/:roadmapId/tasks/:taskId',
    '/roadmaps/:roadmapId/tasks/:taskId'
], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Learning roadmap storage unavailable' });
    if (!mongoose.Types.ObjectId.isValid(req.params.roadmapId) || !mongoose.Types.ObjectId.isValid(req.params.taskId)) {
        return res.status(404).json({ error: 'Roadmap task not found' });
    }
    const roadmap = await findOwnedRoadmap(LearningRoadmap, req.user.userId, req.params.roadmapId);
    if (!roadmap) return res.status(404).json({ error: 'Roadmap task not found' });
    const task = roadmap.tasks.id(req.params.taskId);
    if (!task) return res.status(404).json({ error: 'Roadmap task not found' });
    try {
        updateTask(task, req.body.changes);
    } catch (error) {
        return res.status(400).json({ error: error.message });
    }
    await roadmap.save();
    res.json(serializeRoadmap(roadmap));
});

const toCandidateAssessment = (assessment) => ({
    id: String(assessment._id),
    title: assessment.title,
    description: assessment.description,
    deadlineAt: assessment.deadlineAt,
    durationMinutes: assessment.durationMinutes || 60,
    questions: safeQuestions(assessment.questions)
});

const toCandidateAttempt = (attempt, assessment) => ({
    id: String(attempt._id),
    status: attempt.status,
    startedAt: attempt.startedAt,
    deadlineAt: attempt.deadlineAt,
    submittedAt: attempt.submittedAt,
    score: attempt.score,
    maxScore: attempt.maxScore,
    questionResults: attempt.questionResults,
    assessment: toCandidateAssessment(assessment)
});

app.get(['/api/mock-interviews', '/mock-interviews'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Mock interview storage unavailable' });
    const interviews = await MockInterview.find({ candidateId: req.user.userId }).sort({ createdAt: -1 }).lean();
    res.json(interviews.map(mockInterviewView));
});

app.post(['/api/mock-interviews', '/mock-interviews'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Mock interview storage unavailable' });
    try {
        const interview = await MockInterview.create({
            candidateId: req.user.userId,
            ...createMockInterview((req.body || {}).targetRole, (req.body || {}).technologyArea)
        });
        res.status(201).json(mockInterviewView(interview));
    } catch (error) {
        if (error instanceof MockInterviewError) return res.status(error.status).json({ error: error.message });
        throw error;
    }
});

app.get(['/api/mock-interviews/:interviewId', '/mock-interviews/:interviewId'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Mock interview storage unavailable' });
    if (!mongoose.Types.ObjectId.isValid(req.params.interviewId)) {
        return res.status(404).json({ error: 'Practice interview not found' });
    }
    const interview = await MockInterview.findOne({
        _id: req.params.interviewId,
        candidateId: req.user.userId
    }).lean();
    if (!interview) return res.status(404).json({ error: 'Practice interview not found' });
    res.json(mockInterviewView(interview));
});

app.post(['/api/mock-interviews/:interviewId/answers', '/mock-interviews/:interviewId/answers'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Mock interview storage unavailable' });
    if (!mongoose.Types.ObjectId.isValid(req.params.interviewId)) {
        return res.status(404).json({ error: 'Practice interview not found' });
    }
    const interview = await MockInterview.findOne({
        _id: req.params.interviewId,
        candidateId: req.user.userId
    }).lean();
    if (!interview) return res.status(404).json({ error: 'Practice interview not found' });
    try {
        const questionIndex = interview.currentQuestionIndex;
        const body = req.body || {};
        const coaching = await generateInterviewCoaching(
            interview,
            body.answer,
            body.allowAI === true,
            undefined,
            () => reserveInterviewAIQuota(MockInterviewAIUsage, req.user.userId)
        );
        const updatedState = answerCurrentQuestion(interview, body.answer, coaching);
        const changes = {
            [`questions.${questionIndex}.answer`]: updatedState.questions[questionIndex].answer,
            [`questions.${questionIndex}.feedback`]: updatedState.questions[questionIndex].feedback,
            [`questions.${questionIndex}.feedbackSource`]: updatedState.questions[questionIndex].feedbackSource,
            [`questions.${questionIndex}.followUpQuestion`]: updatedState.questions[questionIndex].followUpQuestion,
            [`questions.${questionIndex}.feedbackTopics`]: updatedState.questions[questionIndex].feedbackTopics,
            currentQuestionIndex: updatedState.currentQuestionIndex
        };
        if (updatedState.status === 'completed') {
            changes.status = updatedState.status;
            changes.completedAt = updatedState.completedAt;
        }
        const updated = await MockInterview.findOneAndUpdate(
            { _id: interview._id, candidateId: req.user.userId, status: 'in_progress', currentQuestionIndex: questionIndex },
            { $set: changes },
            { new: true, runValidators: true }
        ).lean();
        if (!updated) return res.status(409).json({ error: 'This question was already answered. Reload the interview.' });
        res.json(mockInterviewView(updated));
    } catch (error) {
        if (error instanceof MockInterviewError) return res.status(error.status).json({ error: error.message });
        throw error;
    }
});

app.get(['/api/company/internships', '/company/internships'], authenticate, requireRole('company'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Internship storage unavailable' });
    const internships = await getInternships();
    res.json(internships.filter((internship) => ownsInternship(internship, req.user.userId)));
});

app.post(['/api/assessments', '/assessments'], authenticate, requireRole('company'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Assessment storage unavailable' });
    const body = req.body || {};
    const internshipId = Number(body.internshipId);
    if (!Number.isInteger(internshipId) || internshipId < 1) {
        return res.status(400).json({ error: 'A valid internshipId is required' });
    }
    const internship = await findInternship(internshipId);
    if (!ownsInternship(internship, req.user.userId)) return res.status(404).json({ error: 'Internship not found' });
    const validationError = validateAssessmentDraft(body);
    if (validationError) return res.status(400).json({ error: validationError });

    const applications = await Application.find({ eventId: internshipId }).select('userId').lean();
    const candidateIds = [...new Set(applications
        .map((application) => Number(application.userId))
        .filter((candidateId) => Number.isInteger(candidateId) && candidateId > 0))];
    if (candidateIds.length === 0 || candidateIds.length > 500) {
        return res.status(400).json({ error: 'An assessment can only be sent to 1 to 500 candidates who applied to this internship' });
    }

    const assessment = await Assessment.create({
        companyId: req.user.userId,
        internshipId,
        candidateIds,
        title: body.title.trim(),
        description: body.description.trim(),
        deadlineAt: new Date(body.deadlineAt),
        durationMinutes: body.durationMinutes || 60,
        questions: body.questions
    });
    res.status(201).json({
        id: String(assessment._id),
        title: assessment.title,
        internshipId: assessment.internshipId,
        deadlineAt: assessment.deadlineAt,
        durationMinutes: assessment.durationMinutes,
        invitedCandidates: assessment.candidateIds.length,
        questionCount: assessment.questions.length
    });
});

app.get(['/api/assessments/company', '/assessments/company'], authenticate, requireRole('company'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Assessment storage unavailable' });
    const assessments = await Assessment.find({ companyId: req.user.userId }).sort({ createdAt: -1 }).lean();
    const attempts = assessments.length
        ? await AssessmentAttempt.find({ assessmentId: { $in: assessments.map((assessment) => assessment._id) } }).lean()
        : [];
    const attemptsByAssessment = new Map();
    for (const attempt of attempts) {
        const key = String(attempt.assessmentId);
        attemptsByAssessment.set(key, [...(attemptsByAssessment.get(key) || []), attempt]);
    }
    res.json(assessments.map((assessment) => ({
        id: String(assessment._id),
        internshipId: assessment.internshipId,
        title: assessment.title,
        deadlineAt: assessment.deadlineAt,
        durationMinutes: assessment.durationMinutes || 60,
        invitedCandidates: assessment.candidateIds.length,
        submissions: (attemptsByAssessment.get(String(assessment._id)) || []).map((attempt) => ({
            candidateId: attempt.candidateId,
            status: attempt.status,
            score: attempt.score,
            maxScore: attempt.maxScore,
            submittedAt: attempt.submittedAt
        }))
    })));
});

app.get(['/api/assessments/me', '/assessments/me'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Assessment storage unavailable' });
    const candidateId = req.user.userId;
    const assessments = await Assessment.find({ candidateIds: candidateId }).sort({ createdAt: -1 }).lean();
    const attempts = assessments.length
        ? await AssessmentAttempt.find({
            candidateId,
            assessmentId: { $in: assessments.map((assessment) => assessment._id) }
        }).lean()
        : [];
    const attemptsByAssessment = new Map(attempts.map((attempt) => [String(attempt.assessmentId), attempt]));
    const now = new Date();
    const results = await Promise.all(assessments.map(async (assessment) => {
        const attempt = attemptsByAssessment.get(String(assessment._id));
        let status = attempt?.status || (deadlineHasPassed(assessment.deadlineAt, now) ? 'expired' : 'invited');
        if (attempt?.status === 'in_progress'
            && (deadlineHasPassed(attempt.deadlineAt, now) || deadlineHasPassed(assessment.deadlineAt, now))) {
            await AssessmentAttempt.updateOne({ _id: attempt._id, status: 'in_progress' }, { $set: { status: 'expired' } });
            status = 'expired';
        }
        return {
            id: String(assessment._id),
            title: assessment.title,
            description: assessment.description,
            deadlineAt: assessment.deadlineAt,
            durationMinutes: assessment.durationMinutes || 60,
            status,
            score: attempt?.score ?? null,
            maxScore: attempt?.maxScore ?? null,
            questionResults: attempt?.status === 'submitted' ? attempt.questionResults : []
        };
    }));
    res.json(results);
});

app.post(['/api/assessments/:assessmentId/attempts', '/assessments/:assessmentId/attempts'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Assessment storage unavailable' });
    if (!mongoose.Types.ObjectId.isValid(req.params.assessmentId)) return res.status(404).json({ error: 'Assessment invitation not found' });
    const assessment = await Assessment.findById(req.params.assessmentId);
    try {
        assertCandidateInvited(assessment, req.user.userId);
        await AssessmentAttempt.init();
        let attempt = await AssessmentAttempt.findOne({ assessmentId: assessment._id, candidateId: req.user.userId });
        if (attempt?.status === 'in_progress'
            && (deadlineHasPassed(attempt.deadlineAt) || deadlineHasPassed(assessment.deadlineAt))) {
            await AssessmentAttempt.updateOne({ _id: attempt._id, status: 'in_progress' }, { $set: { status: 'expired' } });
            throw new AssessmentError('Assessment deadline has passed', 410);
        }
        assertDeadlineOpen(assessment.deadlineAt);
        if (attempt) {
            assertAttemptInProgress(attempt);
            return res.json(toCandidateAttempt(attempt, assessment));
        }
        const startedAt = new Date();
        try {
            attempt = await AssessmentAttempt.create({
                assessmentId: assessment._id,
                candidateId: req.user.userId,
                startedAt,
                deadlineAt: calculateAttemptDeadline(assessment, startedAt)
            });
        } catch (error) {
            if (error.code !== 11000) throw error;
            attempt = await AssessmentAttempt.findOne({ assessmentId: assessment._id, candidateId: req.user.userId });
            assertAttemptInProgress(attempt);
        }
        res.status(201).json(toCandidateAttempt(attempt, assessment));
    } catch (error) {
        if (error instanceof AssessmentError) return res.status(error.status).json({ error: error.message });
        throw error;
    }
});

app.get(['/api/assessments/:assessmentId/attempt', '/assessments/:assessmentId/attempt'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Assessment storage unavailable' });
    if (!mongoose.Types.ObjectId.isValid(req.params.assessmentId)) return res.status(404).json({ error: 'Assessment invitation not found' });
    const assessment = await Assessment.findById(req.params.assessmentId);
    try {
        assertCandidateInvited(assessment, req.user.userId);
        const attempt = await AssessmentAttempt.findOne({ assessmentId: assessment._id, candidateId: req.user.userId });
        if (!attempt) return res.status(404).json({ error: 'Assessment attempt not found' });
        if (attempt.status === 'in_progress'
            && (deadlineHasPassed(attempt.deadlineAt) || deadlineHasPassed(assessment.deadlineAt))) {
            await AssessmentAttempt.updateOne({ _id: attempt._id, status: 'in_progress' }, { $set: { status: 'expired' } });
            throw new AssessmentError('Assessment deadline has passed', 410);
        }
        res.json(toCandidateAttempt(attempt, assessment));
    } catch (error) {
        if (error instanceof AssessmentError) return res.status(error.status).json({ error: error.message });
        throw error;
    }
});

app.post(['/api/assessments/:assessmentId/submit', '/assessments/:assessmentId/submit'], authenticate, requireRole('candidate'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Assessment storage unavailable' });
    if (!mongoose.Types.ObjectId.isValid(req.params.assessmentId)) return res.status(404).json({ error: 'Assessment invitation not found' });
    const assessment = await Assessment.findById(req.params.assessmentId);
    const now = new Date();
    let attempt;
    try {
        assertCandidateInvited(assessment, req.user.userId);
        attempt = await AssessmentAttempt.findOne({ assessmentId: assessment._id, candidateId: req.user.userId });
        const result = prepareSubmission(assessment, attempt, req.user.userId, (req.body || {}).answers, now);
        const submitted = await AssessmentAttempt.findOneAndUpdate(
            {
                _id: attempt._id,
                assessmentId: assessment._id,
                candidateId: req.user.userId,
                status: 'in_progress',
                deadlineAt: { $gte: now }
            },
            { $set: {
                status: 'submitted',
                submittedAt: now,
                answers: result.answers,
                score: result.score,
                maxScore: result.maxScore,
                questionResults: result.questionResults
            } },
            { new: true }
        );
        if (!submitted) {
            const latestAttempt = await AssessmentAttempt.findOne({ assessmentId: assessment._id, candidateId: req.user.userId });
            if (latestAttempt?.status === 'in_progress' && deadlineHasPassed(latestAttempt.deadlineAt, now)) {
                await AssessmentAttempt.updateOne(
                    { _id: latestAttempt._id, status: 'in_progress' },
                    { $set: { status: 'expired' } }
                );
                throw new AssessmentError('Assessment deadline has passed', 410);
            }
            throw new AssessmentError('This attempt has already been submitted or expired', 409);
        }
        res.json({
            id: String(submitted._id),
            status: submitted.status,
            submittedAt: submitted.submittedAt,
            score: submitted.score,
            maxScore: submitted.maxScore,
            questionResults: submitted.questionResults
        });
    } catch (error) {
        if (error instanceof AssessmentError) {
            if (error.status === 410 && attempt?.status === 'in_progress') {
                await AssessmentAttempt.updateOne(
                    { _id: attempt._id, status: 'in_progress' },
                    { $set: { status: 'expired' } }
                );
            }
            return res.status(error.status).json({ error: error.message });
        }
        throw error;
    }
});

// ─── INTERNSHIP ROUTES ───────────────────────────────────────────────────────
app.get(['/api/internships', '/internships', '/api/events'], async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Persistent internship storage unavailable' });
    const { category, search, workMode, applicantOrigin } = req.query;
    let results = await getInternships();

    if (category && category !== 'All') {
        results = results.filter((i) => i.category && i.category.toLowerCase() === category.toLowerCase());
    }

    if (workMode && workMode !== 'All') {
        results = results.filter((i) => i.workMode && i.workMode.toLowerCase().includes(workMode.toLowerCase()));
    }

    if (applicantOrigin === 'foreign') {
        results = results.filter((i) => (i.eligibleApplicants && i.eligibleApplicants.includes('Global')) || (i.workMode && i.workMode.includes('Online')));
    }

    if (search) {
        const q = search.toLowerCase();
        results = results.filter(
            (i) =>
                (i.title && i.title.toLowerCase().includes(q)) ||
                (i.company && i.company.toLowerCase().includes(q)) ||
                (i.location && i.location.toLowerCase().includes(q)) ||
                (i.workMode && i.workMode.toLowerCase().includes(q)) ||
                (i.skills || []).some((s) => s.toLowerCase().includes(q))
        );
    }

    res.json(results);
});

app.get(['/api/internships/:id', '/internships/:id', '/api/events/:id'], async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Persistent internship storage unavailable' });
    const internship = await findInternship(req.params.id);
    if (!internship) return res.status(404).json({ error: 'Internship not found' });
    res.json(internship);
});

app.post(['/api/internships', '/internships'], authenticate, requireRole('company'), async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Persistent internship storage unavailable' });
    const { title, category, price, location, capacity, skills, requiredSkills, preferredSkills, description } = req.body;
    const company = req.user.name;
    const website = req.user.website;
    const companyEmail = req.user.email;
    const companyPhone = req.user.phone;
    
    if (!title || !company || !category || !location || !description || !website || !companyEmail || !companyPhone) {
        return res.status(400).json({ error: 'Your company profile must include a name, official website, email, and phone number before posting' });
    }

    const missingListingDetails = validateInternshipListing(req.body);
    if (missingListingDetails.length) {
        return res.status(400).json({ error: 'Complete the internship listing before publishing', missingFields: missingListingDetails });
    }

    const currentList = await getInternships();
    const newId = currentList.length > 0 ? Math.max(...currentList.map((i) => i.id || 0)) + 1 : 1;

    const newInternship = {
        id: newId,
        postedBy: req.user.userId,
        title,
        company,
        category,
        price: Number(price) || 0,
        location,
        available: Number(capacity) || 5,
        capacity: Number(capacity) || 5,
        date: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
        skills: Array.isArray(skills) ? skills : (skills ? String(skills).split(',').map((s) => s.trim()) : []),
        requiredSkills: Array.isArray(requiredSkills) ? requiredSkills : (Array.isArray(skills) ? skills : (skills ? String(skills).split(',').map((s) => s.trim()) : [])),
        preferredSkills: Array.isArray(preferredSkills) ? preferredSkills : [],
        duration: req.body.duration,
        workMode: req.body.workMode,
        stipend: req.body.stipend,
        deadline: new Date(req.body.deadline).toISOString(),
        description,
        website,
        companyEmail,
        companyPhone,
        isVerifiedCompany: false
    };

    if (mongoReady) {
        const doc = await Internship.create(newInternship);
        return res.status(201).json(doc);
    }

    memoryInternships.push(newInternship);
    res.status(201).json(newInternship);
});

app.patch(['/api/internships/:id/book', '/internships/:id/book'], async (req, res) => {
    const quantity = Number(req.body.quantity || 1);
    const numericId = Number(req.params.id);

    if (mongoReady) {
        const doc = await Internship.findOne({ id: numericId });
        if (!doc) return res.status(404).json({ error: 'Internship not found' });
        if (doc.available < quantity) return res.status(409).json({ error: 'Not enough slots available', available: doc.available });
        doc.available -= quantity;
        await doc.save();
        return res.json({ success: true, internship: doc, remaining: doc.available });
    }

    const item = memoryInternships.find((i) => i.id === numericId);
    if (!item) return res.status(404).json({ error: 'Internship not found' });
    if (item.available < quantity) return res.status(409).json({ error: 'Not enough slots available', available: item.available });
    item.available -= quantity;
    res.json({ success: true, internship: item, remaining: item.available });
});

app.patch(['/api/internships/:id/release', '/internships/:id/release'], async (req, res) => {
    const quantity = Number(req.body.quantity || 1);
    const numericId = Number(req.params.id);

    if (mongoReady) {
        const doc = await Internship.findOne({ id: numericId });
        if (!doc) return res.status(404).json({ error: 'Internship not found' });
        doc.available = Math.min(doc.capacity, doc.available + quantity);
        await doc.save();
        return res.json({ success: true, internship: doc, remaining: doc.available });
    }

    const item = memoryInternships.find((i) => i.id === numericId);
    if (!item) return res.status(404).json({ error: 'Internship not found' });
    item.available = Math.min(item.capacity, item.available + quantity);
    res.json({ success: true, internship: item, remaining: item.available });
});

// ─── BOOKING / APPLICATION ROUTES ───────────────────────────────────────────
app.get(['/api/bookings', '/bookings'], authenticate, async (req, res) => {
    const userId = req.user.userId;
    if (!mongoReady) return res.status(503).json({ error: 'Application storage unavailable' });
    const applications = await Application.find({ userId }).sort({ id: -1 }).lean();
    res.json(applications);
});

app.post(['/api/bookings', '/bookings'], authenticate, async (req, res) => {
    const internshipId = Number(req.body.eventId);
    const userId = req.user.userId;
    const userRole = req.user.role;
    const quantity = Number(req.body.quantity || 1);
    const { paymentDetails } = req.body;
    const applicant = req.body.applicant || {};
    const cvName = String(applicant.cvName || '').trim();
    const cvData = String(applicant.cvData || '').trim();
    const cvFileId = String(applicant.cvFileId || '').trim();

    if (cvFileId) {
        if (!mongoose.Types.ObjectId.isValid(cvFileId)) {
            return res.status(400).json({ error: 'Invalid CV file reference' });
        }
        const cv = await CVMetadata.findOne({ _id: cvFileId, candidateId: userId }).lean();
        if (!cv) return res.status(404).json({ error: 'CV not found or not owned by this candidate' });
    }

    if (userRole === 'company') {
        return res.status(403).json({ error: 'Company accounts cannot apply for internships' });
    }
    if (!mongoReady) return res.status(503).json({ error: 'Application storage unavailable' });
    if (!cvName || !/\.pdf$/i.test(cvName)) {
        return res.status(400).json({ error: 'A PDF CV filename is required' });
    }
    if (cvData) {
        try {
            const base64 = cvData.replace(/^data:application\/pdf;base64,/, '');
            const bytes = Buffer.from(base64, 'base64');
            if (bytes.length > 5 * 1024 * 1024 || bytes.subarray(0, 5).toString('ascii') !== '%PDF-') {
                return res.status(400).json({ error: 'The uploaded CV is invalid or exceeds 5MB' });
            }
        } catch {
            return res.status(400).json({ error: 'The uploaded CV is invalid' });
        }
    }

    const internship = await findInternship(internshipId);
    if (!internship) return res.status(404).json({ error: 'Internship not found' });

    if (internship.available < quantity) {
        return res.status(409).json({ error: 'Not enough slots available' });
    }

    // Reserve slot
    if (mongoReady) {
        await Internship.updateOne({ id: internshipId }, { $inc: { available: -quantity } });
    } else {
        const item = memoryInternships.find((i) => i.id === internshipId);
        if (item) item.available -= quantity;
    }

    // Payment handling
    const cleanPhone = String(applicant.phone || '').replace(/[\s\-\(\)]/g, '');
    const isLocalApplicant = cleanPhone.startsWith('+94') || cleanPhone.startsWith('94') || cleanPhone.startsWith('07') || cleanPhone.startsWith('011') || cleanPhone.startsWith('01') || cleanPhone.startsWith('03') || cleanPhone.startsWith('08') || cleanPhone.startsWith('09');
    const applicableFee = 0;

    const cardNumber = String(paymentDetails?.cardNumber || '').replace(/\D/g, '');
    if (applicableFee > 0 && cardNumber.endsWith('0000')) {
        // Compensating transaction: rollback reservation
        if (mongoReady) {
            await Internship.updateOne({ id: internshipId }, { $inc: { available: quantity } });
        } else {
            const item = memoryInternships.find((i) => i.id === internshipId);
            if (item) item.available += quantity;
        }
        return res.status(402).json({ error: 'Application failed', details: 'Payment declined by bank' });
    }

    const transactionId = applicableFee === 0 ? 'FREE_' + Date.now().toString(36).toUpperCase() : 'TX' + Date.now().toString(36).toUpperCase();

    const applicationCount = await Application.countDocuments();
    const application = {
        id: applicationCount + 1,
        eventId: internshipId,
        eventTitle: internship.title,
        company: internship.company,
        userId,
        quantity,
        totalAmount: applicableFee,
        status: 'APPLIED',
        transactionId,
        appliedAt: new Date().toISOString(),
        applicant: {
            ...applicant,
            cvData: undefined,
            cvStored: Boolean(cvFileId),
            cvMetadataStatus: cvFileId ? 'PERSISTED_PRIVATE_STORAGE' : 'VALIDATED_LEGACY_METADATA'
        }
    };

    await Application.create(application);

    // Save notification
    const notificationCount = await Notification.countDocuments();
    await Notification.create({
        id: notificationCount + 1,
        userId,
        message: `Application submitted for "${internship.title}" at ${internship.company}. Status: APPLIED.`,
        status: 'SENT',
        timestamp: new Date().toISOString()
    });

    res.status(201).json(application);
});

// ─── NOTIFICATION ROUTES ─────────────────────────────────────────────────────
app.get(['/api/notifications', '/notifications'], authenticate, async (req, res) => {
    const userId = req.user.userId;
    if (!mongoReady) return res.status(503).json({ error: 'Notification storage unavailable' });
    const notifications = await Notification.find({ userId }).sort({ id: -1 }).lean();
    res.json(notifications);
});

module.exports = app;

if (require.main === module) {
    const PORT = process.env.PORT || 8000;
    app.listen(PORT, () => console.log(`Unified Vercel Serverless API running locally on port ${PORT}`));
}
