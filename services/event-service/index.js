const express = require('express');
const app = express();
app.use(express.json());

function validateInternshipListing({ title, category, location, description, duration, workMode, stipend, deadline, skills, requiredSkills }) {
    const missing = [];
    if (!String(title || '').trim()) missing.push('title');
    if (!String(category || '').trim()) missing.push('category');
    if (!String(location || '').trim()) missing.push('location');
    if (String(description || '').trim().length < 40) missing.push('responsibilities (description of at least 40 characters)');
    if (!String(duration || '').trim()) missing.push('duration');
    if (!String(workMode || '').trim()) missing.push('work arrangement');
    if (!String(stipend || '').trim()) missing.push('stipend information (or explicitly state unpaid)');
    if (!deadline || Number.isNaN(Date.parse(deadline))) missing.push('application deadline');
    const requirements = Array.isArray(requiredSkills) && requiredSkills.length ? requiredSkills : skills;
    if (!Array.isArray(requirements) || requirements.length === 0 || requirements.some((skill) => !String(skill || '').trim())) {
        missing.push('required skills');
    }
    return missing;
}

const INTERNSHIPS = [
    { 
        id: 1, 
        title: 'Cloud Security & Middleware Intern', 
        company: 'BlueOrbit Labs',
        category: 'Backend', 
        price: 0, 
        isForeignCompany: false,
        location: 'Colombo, Sri Lanka',
        workMode: 'Online (Remote)',
        eligibleApplicants: 'Global (Foreign & Local)',
        stipend: 'LKR 120,000 / mo ($400 USD)',
        stipendCurrency: 'LKR',
        duration: '6 Months',
        country: 'Sri Lanka',
        city: 'Colombo',
        verified: false,
        featured: true,
        available: 8, 
        capacity: 8, 
        date: '2026-09-18', 
        skills: ['Java', 'Go', 'OAuth2', 'Kubernetes', 'Ballerina'], 
        description: 'Contribute to open-source API management and identity platform projects. Work remotely or from the Colombo office.',
        website: 'https://blueorbit.example',
        companyEmail: 'careers@blueorbit.example',
        companyPhone: '+94 11 000 0001',
        isVerifiedCompany: false
    },
    { 
        id: 2, 
        title: 'Full Stack Java & React Intern', 
        company: 'CedarPeak Software',
        category: 'Full Stack', 
        price: 0, 
        isForeignCompany: false,
        location: 'Colombo, Sri Lanka',
        workMode: 'Hybrid',
        eligibleApplicants: 'Local (Sri Lanka Only)',
        stipend: 'LKR 95,000 / mo',
        stipendCurrency: 'LKR',
        duration: '6 Months',
        country: 'Sri Lanka',
        city: 'Colombo',
        verified: false,
        featured: true,
        available: 12, 
        capacity: 15, 
        date: '2026-10-04', 
        skills: ['Java', 'Spring Boot', 'React', 'TypeScript', 'AWS'], 
        description: 'Build enterprise software platforms with modern microservices architecture and automated testing pipelines.',
        website: 'https://cedarpeak.example',
        companyEmail: 'careers@cedarpeak.example',
        companyPhone: '+94 11 000 0002',
        isVerifiedCompany: false
    },
    { 
        id: 3, 
        title: 'AI & Generative LLM Engineering Intern', 
        company: 'LumenField AI',
        category: 'AI/ML', 
        price: 0, 
        isForeignCompany: false,
        location: 'Colombo, Sri Lanka',
        workMode: 'Online (Remote)',
        eligibleApplicants: 'Global (Foreign & Local)',
        stipend: '$600 USD / mo (LKR 180,000)',
        stipendCurrency: 'USD',
        duration: '6 Months',
        country: 'Sri Lanka',
        city: 'Colombo',
        verified: false,
        featured: true,
        available: 5, 
        capacity: 5, 
        date: '2026-08-12', 
        skills: ['Python', 'PyTorch', 'LangChain', 'FastAPI', 'PostgreSQL'], 
        description: 'Design generative AI agent tools and predictive supply chain optimization engines for next-generation logistics and retail platforms.',
        website: 'https://lumenfield.example',
        companyEmail: 'careers@lumenfield.example',
        companyPhone: '+94 11 000 0003',
        isVerifiedCompany: false
    },
    { 
        id: 4, 
        title: 'Enterprise Cloud ERP Systems Intern', 
        company: 'Northstar Systems', 
        category: 'Backend', 
        price: 0, 
        isForeignCompany: false,
        location: 'Colombo, Sri Lanka',
        workMode: 'Onsite',
        eligibleApplicants: 'Local (Sri Lanka Only)',
        stipend: 'LKR 100,000 / mo',
        stipendCurrency: 'LKR',
        duration: '6 Months',
        country: 'Sri Lanka',
        city: 'Colombo',
        verified: false,
        featured: false,
        available: 6, 
        capacity: 6, 
        date: '2026-11-01', 
        skills: ['C#', '.NET Core', 'PL/SQL', 'Docker', 'Azure'], 
        description: 'Contribute to cloud native enterprise resource planning and asset management systems.',
        website: 'https://northstar.example',
        companyEmail: 'careers@northstar.example',
        companyPhone: '+94 11 000 0004',
        isVerifiedCompany: false
    },
    { 
        id: 5, 
        title: '5G Telecom Data Science & ML Intern', 
        company: 'SignalSpring Networks', 
        category: 'Data Science', 
        price: 0, 
        isForeignCompany: false,
        location: 'Colombo 02, Sri Lanka',
        workMode: 'Hybrid',
        eligibleApplicants: 'Local (Sri Lanka Only)',
        stipend: 'LKR 85,000 / mo',
        stipendCurrency: 'LKR',
        duration: '6 Months',
        country: 'Sri Lanka',
        city: 'Colombo',
        verified: false,
        featured: false,
        available: 4, 
        capacity: 4, 
        date: '2026-09-01', 
        skills: ['Python', 'Pandas', 'Spark', 'BigQuery', 'TensorFlow'], 
        description: 'Analyze mobile network telemetry, customer trends, and automated network optimization.',
        website: 'https://signalspring.example',
        companyEmail: 'careers@signalspring.example',
        companyPhone: '+94 11 000 0005',
        isVerifiedCompany: false
    },
    { 
        id: 6, 
        title: 'Dispatch Algorithm & Mobility Tech Intern', 
        company: 'Wayfinder Mobility', 
        category: 'Backend', 
        price: 0, 
        isForeignCompany: false,
        location: 'Colombo 05, Sri Lanka',
        workMode: 'Onsite',
        eligibleApplicants: 'Local (Sri Lanka Only)',
        stipend: 'LKR 90,000 / mo',
        stipendCurrency: 'LKR',
        duration: '6 Months',
        country: 'Sri Lanka',
        city: 'Colombo',
        verified: false,
        featured: true,
        available: 5, 
        capacity: 5, 
        date: '2026-09-15', 
        skills: ['Go', 'Redis', 'Kafka', 'PostGIS', 'Node.js'], 
        description: 'Optimize high-throughput fleet dispatch algorithms, spatial indexing, and routing systems.',
        website: 'https://wayfinder.example',
        companyEmail: 'careers@wayfinder.example',
        companyPhone: '+94 11 000 0006',
        isVerifiedCompany: false
    },
    { 
        id: 7, 
        title: 'Frontend UX & Micro-Frontends Intern', 
        company: 'PixelHarbor Studio', 
        category: 'Frontend', 
        price: 0, 
        isForeignCompany: false,
        location: 'Colombo, Sri Lanka',
        workMode: 'Online (Remote)',
        eligibleApplicants: 'Global (Foreign & Local)',
        stipend: '$450 USD / mo',
        stipendCurrency: 'USD',
        duration: '6 Months',
        country: 'Sri Lanka',
        city: 'Colombo',
        verified: false,
        featured: false,
        available: 7, 
        capacity: 7, 
        date: '2026-10-01', 
        skills: ['React', 'Next.js', 'Tailwind CSS', 'TypeScript', 'Jest'], 
        description: 'Build responsive web applications and reusable interface components for digital products. Remote candidates can work asynchronously.',
        website: 'https://pixelharbor.example',
        companyEmail: 'careers@pixelharbor.example',
        companyPhone: '+94 11 000 0007',
        isVerifiedCompany: false
    },
    { 
        id: 8, 
        title: 'Growth Tech & Full Stack Engineering Intern', 
        company: 'BrightPath Digital', 
        category: 'Full Stack', 
        price: 0, 
        isForeignCompany: false,
        location: 'Colombo, Sri Lanka',
        workMode: 'Online (Remote)',
        eligibleApplicants: 'Global (Foreign & Local)',
        stipend: 'LKR 110,000 / mo',
        stipendCurrency: 'LKR',
        duration: '6 Months',
        country: 'Sri Lanka',
        city: 'Colombo',
        verified: false,
        featured: false,
        available: 5, 
        capacity: 5, 
        date: '2026-08-30', 
        skills: ['Node.js', 'Vue.js', 'GraphQL', 'MongoDB', 'AWS Lambda'], 
        description: 'Develop analytics dashboards, marketing software, and web automation tools.',
        website: 'https://brightpath.example',
        companyEmail: 'careers@brightpath.example',
        companyPhone: '+94 11 000 0008',
        isVerifiedCompany: false
    },
    { 
        id: 9, 
        title: 'React Native Cross-Platform Mobile Intern', 
        company: 'MapleWorks Mobile', 
        category: 'Mobile', 
        price: 0, 
        isForeignCompany: false,
        location: 'Colombo 03, Sri Lanka',
        workMode: 'Hybrid',
        eligibleApplicants: 'Local (Sri Lanka Only)',
        stipend: 'LKR 85,000 / mo',
        stipendCurrency: 'LKR',
        duration: '6 Months',
        country: 'Sri Lanka',
        city: 'Colombo',
        verified: false,
        featured: false,
        available: 4, 
        capacity: 4, 
        date: '2026-09-10', 
        skills: ['React Native', 'TypeScript', 'Redux Toolkit', 'iOS/Android'], 
        description: 'Craft cross-platform mobile apps for leading client startups with slick animations and offline storage support.',
        website: 'https://mapleworks.example',
        companyEmail: 'careers@mapleworks.example',
        companyPhone: '+94 11 000 0009',
        isVerifiedCompany: false
    },
    { 
        id: 10, 
        title: 'Autonomous AI & Robotics Software Intern', 
        company: 'CopperKite Robotics', 
        category: 'AI/ML', 
        price: 0, 
        isForeignCompany: false,
        location: 'Trace Expert City, Colombo',
        workMode: 'Onsite',
        eligibleApplicants: 'Local (Sri Lanka Only)',
        stipend: 'LKR 105,000 / mo',
        stipendCurrency: 'LKR',
        duration: '6 Months',
        country: 'Sri Lanka',
        city: 'Colombo',
        verified: false,
        featured: true,
        available: 6, 
        capacity: 6, 
        date: '2026-10-15', 
        skills: ['Python', 'C++', 'OpenCV', 'ROS', 'Machine Learning'], 
        description: 'Work on cutting-edge autonomous vehicle navigation systems, smart agriculture robotics, and AI automation engines.',
        website: 'https://copperkite.example',
        companyEmail: 'careers@copperkite.example',
        companyPhone: '+94 11 000 0010',
        isVerifiedCompany: false
    },
    { 
        id: 11, 
        title: 'Fintech Payment Gateway Developer Intern', 
        company: 'WillowPay Systems', 
        category: 'Backend', 
        price: 0, 
        isForeignCompany: false,
        location: 'Colombo 04, Sri Lanka',
        workMode: 'Hybrid',
        eligibleApplicants: 'Local (Sri Lanka Only)',
        stipend: 'LKR 90,000 / mo',
        stipendCurrency: 'LKR',
        duration: '6 Months',
        country: 'Sri Lanka',
        city: 'Colombo',
        verified: false,
        featured: false,
        available: 5, 
        capacity: 5, 
        date: '2026-10-01', 
        skills: ['Node.js', 'Express', 'PCI-DSS', 'PostgreSQL', 'Redis'], 
        description: 'Integrate real-time QR payments, card processing pipelines, and banking API integrations compliant with Central Bank regulations.',
        website: 'https://willowpay.example',
        companyEmail: 'info@willowpay.example',
        companyPhone: '+94 11 000 0011',
        isVerifiedCompany: false
    },
    { 
        id: 12, 
        title: 'Cybersecurity Threat Analysis Intern', 
        company: 'Redwood Shield Labs', 
        category: 'CyberSecurity', 
        price: 0, 
        isForeignCompany: false,
        location: 'Colombo, Sri Lanka',
        workMode: 'Onsite',
        eligibleApplicants: 'Local (Sri Lanka Only)',
        stipend: 'LKR 95,000 / mo',
        stipendCurrency: 'LKR',
        duration: '6 Months',
        country: 'Sri Lanka',
        city: 'Colombo',
        verified: false,
        featured: false,
        available: 3, 
        capacity: 3, 
        date: '2026-09-25', 
        skills: ['SIEM', 'Python', 'Ethical Hacking', 'Network Security', 'Wireshark'], 
        description: 'Conduct security audits, vulnerability assessments, and incident response exercises for sample financial systems.',
        website: 'https://redwoodshield.example',
        companyEmail: 'careers@redwoodshield.example',
        companyPhone: '+94 11 000 0012',
        isVerifiedCompany: false
    },
    { 
        id: 13, 
        title: 'AI Research & Frontier Agent Systems Intern', 
        company: 'Meridian Cognitive Labs', 
        category: 'AI/ML', 
        price: 25, 
        isForeignCompany: true,
        location: 'London, UK / Global Remote',
        workMode: 'Online (Remote)',
        eligibleApplicants: 'Global (Foreign & Local)',
        stipend: '$1,200 USD / mo',
        stipendCurrency: 'USD',
        duration: '3 Months',
        country: 'United Kingdom',
        city: 'London',
        verified: false,
        featured: true,
        available: 10, 
        capacity: 10, 
        date: '2026-08-12', 
        skills: ['Python', 'PyTorch', 'JAX', 'Reinforcement Learning'], 
        description: 'Implement neural architectures, evaluate LLM reasoning bounds, and train agentic workflow loops with international research teams.',
        website: 'https://meridiancognitive.example',
        companyEmail: 'careers@meridiancognitive.example',
        companyPhone: '+44 20 0000 0013',
        isVerifiedCompany: false
    },
    { 
        id: 14, 
        title: 'Cloud Systems & Microservices Intern', 
        company: 'Juniper Ledger', 
        category: 'Backend', 
        price: 25, 
        isForeignCompany: true,
        location: 'Austin, TX, USA (Remote)',
        workMode: 'Online (Remote)',
        eligibleApplicants: 'Global (Foreign & Local)',
        stipend: '$1,100 USD / mo',
        stipendCurrency: 'USD',
        duration: '6 Months',
        country: 'United States',
        city: 'Austin',
        verified: false,
        featured: false,
        available: 4, 
        capacity: 4, 
        date: '2026-10-01', 
        skills: ['Ruby', 'Go', 'Distributed Systems', 'gRPC'], 
        description: 'Build foundational payment routing engines, fraud prevention pipelines, and API integrations for global merchants.',
        website: 'https://juniperledger.example',
        companyEmail: 'jobs@juniperledger.example',
        companyPhone: '+1 555 010 0014',
        isVerifiedCompany: false
    },
    { 
        id: 15, 
        title: 'Fintech Software Engineering Intern', 
        company: 'Meridian Market Systems', 
        category: 'Backend', 
        price: 0, 
        isForeignCompany: false,
        location: 'Colombo 10, Sri Lanka',
        workMode: 'Hybrid',
        eligibleApplicants: 'Global (Foreign & Local)',
        stipend: 'LKR 115,000 / mo',
        stipendCurrency: 'LKR',
        duration: '6 Months',
        country: 'Sri Lanka',
        city: 'Colombo',
        verified: false,
        featured: true,
        available: 6, 
        capacity: 8, 
        date: '2026-10-20', 
        skills: ['C++', 'Java', 'Market Data', 'Kafka', 'Linux'], 
        description: 'Engineer high-throughput financial market data feeds and trading infrastructure for a fictional technology team.',
        website: 'https://meridianmarkets.example',
        companyEmail: 'careers@meridianmarkets.example',
        companyPhone: '+44 20 0000 0015',
        isVerifiedCompany: false
    },
    { 
        id: 16, 
        title: 'Digital Telco Cloud & Kubernetes Intern', 
        company: 'CloudHearth Labs', 
        category: 'DevOps', 
        price: 0, 
        isForeignCompany: false,
        location: 'Colombo 03, Sri Lanka',
        workMode: 'Hybrid',
        eligibleApplicants: 'Local (Sri Lanka Only)',
        stipend: 'LKR 95,000 / mo',
        stipendCurrency: 'LKR',
        duration: '6 Months',
        country: 'Sri Lanka',
        city: 'Colombo',
        verified: false,
        featured: false,
        available: 5, 
        capacity: 6, 
        date: '2026-11-05', 
        skills: ['Kubernetes', 'CI/CD', 'Helm', 'Terraform', 'Prometheus'], 
        description: 'Deploy automated cloud-native pipelines, manage production container clusters, and implement GitOps observability.',
        website: 'https://cloudhearth.example',
        companyEmail: 'careers@cloudhearth.example',
        companyPhone: '+94 11 000 0016',
        isVerifiedCompany: false
    }
];

const db = require('./db');
const PORT = process.env.PORT || 5002;

const getInternships = async () => {
    if (db.isReady()) {
        const docs = await db.Internship.find().sort({ id: 1 }).lean();
        return docs;
    }
    throw new Error('Persistent internship storage is unavailable');
};

const findInternship = async (id) => {
    const numericId = Number(id);
    if (db.isReady()) {
        return await db.Internship.findOne({ id: numericId }).lean();
    }
    throw new Error('Persistent internship storage is unavailable');
};

app.get('/health', async (req, res) => {
    const list = await getInternships();
    res.json({
        service: 'internship-service',
        status: 'ok',
        storage: db.isReady() ? 'mongodb' : 'memory',
        internships: list.length
    });
});

// Get all internships with multi-criteria filters
app.get('/internships', async (req, res) => {
    const { category, search, workMode, applicantOrigin } = req.query;
    let results = await getInternships();

    if (category && category !== 'All') {
        results = results.filter((i) => i.category && i.category.toLowerCase() === category.toLowerCase());
    }

    if (workMode && workMode !== 'All') {
        results = results.filter((i) => i.workMode && i.workMode.toLowerCase().includes(workMode.toLowerCase()));
    }

    if (applicantOrigin === 'foreign') {
        results = results.filter((i) => (i.eligibleApplicants && i.eligibleApplicants.includes('Global')) || (i.workMode && i.workMode.includes('Online')));
    }

    if (search) {
        const q = search.toLowerCase();
        results = results.filter(
            (i) =>
                (i.title && i.title.toLowerCase().includes(q)) ||
                (i.company && i.company.toLowerCase().includes(q)) ||
                (i.location && i.location.toLowerCase().includes(q)) ||
                (i.workMode && i.workMode.toLowerCase().includes(q)) ||
                (i.skills || []).some((s) => s.toLowerCase().includes(q))
        );
    }

    res.json(results);
});

// Get single internship details
app.get('/internships/:id', async (req, res) => {
    const internship = await findInternship(req.params.id);
    if (!internship) return res.status(404).json({ error: 'Internship not found' });
    res.json(internship);
});

// Post a new internship (Company role only)
app.post('/internships', async (req, res) => {
    const { title, category, price, location, capacity, skills, requiredSkills, preferredSkills, description, companyName, officialWebsite, officialEmail, officialPhone, postedBy } = req.body;
    const company = companyName;
    const website = officialWebsite;
    const companyEmail = officialEmail;
    const companyPhone = officialPhone;
    
    if (!title || !company || !category || !location || !description || !website || !companyEmail || !companyPhone) {
        return res.status(400).json({ error: 'Company name, contact details, and an official website are required to publish an internship' });
    }

    const missingListingDetails = validateInternshipListing(req.body);
    if (missingListingDetails.length) {
        return res.status(400).json({
            error: 'Complete the internship listing before publishing',
            missingFields: missingListingDetails
        });
    }

    const currentList = await getInternships();
    const newId = currentList.length > 0 ? Math.max(...currentList.map(i => i.id || 0)) + 1 : 1;

    const newInternship = {
        id: newId,
        postedBy: Number.isInteger(Number(postedBy)) && Number(postedBy) > 0 ? Number(postedBy) : null,
        title,
        company,
        category,
        price: Number(price) || 0,
        location,
        available: Number(capacity) || 5,
        capacity: Number(capacity) || 5,
        date: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
        skills: Array.isArray(skills) ? skills : (skills ? String(skills).split(',').map(s => s.trim()) : []),
        requiredSkills: Array.isArray(requiredSkills) ? requiredSkills : (Array.isArray(skills) ? skills : (skills ? String(skills).split(',').map(s => s.trim()) : [])),
        preferredSkills: Array.isArray(preferredSkills) ? preferredSkills : [],
        duration: req.body.duration,
        workMode: req.body.workMode,
        stipend: req.body.stipend,
        deadline: new Date(req.body.deadline).toISOString(),
        description,
        website: website || '',
        companyEmail: companyEmail || '',
        companyPhone: companyPhone || '',
        isVerifiedCompany: false
    };

    if (db.isReady()) {
        const doc = await db.Internship.create(newInternship);
        return res.status(201).json(doc);
    }

    INTERNSHIPS.push(newInternship);
    res.status(201).json(newInternship);
});

// Reserve a slot (Called by Booking/Application Service)
app.patch('/internships/:id/book', async (req, res) => {
    const quantity = Number(req.body.quantity || 1);
    const numericId = Number(req.params.id);

    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
        return res.status(400).json({ error: 'Quantity must be an integer between 1 and 10' });
    }

    if (db.isReady()) {
        const doc = await db.Internship.findOne({ id: numericId });
        if (!doc) return res.status(404).json({ error: 'Internship not found' });
        if (doc.available < quantity) {
            return res.status(409).json({ error: 'Not enough slots available', available: doc.available });
        }
        doc.available -= quantity;
        await doc.save();
        return res.json({ success: true, internship: doc, reserved: quantity, remaining: doc.available });
    }

    const internship = INTERNSHIPS.find((item) => item.id === numericId);
    if (!internship) return res.status(404).json({ error: 'Internship not found' });
    if (internship.available < quantity) {
        return res.status(409).json({ error: 'Not enough slots available', available: internship.available });
    }
    internship.available -= quantity;
    res.json({ success: true, internship, reserved: quantity, remaining: internship.available });
});

// Roll back availability if another service fails after reservation.
app.patch('/internships/:id/release', async (req, res) => {
    const quantity = Number(req.body.quantity || 1);
    const numericId = Number(req.params.id);

    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
        return res.status(400).json({ error: 'Quantity must be an integer between 1 and 10' });
    }

    if (db.isReady()) {
        const doc = await db.Internship.findOne({ id: numericId });
        if (!doc) return res.status(404).json({ error: 'Internship not found' });
        doc.available = Math.min(doc.capacity, doc.available + quantity);
        await doc.save();
        return res.json({ success: true, internship: doc, released: quantity, remaining: doc.available });
    }

    const internship = INTERNSHIPS.find((item) => item.id === numericId);
    if (!internship) return res.status(404).json({ error: 'Internship not found' });
    internship.available = Math.min(internship.capacity, internship.available + quantity);
    res.json({ success: true, internship, released: quantity, remaining: internship.available });
});

db.initDb(INTERNSHIPS).then((ready) => {
    if (!ready) process.exit(1);
    app.listen(PORT, () => console.log(`Internship Service running on port ${PORT}`));
});

