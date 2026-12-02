const {
    AssessmentError,
    validateAssessmentDraft,
    normalizeSqlAnswer,
    gradeAssessment,
    assertCompanyOwner,
    assertCandidateInvited,
    assertDeadlineOpen,
    assertAttemptInProgress,
    calculateAttemptDeadline,
    prepareSubmission,
    safeQuestions,
    ownsInternship,
    deadlineHasPassed
} = require('../../services/assessment-service/assessment');

const futureDeadline = new Date('2027-01-01T00:00:00Z');
const draft = {
    title: 'Backend fundamentals',
    description: 'Objective assessment',
    deadlineAt: futureDeadline,
    questions: [
        { type: 'multiple_choice', prompt: 'Which option?', options: ['A', 'B'], correctOptionIndex: 1, points: 2 },
        { type: 'output_prediction', prompt: 'Predict output', acceptedAnswers: ['7'], points: 3 },
        { type: 'structured_sql', prompt: 'Write a SELECT query', acceptedAnswers: ['SELECT id FROM users WHERE active = 1'], points: 5 }
    ]
};

describe('Secure assessment domain logic', () => {
    test('validates supported question types and rejects executable or malformed content', () => {
        expect(validateAssessmentDraft(draft, new Date('2026-12-01T00:00:00Z'))).toBeNull();
        expect(validateAssessmentDraft({
            ...draft,
            questions: [{ type: 'code_execution', prompt: 'Run this', points: 1 }]
        }, new Date('2026-12-01T00:00:00Z'))).toBe('Unsupported question type');
        expect(validateAssessmentDraft({
            ...draft,
            questions: [{ type: 'multiple_choice', prompt: 'Choose', options: ['A'], correctOptionIndex: 0, points: 1 }]
        }, new Date('2026-12-01T00:00:00Z'))).toContain('2 to 6 options');
    });

    test('rejects expired deadlines and malformed SQL answer keys without executing SQL', () => {
        expect(validateAssessmentDraft(draft, futureDeadline)).toBe('Deadline must be a valid future date');
        expect(() => normalizeSqlAnswer('SELECT * FROM users; DELETE FROM users')).toThrow('Only one SQL statement');
        expect(normalizeSqlAnswer('SELECT id FROM users;')).toBe(normalizeSqlAnswer(' select  id from USERS '));
    });

    test('grades objective answers and normalizes structured SQL formatting', () => {
        const questions = [
            { id: 'mcq', type: 'multiple_choice', options: ['no', 'yes'], correctOptionIndex: 1, points: 2 },
            { id: 'output', type: 'output_prediction', acceptedAnswers: ['7'], points: 3 },
            { id: 'sql', type: 'structured_sql', acceptedAnswers: ['SELECT id FROM users WHERE active = 1'], points: 5 }
        ];
        const result = gradeAssessment(questions, [
            { questionId: 'mcq', answer: '1' },
            { questionId: 'output', answer: '7' },
            { questionId: 'sql', answer: ' select id from USERS where active=1 ' }
        ]);
        expect(result).toEqual({
            score: 10,
            maxScore: 10,
            questionResults: [
                { questionId: 'mcq', correct: true, earnedPoints: 2, maxPoints: 2 },
                { questionId: 'output', correct: true, earnedPoints: 3, maxPoints: 3 },
                { questionId: 'sql', correct: true, earnedPoints: 5, maxPoints: 5 }
            ]
        });
        expect(gradeAssessment([
            { id: 'first-option', type: 'multiple_choice', options: ['yes', 'no'], correctOptionIndex: 0, points: 2 }
        ], []).score).toBe(0);
    });

    test('only authorized companies and invited candidates can access an assessment', () => {
        const assessment = { companyId: 7, candidateIds: [11, 12] };
        expect(ownsInternship({ postedBy: 7 }, 7)).toBe(true);
        expect(ownsInternship({ postedBy: 8 }, 7)).toBe(false);
        expect(ownsInternship({ company: 'Company' }, 7)).toBe(false);
        expect(() => assertCompanyOwner(assessment, 7)).not.toThrow();
        expect(() => assertCompanyOwner(assessment, 8)).toThrow(AssessmentError);
        expect(() => assertCandidateInvited(assessment, 11)).not.toThrow();
        expect(() => assertCandidateInvited(assessment, 99)).toThrow(AssessmentError);
    });

    test('deadline checks and attempt state prevent late or repeated submissions', () => {
        expect(() => assertDeadlineOpen(futureDeadline, new Date('2026-12-01T00:00:00Z'))).not.toThrow();
        expect(() => assertDeadlineOpen(futureDeadline, new Date('2027-01-02T00:00:00Z'))).toThrow('deadline has passed');
        expect(deadlineHasPassed(futureDeadline, futureDeadline)).toBe(true);
        expect(() => assertDeadlineOpen(futureDeadline, futureDeadline)).toThrow('deadline has passed');
        expect(() => assertDeadlineOpen('not-a-date', new Date('2026-12-01T00:00:00Z'))).toThrow('deadline has passed');
        expect(() => assertAttemptInProgress({ status: 'in_progress' })).not.toThrow();
        expect(() => assertAttemptInProgress({ status: 'submitted' })).toThrow('already been submitted');

        const assessment = { ...draft, candidateIds: [11], deadlineAt: futureDeadline };
        const attempt = { status: 'in_progress', deadlineAt: futureDeadline };
        const submitted = prepareSubmission(assessment, attempt, 11, [], new Date('2026-12-01T00:00:00Z'));
        expect(submitted.score).toBe(0);
        expect(submitted.maxScore).toBe(10);
        expect(submitted.answers).toHaveLength(3);
        expect(() => prepareSubmission(
            assessment,
            { ...attempt, status: 'submitted' },
            11,
            [],
            new Date('2026-12-01T00:00:00Z')
        )).toThrow('already been submitted');
        expect(() => prepareSubmission(assessment, attempt, 99, [], new Date('2026-12-01T00:00:00Z'))).toThrow('invitation not found');
        expect(() => prepareSubmission(assessment, attempt, 11, [
            { questionId: 'not-a-question', answer: '0' }
        ], new Date('2026-12-01T00:00:00Z'))).toThrow('unknown or duplicate question');
        expect(() => prepareSubmission(assessment, attempt, 11, [], new Date('2027-01-02T00:00:00Z'))).toThrow('deadline has passed');
    });

    test('attempt deadline is bounded by both assessment duration and submission deadline', () => {
        const startedAt = new Date('2026-12-01T10:00:00Z');
        expect(calculateAttemptDeadline({
            durationMinutes: 45,
            deadlineAt: new Date('2026-12-01T12:00:00Z')
        }, startedAt)).toEqual(new Date('2026-12-01T10:45:00Z'));
        expect(calculateAttemptDeadline({
            durationMinutes: 45,
            deadlineAt: new Date('2026-12-01T10:20:00Z')
        }, startedAt)).toEqual(new Date('2026-12-01T10:20:00Z'));
        expect(validateAssessmentDraft({
            ...draft,
            durationMinutes: 4
        }, new Date('2026-12-01T00:00:00Z'))).toContain('between 5 and 240');
    });

    test('candidate question views never include answer keys', () => {
        const questions = [{ id: 'q1', type: 'multiple_choice', prompt: 'Prompt', options: ['a', 'b'], correctOptionIndex: 1, points: 2 }];
        expect(safeQuestions(questions)).toEqual([{
            id: 'q1',
            type: 'multiple_choice',
            prompt: 'Prompt',
            options: ['a', 'b'],
            points: 2
        }]);
    });
});
