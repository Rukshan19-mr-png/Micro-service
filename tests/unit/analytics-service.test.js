const { buildMetrics } = require('../../services/analytics-service/metrics');

describe('Analytics Service — public metrics', () => {
    const internships = [
        { id: 1, company: 'CodeX', available: 5 },
        { id: 2, company: 'NexaStack', available: 3 },
        { id: 3, company: 'CodeX', available: 0 },
        { id: 4, company: 'PrimeWave', available: 10 }
    ];
    const applications = [
        { id: 1, userId: 'u1' },
        { id: 2, userId: 'u2' },
        { id: 3, userId: 'u1' }
    ];

    test('returns aggregate counts without user-linked notification data', () => {
        const metrics = buildMetrics(internships, applications);

        expect(metrics).toEqual({
            totalInternships: 4,
            openSlots: 18,
            activeCompanies: 3,
            totalApplications: 3,
            totalStudents: 2
        });
        expect(metrics).not.toHaveProperty('recentNotifications');
    });

    test('handles empty datasets and missing available values', () => {
        expect(buildMetrics([], [])).toEqual({
            totalInternships: 0,
            openSlots: 0,
            activeCompanies: 0,
            totalApplications: 0,
            totalStudents: 0
        });
        expect(buildMetrics([{ company: 'Example' }], []).openSlots).toBe(0);
    });
});
