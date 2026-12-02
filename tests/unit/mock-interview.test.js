const {
    MockInterviewError,
    answerCurrentQuestion,
    buildAnswerFeedback,
    createMockInterview,
    mockInterviewView
} = require('../../services/assessment-service/mock-interview');

describe('mock interview practice flow', () => {
    test('creates a bounded, ordered set of questions for a target role', () => {
        const interview = createMockInterview('  Software Engineer  ');
        expect(interview.targetRole).toBe('Software Engineer');
        expect(interview.currentQuestionIndex).toBe(0);
        expect(interview.questions).toHaveLength(5);
        expect(mockInterviewView(interview).currentQuestion.prompt).toBe(interview.questions[0].prompt);
        expect(mockInterviewView(interview).answers).toEqual([]);
    });

    test('rejects invalid roles and empty or oversized answers', () => {
        expect(() => createMockInterview(' ')).toThrow(MockInterviewError);
        expect(() => createMockInterview('x'.repeat(121))).toThrow('between 1 and 120');
        const interview = createMockInterview('Developer');
        expect(() => answerCurrentQuestion(interview, '  ')).toThrow('between 1 and 4000');
        expect(() => answerCurrentQuestion(interview, 'x'.repeat(4001))).toThrow('between 1 and 4000');
    });

    test('advances one question at a time and completes after the final response', () => {
        const interview = createMockInterview('Developer');
        const firstPrompt = interview.questions[0].prompt;
        answerCurrentQuestion(interview, 'The goal was to build a project. I worked on the API and learned from the result.');
        expect(interview.currentQuestionIndex).toBe(1);
        expect(mockInterviewView(interview).currentQuestion.prompt).toBe(interview.questions[1].prompt);
        expect(mockInterviewView(interview).answers[0]).toMatchObject({
            prompt: firstPrompt,
            answer: 'The goal was to build a project. I worked on the API and learned from the result.'
        });

        for (let index = 1; index < interview.questions.length; index += 1) {
            answerCurrentQuestion(interview, 'I described the task, my contribution, and what I learned.');
        }
        expect(interview.status).toBe('completed');
        expect(mockInterviewView(interview).currentQuestion).toBeNull();
        expect(mockInterviewView(interview).answers).toHaveLength(5);
        expect(() => answerCurrentQuestion(interview, 'another answer')).toThrow('already complete');
    });

    test('gives deterministic coaching prompts without assigning scores or validating claims', () => {
        const answer = 'I fixed it.';
        expect(buildAnswerFeedback(answer)).toEqual(buildAnswerFeedback(answer));
        expect(buildAnswerFeedback(answer).join(' ')).toContain('context or goal');
        expect(buildAnswerFeedback(answer).join(' ')).toContain('Do not claim results that did not happen');
        expect(mockInterviewView(createMockInterview('Developer')).feedbackProvenance)
            .toBe('deterministic_coaching_guidance');
    });
});
