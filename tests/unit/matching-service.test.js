const { calculateMatch, normalizeSkills } = require('../../services/matching-service/matching');

describe('Matching Service — deterministic required-skill scoring', () => {
    test('exact match returns full required-skill coverage', () => {
        const result = calculateMatch(
            ['React', 'Node.js'],
            ['React', 'Node.js'],
            ['Docker']
        );
        expect(result.score).toBe(100);
        expect(result.matchedRequiredSkills).toEqual(['react', 'node.js']);
        expect(result.missingRequiredSkills).toEqual([]);
        expect(result.matchedPreferredSkills).toEqual([]);
        expect(result.algorithmVersion).toBe('skill-match-v1');
    });

    test('partial match uses matched required skills divided by unique required skills', () => {
        const result = calculateMatch(['React'], ['React', 'Node.js', 'PostgreSQL']);
        expect(result.score).toBe(33);
        expect(result.matchedRequiredSkills).toEqual(['react']);
        expect(result.missingRequiredSkills).toEqual(['node.js', 'postgresql']);
    });

    test('zero match returns zero and does not infer a candidate skill', () => {
        const result = calculateMatch([], ['Python']);
        expect(result.score).toBe(0);
        expect(result.matchedRequiredSkills).toEqual([]);
        expect(result.missingRequiredSkills).toEqual(['python']);
        expect(result.scoringExplanation).toContain('not an automatic rejection');
    });

    test('duplicate candidate and internship skills count once', () => {
        const result = calculateMatch(
            ['React', 'react', 'React.js', 'Docker'],
            ['React', 'reactjs', 'React'],
            ['React', 'Docker']
        );
        expect(result.score).toBe(100);
        expect(result.matchedRequiredSkills).toEqual(['react']);
        expect(result.missingRequiredSkills).toEqual([]);
        expect(result.matchedPreferredSkills).toEqual(['docker']);
    });

    test('normalizes aliases through the controlled dictionary', () => {
        const result = calculateMatch(
            ['NodeJS', 'Postgres', 'K8s'],
            ['Node.js', 'PostgreSQL', 'Kubernetes']
        );
        expect(result.score).toBe(100);
    });

    test('empty required skills return no score and report preferred matches separately', () => {
        const result = calculateMatch(['Docker'], [], ['Docker', 'AWS']);
        expect(result.score).toBeNull();
        expect(result.matchedRequiredSkills).toEqual([]);
        expect(result.missingRequiredSkills).toEqual([]);
        expect(result.matchedPreferredSkills).toEqual(['docker']);
        expect(result.scoringExplanation).toContain('no required skills');
    });

    test('missing or unconfirmed candidate profile safely contributes no candidate skills', () => {
        const result = calculateMatch(['React'], ['React'], [], false);
        expect(result.score).toBeNull();
        expect(result.matchedRequiredSkills).toEqual([]);
        expect(result.missingRequiredSkills).toEqual([]);
        expect(result.scoringExplanation).toContain('No confirmed candidate profile');
    });

    test('non-array values and blank skill labels are safely ignored', () => {
        expect(normalizeSkills(null)).toEqual([]);
        const result = calculateMatch(['  ', null], ['React']);
        expect(result.score).toBe(0);
        expect(result.missingRequiredSkills).toEqual(['react']);
    });
});
