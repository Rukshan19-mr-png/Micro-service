const express = require('express');
const request = require('supertest');
const { createCorsMiddleware } = require('../../shared/cors');

function createApp(allowedOrigins) {
    const app = express();
    app.use(createCorsMiddleware(allowedOrigins));
    app.get('/resource', (req, res) => res.json({ ok: true }));
    return app;
}

describe('CORS allowlist', () => {
    test('returns CORS headers only for an explicitly allowed origin', async () => {
        const response = await request(createApp('https://app.example, http://localhost:5173'))
            .get('/resource')
            .set('Origin', 'https://app.example');

        expect(response.status).toBe(200);
        expect(response.headers['access-control-allow-origin']).toBe('https://app.example');
        expect(response.headers.vary).toContain('Origin');
    });

    test('rejects preflight requests from unconfigured origins', async () => {
        const response = await request(createApp('https://app.example'))
            .options('/resource')
            .set('Origin', 'https://attacker.example');

        expect(response.status).toBe(403);
        expect(response.headers['access-control-allow-origin']).toBeUndefined();
    });

    test('does not enable cross-origin access when no origin is configured', async () => {
        const response = await request(createApp())
            .get('/resource')
            .set('Origin', 'https://attacker.example');

        expect(response.status).toBe(200);
        expect(response.headers['access-control-allow-origin']).toBeUndefined();
    });
});
