const express = require('express');
const mongoose = require('mongoose');
const crypto = require('crypto');
const pdfParse = require('pdf-parse');
const { validatePdfPayload, extractSuggestedData } = require('./helpers');
const { createJwtAuth } = require('../../shared/jwt-auth');
const {
    buildGitHubAuthorizationUrl,
    inspectGitHubOAuthConfiguration,
    importGitHubPublicPortfolio
} = require('../../shared/github-oauth');

const app = express();
app.use(express.json({ limit: '7mb' }));

const PORT = process.env.PORT || 5007;
const MONGO_URI = process.env.CV_MONGO_URI || process.env.MONGO_URI || 'mongodb://localhost:27017/cv_db';
const authenticate = createJwtAuth({ roles: ['candidate'] });
const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID || '';
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET || '';
const GITHUB_OAUTH_CALLBACK_URL = process.env.GITHUB_OAUTH_CALLBACK_URL || '';
const FRONTEND_URL = process.env.FRONTEND_URL
    || (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:5173');

const CVMetadata = mongoose.models.CVMetadata || mongoose.model('CVMetadata', new mongoose.Schema({
    candidateId: { type: Number, required: true, index: true },
    originalName: { type: String, required: true },
    mimeType: { type: String, default: 'application/pdf' },
    fileSize: { type: Number, required: true },
    gridFsId: { type: mongoose.Schema.Types.ObjectId, required: true },
    processingStatus: {
        type: String,
        enum: ['processing', 'ready', 'failed'],
        default: 'processing'
    },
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

const GitHubOAuthState = mongoose.models.GitHubOAuthState || mongoose.model('GitHubOAuthState', new mongoose.Schema({
    stateHash: { type: String, required: true, unique: true },
    candidateId: { type: Number, required: true },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date, default: null }
}, { timestamps: true }));
GitHubOAuthState.schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

function requireCandidateId(req, res) {
    const userId = Number(req.user?.userId);
    if (!Number.isInteger(userId) || userId < 1) {
        res.status(401).json({ error: 'A valid authenticated candidate is required' });
        return null;
    }
    return userId;
}

function githubReturnUrl(result) {
    const url = new URL('/career-profile', FRONTEND_URL);
    url.searchParams.set('github', result);
    return url.toString();
}

function githubConfiguration() {
    return inspectGitHubOAuthConfiguration({
        clientId: GITHUB_CLIENT_ID,
        clientSecret: GITHUB_CLIENT_SECRET,
        callbackUrl: GITHUB_OAUTH_CALLBACK_URL,
        frontendUrl: FRONTEND_URL,
        production: process.env.NODE_ENV === 'production'
    });
}

app.get('/health', (req, res) => {
    const ready = mongoose.connection.readyState === 1;
    res.status(ready ? 200 : 503).json({
        service: 'cv-service',
        status: ready ? 'ok' : 'down',
        storage: ready ? 'mongodb-gridfs' : 'unavailable'
    });
});

app.get('/github/status', authenticate, (req, res) => {
    res.json({
        ...githubConfiguration(),
        callbackPath: '/api/github/oauth/callback',
        callbackUrl: GITHUB_OAUTH_CALLBACK_URL.trim() || null
    });
});

app.post('/profiles/me/cv', authenticate, async (req, res) => {
    const candidateId = requireCandidateId(req, res);
    if (!candidateId) return;

    const validation = validatePdfPayload(req.body);
    if (!validation.valid) {
        return res.status(validation.status).json({ error: validation.error });
    }

    let bucket;
    try {
        bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'candidate-cvs' });
        const upload = bucket.openUploadStream(String(req.body.fileName).trim(), {
            metadata: { candidateId, mimeType: 'application/pdf' },
            contentType: 'application/pdf'
        });
        upload.end(validation.bytes);

        const gridFsId = await new Promise((resolve, reject) => {
            upload.once('finish', () => resolve(upload.id));
            upload.once('error', reject);
        });

        const metadata = await CVMetadata.create({
            candidateId,
            originalName: String(req.body.fileName).trim(),
            mimeType: 'application/pdf',
            fileSize: validation.bytes.length,
            gridFsId,
            processingStatus: 'processing'
        });

        try {
            const parsed = await pdfParse(validation.bytes);
            const suggestedData = extractSuggestedData(parsed.text);
            metadata.processingStatus = 'ready';
            metadata.suggestedData = suggestedData;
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
            suggestedData: metadata.suggestedData,
            message: metadata.processingStatus === 'ready'
                ? 'CV uploaded and suggested data extracted. Review and confirm before saving.'
                : 'CV uploaded, but text extraction failed. Candidate review is still available.'
        });
    } catch (error) {
        console.error('CV upload failed:', error.message);
        res.status(500).json({ error: 'CV upload failed' });
    }
});

app.get('/profiles/me/cv', authenticate, async (req, res) => {
    const candidateId = requireCandidateId(req, res);
    if (!candidateId) return;

    const cv = await CVMetadata.find({ candidateId }).sort({ createdAt: -1 }).lean();
    res.json(cv.map((item) => ({
        cvId: String(item._id),
        originalName: item.originalName,
        fileSize: item.fileSize,
        mimeType: item.mimeType,
        processingStatus: item.processingStatus,
        suggestedData: item.suggestedData,
        createdAt: item.createdAt
    })));
});

app.get('/profiles/me/cv/:cvId', authenticate, async (req, res) => {
    const candidateId = requireCandidateId(req, res);
    if (!candidateId) return;
    if (!mongoose.Types.ObjectId.isValid(req.params.cvId)) {
        return res.status(404).json({ error: 'CV not found' });
    }
    const metadata = await CVMetadata.findOne({ _id: req.params.cvId, candidateId }).lean();
    if (!metadata) return res.status(404).json({ error: 'CV not found or not owned by this candidate' });
    res.json({
        cvId: String(metadata._id),
        originalName: metadata.originalName,
        fileSize: metadata.fileSize,
        processingStatus: metadata.processingStatus
    });
});

app.get('/profiles/me/cv/:cvId/download', authenticate, async (req, res) => {
    const candidateId = requireCandidateId(req, res);
    if (!candidateId) return;

    if (!mongoose.Types.ObjectId.isValid(req.params.cvId)) {
        return res.status(404).json({ error: 'CV not found' });
    }
    const metadata = await CVMetadata.findOne({ _id: req.params.cvId, candidateId }).lean();
    if (!metadata) return res.status(404).json({ error: 'CV not found or not owned by this candidate' });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${metadata.originalName.replace(/[^A-Za-z0-9_.-]/g, '_')}"`);
    const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'candidate-cvs' });
    bucket.openDownloadStream(metadata.gridFsId).on('error', () => {
        res.status(404).json({ error: 'CV file not found' });
    }).pipe(res);
});

app.get('/profiles/me', authenticate, async (req, res) => {
    const candidateId = requireCandidateId(req, res);
    if (!candidateId) return;

    const profile = await CandidateProfile.findOne({ candidateId }).lean();
    res.json(profile ? {
        candidateId: profile.candidateId,
        fullName: profile.fullName || String(req.query.fallbackName || '').trim().slice(0, 200),
        education: profile.education,
        skills: profile.skills,
        projects: profile.projects,
        experience: profile.experience,
        confirmedAt: profile.confirmedAt
    } : {
        candidateId,
        fullName: String(req.query.fallbackName || '').trim().slice(0, 200),
        education: [],
        skills: [],
        projects: [],
        experience: [],
        confirmedAt: null
    });
});

app.patch('/profiles/me', authenticate, async (req, res) => {
    const candidateId = requireCandidateId(req, res);
    if (!candidateId) return;

    const toStringList = (value) => Array.isArray(value)
        ? [...new Set(value.map((item) => String(item).trim()).filter(Boolean))]
        : [];

    const update = {
        candidateId,
        fullName: typeof req.body.fullName === 'string' ? req.body.fullName.trim().slice(0, 200) : '',
        education: toStringList(req.body.education).slice(0, 50),
        skills: toStringList(req.body.skills).slice(0, 100),
        projects: toStringList(req.body.projects).slice(0, 50),
        experience: toStringList(req.body.experience).slice(0, 50),
        confirmedAt: new Date(),
        updatedAt: new Date()
    };

    const profile = await CandidateProfile.findOneAndUpdate(
        { candidateId },
        { $set: update },
        { upsert: true, new: true }
    ).lean();

    res.json({
        candidateId: profile.candidateId,
        fullName: profile.fullName,
        education: profile.education,
        skills: profile.skills,
        projects: profile.projects,
        experience: profile.experience,
        confirmedAt: profile.confirmedAt
    });
});

app.get('/github/connect', authenticate, async (req, res) => {
    const candidateId = requireCandidateId(req, res);
    if (!candidateId) return;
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
            candidateId,
            expiresAt: new Date(Date.now() + 5 * 60 * 1000)
        });
        res.json({ authorizationUrl: buildGitHubAuthorizationUrl(GITHUB_CLIENT_ID, GITHUB_OAUTH_CALLBACK_URL, state) });
    } catch (error) {
        console.error('Unable to create GitHub authorization state:', error.message);
        res.status(503).json({ error: 'Unable to start GitHub authorization' });
    }
});

app.get('/github/oauth/callback', async (req, res) => {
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
            clientId: GITHUB_CLIENT_ID,
            clientSecret: GITHUB_CLIENT_SECRET,
            callbackUrl: GITHUB_OAUTH_CALLBACK_URL
        });
        const existing = await GitHubPortfolio.findOne({ candidateId: authorization.candidateId }).lean();
        const existingByRepositoryId = new Map((existing?.repositories || [])
            .map((repository) => [repository.githubRepositoryId, repository]));
        const repositories = imported.repositories.map((repository) => {
            const previous = existingByRepositoryId.get(repository.githubRepositoryId);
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

app.get('/github/portfolio', authenticate, async (req, res) => {
    const candidateId = requireCandidateId(req, res);
    if (!candidateId) return;
    const portfolio = await GitHubPortfolio.findOne({ candidateId }).lean();
    res.json(portfolio ? {
        githubLogin: portfolio.githubLogin,
        repositories: portfolio.repositories,
        updatedAt: portfolio.updatedAt
    } : null);
});

app.patch('/github/portfolio/repositories/:repositoryId', authenticate, async (req, res) => {
    const candidateId = requireCandidateId(req, res);
    if (!candidateId) return;
    const repositoryId = Number(req.params.repositoryId);
    const { selected, contributionDetails } = req.body || {};
    if (!Number.isSafeInteger(repositoryId) || repositoryId < 1
        || typeof selected !== 'boolean'
        || typeof contributionDetails !== 'string'
        || contributionDetails.length > 2000) {
        return res.status(400).json({ error: 'Repository selection or contribution details are invalid' });
    }

    const portfolio = await GitHubPortfolio.findOne({ candidateId });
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

app.delete('/github/portfolio', authenticate, async (req, res) => {
    const candidateId = requireCandidateId(req, res);
    if (!candidateId) return;
    await GitHubPortfolio.deleteOne({ candidateId });
    res.status(204).end();
});

mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 3000 })
    .then(async () => {
        await Promise.all([GitHubPortfolio.init(), GitHubOAuthState.init()]);
        app.listen(PORT, () => console.log(`CV Service running on port ${PORT}`));
    })
    .catch((error) => {
        console.error('MongoDB unavailable. Refusing to start CV service:', error.message);
        process.exit(1);
    });
