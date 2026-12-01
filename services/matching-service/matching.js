const SKILL_ALIASES = Object.freeze({
    'js': 'javascript',
    'node': 'node.js',
    'nodejs': 'node.js',
    'node js': 'node.js',
    'reactjs': 'react',
    'react.js': 'react',
    'ts': 'typescript',
    'golang': 'go',
    'postgres': 'postgresql',
    'postgres sql': 'postgresql',
    'mongo': 'mongodb',
    'k8s': 'kubernetes',
    'spring': 'spring boot',
    'tailwind': 'tailwind css',
    'tailwindcss': 'tailwind css',
    'c sharp': 'c#',
    'dotnet': '.net',
    'dot net': '.net',
    'html5': 'html',
    'css3': 'css'
});

function normalizeSkill(skill) {
    if (typeof skill !== 'string') return '';
    const key = skill.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
    return SKILL_ALIASES[key] || key;
}

function normalizeSkills(skills) {
    if (!Array.isArray(skills)) return [];
    return [...new Set(skills.map(normalizeSkill).filter(Boolean))];
}

function calculateMatch(candidateSkills, requiredSkills, preferredSkills = [], profileConfirmed = true) {
    const candidate = profileConfirmed ? normalizeSkills(candidateSkills) : [];
    const required = normalizeSkills(requiredSkills);
    const preferred = normalizeSkills(preferredSkills).filter((skill) => !required.includes(skill));
    const candidateSet = new Set(candidate);

    const matchedRequiredSkills = required.filter((skill) => candidateSet.has(skill));
    const missingRequiredSkills = profileConfirmed
        ? required.filter((skill) => !candidateSet.has(skill))
        : [];
    const matchedPreferredSkills = preferred.filter((skill) => candidateSet.has(skill));
    const score = !profileConfirmed || required.length === 0
        ? null
        : Math.round((matchedRequiredSkills.length / required.length) * 100);

    const scoringExplanation = !profileConfirmed
        ? 'No confirmed candidate profile is available, so no candidate skills were counted. Save and confirm your profile to calculate a match. Missing skills are not assumed to be skills the candidate lacks.'
        : required.length === 0
        ? 'No match percentage is available because this internship lists no required skills. Preferred skills are shown separately; this result is not a hiring decision.'
        : `${matchedRequiredSkills.length} of ${required.length} unique required skills were found in the candidate's confirmed profile (${score}%). `
            + 'Missing skills are labeled not found in the confirmed profile; this is decision support, not an automatic rejection or hiring verdict.';

    return {
        score,
        matchedRequiredSkills,
        missingRequiredSkills,
        matchedPreferredSkills,
        scoringExplanation,
        algorithmVersion: 'skill-match-v1'
    };
}

module.exports = { normalizeSkill, normalizeSkills, calculateMatch, SKILL_ALIASES };
