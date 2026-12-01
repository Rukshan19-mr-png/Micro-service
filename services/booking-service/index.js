const express = require('express');
const axios = require('axios');
const mongoose = require('mongoose');
const app = express();
app.use(express.json({ limit: '7mb' }));

const PORT = process.env.PORT || 5003;
const configuredTimeout = Number(process.env.SERVICE_REQUEST_TIMEOUT_MS);
axios.defaults.timeout = Number.isInteger(configuredTimeout) && configuredTimeout > 0
    ? configuredTimeout
    : 5000;
const MONGO_URI = process.env.BOOKING_MONGO_URI || process.env.MONGO_URI || 'mongodb://localhost:27017/booking_db';
const Application = mongoose.models.Application || mongoose.model('Application', new mongoose.Schema({
    id: { type: Number, required: true, unique: true },
    eventId: Number,
    eventTitle: String,
    company: String,
    userId: Number,
    quantity: Number,
    totalAmount: Number,
    status: String,
    transactionId: String,
    appliedAt: String,
    applicant: mongoose.Schema.Types.Mixed
}, { strict: true }));
let mongoReady = false;
const SERVICES = {
    internships: process.env.EVENT_SERVICE_URL || 'http://localhost:5002',
    payments: process.env.PAYMENT_SERVICE_URL || 'http://localhost:5004',
    notifications: process.env.NOTIFICATION_SERVICE_URL || 'http://localhost:5005',
    cv: process.env.CV_SERVICE_URL || 'http://localhost:5007'
};

app.get('/health', async (req, res) => {
    if (!mongoReady) return res.status(503).json({ service: 'application-service', status: 'down', storage: 'unavailable' });
    const applications = await Application.countDocuments();
    res.json({ service: 'application-service', status: 'ok', storage: 'mongodb', applications });
});

// Get applications (optionally filtered by userId)
app.get('/bookings', async (req, res) => {
    if (!mongoReady) return res.status(503).json({ error: 'Application storage unavailable' });
    const userId = req.query.userId;
    const eventId = req.query.eventId;
    const query = {};
    if (userId !== undefined) {
        const numericUserId = Number(userId);
        if (!Number.isInteger(numericUserId) || numericUserId < 1) {
            return res.status(400).json({ error: 'A valid userId is required' });
        }
        query.userId = numericUserId;
    }
    if (eventId !== undefined) {
        const numericEventId = Number(eventId);
        if (!Number.isInteger(numericEventId) || numericEventId < 1) {
            return res.status(400).json({ error: 'A valid eventId is required' });
        }
        query.eventId = numericEventId;
    }
    res.json(await Application.find(query).sort({ id: -1 }).lean());
});

// Submit an internship application
app.post('/bookings', async (req, res) => {
    const internshipId = Number(req.body.eventId);
    const userId = req.body.userId;
    const userRole = req.body.userRole;
    const quantity = Number(req.body.quantity || 1);
    const { paymentDetails } = req.body;
    const applicant = req.body.applicant || {};
    const fullName = String(applicant.fullName || '').trim();
    const email = String(applicant.email || '').trim();
    const phone = String(applicant.phone || '').trim();
    const location = String(applicant.location || '').trim();
    const skills = Array.isArray(applicant.skills)
        ? applicant.skills
        : String(applicant.skills || '')
            .split(',')
            .map((skill) => skill.trim())
            .filter(Boolean);
    const experience = String(applicant.experience || '').trim();
    const coverLetter = String(applicant.coverLetter || '').trim();
    const cvName = String(applicant.cvName || '').trim();
    const cvData = String(applicant.cvData || '').trim();
    const cvFileId = String(applicant.cvFileId || '').trim();

    if (!Number.isInteger(internshipId) || internshipId < 1) {
        return res.status(400).json({ error: 'A valid internship ID (eventId) is required' });
    }

    if (!userId) {
        return res.status(400).json({ error: 'A valid userId is required' });
    }

    // Only students can apply
    if (userRole === 'company') {
        return res.status(403).json({ error: 'Company accounts cannot apply for internships' });
    }

    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
        return res.status(400).json({ error: 'Quantity must be an integer between 1 and 10' });
    }

    if (!fullName || !email || !phone || !location || !experience || !coverLetter || !cvName) {
        return res.status(400).json({ error: 'Please complete all applicant details and upload a CV' });
    }

    if (!/\.pdf$/i.test(cvName)) {
        return res.status(400).json({ error: 'Only PDF CV files are accepted' });
    }

    if (cvFileId) {
        if (!mongoose.Types.ObjectId.isValid(cvFileId)) {
            return res.status(400).json({ error: 'Invalid CV file reference' });
        }
        try {
            await axios.get(`${SERVICES.cv}/profiles/me/cv/${cvFileId}`, {
                params: { userId: String(userId) }
            });
        } catch (err) {
            const status = err.response?.status === 404 ? 404 : 502;
            return res.status(status).json({ error: 'CV not found or not owned by this candidate' });
        }
    }

    if (cvData) {
        try {
            const base64 = cvData.replace(/^data:application\/pdf;base64,/, '');
            const bytes = Buffer.from(base64, 'base64');
            if (bytes.length > 5 * 1024 * 1024 || bytes.subarray(0, 5).toString('ascii') !== '%PDF-') {
                return res.status(400).json({ error: 'The uploaded CV is invalid or exceeds 5MB' });
            }
        } catch {
            return res.status(400).json({ error: 'The uploaded CV is invalid' });
        }
    }

    let reservationCreated = false;

    try {
        // Step 1: Fetch internship details
        const internshipResponse = await axios.get(`${SERVICES.internships}/internships/${internshipId}`);
        const internship = internshipResponse.data;

        // Step 2: Reserve a slot (saga - compensate on failure)
        await axios.patch(`${SERVICES.internships}/internships/${internshipId}/book`, { quantity });
        reservationCreated = true;
        
        // Helper to check Sri Lanka phone number
        const cleanPhone = String(phone).replace(/[\s\-\(\)]/g, '');
        const isLocalApplicant = cleanPhone.startsWith('+94') || cleanPhone.startsWith('94') || cleanPhone.startsWith('07') || cleanPhone.startsWith('011') || cleanPhone.startsWith('01') || cleanPhone.startsWith('03') || cleanPhone.startsWith('08') || cleanPhone.startsWith('09');
        const applicableFee = 0;

        // Step 3: Process verification fee payment
        const paymentResponse = await axios.post(`${SERVICES.payments}/payments/process`, {
            amount: applicableFee,
            paymentDetails
        });

        // Step 4: Save the application record
        if (!mongoReady) return res.status(503).json({ error: 'Application storage unavailable' });
        const applicationCount = await Application.countDocuments();
        const application = {
            id: applicationCount + 1,
            eventId: internshipId,
            eventTitle: internship.title,
            company: internship.company,
            userId,
            quantity,
            totalAmount: applicableFee,
            status: 'APPLIED',
            transactionId: paymentResponse.data.transactionId,
            appliedAt: new Date().toISOString(),
            applicant: {
                fullName,
                email,
                phone,
                location,
                skills,
                experience,
                coverLetter,
                cvName,
                cvFileId,
                cvStored: Boolean(cvFileId),
                cvMetadataStatus: cvFileId ? 'PERSISTED_PRIVATE_STORAGE' : 'VALIDATED_LEGACY_METADATA'
            }
        };
        await Application.create(application);

        // Step 5: Send a best-effort notification over synchronous HTTP.
        try {
            await axios.post(`${SERVICES.notifications}/notifications/send`, {
                userId,
                message: `Application submitted for "${internship.title}" at ${internship.company}. Status: APPLIED.`
            });
        } catch (notificationError) {
            console.warn('Application confirmed, but notification failed:', notificationError.message);
        }

        res.status(201).json(application);
    } catch (err) {
        // Compensating transaction: release the reserved slot
        if (reservationCreated) {
            try {
                await axios.patch(`${SERVICES.internships}/internships/${internshipId}/release`, { quantity });
            } catch (rollbackError) {
                console.error('Failed to release reserved slot during saga rollback:', rollbackError.message);
            }
        }

        const status = err.response?.status || 500;
        res.status(status).json({
            error: 'Application failed',
            details: err.response?.data?.error || err.message
        });
    }
});

mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 3000 })
    .then(() => {
        mongoReady = true;
        app.listen(PORT, () => console.log(`Application Service running on port ${PORT}`));
    })
    .catch((error) => {
        console.error('MongoDB unavailable. Refusing to start application service without persistent storage:', error.message);
        process.exit(1);
    });
