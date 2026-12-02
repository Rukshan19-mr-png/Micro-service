const jwt = require('jsonwebtoken');

function createJwtAuth({ secret = process.env.JWT_SECRET, roles = [] } = {}) {
    return (req, res, next) => {
        if (!secret) {
            return res.status(503).json({ error: 'Authentication is not configured' });
        }

        const authHeader = req.headers.authorization || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : authHeader;
        if (!token) return res.status(401).json({ error: 'No token provided' });

        let user;
        try {
            user = jwt.verify(token, secret);
        } catch {
            res.status(401).json({ error: 'Invalid or expired token' });
            return;
        }

        if (roles.length && !roles.includes(user.role)) {
            return res.status(403).json({ error: 'Access denied for this role' });
        }
        req.user = user;
        next();
    };
}

module.exports = { createJwtAuth };
