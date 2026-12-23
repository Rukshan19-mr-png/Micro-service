function inspectGitHubOAuthConfiguration({
    clientId,
    clientSecret,
    callbackUrl,
    frontendUrl,
    production = false
}) {
    const values = {
        GITHUB_CLIENT_ID: clientId,
        GITHUB_CLIENT_SECRET: clientSecret,
        GITHUB_OAUTH_CALLBACK_URL: callbackUrl,
        FRONTEND_URL: frontendUrl
    };
    const missing = Object.entries(values)
        .filter(([, value]) => typeof value !== 'string' || !value.trim())
        .map(([name]) => name);
    const invalid = [];
    const validateUrl = (name, value, { requireHttps, expectedPath } = {}) => {
        if (typeof value !== 'string' || !value.trim()) return;
        try {
            const parsed = new URL(value);
            if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
                invalid.push(`${name} must be an absolute HTTP(S) URL without credentials`);
                return;
            }
            if (requireHttps && parsed.protocol !== 'https:') {
                invalid.push(`${name} must use HTTPS in production`);
            }
            if (expectedPath && (parsed.pathname !== expectedPath || parsed.search || parsed.hash)) {
                invalid.push(`${name} must use the exact callback path ${expectedPath} without query or fragment`);
            }
            if (!expectedPath && (parsed.pathname !== '/' || parsed.search || parsed.hash)) {
                invalid.push(`${name} must be the frontend origin only, without a path, query, or fragment`);
            }
        } catch {
            invalid.push(`${name} must be an absolute HTTP(S) URL`);
        }
    };

    validateUrl('GITHUB_OAUTH_CALLBACK_URL', callbackUrl, {
        requireHttps: production,
        expectedPath: '/api/github/oauth/callback'
    });
    validateUrl('FRONTEND_URL', frontendUrl, { requireHttps: production });

    return { configured: missing.length === 0 && invalid.length === 0, missing, invalid };
}

function buildGitHubAuthorizationUrl(clientId, callbackUrl, state) {
    const url = new URL('https://github.com/login/oauth/authorize');
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', callbackUrl);
    url.searchParams.set('scope', 'read:user');
    url.searchParams.set('state', state);
    return url.toString();
}

function normalizePublicRepositories(repositories) {
    if (!Array.isArray(repositories)) {
        throw new Error('GitHub returned an invalid repository list');
    }

    return repositories.slice(0, 100)
        .filter((repository) => repository && repository.private === false)
        .map((repository) => {
            const id = Number(repository.id);
            const fullName = typeof repository.full_name === 'string' ? repository.full_name.trim() : '';
            const htmlUrl = typeof repository.html_url === 'string' ? repository.html_url : '';
            if (!Number.isSafeInteger(id) || id < 1 || !fullName || !/^https:\/\/github\.com\//i.test(htmlUrl)) {
                return null;
            }
            return {
                githubRepositoryId: id,
                name: String(repository.name || '').slice(0, 100),
                fullName: fullName.slice(0, 200),
                description: String(repository.description || '').slice(0, 1000),
                url: htmlUrl.slice(0, 500),
                language: String(repository.language || '').slice(0, 100),
                stars: Number.isSafeInteger(Number(repository.stargazers_count))
                    ? Math.max(0, Number(repository.stargazers_count))
                    : 0,
                selected: false,
                contributionDetails: ''
            };
        })
        .filter(Boolean);
}

async function requestGitHubJson(url, options) {
    const response = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) {
        throw new Error(`GitHub request failed with status ${response.status}`);
    }
    return response.json();
}

async function importGitHubPublicPortfolio(code, { clientId, clientSecret, callbackUrl }) {
    const tokenResponse = await requestGitHubJson('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
            accept: 'application/json',
            'content-type': 'application/json'
        },
        body: JSON.stringify({
            client_id: clientId,
            client_secret: clientSecret,
            code,
            redirect_uri: callbackUrl
        })
    });
    if (typeof tokenResponse.access_token !== 'string' || !tokenResponse.access_token) {
        throw new Error('GitHub authorization was not completed');
    }

    const user = await requestGitHubJson('https://api.github.com/user', {
        headers: {
            accept: 'application/vnd.github+json',
            authorization: `Bearer ${tokenResponse.access_token}`,
            'x-github-api-version': '2022-11-28',
            'user-agent': 'SkillBridge'
        }
    });
    if (typeof user.login !== 'string' || !user.login.trim()) {
        throw new Error('GitHub did not return a valid account');
    }

    const repositories = await requestGitHubJson(
        `https://api.github.com/users/${encodeURIComponent(user.login)}/repos?type=owner&sort=updated&per_page=100`,
        {
            headers: {
                accept: 'application/vnd.github+json',
                'x-github-api-version': '2022-11-28',
                'user-agent': 'SkillBridge'
            }
        }
    );
    return {
        githubLogin: user.login.trim().slice(0, 100),
        repositories: normalizePublicRepositories(repositories)
    };
}

module.exports = {
    buildGitHubAuthorizationUrl,
    inspectGitHubOAuthConfiguration,
    importGitHubPublicPortfolio,
    normalizePublicRepositories
};
