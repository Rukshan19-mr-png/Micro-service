const { normalizeSkills } = require('./matching');

const TASK_STATUSES = Object.freeze(['not_started', 'in_progress', 'completed']);

function validateSkillRequirements(skills, { allowEmpty = true } = {}) {
    return Array.isArray(skills)
        && (allowEmpty || skills.length > 0)
        && skills.length <= 50
        && skills.every((skill) => typeof skill === 'string' && skill.trim().length > 0 && skill.trim().length <= 100);
}

function validateTargetRole(targetRole) {
    return typeof targetRole === 'string' && targetRole.trim().length > 0 && targetRole.trim().length <= 120;
}

function findMissingSkills(requiredSkills, candidateSkills) {
    const confirmed = new Set(normalizeSkills(candidateSkills));
    return normalizeSkills(requiredSkills).filter((skill) => !confirmed.has(skill));
}

function buildLearningTasks(missingSkills) {
    const tasks = [];
    for (const skill of normalizeSkills(missingSkills)) {
        tasks.push({
            order: tasks.length + 1,
            skill,
            title: `Learn the fundamentals of ${skill}`,
            description: `Review introductory material about ${skill} and write down the core concepts you understand.`,
            projectSuggestion: '',
            status: 'not_started',
            completedAt: null
        });
        tasks.push({
            order: tasks.length + 1,
            skill,
            title: `Practice ${skill} with focused exercises`,
            description: `Complete a few small practice exercises using ${skill} and note any questions to revisit.`,
            projectSuggestion: '',
            status: 'not_started',
            completedAt: null
        });
        tasks.push({
            order: tasks.length + 1,
            skill,
            title: `Build a mini-project with ${skill}`,
            description: `Create a small project that demonstrates one core concept from ${skill}.`,
            projectSuggestion: `Build a small ${skill} practice project, then document how to run it and what you learned.`,
            status: 'not_started',
            completedAt: null
        });
    }
    return tasks;
}

function updateTask(task, changes, now = new Date()) {
    if (!changes || typeof changes !== 'object' || Array.isArray(changes)) {
        throw new Error('Task changes must be an object');
    }
    const allowedFields = ['title', 'description', 'projectSuggestion', 'status'];
    const fields = Object.keys(changes);
    if (!fields.length || fields.some((field) => !allowedFields.includes(field))) {
        throw new Error('Provide editable task fields only');
    }

    const limits = { title: 160, description: 2000, projectSuggestion: 1000 };
    for (const field of ['title', 'description', 'projectSuggestion']) {
        if (Object.prototype.hasOwnProperty.call(changes, field)) {
            if (typeof changes[field] !== 'string' || changes[field].trim().length > limits[field]) {
                throw new Error(`${field} must be a string no longer than ${limits[field]} characters`);
            }
            if (field !== 'projectSuggestion' && !changes[field].trim()) {
                throw new Error(`${field} cannot be blank`);
            }
        }
    }

    if (Object.prototype.hasOwnProperty.call(changes, 'status')) {
        if (!TASK_STATUSES.includes(changes.status)) {
            throw new Error('Invalid task status');
        }
    }

    for (const field of ['title', 'description', 'projectSuggestion']) {
        if (Object.prototype.hasOwnProperty.call(changes, field)) task[field] = changes[field].trim();
    }
    if (Object.prototype.hasOwnProperty.call(changes, 'status')) {
        task.status = changes.status;
        if (changes.status === 'completed') {
            task.completedAt = task.completedAt || now;
        } else {
            task.completedAt = null;
        }
    }
    return task;
}

function findOwnedRoadmap(roadmapModel, candidateId, roadmapId) {
    return roadmapModel.findOne({ _id: roadmapId, candidateId });
}

function serializeRoadmap(roadmap) {
    return {
        id: String(roadmap._id),
        sourceType: roadmap.sourceType,
        internshipId: roadmap.internshipId,
        targetRole: roadmap.targetRole,
        missingSkills: roadmap.missingSkills,
        createdAt: roadmap.createdAt,
        updatedAt: roadmap.updatedAt,
        tasks: roadmap.tasks.map((task) => ({
            id: String(task._id),
            order: task.order,
            skill: task.skill,
            title: task.title,
            description: task.description,
            projectSuggestion: task.projectSuggestion,
            status: task.status,
            completedAt: task.completedAt
        }))
    };
}

module.exports = {
    TASK_STATUSES,
    validateSkillRequirements,
    validateTargetRole,
    findMissingSkills,
    buildLearningTasks,
    updateTask,
    findOwnedRoadmap,
    serializeRoadmap
};
