const express = require('express');
const axios = require('axios');
const mongoose = require('mongoose');
const { calculateMatch } = require('./matching');

const app = express();
app.use(express.json({ limit: '1mb' }));

const PORT = process.env.PORT || 5008;
const MONGO_URI = process.env.MATCHING_MONGO_URI || process.env.MONGO_URI || 'mongodb://localhost:27017/matching_db';
const EVENT_SERVICE_URL = process.env.EVENT_SERVICE_URL || 'http://localhost:5002';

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

app.get('/health', (req, res) => {
    const ready = mongoose.connection.readyState === 1;
    res.status(ready ? 200 : 503).json({
        service: 'matching-service',
        status: ready ? 'ok' : 'down',
        storage: ready ? 'mongodb' : 'unavailable'
    });
});

app.post('/matches', async (req, res) => {
    const candidateId = Number(req.body.candidateId);
    const internshipId = Number(req.body.internshipId);
    const confirmedSkills = Array.isArray(req.body.confirmedSkills) ? req.body.confirmedSkills : [];
    const profileConfirmed = req.body.profileConfirmed === true;

    if (!Number.isInteger(candidateId) || candidateId < 1) {
        return res.status(400).json({ error: 'Authenticated candidate identity is required' });
    }
    if (!Number.isInteger(internshipId) || internshipId < 1) {
        return res.status(400).json({ error: 'A valid internshipId is required' });
    }
    if (!confirmedSkills.every((skill) => typeof skill === 'string')) {
        return res.status(400).json({ error: 'Confirmed skills must be an array of strings' });
    }

    try {
        const response = await axios.get(`${EVENT_SERVICE_URL}/internships/${internshipId}`, { timeout: 5000 });
        const internship = response.data;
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

app.get('/matches/me', async (req, res) => {
    const candidateId = Number(req.query.candidateId);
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

mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 3000 })
    .then(() => app.listen(PORT, () => console.log(`Matching Service running on port ${PORT}`)))
    .catch((error) => {
        console.error('MongoDB unavailable. Refusing to start matching service without persistent storage:', error.message);
        process.exit(1);
    });

module.exports = app;
