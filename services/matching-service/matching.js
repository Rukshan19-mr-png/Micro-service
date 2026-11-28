const SKILL_ALIASES = {
  'node': 'node.js',
  'nodejs': 'node.js',
  'node js': 'node.js',
  'reactjs': 'react',
  'react.js': 'react',
  'postgres': 'postgresql',
  'postgres sql': 'postgresql',
  'js': 'javascript',
  'ts': 'typescript',
  'golang': 'go',
  'spring': 'spring boot',
  'k8s': 'kubernetes',
  'tailwind': 'tailwind css',
  'mongo': 'mongodb'
};

const normalizeSkill = (skill) => {
  if (typeof skill !== 'string') return '';
  const normalized = skill.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  return SKILL_ALIASES[normalized] || normalized;
};

const normalizeSkills = (skills) => {
  if (!Array.isArray(skills)) return [];
  return [...new Set(skills.map(normalizeSkill).filter(Boolean))];
};

const calculateMatch = (candidateSkills, requiredSkills, preferredSkills = []) => {
  const candidate = normalizeSkills(candidateSkills);
  const required = normalizeSkills(requiredSkills);
  const preferred = normalizeSkills(preferredSkills);
  const candidateSet = new Set(candidate);

  const matchedRequired = required.filter((skill) => candidateSet.has(skill));
  const missingRequired = required.filter((skill) => !candidateSet.has(skill));
  const preferredMatches = preferred.filter((skill) => candidateSet.has(skill));

  const score = required.length === 0
    ? 100
    : Math.round((matchedRequired.length / required.length) * 100);

  let explanation;
  if (required.length === 0) {
    explanation = 'The internship lists no required skills, so the required-skill score is 100%. Preferred skills are reported separately.';
  } else {
    explanation = `${matchedRequired.length} of ${required.length} required skills were found in the confirmed candidate profile.`
      + ` Missing required skills: ${missingRequired.length ? missingRequired.join(', ') : 'none'}.`
      + ` This is decision-support only, not an automatic rejection or hiring verdict.`;
  }

  return {
    score,
    matchedRequired,
    missingRequired,
    preferredMatches,
    scoringExplanation: explanation,
    algorithmVersion: 'skill-match-v1'
  };
};

module.exports = { normalizeSkill, normalizeSkills, calculateMatch, SKILL_ALIASES };
