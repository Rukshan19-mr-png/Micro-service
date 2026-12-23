const {
    MockInterviewError,
    TECHNOLOGY_AREAS,
    answerCurrentQuestion,
    buildAnswerFeedback,
    createMockInterview,
    generateInterviewCoaching,
    mockInterviewView,
    reserveInterviewAIQuota
} = require('../../services/assessment-service/mock-interview');

describe('mock interview practice flow', () => {
    test('creates a bounded, ordered set of questions for a target role', () => {
        const interview = createMockInterview('  Software Engineer  ');
        expect(interview.targetRole).toBe('Software Engineer');
        expect(interview.technologyArea).toBe('General Software Engineering');
        expect(interview.currentQuestionIndex).toBe(0);
        expect(interview.questions).toHaveLength(5);
        expect(mockInterviewView(interview).currentQuestion.prompt).toBe(interview.questions[0].prompt);
        expect(mockInterviewView(interview).answers).toEqual([]);
    });

    test('selects technology-specific questions and rejects unsupported areas', () => {
        const interview = createMockInterview('Backend Developer', 'Node.js');
        expect(interview.technologyArea).toBe('Node.js');
        expect(interview.questions[0].prompt).toContain('Node.js');
        expect(TECHNOLOGY_AREAS).toContain('React');
        expect(() => createMockInterview('Developer', 'Unknown')).toThrow('supported technology area');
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

    test('provides concept coverage, practice topics, and a follow-up when AI is not enabled', async () => {
        const interview = createMockInterview('Backend Developer', 'Node.js');
        const coaching = await generateInterviewCoaching(interview, 'I would validate the request and return a clear error status.');

        expect(coaching.feedback).toContain('Concept coverage:');
        expect(coaching.feedback).toContain('checklist, not a correctness verdict');
        expect(coaching.topicsToPractice).toContain('REST contracts');
        expect(coaching.followUpQuestion).toContain('validation failure');
        expect(coaching.feedbackSource).toBe('deterministic_fallback');
    });

    test('does not contact the configured AI provider without candidate consent', async () => {
        const originalConfig = {
            url: process.env.INTERVIEW_AI_API_URL,
            key: process.env.INTERVIEW_AI_API_KEY,
            model: process.env.INTERVIEW_AI_MODEL
        };
        process.env.INTERVIEW_AI_API_URL = 'https://ai.example.test/v1/chat/completions';
        process.env.INTERVIEW_AI_API_KEY = 'test-key';
        process.env.INTERVIEW_AI_MODEL = 'test-model';
        const httpClient = { post: jest.fn() };

        try {
            const interview = createMockInterview('Backend Developer', 'Node.js');
            const coaching = await generateInterviewCoaching(interview, 'I validate inputs and return errors.', false, httpClient);
            expect(coaching.feedbackSource).toBe('deterministic_fallback');
            expect(httpClient.post).not.toHaveBeenCalled();
        } finally {
            if (originalConfig.url === undefined) delete process.env.INTERVIEW_AI_API_URL;
            else process.env.INTERVIEW_AI_API_URL = originalConfig.url;
            if (originalConfig.key === undefined) delete process.env.INTERVIEW_AI_API_KEY;
            else process.env.INTERVIEW_AI_API_KEY = originalConfig.key;
            if (originalConfig.model === undefined) delete process.env.INTERVIEW_AI_MODEL;
            else process.env.INTERVIEW_AI_MODEL = originalConfig.model;
        }
    });

    test('uses the configured AI provider only after opt-in and returns its structured coaching', async () => {
        const originalConfig = {
            url: process.env.INTERVIEW_AI_API_URL,
            key: process.env.INTERVIEW_AI_API_KEY,
            model: process.env.INTERVIEW_AI_MODEL
        };
        process.env.INTERVIEW_AI_API_URL = 'https://ai.example.test/v1/chat/completions';
        process.env.INTERVIEW_AI_API_KEY = 'test-key';
        process.env.INTERVIEW_AI_MODEL = 'test-model';
        const httpClient = { post: jest.fn().mockResolvedValue({
            data: {
                choices: [{
                    message: {
                        content: JSON.stringify({
                            correctness: 'Explains validation but misses authorization.',
                            clarity: 'Clear and concise.',
                            structure: 'State the check, action, and outcome.',
                            missingConcepts: ['authorization'],
                            topicsToPractice: ['Role-based access'],
                            followUpQuestion: 'How would you test ownership enforcement?'
                        })
                    }
                }]
            }
        }) };

        try {
            const interview = createMockInterview('Backend Developer', 'Node.js');
            const coaching = await generateInterviewCoaching(interview, 'I validate requests and return an error status.', true, httpClient);
            expect(coaching.feedbackSource).toBe('ai_model');
            expect(coaching.feedback).toContain('misses authorization');
            expect(coaching.topicsToPractice).toEqual(['Role-based access']);
            expect(coaching.followUpQuestion).toContain('ownership enforcement');
            expect(httpClient.post).toHaveBeenCalledWith(
                process.env.INTERVIEW_AI_API_URL,
                expect.objectContaining({ model: 'test-model' }),
                expect.objectContaining({ timeout: 8000 })
            );
        } finally {
            if (originalConfig.url === undefined) delete process.env.INTERVIEW_AI_API_URL;
            else process.env.INTERVIEW_AI_API_URL = originalConfig.url;
            if (originalConfig.key === undefined) delete process.env.INTERVIEW_AI_API_KEY;
            else process.env.INTERVIEW_AI_API_KEY = originalConfig.key;
            if (originalConfig.model === undefined) delete process.env.INTERVIEW_AI_MODEL;
            else process.env.INTERVIEW_AI_MODEL = originalConfig.model;
        }
    });

    test('falls back to checklist coaching when the configured AI provider fails', async () => {
        const originalConfig = {
            url: process.env.INTERVIEW_AI_API_URL,
            key: process.env.INTERVIEW_AI_API_KEY,
            model: process.env.INTERVIEW_AI_MODEL
        };
        process.env.INTERVIEW_AI_API_URL = 'https://ai.example.test/v1/chat/completions';
        process.env.INTERVIEW_AI_API_KEY = 'test-key';
        process.env.INTERVIEW_AI_MODEL = 'test-model';
        const httpClient = { post: jest.fn().mockRejectedValue({ code: 'ECONNABORTED' }) };
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

        try {
            const interview = createMockInterview('Backend Developer', 'Node.js');
            const coaching = await generateInterviewCoaching(interview, 'A short answer.', true, httpClient);
            expect(coaching.feedbackSource).toBe('deterministic_fallback');
            expect(coaching.feedback).toContain('Concept coverage:');
            expect(warn).toHaveBeenCalledWith(expect.stringContaining('using deterministic coaching'));
        } finally {
            warn.mockRestore();
            if (originalConfig.url === undefined) delete process.env.INTERVIEW_AI_API_URL;
            else process.env.INTERVIEW_AI_API_URL = originalConfig.url;
            if (originalConfig.key === undefined) delete process.env.INTERVIEW_AI_API_KEY;
            else process.env.INTERVIEW_AI_API_KEY = originalConfig.key;
            if (originalConfig.model === undefined) delete process.env.INTERVIEW_AI_MODEL;
            else process.env.INTERVIEW_AI_MODEL = originalConfig.model;
        }
    });

    test('rejects AI feedback when the candidate quota is exhausted', async () => {
        const originalConfig = {
            url: process.env.INTERVIEW_AI_API_URL,
            key: process.env.INTERVIEW_AI_API_KEY,
            model: process.env.INTERVIEW_AI_MODEL
        };
        process.env.INTERVIEW_AI_API_URL = 'https://ai.example.test/v1/chat/completions';
        process.env.INTERVIEW_AI_API_KEY = 'test-key';
        process.env.INTERVIEW_AI_MODEL = 'test-model';
        const httpClient = { post: jest.fn() };

        try {
            const interview = createMockInterview('Backend Developer', 'Node.js');
            await expect(generateInterviewCoaching(
                interview,
                'I validate inputs and return errors.',
                true,
                httpClient,
                async () => false
            )).rejects.toMatchObject({ status: 429 });
            expect(httpClient.post).not.toHaveBeenCalled();
        } finally {
            if (originalConfig.url === undefined) delete process.env.INTERVIEW_AI_API_URL;
            else process.env.INTERVIEW_AI_API_URL = originalConfig.url;
            if (originalConfig.key === undefined) delete process.env.INTERVIEW_AI_API_KEY;
            else process.env.INTERVIEW_AI_API_KEY = originalConfig.key;
            if (originalConfig.model === undefined) delete process.env.INTERVIEW_AI_MODEL;
            else process.env.INTERVIEW_AI_MODEL = originalConfig.model;
        }
    });

    test('reserves an atomic per-candidate AI quota and blocks a full minute bucket', async () => {
        const now = 1766500000123;
        const bucket = new Date(Math.floor(now / 60000) * 60000);
        const firstUseModel = {
            findOneAndUpdate: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockResolvedValue({ requestCount: 1 })
        };
        const fullBucketModel = {
            findOneAndUpdate: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockRejectedValue({ code: 11000 })
        };

        await expect(reserveInterviewAIQuota(firstUseModel, 42, now)).resolves.toBe(true);
        await expect(reserveInterviewAIQuota(fullBucketModel, 42, now)).resolves.toBe(false);
        expect(firstUseModel.create).toHaveBeenCalledWith({
            candidateId: 42,
            windowStart: bucket,
            requestCount: 1
        });
        expect(fullBucketModel.findOneAndUpdate).toHaveBeenCalledTimes(2);
        expect(fullBucketModel.findOneAndUpdate).toHaveBeenCalledWith(
            { candidateId: 42, windowStart: bucket, requestCount: { $lt: 5 } },
            { $inc: { requestCount: 1 } },
            { new: true }
        );
    });
});
