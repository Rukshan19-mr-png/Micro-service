const QUESTION_TYPES = Object.freeze(['multiple_choice', 'output_prediction', 'structured_sql']);

class AssessmentError extends Error {
    constructor(message, status) {
        super(message);
        this.status = status;
    }
}

function normalizeOutputAnswer(value) {
    return String(value ?? '').replace(/\r\n/g, '\n').trim();
}

function normalizeSqlAnswer(value) {
    if (typeof value !== 'string' || value.length > 10000) {
        throw new Error('SQL answer must be a string no longer than 10000 characters');
    }
    const tokens = [];
    const tokenPattern = /'(?:''|[^'])*'|"(?:\"\"|[^"])*"|`(?:``|[^`])*`|[A-Za-z_][A-Za-z0-9_$]*|\d+(?:\.\d+)?|<=|>=|<>|!=|::|[(),.*=<>+\-/;%]/y;
    let position = 0;
    while (position < value.length) {
        if (/\s/.test(value[position])) {
            position += 1;
            continue;
        }
        tokenPattern.lastIndex = position;
        const match = tokenPattern.exec(value);
        if (!match) throw new Error('SQL answer contains unsupported syntax');
        const token = match[0];
        position = tokenPattern.lastIndex;
        if (token === ';') {
            if (value.slice(position).trim()) throw new Error('Only one SQL statement is allowed');
            continue;
        }
        const quoted = token.startsWith("'") || token.startsWith('"') || token.startsWith('`');
        tokens.push(quoted ? token : token.toLowerCase());
    }
    if (!tokens.length) throw new Error('SQL answer cannot be blank');
    return tokens.join('\u001f');
}

function validateAssessmentDraft(draft, now = new Date()) {
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) return 'Assessment details are required';
    if (typeof draft.title !== 'string' || !draft.title.trim() || draft.title.trim().length > 120) {
        return 'Title must be between 1 and 120 characters';
    }
    if (typeof draft.description !== 'string' || draft.description.trim().length > 2000) {
        return 'Description must be no longer than 2000 characters';
    }
    const deadline = new Date(draft.deadlineAt);
    if (!Number.isFinite(deadline.getTime()) || deadline <= now) return 'Deadline must be a valid future date';
    if (draft.durationMinutes !== undefined
        && (!Number.isInteger(draft.durationMinutes) || draft.durationMinutes < 5 || draft.durationMinutes > 240)) {
        return 'Assessment duration must be an integer between 5 and 240 minutes';
    }
    if (!Array.isArray(draft.questions) || draft.questions.length < 1 || draft.questions.length > 50) {
        return 'An assessment must contain between 1 and 50 questions';
    }

    let totalPoints = 0;
    for (const question of draft.questions) {
        if (!question || !QUESTION_TYPES.includes(question.type)) return 'Unsupported question type';
        if (typeof question.prompt !== 'string' || !question.prompt.trim() || question.prompt.trim().length > 2000) {
            return 'Each question needs a prompt between 1 and 2000 characters';
        }
        if (!Number.isInteger(question.points) || question.points < 1 || question.points > 100) {
            return 'Question points must be an integer between 1 and 100';
        }
        totalPoints += question.points;

        if (question.type === 'multiple_choice') {
            if (!Array.isArray(question.options) || question.options.length < 2 || question.options.length > 6
                || !question.options.every((option) => typeof option === 'string' && option.trim() && option.trim().length <= 500)) {
                return 'Multiple-choice questions need 2 to 6 options of at most 500 characters';
            }
            if (!Number.isInteger(question.correctOptionIndex)
                || question.correctOptionIndex < 0
                || question.correctOptionIndex >= question.options.length) {
                return 'Multiple-choice questions need a valid correct option';
            }
        } else {
            if (!Array.isArray(question.acceptedAnswers) || question.acceptedAnswers.length < 1 || question.acceptedAnswers.length > 10
                || !question.acceptedAnswers.every((answer) => typeof answer === 'string' && answer.trim() && answer.length <= 10000)) {
                return 'Objective answers must include 1 to 10 accepted answers';
            }
            if (question.type === 'structured_sql') {
                try {
                    question.acceptedAnswers.forEach(normalizeSqlAnswer);
                } catch (error) {
                    return `Invalid expected SQL answer: ${error.message}`;
                }
            }
        }
    }
    if (totalPoints > 1000) return 'Total assessment points cannot exceed 1000';
    return null;
}

function safeQuestions(questions) {
    return questions.map((question) => ({
        id: String(question._id || question.id),
        type: question.type,
        prompt: question.prompt,
        options: question.type === 'multiple_choice' ? question.options : undefined,
        points: question.points
    }));
}

function gradeAssessment(questions, submittedAnswers) {
    const answerById = new Map(submittedAnswers.map((item) => [String(item.questionId), item.answer]));
    let score = 0;
    let maxScore = 0;
    const questionResults = questions.map((question) => {
        const questionId = String(question._id || question.id);
        const answer = answerById.get(questionId) ?? '';
        const points = Number(question.points);
        const correct = question.type === 'multiple_choice'
            ? ((typeof answer === 'number' && Number.isInteger(answer))
                || (typeof answer === 'string' && /^\d+$/.test(answer)))
                && Number(answer) === Number(question.correctOptionIndex)
            : question.type === 'output_prediction'
                ? question.acceptedAnswers.some((expected) => normalizeOutputAnswer(expected) === normalizeOutputAnswer(answer))
                : question.type === 'structured_sql'
                    ? question.acceptedAnswers.some((expected) => {
                        try {
                            return normalizeSqlAnswer(expected) === normalizeSqlAnswer(answer);
                        } catch {
                            return false;
                        }
                    })
                    : false;
        maxScore += points;
        if (correct) score += points;
        return { questionId, correct, earnedPoints: correct ? points : 0, maxPoints: points };
    });
    return { score, maxScore, questionResults };
}

function assertCompanyOwner(assessment, companyId) {
    if (!assessment || Number(assessment.companyId) !== Number(companyId)) {
        throw new AssessmentError('Assessment not found', 404);
    }
}

function ownsInternship(internship, companyId) {
    return Boolean(internship)
        && Number.isInteger(Number(internship.postedBy))
        && Number(internship.postedBy) > 0
        && Number(internship.postedBy) === Number(companyId);
}

function assertCandidateInvited(assessment, candidateId) {
    if (!assessment || !assessment.candidateIds.some((id) => Number(id) === Number(candidateId))) {
        throw new AssessmentError('Assessment invitation not found', 404);
    }
}

function assertDeadlineOpen(deadlineAt, now = new Date()) {
    if (deadlineHasPassed(deadlineAt, now)) {
        throw new AssessmentError('Assessment deadline has passed', 410);
    }
}

function deadlineHasPassed(deadlineAt, now = new Date()) {
    if (!deadlineAt) return true;
    const deadline = new Date(deadlineAt);
    return !Number.isFinite(deadline.getTime()) || deadline <= now;
}

function calculateAttemptDeadline(assessment, startedAt = new Date()) {
    const durationMinutes = Number.isInteger(assessment.durationMinutes) ? assessment.durationMinutes : 60;
    const attemptDeadline = startedAt.getTime() + durationMinutes * 60 * 1000;
    return new Date(Math.min(attemptDeadline, new Date(assessment.deadlineAt).getTime()));
}

function assertAttemptInProgress(attempt) {
    if (!attempt) throw new AssessmentError('Assessment attempt not found', 404);
    if (attempt.status !== 'in_progress') {
        throw new AssessmentError('This attempt has already been submitted or expired', 409);
    }
}

function prepareSubmission(assessment, attempt, candidateId, answers, now = new Date()) {
    assertCandidateInvited(assessment, candidateId);
    assertAttemptInProgress(attempt);
    assertDeadlineOpen(assessment.deadlineAt, now);
    assertDeadlineOpen(attempt.deadlineAt, now);
    if (!Array.isArray(answers)) throw new AssessmentError('Answers must be an array', 400);

    const questionIds = new Set(assessment.questions.map((question) => String(question._id || question.id)));
    const seen = new Set();
    const normalizedAnswers = [];
    for (const item of answers) {
        if (!item || typeof item.questionId !== 'string' || !questionIds.has(item.questionId) || seen.has(item.questionId)) {
            throw new AssessmentError('Answers contain an unknown or duplicate question', 400);
        }
        seen.add(item.questionId);
        const question = assessment.questions.find((entry) => String(entry._id || entry.id) === item.questionId);
        if (question.type === 'multiple_choice') {
            const answer = typeof item.answer === 'number'
                ? item.answer
                : (typeof item.answer === 'string' && /^\d+$/.test(item.answer) ? Number(item.answer) : NaN);
            if (!Number.isInteger(answer) || answer < 0 || answer >= question.options.length) {
                throw new AssessmentError('Select a valid option for each multiple-choice answer', 400);
            }
            normalizedAnswers.push({ questionId: item.questionId, answer: String(answer) });
        } else {
            if (typeof item.answer !== 'string' || item.answer.length > 10000) {
                throw new AssessmentError('Text answers must be strings no longer than 10000 characters', 400);
            }
            normalizedAnswers.push({ questionId: item.questionId, answer: item.answer });
        }
    }
    for (const question of assessment.questions) {
        const questionId = String(question._id || question.id);
        if (!seen.has(questionId)) normalizedAnswers.push({ questionId, answer: '' });
    }
    return {
        ...gradeAssessment(assessment.questions, normalizedAnswers),
        answers: normalizedAnswers,
        submittedAt: now
    };
}

module.exports = {
    QUESTION_TYPES,
    AssessmentError,
    validateAssessmentDraft,
    normalizeOutputAnswer,
    normalizeSqlAnswer,
    safeQuestions,
    gradeAssessment,
    assertCompanyOwner,
    ownsInternship,
    assertCandidateInvited,
    assertDeadlineOpen,
    deadlineHasPassed,
    calculateAttemptDeadline,
    assertAttemptInProgress,
    prepareSubmission
};
