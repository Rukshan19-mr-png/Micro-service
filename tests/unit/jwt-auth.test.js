const express = require('express');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { createJwtAuth } = require('../../shared/jwt-auth');

const SECRET = 'unit-test-only-secret';

function createApp() {
    const app = express();
    app.get('/candidate', createJwtAuth({ secret: SECRET, roles: ['candidate'] }), (req, res) => {
        res.json({ userId: req.user.userId });
    });
    return app;
}

describe('Shared JWT authentication middleware', () => {
    test('rejects missing and invalid tokens', async () => {
        const app = createApp();
        await request(app).get('/candidate').expect(401);
        await request(app).get('/candidate').set('authorization', 'Bearer invalid').expect(401);
    });

    test('rejects the wrong role and accepts a valid candidate token', async () => {
        const app = createApp();
        const companyToken = jwt.sign({ userId: 7, role: 'company' }, SECRET);
        const candidateToken = jwt.sign({ userId: 42, role: 'candidate' }, SECRET);

        await request(app).get('/candidate').set('authorization', `Bearer ${companyToken}`).expect(403);
        const response = await request(app)
            .get('/candidate')
            .set('authorization', `Bearer ${candidateToken}`)
            .expect(200);
        expect(response.body).toEqual({ userId: 42 });
    });
});
