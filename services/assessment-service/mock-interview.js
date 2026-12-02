const QUESTION_TEMPLATES = [
    {
        competency: 'Communication',
        prompt: 'Tell me about a project or task you worked on. What was the goal, and what was your contribution?'
    },
    {
        competency: 'Problem solving',
        prompt: 'Describe a challenge you faced while learning or building something. How did you approach it?'
    },
    {
        competency: 'Collaboration',
        prompt: 'How do you handle a disagreement or a difference in approach when working with others?'
    },
    {
        competency: 'Learning',
        prompt: 'What is a skill relevant to this role that you are currently developing, and how are you practising it?'
    },
    {
        competency: 'Reflection',
        prompt: 'What would you improve if you had another opportunity to work on a recent project or task?'
    }
];

class MockInterviewError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.name = 'MockInterviewError';
        this.status = status;
    }
}

function createMockInterview(targetRole) {
    if (typeof targetRole !== 'string' || !targetRole.trim() || targetRole.trim().length > 120) {
        throw new MockInterviewError('Target role must be between 1 and 120 characters');
    }

    return {
        targetRole: targetRole.trim(),
        status: 'in_progress',
        currentQuestionIndex: 0,
        questions: QUESTION_TEMPLATES.map((question, index) => ({
            questionId: `question-${index + 1}`,
            competency: question.competency,
            prompt: question.prompt,
            answer: '',
            feedback: ''
        }))
    };
}

function buildAnswerFeedback(answer) {
    const feedback = [];
    if (answer.trim().length < 120) {
        feedback.push('Consider adding more detail so the listener can understand your reasoning.');
    }
    if (!/\b(context|goal|challenge|task)\b/i.test(answer)) {
        feedback.push('Consider setting the context or goal before describing what you did.');
    }
    if (!/\b(i|we)\b/i.test(answer)) {
        feedback.push('Make your personal contribution clear, even when describing a team effort.');
    }
    if (!/\b(result|learn|outcome|improv)\w*\b/i.test(answer)) {
        feedback.push('Consider ending with an outcome or what you learned. Do not claim results that did not happen.');
    }
    if (!feedback.length) {
        feedback.push('Your response includes useful context and reflection. Practise delivering it clearly and concisely.');
    }
    return feedback;
}

function answerCurrentQuestion(interview, answer) {
    if (!interview || interview.status !== 'in_progress') {
        throw new MockInterviewError('This practice interview is already complete', 409);
    }
    if (typeof answer !== 'string' || !answer.trim() || answer.length > 4000) {
        throw new MockInterviewError('Answer must be between 1 and 4000 characters');
    }
    const question = interview.questions[interview.currentQuestionIndex];
    if (!question) {
        throw new MockInterviewError('There is no unanswered question', 409);
    }

    question.answer = answer.trim();
    question.feedback = buildAnswerFeedback(question.answer).join(' ');
    interview.currentQuestionIndex += 1;
    if (interview.currentQuestionIndex >= interview.questions.length) {
        interview.status = 'completed';
        interview.completedAt = new Date();
    }
    return interview;
}

function mockInterviewView(interview) {
    const questions = interview.questions || [];
    const currentQuestion = interview.status === 'in_progress'
        ? questions[interview.currentQuestionIndex]
        : null;
    return {
        id: String(interview._id || interview.id),
        targetRole: interview.targetRole,
        status: interview.status,
        currentQuestionIndex: interview.currentQuestionIndex,
        totalQuestions: questions.length,
        currentQuestion: currentQuestion ? {
            questionId: currentQuestion.questionId,
            competency: currentQuestion.competency,
            prompt: currentQuestion.prompt
        } : null,
        answers: questions.slice(0, interview.currentQuestionIndex).map((question) => ({
            questionId: question.questionId,
            competency: question.competency,
            prompt: question.prompt,
            answer: question.answer,
            feedback: question.feedback
        })),
        createdAt: interview.createdAt,
        completedAt: interview.completedAt || null,
        feedbackProvenance: 'deterministic_coaching_guidance'
    };
}

module.exports = {
    MockInterviewError,
    answerCurrentQuestion,
    buildAnswerFeedback,
    createMockInterview,
    mockInterviewView
};
