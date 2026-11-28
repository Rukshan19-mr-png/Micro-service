const express = require('express');
const mongoose = require('mongoose');
const app = express();
app.use(express.json());

const PORT = process.env.PORT || 5005;
const MONGO_URI = process.env.NOTIFICATION_MONGO_URI || process.env.MONGO_URI || 'mongodb://localhost:27017/notification_db';
const Notification = mongoose.models.Notification || mongoose.model('Notification', new mongoose.Schema({
    id: { type: Number, required: true, unique: true },
    userId: Number,
    message: String,
    status: String,
    timestamp: String
}, { strict: true }));
let mongoReady = false;

app.get('/health', async (req, res) => {
    if (!mongoReady) return res.status(503).json({ service: 'notification-service', status: 'down' });
    res.json({ service: 'notification-service', status: 'ok', storage: 'mongodb', notifications: await Notification.countDocuments() });
});

app.post('/notifications/send', async (req, res) => {
    const { userId, message } = req.body;

    if (!userId || !message || String(message).trim().length < 3) {
        return res.status(400).json({ error: 'userId and message are required' });
    }
    
    console.log(`[NOTIFICATION] Sending to User ${userId}: ${message}`);

    if (!mongoReady) return res.status(503).json({ error: 'Notification storage unavailable' });
    const notificationCount = await Notification.countDocuments();
    const notification = {
        id: notificationCount + 1,
        userId,
        message,
        status: 'SENT',
        timestamp: new Date().toISOString()
    };
    await Notification.create(notification);
    
    res.status(202).json(notification);
});

app.get('/notifications', async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Notification storage unavailable' });
    res.json(await Notification.find().sort({ id: -1 }).lean());
});

app.get('/notifications/user/:userId', async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Notification storage unavailable' });
    res.json(await Notification.find({ userId: Number(req.params.userId) }).sort({ id: -1 }).lean());
});

mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 3000 })
    .then(() => {
        mongoReady = true;
        app.listen(PORT, () => console.log(`Notification Service running on port ${PORT}`));
    })
    .catch((error) => {
        console.error('MongoDB unavailable. Refusing to start notification service without persistent storage:', error.message);
        process.exit(1);
    });
