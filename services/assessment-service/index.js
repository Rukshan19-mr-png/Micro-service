const express = require('express');
const axios = require('axios');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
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
} = require('./assessment');
const {
    MockInterviewError,
    answerCurrentQuestion,
    createMockInterview,
    generateInterviewCoaching,
    mockInterviewView,
    reserveInterviewAIQuota
} = require('./mock-interview');

const app = express();
app.use(express.json({ limit: '1mb' }));

const PORT = process.env.PORT || 5009;
const MONGO_URI = process.env.ASSESSMENT_MONGO_URI || process.env.MONGO_URI || 'mongodb://localhost:27017/assessment_db';
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) throw new Error('JWT_SECRET is required');
const EVENT_SERVICE_URL = process.env.EVENT_SERVICE_URL || 'http://localhost:5002';
const BOOKING_SERVICE_URL = process.env.BOOKING_SERVICE_URL || 'http://localhost:5003';
const configuredTimeout = Number(process.env.SERVICE_REQUEST_TIMEOUT_MS);
const SERVICE_REQUEST_TIMEOUT_MS = Number.isInteger(configuredTimeout) && configuredTimeout > 0
    ? configuredTimeout
    : 5000;

const questionSchema = new mongoose.Schema({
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
    questions: { type: [questionSchema], required: true }
}, { timestamps: true }));

const Attempt = mongoose.models.AssessmentAttempt || mongoose.model('AssessmentAttempt', new mongoose.Schema({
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

Attempt.schema.index({ assessmentId: 1, candidateId: 1 }, { unique: true });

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

const mockInterviewAIUsageSchema = new mongoose.Schema({
    candidateId: { type: Number, required: true },
    windowStart: { type: Date, required: true },
    requestCount: { type: Number, required: true, default: 0 }
});
mockInterviewAIUsageSchema.index({ candidateId: 1, windowStart: 1 }, { unique: true });
mockInterviewAIUsageSchema.index({ windowStart: 1 }, { expireAfterSeconds: 86400 });
const MockInterviewAIUsage = mongoose.models.MockInterviewAIUsage
    || mongoose.model('MockInterviewAIUsage', mockInterviewAIUsageSchema);

function validUserId(value) {
    const userId = Number(value);
    return Number.isInteger(userId) && userId > 0 ? userId : null;
}

const authenticate = (req, res, next) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : authHeader;
    if (!token) return res.status(401).json({ error: 'No token provided' });
    try {
        req.user = jwt.verify(token, JWT_SECRET);
        next();
    } catch {
        res.status(401).json({ error: 'Invalid or expired token' });
    }
};

const requireRole = (...roles) => (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
        return res.status(403).json({ error: `Access denied. Required role: ${roles.join(' or ')}` });
    }
    next();
};

function assessmentIdIsValid(id) {
    return mongoose.Types.ObjectId.isValid(id);
}

function candidateAssessmentView(assessment) {
    return {
        id: String(assessment._id),
        title: assessment.title,
        description: assessment.description,
        deadlineAt: assessment.deadlineAt,
        durationMinutes: assessment.durationMinutes || 60,
        questions: safeQuestions(assessment.questions)
    };
}

function attemptView(attempt, assessment) {
    return {
        id: String(attempt._id),
        status: attempt.status,
        startedAt: attempt.startedAt,
        deadlineAt: attempt.deadlineAt,
        submittedAt: attempt.submittedAt,
        score: attempt.score,
        maxScore: attempt.maxScore,
        questionResults: attempt.questionResults,
        assessment: candidateAssessmentView(assessment)
    };
}

function handleAssessmentError(res, error) {
    if (error instanceof AssessmentError) return res.status(error.status).json({ error: error.message });
    if (error instanceof MockInterviewError) return res.status(error.status).json({ error: error.message });
    if (error.response?.status === 404) return res.status(404).json({ error: 'Internship not found' });
    if (error.code === 'ECONNABORTED' || error.code === 'ECONNREFUSED') {
        return res.status(503).json({ error: 'Assessment dependencies are unavailable' });
    }
    if (error.response) return res.status(502).json({ error: 'Unable to load assessment dependencies' });
    console.error('Assessment request failed:', error.message);
    return res.status(500).json({ error: 'Unable to process assessment request' });
}

app.get('/health', (req, res) => {
    const ready = mongoose.connection.readyState === 1;
    res.status(ready ? 200 : 503).json({
        service: 'assessment-service',
        status: ready ? 'ok' : 'down',
        storage: ready ? 'mongodb' : 'unavailable'
    });
});

app.post('/assessments', authenticate, requireRole('company'), async (req, res) => {
    const body = req.body || {};
    const companyId = validUserId(req.user.userId);
    const internshipId = validUserId(body.internshipId);
    if (!companyId) return res.status(400).json({ error: 'Authenticated company identity is required' });
    if (!internshipId) return res.status(400).json({ error: 'A valid internshipId is required' });

    const validationError = validateAssessmentDraft(body);
    if (validationError) return res.status(400).json({ error: validationError });

    try {
        const internshipResponse = await axios.get(`${EVENT_SERVICE_URL}/internships/${internshipId}`, { timeout: SERVICE_REQUEST_TIMEOUT_MS });
        if (!ownsInternship(internshipResponse.data, companyId)) {
            return res.status(404).json({ error: 'Internship not found' });
        }
        const applicationsResponse = await axios.get(`${BOOKING_SERVICE_URL}/bookings`, {
            params: { eventId: internshipId },
            timeout: SERVICE_REQUEST_TIMEOUT_MS
        });
        const candidateIds = [...new Set(applicationsResponse.data
            .map((application) => Number(application.userId))
            .filter((userId) => Number.isInteger(userId) && userId > 0))];
        if (!candidateIds.length || candidateIds.length > 500) {
            return res.status(400).json({ error: 'An assessment can only be sent to 1 to 500 candidates who applied to this internship' });
        }
        const assessment = await Assessment.create({
            companyId,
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
    } catch (error) {
        handleAssessmentError(res, error);
    }
});

app.get('/assessments/company', authenticate, requireRole('company'), async (req, res) => {
    const companyId = validUserId(req.user.userId);
    if (!companyId) return res.status(400).json({ error: 'Authenticated company identity is required' });
    try {
        const assessments = await Assessment.find({ companyId }).sort({ createdAt: -1 }).lean();
        const attempts = assessments.length
            ? await Attempt.find({ assessmentId: { $in: assessments.map((assessment) => assessment._id) } }).lean()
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
    } catch (error) {
        handleAssessmentError(res, error);
    }
});

app.get('/assessments/me', authenticate, requireRole('candidate'), async (req, res) => {
    const candidateId = validUserId(req.user.userId);
    if (!candidateId) return res.status(400).json({ error: 'Authenticated candidate identity is required' });
    try {
        const assessments = await Assessment.find({ candidateIds: candidateId }).sort({ createdAt: -1 }).lean();
        const attempts = assessments.length
            ? await Attempt.find({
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
                await Attempt.updateOne({ _id: attempt._id, status: 'in_progress' }, { $set: { status: 'expired' } });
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
    } catch (error) {
        handleAssessmentError(res, error);
    }
});

app.post('/assessments/:assessmentId/attempts', authenticate, requireRole('candidate'), async (req, res) => {
    const candidateId = validUserId(req.user.userId);
    if (!candidateId) return res.status(400).json({ error: 'Authenticated candidate identity is required' });
    if (!assessmentIdIsValid(req.params.assessmentId)) return res.status(404).json({ error: 'Assessment invitation not found' });

    try {
        const assessment = await Assessment.findById(req.params.assessmentId);
        assertCandidateInvited(assessment, candidateId);
        let attempt = await Attempt.findOne({ assessmentId: assessment._id, candidateId });
        if (attempt?.status === 'in_progress'
            && (deadlineHasPassed(attempt.deadlineAt) || deadlineHasPassed(assessment.deadlineAt))) {
            await Attempt.updateOne({ _id: attempt._id, status: 'in_progress' }, { $set: { status: 'expired' } });
            throw new AssessmentError('Assessment deadline has passed', 410);
        }
        assertDeadlineOpen(assessment.deadlineAt);

        if (attempt) {
            assertAttemptInProgress(attempt);
            return res.json(attemptView(attempt, assessment));
        }

        const startedAt = new Date();
        try {
            attempt = await Attempt.create({
                assessmentId: assessment._id,
                candidateId,
                startedAt,
                deadlineAt: calculateAttemptDeadline(assessment, startedAt)
            });
        } catch (error) {
            if (error.code !== 11000) throw error;
            attempt = await Attempt.findOne({ assessmentId: assessment._id, candidateId });
            assertAttemptInProgress(attempt);
        }
        res.status(201).json(attemptView(attempt, assessment));
    } catch (error) {
        handleAssessmentError(res, error);
    }
});

app.get('/assessments/:assessmentId/attempt', authenticate, requireRole('candidate'), async (req, res) => {
    const candidateId = validUserId(req.user.userId);
    if (!candidateId) return res.status(400).json({ error: 'Authenticated candidate identity is required' });
    if (!assessmentIdIsValid(req.params.assessmentId)) return res.status(404).json({ error: 'Assessment invitation not found' });
    try {
        const assessment = await Assessment.findById(req.params.assessmentId);
        assertCandidateInvited(assessment, candidateId);
        const attempt = await Attempt.findOne({ assessmentId: assessment._id, candidateId });
        if (!attempt) return res.status(404).json({ error: 'Assessment attempt not found' });
        if (attempt.status === 'in_progress'
            && (deadlineHasPassed(attempt.deadlineAt) || deadlineHasPassed(assessment.deadlineAt))) {
            await Attempt.updateOne({ _id: attempt._id, status: 'in_progress' }, { $set: { status: 'expired' } });
            throw new AssessmentError('Assessment deadline has passed', 410);
        }
        res.json(attemptView(attempt, assessment));
    } catch (error) {
        handleAssessmentError(res, error);
    }
});

app.post('/assessments/:assessmentId/submit', authenticate, requireRole('candidate'), async (req, res) => {
    const candidateId = validUserId(req.user.userId);
    if (!candidateId) return res.status(400).json({ error: 'Authenticated candidate identity is required' });
    if (!assessmentIdIsValid(req.params.assessmentId)) return res.status(404).json({ error: 'Assessment invitation not found' });
    const now = new Date();

    let attempt;
    try {
        const assessment = await Assessment.findById(req.params.assessmentId);
        assertCandidateInvited(assessment, candidateId);
        attempt = await Attempt.findOne({ assessmentId: assessment._id, candidateId });
        const result = prepareSubmission(assessment, attempt, candidateId, (req.body || {}).answers, now);
        const submitted = await Attempt.findOneAndUpdate(
            {
                _id: attempt._id,
                assessmentId: assessment._id,
                candidateId,
                status: 'in_progress',
                deadlineAt: { $gte: now }
            },
            {
                $set: {
                    status: 'submitted',
                    submittedAt: now,
                    answers: result.answers,
                    score: result.score,
                    maxScore: result.maxScore,
                    questionResults: result.questionResults
                }
            },
            { new: true }
        );
        if (!submitted) {
            const latestAttempt = await Attempt.findOne({ assessmentId: assessment._id, candidateId });
            if (latestAttempt?.status === 'in_progress' && deadlineHasPassed(latestAttempt.deadlineAt, now)) {
                await Attempt.updateOne(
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
        if (error instanceof AssessmentError && error.status === 410 && attempt?.status === 'in_progress') {
            await Attempt.updateOne({ _id: attempt._id, status: 'in_progress' }, { $set: { status: 'expired' } });
        }
        handleAssessmentError(res, error);
    }
});

app.get('/mock-interviews', authenticate, requireRole('candidate'), async (req, res) => {
    const candidateId = validUserId(req.user.userId);
    if (!candidateId) return res.status(400).json({ error: 'Authenticated candidate identity is required' });
    try {
        const interviews = await MockInterview.find({ candidateId }).sort({ createdAt: -1 }).lean();
        res.json(interviews.map(mockInterviewView));
    } catch (error) {
        handleAssessmentError(res, error);
    }
});

app.post('/mock-interviews', authenticate, requireRole('candidate'), async (req, res) => {
    const candidateId = validUserId(req.user.userId);
    if (!candidateId) return res.status(400).json({ error: 'Authenticated candidate identity is required' });
    try {
        const interview = await MockInterview.create({
            candidateId,
            ...createMockInterview((req.body || {}).targetRole, (req.body || {}).technologyArea)
        });
        res.status(201).json(mockInterviewView(interview));
    } catch (error) {
        handleAssessmentError(res, error);
    }
});

app.get('/mock-interviews/:interviewId', authenticate, requireRole('candidate'), async (req, res) => {
    const candidateId = validUserId(req.user.userId);
    if (!candidateId) return res.status(400).json({ error: 'Authenticated candidate identity is required' });
    if (!mongoose.Types.ObjectId.isValid(req.params.interviewId)) {
        return res.status(404).json({ error: 'Practice interview not found' });
    }
    try {
        const interview = await MockInterview.findOne({
            _id: req.params.interviewId,
            candidateId
        }).lean();
        if (!interview) return res.status(404).json({ error: 'Practice interview not found' });
        res.json(mockInterviewView(interview));
    } catch (error) {
        handleAssessmentError(res, error);
    }
});

app.post('/mock-interviews/:interviewId/answers', authenticate, requireRole('candidate'), async (req, res) => {
    const candidateId = validUserId(req.user.userId);
    if (!candidateId) return res.status(400).json({ error: 'Authenticated candidate identity is required' });
    if (!mongoose.Types.ObjectId.isValid(req.params.interviewId)) {
        return res.status(404).json({ error: 'Practice interview not found' });
    }
    try {
        const interview = await MockInterview.findOne({
            _id: req.params.interviewId,
            candidateId
        }).lean();
        if (!interview) return res.status(404).json({ error: 'Practice interview not found' });
        const questionIndex = interview.currentQuestionIndex;
        const body = req.body || {};
        const coaching = await generateInterviewCoaching(
            interview,
            body.answer,
            body.allowAI === true,
            undefined,
            () => reserveInterviewAIQuota(MockInterviewAIUsage, candidateId)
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
            { _id: interview._id, candidateId, status: 'in_progress', currentQuestionIndex: questionIndex },
            { $set: changes },
            { new: true, runValidators: true }
        ).lean();
        if (!updated) return res.status(409).json({ error: 'This question was already answered. Reload the interview.' });
        res.json(mockInterviewView(updated));
    } catch (error) {
        handleAssessmentError(res, error);
    }
});

mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 3000 })
    .then(async () => {
        await Promise.all([Assessment.init(), Attempt.init(), MockInterview.init(), MockInterviewAIUsage.init()]);
        app.listen(PORT, () => console.log(`Assessment Service running on port ${PORT}`));
    })
    .catch((error) => {
        console.error('MongoDB unavailable. Refusing to start assessment service without persistent storage:', error.message);
        process.exit(1);
    });

module.exports = app;
