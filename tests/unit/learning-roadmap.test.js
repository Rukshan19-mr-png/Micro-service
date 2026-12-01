const {
    TASK_STATUSES,
    findMissingSkills,
    buildLearningTasks,
    updateTask,
    findOwnedRoadmap,
    validateSkillRequirements,
    validateTargetRole
} = require('../../services/matching-service/roadmap');

describe('Personalized learning roadmaps', () => {
    test('derives unique normalized gaps from confirmed skills', () => {
        expect(findMissingSkills(
            ['React', 'NodeJS', 'Postgres', 'React'],
            ['react', 'Node.js']
        )).toEqual(['postgresql']);
    });

    test('creates ordered, actionable tasks and mini-project suggestions for each gap', () => {
        const tasks = buildLearningTasks(['React', 'PostgreSQL']);
        expect(tasks).toHaveLength(6);
        expect(tasks.map((task) => task.order)).toEqual([1, 2, 3, 4, 5, 6]);
        expect(tasks.map((task) => task.skill)).toEqual([
            'react', 'react', 'react', 'postgresql', 'postgresql', 'postgresql'
        ]);
        expect(tasks[2].projectSuggestion).toContain('react practice project');
        expect(tasks.every((task) => task.status === 'not_started')).toBe(true);
    });

    test('supports editing tasks and completion progress with timestamps', () => {
        const task = { title: 'Original', description: 'Original details', projectSuggestion: '', status: 'not_started' };
        const completedAt = new Date('2026-12-01T00:00:00Z');
        updateTask(task, {
            title: 'Updated task',
            description: 'Updated details',
            projectSuggestion: 'Build a small demo',
            status: 'completed'
        }, completedAt);
        expect(task).toMatchObject({
            title: 'Updated task',
            description: 'Updated details',
            projectSuggestion: 'Build a small demo',
            status: 'completed',
            completedAt
        });
        expect(TASK_STATUSES).toEqual(['not_started', 'in_progress', 'completed']);

        updateTask(task, { status: 'in_progress' }, completedAt);
        expect(task.status).toBe('in_progress');
        expect(task.completedAt).toBeNull();
    });

    test('rejects invalid status, blank required fields, and oversized edits', () => {
        const task = { title: 'Title', description: 'Details', projectSuggestion: '', status: 'not_started' };
        expect(() => updateTask(task, { status: 'passed' })).toThrow('Invalid task status');
        expect(() => updateTask(task, { title: '  ' })).toThrow('title cannot be blank');
        expect(() => updateTask(task, { description: 'x'.repeat(2001) })).toThrow('description must be a string');
    });

    test('scopes roadmap lookup to its candidate owner', async () => {
        const findOne = jest.fn().mockResolvedValue(null);
        const model = { findOne };
        await expect(findOwnedRoadmap(model, 12, 'roadmap-id')).resolves.toBeNull();
        expect(findOne).toHaveBeenCalledWith({ _id: 'roadmap-id', candidateId: 12 });
    });

    test('validates custom-role requirements without accepting blank or excessive skills', () => {
        expect(validateTargetRole(' Backend Engineer ')).toBe(true);
        expect(validateTargetRole('  ')).toBe(false);
        expect(validateSkillRequirements(['React'], { allowEmpty: false })).toBe(true);
        expect(validateSkillRequirements([''], { allowEmpty: false })).toBe(false);
        expect(validateSkillRequirements(Array(51).fill('React'))).toBe(false);
    });
});
