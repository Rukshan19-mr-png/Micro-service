const {
    buildGitHubAuthorizationUrl,
    inspectGitHubOAuthConfiguration,
    importGitHubPublicPortfolio,
    normalizePublicRepositories
} = require('../../shared/github-oauth');

describe('GitHub public portfolio OAuth', () => {
    test('reports missing and invalid deployment settings without returning secret values', () => {
        expect(inspectGitHubOAuthConfiguration({
            clientId: '',
            clientSecret: '',
            callbackUrl: '',
            frontendUrl: '',
            production: true
        })).toEqual({
            configured: false,
            missing: [
                'GITHUB_CLIENT_ID',
                'GITHUB_CLIENT_SECRET',
                'GITHUB_OAUTH_CALLBACK_URL',
                'FRONTEND_URL'
            ],
            invalid: []
        });

        const status = inspectGitHubOAuthConfiguration({
            clientId: 'public-client-id',
            clientSecret: 'never-return-this-secret',
            callbackUrl: 'http://micro-service-mra.vercel.app/api/github/oauth/callback',
            frontendUrl: 'https://micro-service-mra.vercel.app/profile',
            production: true
        });
        expect(status.configured).toBe(false);
        expect(status.missing).toEqual([]);
        expect(status.invalid).toEqual(expect.arrayContaining([
            expect.stringContaining('GITHUB_OAUTH_CALLBACK_URL must use HTTPS'),
            expect.stringContaining('FRONTEND_URL must be the frontend origin only')
        ]));
        expect(JSON.stringify(status)).not.toContain('never-return-this-secret');
    });

    test('accepts a complete production setup using the exact public callback route', () => {
        expect(inspectGitHubOAuthConfiguration({
            clientId: 'public-client-id',
            clientSecret: 'server-side-secret',
            callbackUrl: 'https://micro-service-mra.vercel.app/api/github/oauth/callback',
            frontendUrl: 'https://micro-service-mra.vercel.app',
            production: true
        })).toEqual({ configured: true, missing: [], invalid: [] });
    });

    test('builds a consent URL with read-only identity scope and a state nonce', () => {
        const url = new URL(buildGitHubAuthorizationUrl('client-id', 'https://app.test/api/github/oauth/callback', 'opaque-state'));
        expect(url.origin + url.pathname).toBe('https://github.com/login/oauth/authorize');
        expect(url.searchParams.get('scope')).toBe('read:user');
        expect(url.searchParams.get('state')).toBe('opaque-state');
        expect(url.searchParams.get('redirect_uri')).toBe('https://app.test/api/github/oauth/callback');
    });

    test('imports public repository metadata without retaining a token in the result', async () => {
        const originalFetch = global.fetch;
        const calls = [];
        global.fetch = jest.fn(async (url, options) => {
            calls.push({ url: String(url), options });
            if (String(url).includes('login/oauth/access_token')) {
                return { ok: true, json: async () => ({ access_token: 'temporary-token' }) };
            }
            if (String(url).endsWith('/user')) {
                return { ok: true, json: async () => ({ login: 'candidate' }) };
            }
            return {
                ok: true,
                json: async () => [{
                    id: 12,
                    name: 'project',
                    full_name: 'candidate/project',
                    html_url: 'https://github.com/candidate/project',
                    description: 'Public work',
                    language: 'JavaScript',
                    stargazers_count: 2,
                    private: false
                }]
            };
        });

        try {
            const portfolio = await importGitHubPublicPortfolio('one-time-code', {
                clientId: 'client-id',
                clientSecret: 'client-secret',
                callbackUrl: 'https://app.test/api/github/oauth/callback'
            });
            expect(portfolio.githubLogin).toBe('candidate');
            expect(portfolio.repositories).toMatchObject([{
                githubRepositoryId: 12,
                fullName: 'candidate/project',
                selected: false,
                contributionDetails: ''
            }]);
            expect(JSON.stringify(portfolio)).not.toContain('temporary-token');
            expect(calls[0].options.body).not.toContain('temporary-token');
            expect(calls[2].options.headers.authorization).toBeUndefined();
        } finally {
            global.fetch = originalFetch;
        }
    });

    test('filters private or malformed repository metadata', () => {
        expect(normalizePublicRepositories([
            { id: 1, full_name: 'candidate/private', html_url: 'https://github.com/candidate/private', private: true },
            { id: 2, full_name: 'candidate/unsafe', html_url: 'https://example.test/repo', private: false },
            { id: 3, full_name: 'candidate/public', html_url: 'https://github.com/candidate/public', private: false }
        ])).toMatchObject([{ githubRepositoryId: 3, fullName: 'candidate/public' }]);
    });
});
