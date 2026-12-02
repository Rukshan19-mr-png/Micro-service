const supertest = require('supertest');
const mongoose = require('mongoose');

jest.mock('pg', () => ({
    Pool: jest.fn().mockImplementation(() => ({
        query: jest.fn().mockRejectedValue(new Error('Database unavailable'))
    }))
}));

const { Pool } = require('pg');

const originalEnvironment = {
    JWT_SECRET: process.env.JWT_SECRET,
    DATABASE_URL: process.env.DATABASE_URL,
    MONGO_URI: process.env.MONGO_URI,
    DB_HOST: process.env.DB_HOST,
    DB_PORT: process.env.DB_PORT,
    DB_USER: process.env.DB_USER,
    DB_PASSWORD: process.env.DB_PASSWORD,
    DB_NAME: process.env.DB_NAME
};

process.env.JWT_SECRET = '';
process.env.DATABASE_URL = 'postgresql://candidate:password@db.example.test/skillbridge?sslmode=verify-full';
process.env.MONGO_URI = 'mongodb://127.0.0.1:1/skillbridge_test';
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.DB_USER = 'unavailable';
process.env.DB_PASSWORD = 'unavailable';
process.env.DB_NAME = 'unavailable';

const app = require('../../api/index');

describe('Unified API readiness failures', () => {
    test('uses the hosted PostgreSQL connection URL when configured', () => {
        expect(Pool).toHaveBeenCalledWith({ connectionString: process.env.DATABASE_URL });
    });

    afterAll(async () => {
        await mongoose.disconnect();
        for (const [key, value] of Object.entries(originalEnvironment)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    });

    test.each(['/api/internships', '/api/internships/1'])(
        '%s returns a service-unavailable response when MongoDB is unavailable',
        async (path) => {
            const response = await supertest(app).get(path);
            expect(response.status).toBe(503);
            expect(response.body.error).toBe('Persistent internship storage unavailable');
        }
    );

    test('auth routes return service unavailable when the JWT secret is missing', async () => {
        const response = await supertest(app).post('/api/auth/login').send({
            email: 'candidate@example.test',
            password: 'not-a-real-password'
        });
        expect(response.status).toBe(503);
        expect(response.body.error).toContain('JWT_SECRET is not configured');
    });
});
