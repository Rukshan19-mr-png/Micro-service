const express = require('express');
const axios = require('axios');
const mongoose = require('mongoose');
const { calculateMatch } = require('./matching');

const app = express();
app.use(express.json({ limit: '1mb' }));

const PORT = process.env.PORT || 5007;
const MONGO_URI = process.env.MATCHING_MONGO_URI || process.env.MONGO_URI || 'mongodb://localhost:27017/matching_db';
const EVENT_SERVICE_URL = process.env.EVENT_SERVICE_URL || 'http://localhost:5002';

const matchSchema = new mongoose.Schema({
  candidateId: { type: String, required: true },
  internshipId: { type: Number, required: true },
  score: { type: Number, required: true },
  matchedRequired: [String],
  missingRequired: [String],
  preferredMatches: [String],
  confirmedSkills: [String],
  requiredSkills: [String],
  preferredSkills: [String],
  scoringExplanation: String,
  algorithmVersion: String,
  generatedAt: { type: Date, default: Date.now }
}, { timestamps: true });

const MatchResult = mongoose.models.MatchResult || mongoose.model('MatchResult', matchSchema);
let mongoReady = false;

app.get('/health', async (req, res) => {
  if (!mongoReady) return res.status(503).json({ service: 'matching-service', status: 'down' });
  res.json({ service: 'matching-service', status: 'ok', storage: 'mongodb' });
});

app.post('/matches', async (req, res) => {
  if (!mongoReady) return res.status(503).json({ error: 'Matching storage unavailable' });

  const candidateId = String(req.body.candidateId || '').trim();
  const internshipId = Number(req.body.internshipId);
  const confirmedSkills = Array.isArray(req.body.confirmedSkills) ? req.body.confirmedSkills : [];

  if (!candidateId) return res.status(400).json({ error: 'Authenticated candidate identity is required' });
  if (!Number.isInteger(internshipId) || internshipId < 1) {
    return res.status(400).json({ error: 'A valid internshipId is required' });
  }

  try {
    const response = await axios.get(`${EVENT_SERVICE_URL}/internships/${internshipId}`, { timeout: 5000 });
    const internship = response.data;
    const requiredSkills = Array.isArray(internship.requiredSkills)
      ? internship.requiredSkills
      : (Array.isArray(internship.skills) ? internship.skills : []);
    const preferredSkills = Array.isArray(internship.preferredSkills) ? internship.preferredSkills : [];

    const result = calculateMatch(confirmedSkills, requiredSkills, preferredSkills);
    const saved = await MatchResult.create({
      candidateId,
      internshipId,
      ...result,
      confirmedSkills,
      requiredSkills,
      preferredSkills
    });

    res.status(201).json({
      id: saved._id,
      candidateId,
      internshipId,
      score: result.score,
      matchedRequired: result.matchedRequired,
      missingRequired: result.missingRequired,
      preferredMatches: result.preferredMatches,
      scoringExplanation: result.scoringExplanation,
      algorithmVersion: result.algorithmVersion,
      generatedAt: saved.generatedAt
    });
  } catch (error) {
    const status = error.response?.status === 404 ? 404 : 502;
    res.status(status).json({
      error: status === 404 ? 'Internship not found' : 'Unable to calculate matching result'
    });
  }
});

app.get('/matches/me', async (req, res) => {
  if (!mongoReady) return res.status(503).json({ error: 'Matching storage unavailable' });
  const candidateId = String(req.query.candidateId || '').trim();
  if (!candidateId) return res.status(400).json({ error: 'Authenticated candidate identity is required' });
  const results = await MatchResult.find({ candidateId }).sort({ generatedAt: -1 }).lean();
  res.json(results);
});

mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 3000 })
  .then(() => {
    mongoReady = true;
    app.listen(PORT, () => console.log(`Matching Service running on port ${PORT}`));
  })
  .catch((error) => {
    console.error('MongoDB unavailable. Refusing to start matching service without persistent storage:', error.message);
    process.exit(1);
  });

module.exports = app;
