function createCorsMiddleware(configuredOrigins = process.env.CORS_ORIGIN) {
    const allowedOrigins = new Set(
        String(configuredOrigins || '')
            .split(',')
            .map((origin) => origin.trim())
            .filter(Boolean)
    );

    return (req, res, next) => {
        const origin = req.get('Origin');
        const isAllowed = origin && allowedOrigins.has(origin);

        if (isAllowed) {
            res.setHeader('Access-Control-Allow-Origin', origin);
            res.vary('Origin');
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
            res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
        }

        if (req.method === 'OPTIONS') {
            return res.sendStatus(origin && !isAllowed ? 403 : 204);
        }

        return next();
    };
}

module.exports = { createCorsMiddleware };
