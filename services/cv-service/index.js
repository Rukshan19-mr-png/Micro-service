const express = require('express');
const mongoose = require('mongoose');
const pdfParse = require('pdf-parse');
const { validatePdfPayload, extractSuggestedData } = require('./helpers');

const app = express();
app.use(express.json({ limit: '6mb' }));

const PORT = process.env.PORT || 5007;
const MONGO_URI = process.env.CV_MONGO_URI || process.env.MONGO_URI || 'mongodb://localhost:27017/cv_db';

const CVMetadata = mongoose.models.CVMetadata || mongoose.model('CVMetadata', new mongoose.Schema({
    candidateId: { type: Number, required: true, index: true },
    originalName: { type: String, required: true },
    mimeType: { type: String, default: 'application/pdf' },
    fileSize: { type: Number, required: true },
    gridFsId: { type: mongoose.Schema.Types.ObjectId, required: true },
    processingStatus: {
        type: String,
        enum: ['processing', 'ready', 'failed'],
        default: 'processing'
    },
    suggestedData: { type: mongoose.Schema.Types.Mixed, default: {} },
    extractedTextLength: { type: Number, default: 0 },
    processingError: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now }
}, { strict: true }));

const CandidateProfile = mongoose.models.CandidateProfile || mongoose.model('CandidateProfile', new mongoose.Schema({
    candidateId: { type: Number, required: true, unique: true },
    fullName: { type: String, default: '' },
    education: { type: [String], default: [] },
    skills: { type: [String], default: [] },
    projects: { type: [String], default: [] },
    experience: { type: [String], default: [] },
    confirmedAt: { type: Date, default: null },
    updatedAt: { type: Date, default: Date.now }
}, { strict: true }));

function requireCandidateId(req, res) {
    const userId = Number(req.query.userId);
    if (!Number.isInteger(userId) || userId < 1) {
        res.status(401).json({ error: 'A valid authenticated candidate is required' });
        return null;
    }
    return userId;
}

app.get('/health', (req, res) => {
    const ready = mongoose.connection.readyState === 1;
    res.status(ready ? 200 : 503).json({
        service: 'cv-service',
        status: ready ? 'ok' : 'down',
        storage: ready ? 'mongodb-gridfs' : 'unavailable'
    });
});

app.post('/profiles/me/cv', async (req, res) => {
    const candidateId = requireCandidateId(req, res);
    if (!candidateId) return;

    const validation = validatePdfPayload(req.body);
    if (!validation.valid) {
        return res.status(validation.status).json({ error: validation.error });
    }

    let bucket;
    try {
        bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'candidate-cvs' });
        const upload = bucket.openUploadStream(String(req.body.fileName).trim(), {
            metadata: { candidateId, mimeType: 'application/pdf' },
            contentType: 'application/pdf'
        });
        upload.end(validation.bytes);

        const gridFsId = await new Promise((resolve, reject) => {
            upload.once('finish', () => resolve(upload.id));
            upload.once('error', reject);
        });

        const metadata = await CVMetadata.create({
            candidateId,
            originalName: String(req.body.fileName).trim(),
            mimeType: 'application/pdf',
            fileSize: validation.bytes.length,
            gridFsId,
            processingStatus: 'processing'
        });

        try {
            const parsed = await pdfParse(validation.bytes);
            const suggestedData = extractSuggestedData(parsed.text);
            metadata.processingStatus = 'ready';
            metadata.suggestedData = suggestedData;
            metadata.extractedTextLength = String(parsed.text || '').length;
            await metadata.save();
        } catch (error) {
            metadata.processingStatus = 'failed';
            metadata.processingError = 'PDF text extraction failed';
            await metadata.save();
        }

        res.status(201).json({
            cvId: String(metadata._id),
            originalName: metadata.originalName,
            fileSize: metadata.fileSize,
            processingStatus: metadata.processingStatus,
            suggestedData: metadata.suggestedData,
            message: metadata.processingStatus === 'ready'
                ? 'CV uploaded and suggested data extracted. Review and confirm before saving.'
                : 'CV uploaded, but text extraction failed. Candidate review is still available.'
        });
    } catch (error) {
        console.error('CV upload failed:', error.message);
        res.status(500).json({ error: 'CV upload failed' });
    }
});

app.get('/profiles/me/cv', async (req, res) => {
    const candidateId = requireCandidateId(req, res);
    if (!candidateId) return;

    const cv = await CVMetadata.find({ candidateId }).sort({ createdAt: -1 }).lean();
    res.json(cv.map((item) => ({
        cvId: String(item._id),
        originalName: item.originalName,
        fileSize: item.fileSize,
        mimeType: item.mimeType,
        processingStatus: item.processingStatus,
        suggestedData: item.suggestedData,
        createdAt: item.createdAt
    })));
});

app.get('/profiles/me/cv/:cvId', async (req, res) => {
    const candidateId = requireCandidateId(req, res);
    if (!candidateId) return;
    if (!mongoose.Types.ObjectId.isValid(req.params.cvId)) {
        return res.status(404).json({ error: 'CV not found' });
    }
    const metadata = await CVMetadata.findOne({ _id: req.params.cvId, candidateId }).lean();
    if (!metadata) return res.status(404).json({ error: 'CV not found or not owned by this candidate' });
    res.json({
        cvId: String(metadata._id),
        originalName: metadata.originalName,
        fileSize: metadata.fileSize,
        processingStatus: metadata.processingStatus
    });
});

app.get('/profiles/me/cv/:cvId/download', async (req, res) => {
    const candidateId = requireCandidateId(req, res);
    if (!candidateId) return;

    if (!mongoose.Types.ObjectId.isValid(req.params.cvId)) {
        return res.status(404).json({ error: 'CV not found' });
    }
    const metadata = await CVMetadata.findOne({ _id: req.params.cvId, candidateId }).lean();
    if (!metadata) return res.status(404).json({ error: 'CV not found or not owned by this candidate' });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${metadata.originalName.replace(/[^A-Za-z0-9_.-]/g, '_')}"`);
    const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'candidate-cvs' });
    bucket.openDownloadStream(metadata.gridFsId).on('error', () => {
        res.status(404).json({ error: 'CV file not found' });
    }).pipe(res);
});

app.get('/profiles/me', async (req, res) => {
    const candidateId = requireCandidateId(req, res);
    if (!candidateId) return;

    const profile = await CandidateProfile.findOne({ candidateId }).lean();
    res.json(profile ? {
        candidateId: profile.candidateId,
        fullName: profile.fullName,
        education: profile.education,
        skills: profile.skills,
        projects: profile.projects,
        experience: profile.experience,
        confirmedAt: profile.confirmedAt
    } : {
        candidateId,
        fullName: '',
        education: [],
        skills: [],
        projects: [],
        experience: [],
        confirmedAt: null
    });
});

app.patch('/profiles/me', async (req, res) => {
    const candidateId = requireCandidateId(req, res);
    if (!candidateId) return;

    const toStringList = (value) => Array.isArray(value)
        ? [...new Set(value.map((item) => String(item).trim()).filter(Boolean))]
        : [];

    const update = {
        candidateId,
        fullName: typeof req.body.fullName === 'string' ? req.body.fullName.trim().slice(0, 200) : '',
        education: toStringList(req.body.education).slice(0, 50),
        skills: toStringList(req.body.skills).slice(0, 100),
        projects: toStringList(req.body.projects).slice(0, 50),
        experience: toStringList(req.body.experience).slice(0, 50),
        confirmedAt: new Date(),
        updatedAt: new Date()
    };

    const profile = await CandidateProfile.findOneAndUpdate(
        { candidateId },
        { $set: update },
        { upsert: true, new: true }
    ).lean();

    res.json({
        candidateId: profile.candidateId,
        fullName: profile.fullName,
        education: profile.education,
        skills: profile.skills,
        projects: profile.projects,
        experience: profile.experience,
        confirmedAt: profile.confirmedAt
    });
});

mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 3000 })
    .then(() => app.listen(PORT, () => console.log(`CV Service running on port ${PORT}`)))
    .catch((error) => {
        console.error('MongoDB unavailable. Refusing to start CV service:', error.message);
        process.exit(1);
    });
