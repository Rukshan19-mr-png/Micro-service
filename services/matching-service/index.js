const express = require('express');
const axios = require('axios');
const mongoose = require('mongoose');
const { createJwtAuth } = require('../../shared/jwt-auth');
const { calculateMatch } = require('./matching');
const {
    buildLearningTasks,
    findMissingSkills,
    findOwnedRoadmap,
    serializeRoadmap,
    validateSkillRequirements,
    validateTargetRole,
    updateTask
} = require('./roadmap');

const app = express();
app.use(express.json({ limit: '1mb' }));

const PORT = process.env.PORT || 5008;
const MONGO_URI = process.env.MATCHING_MONGO_URI || process.env.MONGO_URI || 'mongodb://localhost:27017/matching_db';
const EVENT_SERVICE_URL = process.env.EVENT_SERVICE_URL || 'http://localhost:5002';
const CV_SERVICE_URL = process.env.CV_SERVICE_URL || 'http://localhost:5007';
const authenticateCandidate = createJwtAuth({ roles: ['candidate'] });
const configuredTimeout = Number(process.env.SERVICE_REQUEST_TIMEOUT_MS);
const SERVICE_REQUEST_TIMEOUT_MS = Number.isInteger(configuredTimeout) && configuredTimeout > 0
    ? configuredTimeout
    : 5000;

const matchSchema = new mongoose.Schema({
    candidateId: { type: Number, required: true, index: true },
    internshipId: { type: Number, required: true },
    internshipTitle: { type: String, default: '' },
    company: { type: String, default: '' },
    score: { type: Number, default: null },
    profileConfirmed: { type: Boolean, default: false },
    matchedRequiredSkills: [String],
    missingRequiredSkills: [String],
    matchedPreferredSkills: [String],
    scoringExplanation: { type: String, required: true },
    algorithmVersion: { type: String, required: true },
    generatedAt: { type: Date, default: Date.now }
}, { timestamps: true });

matchSchema.index({ candidateId: 1, generatedAt: -1 });
const MatchResult = mongoose.models.MatchResult || mongoose.model('MatchResult', matchSchema);

const roadmapTaskSchema = new mongoose.Schema({
    order: { type: Number, required: true },
    skill: { type: String, required: true },
    title: { type: String, required: true, maxlength: 160 },
    description: { type: String, required: true, maxlength: 2000 },
    projectSuggestion: { type: String, default: '', maxlength: 1000 },
    status: { type: String, enum: ['not_started', 'in_progress', 'completed'], default: 'not_started' },
    completedAt: { type: Date, default: null }
});

const roadmapSchema = new mongoose.Schema({
    candidateId: { type: Number, required: true, index: true },
    sourceType: { type: String, enum: ['internship', 'target_role'], required: true },
    internshipId: { type: Number, default: null },
    targetRole: { type: String, required: true, maxlength: 120 },
    requiredSkills: { type: [String], default: [] },
    missingSkills: { type: [String], default: [] },
    tasks: { type: [roadmapTaskSchema], default: [] }
}, { timestamps: true });

roadmapSchema.index({ candidateId: 1, createdAt: -1 });
const LearningRoadmap = mongoose.models.LearningRoadmap || mongoose.model('LearningRoadmap', roadmapSchema);

app.get('/health', (req, res) => {
    const ready = mongoose.connection.readyState === 1;
    res.status(ready ? 200 : 503).json({
        service: 'matching-service',
        status: ready ? 'ok' : 'down',
        storage: ready ? 'mongodb' : 'unavailable'
    });
});

app.post('/matches', authenticateCandidate, async (req, res) => {
    const candidateId = Number(req.user.userId);
    const internshipId = Number(req.body.internshipId);
    if (!Number.isInteger(candidateId) || candidateId < 1) {
        return res.status(400).json({ error: 'Authenticated candidate identity is required' });
    }
    if (!Number.isInteger(internshipId) || internshipId < 1) {
        return res.status(400).json({ error: 'A valid internshipId is required' });
    }

    try {
        const [profileResponse, internshipResponse] = await Promise.all([
            axios.get(`${CV_SERVICE_URL}/profiles/me`, {
                headers: { authorization: req.headers.authorization },
                timeout: SERVICE_REQUEST_TIMEOUT_MS
            }),
            axios.get(`${EVENT_SERVICE_URL}/internships/${internshipId}`, { timeout: SERVICE_REQUEST_TIMEOUT_MS })
        ]);
        const profile = profileResponse.data || {};
        const profileConfirmed = Boolean(profile.confirmedAt);
        const confirmedSkills = profileConfirmed && Array.isArray(profile.skills) ? profile.skills : [];
        const internship = internshipResponse.data;
        const requiredSkills = Array.isArray(internship.requiredSkills)
            ? internship.requiredSkills
            : (Array.isArray(internship.skills) ? internship.skills : []);
        const preferredSkills = Array.isArray(internship.preferredSkills) ? internship.preferredSkills : [];
        const result = calculateMatch(confirmedSkills, requiredSkills, preferredSkills, profileConfirmed);
        const saved = await MatchResult.create({
            candidateId,
            internshipId,
            internshipTitle: internship.title || '',
            company: internship.company || '',
            profileConfirmed,
            ...result
        });

        res.status(201).json({
            id: String(saved._id),
            candidateId,
            internshipId,
            internshipTitle: saved.internshipTitle,
            company: saved.company,
            score: saved.score,
            profileConfirmed: saved.profileConfirmed,
            matchedRequiredSkills: saved.matchedRequiredSkills,
            missingRequiredSkills: saved.missingRequiredSkills,
            matchedPreferredSkills: saved.matchedPreferredSkills,
            scoringExplanation: saved.scoringExplanation,
            algorithmVersion: saved.algorithmVersion,
            generatedAt: saved.generatedAt
        });
    } catch (error) {
        if (error.response?.status === 404) {
            return res.status(404).json({ error: 'Internship not found' });
        }
        console.error('Matching calculation failed:', error.message);
        res.status(502).json({ error: 'Unable to calculate matching result' });
    }
});

app.get('/matches/me', authenticateCandidate, async (req, res) => {
    const candidateId = Number(req.user.userId);
    if (!Number.isInteger(candidateId) || candidateId < 1) {
        return res.status(400).json({ error: 'Authenticated candidate identity is required' });
    }
    const matches = await MatchResult.find({ candidateId }).sort({ generatedAt: -1 }).lean();
    res.json(matches.map((match) => ({
        id: String(match._id),
        candidateId: match.candidateId,
        internshipId: match.internshipId,
        internshipTitle: match.internshipTitle,
        company: match.company,
        score: match.score,
        profileConfirmed: match.profileConfirmed,
        matchedRequiredSkills: match.matchedRequiredSkills,
        missingRequiredSkills: match.missingRequiredSkills,
        matchedPreferredSkills: match.matchedPreferredSkills,
        scoringExplanation: match.scoringExplanation,
        algorithmVersion: match.algorithmVersion,
        generatedAt: match.generatedAt
    })));
});

app.get('/roadmaps/me', authenticateCandidate, async (req, res) => {
    const candidateId = Number(req.user.userId);
    if (!Number.isInteger(candidateId) || candidateId < 1) {
        return res.status(400).json({ error: 'Authenticated candidate identity is required' });
    }

    try {
        const roadmaps = await LearningRoadmap.find({ candidateId }).sort({ createdAt: -1 }).lean();
        res.json(roadmaps.map(serializeRoadmap));
    } catch (error) {
        console.error('Loading learning roadmaps failed:', error.message);
        res.status(500).json({ error: 'Unable to load learning roadmaps' });
    }
});

app.post('/roadmaps', authenticateCandidate, async (req, res) => {
    const candidateId = Number(req.user.userId);
    const { internshipId, targetRole, requiredSkills } = req.body;
    if (!Number.isInteger(candidateId) || candidateId < 1) {
        return res.status(400).json({ error: 'Authenticated candidate identity is required' });
    }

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

    try {
        const profileResponse = await axios.get(`${CV_SERVICE_URL}/profiles/me`, {
            headers: { authorization: req.headers.authorization },
            timeout: SERVICE_REQUEST_TIMEOUT_MS
        });
        const profile = profileResponse.data || {};
        if (!profile.confirmedAt || !Array.isArray(profile.skills)) {
            return res.status(409).json({ error: 'Confirm your career profile skills before creating a personalized roadmap' });
        }

        let sourceRole = fromInternship ? '' : targetRole.trim();
        let sourceSkills = requiredSkills;
        const normalizedInternshipId = fromInternship ? Number(internshipId) : null;
        if (fromInternship) {
            const response = await axios.get(`${EVENT_SERVICE_URL}/internships/${normalizedInternshipId}`, { timeout: SERVICE_REQUEST_TIMEOUT_MS });
            const internship = response.data;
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

        const missingSkills = findMissingSkills(sourceSkills, profile.skills);
        const saved = await LearningRoadmap.create({
            candidateId,
            sourceType: fromInternship ? 'internship' : 'target_role',
            internshipId: normalizedInternshipId,
            targetRole: sourceRole,
            requiredSkills: sourceSkills,
            missingSkills,
            tasks: buildLearningTasks(missingSkills)
        });
        res.status(201).json(serializeRoadmap(saved));
    } catch (error) {
        if (error.response?.status === 404) {
            return res.status(404).json({ error: 'Internship not found' });
        }
        console.error('Creating learning roadmap failed:', error.message);
        res.status(502).json({ error: 'Unable to create learning roadmap' });
    }
});

app.patch('/roadmaps/:roadmapId/tasks/:taskId', authenticateCandidate, async (req, res) => {
    const candidateId = Number(req.user.userId);
    if (!Number.isInteger(candidateId) || candidateId < 1) {
        return res.status(400).json({ error: 'Authenticated candidate identity is required' });
    }
    if (!mongoose.Types.ObjectId.isValid(req.params.roadmapId) || !mongoose.Types.ObjectId.isValid(req.params.taskId)) {
        return res.status(404).json({ error: 'Roadmap task not found' });
    }

    try {
        const roadmap = await findOwnedRoadmap(LearningRoadmap, candidateId, req.params.roadmapId);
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
    } catch (error) {
        console.error('Updating learning roadmap task failed:', error.message);
        res.status(500).json({ error: 'Unable to update learning roadmap task' });
    }
});

mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 3000 })
    .then(() => app.listen(PORT, () => console.log(`Matching Service running on port ${PORT}`)))
    .catch((error) => {
        console.error('MongoDB unavailable. Refusing to start matching service without persistent storage:', error.message);
        process.exit(1);
    });

module.exports = app;
