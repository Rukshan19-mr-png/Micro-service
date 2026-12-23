const express = require('express');
const axios = require('axios');
const { ownsInternship } = require('../services/assessment-service/assessment');
const { createCorsMiddleware } = require('../shared/cors');
const configuredTimeout = Number(process.env.SERVICE_REQUEST_TIMEOUT_MS);
axios.defaults.timeout = Number.isInteger(configuredTimeout) && configuredTimeout > 0
    ? configuredTimeout
    : 5000;
const app = express();
app.use(express.json({ limit: '7mb' }));
app.use((req, res, next) => {
    req.requestId = req.headers['x-request-id'] || `req-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    res.setHeader('x-request-id', req.requestId);
    next();
});

app.use(createCorsMiddleware());

// Routes to Internal Services
const SERVICES = {
    auth: process.env.AUTH_SERVICE_URL || 'http://localhost:5001',
    internships: process.env.EVENT_SERVICE_URL || 'http://localhost:5002',
    applications: process.env.BOOKING_SERVICE_URL || 'http://localhost:5003',
    payments: process.env.PAYMENT_SERVICE_URL || 'http://localhost:5004',
    notifications: process.env.NOTIFICATION_SERVICE_URL || 'http://localhost:5005',
    analytics: process.env.ANALYTICS_SERVICE_URL || 'http://localhost:5006',
    cv: process.env.CV_SERVICE_URL || 'http://localhost:5007',
    matching: process.env.MATCHING_SERVICE_URL || 'http://localhost:5008',
    assessments: process.env.ASSESSMENT_SERVICE_URL || 'http://localhost:5009'
};

const forwardError = (res, err, fallback) => {
    const status = err.code === 'ECONNABORTED' || err.code === 'ECONNREFUSED' ? 503 : (err.response?.status || 502);
    res.status(status).json(err.response?.data || { error: fallback });
};

// Authentication Middleware — attaches req.user from JWT
const authenticate = async (req, res, next) => {
    const token = req.headers.authorization;
    if (!token) return res.status(401).json({ error: 'No token provided' });

    try {
        const response = await axios.get(`${SERVICES.auth}/auth/verify`, {
            headers: { authorization: token }
        });
        if (response.data.valid) {
            req.user = response.data.user;
            next();
        } else {
            res.status(401).json({ error: 'Invalid token' });
        }
    } catch (err) {
        res.status(401).json({ error: 'Authentication failed' });
    }
};

// Role Guard Middleware — only allows specified roles
const requireRole = (...roles) => (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    if (!roles.includes(req.user.role)) {
        return res.status(403).json({ error: `Access denied. Required role: ${roles.join(' or ')}` });
    }
    next();
};

// Health check (aggregates all downstream services)
app.get('/health', async (req, res) => {
    const checks = await Promise.all(Object.entries(SERVICES).map(async ([name, url]) => {
        try {
            const response = await axios.get(`${url}/health`, { timeout: 1500 });
            return [name, { status: 'ok', data: response.data }];
        } catch (err) {
            return [name, { status: 'down', error: err.message }];
        }
    }));

    const services = Object.fromEntries(checks);
    const isHealthy = Object.values(services).every((service) => service.status === 'ok');
    res.status(isHealthy ? 200 : 503).json({ service: 'api-gateway', status: isHealthy ? 'ok' : 'degraded', services });
});

// ─── Auth Routes ────────────────────────────────────────────────────────────

app.post('/api/auth/:action', async (req, res) => {
    const action = req.params.action;
    if (!['register', 'login', 'forgot-password', 'reset-password'].includes(action)) {
        return res.status(404).json({ error: 'Unknown auth action' });
    }

    try {
        const response = await axios.post(`${SERVICES.auth}/auth/${action}`, req.body);
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Auth Service Error');
    }
});

app.get('/api/auth/verify', async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.auth}/auth/verify`, {
            headers: { authorization: req.headers.authorization || '' }
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Auth Service Error');
    }
});

// ─── Internship Routes ───────────────────────────────────────────────────────

// Public: list all internships (with optional ?category= and ?search= filters)
app.get('/api/internships', async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.internships}/internships`, { params: req.query });
        res.json(response.data);
    } catch (err) {
        forwardError(res, err, 'Internship Service Error');
    }
});

// Public: get single internship
app.get('/api/internships/:id', async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.internships}/internships/${req.params.id}`);
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Internship Service Error');
    }
});

app.get('/api/company/internships', authenticate, requireRole('company'), async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.internships}/internships`);
        res.json(response.data.filter((internship) => ownsInternship(internship, req.user.userId)));
    } catch (err) {
        forwardError(res, err, 'Internship Service Error');
    }
});

// Protected (company only): post a new internship listing
app.post('/api/internships', authenticate, requireRole('company'), async (req, res) => {
    try {
        const response = await axios.post(`${SERVICES.internships}/internships`, {
            ...req.body,
            postedBy: req.user.userId,
            companyName: req.user.name,
            officialWebsite: req.user.website,
            officialEmail: req.user.email,
            officialPhone: req.user.phone,
            duration: req.body.duration,
            workMode: req.body.workMode,
            stipend: req.body.stipend,
            deadline: req.body.deadline
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Internship Service Error');
    }
});

// Backwards-compatible aliases for /api/events (used by older frontend code)
app.get('/api/events', async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.internships}/internships`, { params: req.query });
        res.json(response.data);
    } catch (err) {
        forwardError(res, err, 'Internship Service Error');
    }
});

app.get('/api/events/:id', async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.internships}/internships/${req.params.id}`);
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Internship Service Error');
    }
});

// ─── Application Routes ──────────────────────────────────────────────────────

// Protected (student only): submit internship application
app.post('/api/bookings', authenticate, async (req, res) => {
    try {
        const response = await axios.post(`${SERVICES.applications}/bookings`, {
            ...req.body,
            userId: req.user.userId,
            userRole: req.user.role
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Application Service Error');
    }
});

// Protected: get user's applications
app.get('/api/bookings', authenticate, async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.applications}/bookings`, {
            params: { userId: req.user.userId }
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Application Service Error');
    }
});

// ─── Notification Routes ─────────────────────────────────────────────────────

app.get('/api/notifications', authenticate, async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.notifications}/notifications/user/${req.user.userId}`);
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Notification Service Error');
    }
});

// ─── Profile / CV Routes ─────────────────────────────────────────────────────

app.get('/api/profiles/me', authenticate, async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.cv}/profiles/me`, {
            params: { fallbackName: req.user.name },
            headers: { authorization: req.headers.authorization }
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Profile Service Error');
    }
});

app.get('/api/profiles/me/cv', authenticate, async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.cv}/profiles/me/cv`, {
            headers: { authorization: req.headers.authorization }
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Profile Service Error');
    }
});

app.post('/api/profiles/me/cv', authenticate, requireRole('candidate'), async (req, res) => {
    try {
        const response = await axios.post(`${SERVICES.cv}/profiles/me/cv`, req.body, {
            headers: { authorization: req.headers.authorization }
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Profile Service Error');
    }
});

app.patch('/api/profiles/me', authenticate, requireRole('candidate'), async (req, res) => {
    try {
        const response = await axios.patch(`${SERVICES.cv}/profiles/me`, req.body, {
            headers: { authorization: req.headers.authorization }
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Profile Service Error');
    }
});

app.get('/api/profiles/me/cv/:cvId/download', authenticate, async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.cv}/profiles/me/cv/${req.params.cvId}/download`, {
            headers: { authorization: req.headers.authorization },
            responseType: 'arraybuffer'
        });
        res.setHeader('Content-Type', response.headers['content-type'] || 'application/pdf');
        res.setHeader('Content-Disposition', response.headers['content-disposition'] || 'inline');
        res.send(response.data);
    } catch (err) {
        forwardError(res, err, 'Profile Service Error');
    }
});

app.get('/api/github/connect', authenticate, requireRole('candidate'), async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.cv}/github/connect`, {
            headers: { authorization: req.headers.authorization }
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'GitHub Portfolio Service Error');
    }
});

app.get('/api/github/status', authenticate, requireRole('candidate'), async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.cv}/github/status`, {
            headers: { authorization: req.headers.authorization }
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'GitHub Portfolio Service Error');
    }
});

app.get('/api/github/oauth/callback', async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.cv}/github/oauth/callback`, {
            params: req.query,
            maxRedirects: 0,
            validateStatus: (status) => status >= 200 && status < 400
        });
        if (response.status >= 300 && response.status < 400 && response.headers.location) {
            return res.redirect(response.status, response.headers.location);
        }
        res.status(response.status).send(response.data);
    } catch (err) {
        forwardError(res, err, 'GitHub Portfolio Service Error');
    }
});

app.get('/api/github/portfolio', authenticate, requireRole('candidate'), async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.cv}/github/portfolio`, {
            headers: { authorization: req.headers.authorization }
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'GitHub Portfolio Service Error');
    }
});

app.patch('/api/github/portfolio/repositories/:repositoryId', authenticate, requireRole('candidate'), async (req, res) => {
    try {
        const response = await axios.patch(
            `${SERVICES.cv}/github/portfolio/repositories/${req.params.repositoryId}`,
            req.body,
            { headers: { authorization: req.headers.authorization } }
        );
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'GitHub Portfolio Service Error');
    }
});

app.delete('/api/github/portfolio', authenticate, requireRole('candidate'), async (req, res) => {
    try {
        const response = await axios.delete(`${SERVICES.cv}/github/portfolio`, {
            headers: { authorization: req.headers.authorization }
        });
        res.status(response.status).end();
    } catch (err) {
        forwardError(res, err, 'GitHub Portfolio Service Error');
    }
});

// ─── Internship Matching Routes ──────────────────────────────────────────────
app.get('/api/matches/me', authenticate, requireRole('candidate'), async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.matching}/matches/me`, {
            headers: { authorization: req.headers.authorization }
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Matching Service Error');
    }
});

app.post('/api/matches', authenticate, requireRole('candidate'), async (req, res) => {
    const internshipId = Number(req.body.internshipId);
    if (!Number.isInteger(internshipId) || internshipId < 1) {
        return res.status(400).json({ error: 'A valid internshipId is required' });
    }

    try {
        const response = await axios.post(`${SERVICES.matching}/matches`, { internshipId }, {
            headers: { authorization: req.headers.authorization }
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Matching Service Error');
    }
});

// ─── Personalized Learning Roadmap Routes ────────────────────────────────────
app.get('/api/roadmaps/me', authenticate, requireRole('candidate'), async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.matching}/roadmaps/me`, {
            headers: { authorization: req.headers.authorization }
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Learning Roadmap Service Error');
    }
});

app.post('/api/roadmaps', authenticate, requireRole('candidate'), async (req, res) => {
    try {
        const response = await axios.post(`${SERVICES.matching}/roadmaps`, req.body, {
            headers: { authorization: req.headers.authorization }
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Learning Roadmap Service Error');
    }
});

app.patch('/api/roadmaps/:roadmapId/tasks/:taskId', authenticate, requireRole('candidate'), async (req, res) => {
    try {
        const response = await axios.patch(
            `${SERVICES.matching}/roadmaps/${req.params.roadmapId}/tasks/${req.params.taskId}`,
            { changes: req.body.changes },
            { headers: { authorization: req.headers.authorization } }
        );
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Learning Roadmap Service Error');
    }
});

// ─── Technical Assessment Routes ────────────────────────────────────────────
app.post('/api/assessments', authenticate, requireRole('company'), async (req, res) => {
    try {
        const response = await axios.post(`${SERVICES.assessments}/assessments`, req.body, {
            headers: { authorization: req.headers.authorization }
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Assessment Service Error');
    }
});

app.get('/api/assessments/company', authenticate, requireRole('company'), async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.assessments}/assessments/company`, {
            headers: { authorization: req.headers.authorization }
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Assessment Service Error');
    }
});

app.get('/api/assessments/me', authenticate, requireRole('candidate'), async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.assessments}/assessments/me`, {
            headers: { authorization: req.headers.authorization }
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Assessment Service Error');
    }
});

app.post('/api/assessments/:assessmentId/attempts', authenticate, requireRole('candidate'), async (req, res) => {
    try {
        const response = await axios.post(
            `${SERVICES.assessments}/assessments/${req.params.assessmentId}/attempts`,
            {},
            { headers: { authorization: req.headers.authorization } }
        );
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Assessment Service Error');
    }
});

app.get('/api/assessments/:assessmentId/attempt', authenticate, requireRole('candidate'), async (req, res) => {
    try {
        const response = await axios.get(
            `${SERVICES.assessments}/assessments/${req.params.assessmentId}/attempt`,
            { headers: { authorization: req.headers.authorization } }
        );
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Assessment Service Error');
    }
});

app.post('/api/assessments/:assessmentId/submit', authenticate, requireRole('candidate'), async (req, res) => {
    try {
        const response = await axios.post(
            `${SERVICES.assessments}/assessments/${req.params.assessmentId}/submit`,
            { answers: (req.body || {}).answers },
            { headers: { authorization: req.headers.authorization } }
        );
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Assessment Service Error');
    }
});

app.get('/api/mock-interviews', authenticate, requireRole('candidate'), async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.assessments}/mock-interviews`, {
            headers: { authorization: req.headers.authorization }
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Mock Interview Service Error');
    }
});

app.post('/api/mock-interviews', authenticate, requireRole('candidate'), async (req, res) => {
    try {
        const response = await axios.post(`${SERVICES.assessments}/mock-interviews`, req.body, {
            headers: { authorization: req.headers.authorization }
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Mock Interview Service Error');
    }
});

app.get('/api/mock-interviews/:interviewId', authenticate, requireRole('candidate'), async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.assessments}/mock-interviews/${req.params.interviewId}`, {
            headers: { authorization: req.headers.authorization }
        });
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Mock Interview Service Error');
    }
});

app.post('/api/mock-interviews/:interviewId/answers', authenticate, requireRole('candidate'), async (req, res) => {
    try {
        const response = await axios.post(
            `${SERVICES.assessments}/mock-interviews/${req.params.interviewId}/answers`,
            { answer: (req.body || {}).answer },
            { headers: { authorization: req.headers.authorization } }
        );
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Mock Interview Service Error');
    }
});

// ─── Analytics Routes ───────────────────────────────────────────────────────

app.get('/api/metrics', async (req, res) => {
    try {
        const response = await axios.get(`${SERVICES.analytics}/metrics`);
        res.status(response.status).json(response.data);
    } catch (err) {
        forwardError(res, err, 'Analytics Service Error');
    }
});

const PORT = process.env.PORT || 8000;
app.listen(PORT, () => console.log(`API Gateway running on port ${PORT}`));
