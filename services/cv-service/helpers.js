const SKILLS = [
    'JavaScript', 'TypeScript', 'React', 'Node.js', 'Express', 'Python', 'Java',
    'C#', '.NET', 'Go', 'Rust', 'Docker', 'Kubernetes', 'AWS', 'Azure',
    'PostgreSQL', 'MongoDB', 'Redis', 'SQL', 'Git', 'HTML', 'CSS', 'Tailwind',
    'PyTorch', 'TensorFlow', 'FastAPI', 'Spring Boot', 'GraphQL', 'REST'
];

function validatePdfPayload({ fileName, fileData }) {
    if (!fileName || !/\.pdf$/i.test(String(fileName).trim())) {
        return { valid: false, status: 400, error: 'Only PDF CV files are accepted' };
    }
    if (!fileData || typeof fileData !== 'string') {
        return { valid: false, status: 400, error: 'CV file data is required' };
    }

    const base64 = fileData.replace(/^data:application\/pdf;base64,/i, '');
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(base64) || base64.length % 4 !== 0) {
        return { valid: false, status: 400, error: 'Invalid Base64 PDF data' };
    }

    const bytes = Buffer.from(base64, 'base64');
    if (bytes.length > 5 * 1024 * 1024) {
        return { valid: false, status: 413, error: 'CV exceeds the 5MB size limit' };
    }
    // A filename and five-byte header are not enough to establish that the
    // payload is a PDF. Require a PDF header near the beginning and an EOF
    // marker near the end before passing it to the parser or GridFS.
    const header = bytes.subarray(0, Math.min(bytes.length, 1024)).toString('latin1');
    const trailer = bytes.subarray(Math.max(0, bytes.length - 2048)).toString('latin1');
    if (!/^%PDF-\d\.\d/.test(header) || !/%%EOF\s*$/.test(trailer.trimEnd())) {
        return { valid: false, status: 400, error: 'The uploaded file is not a valid PDF' };
    }
    return { valid: true, bytes };
}

function extractSuggestedData(text) {
    const safeText = String(text || '')
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((line) => line.replace(/[^\S ]+/g, ' ').trim())
        .filter(Boolean)
        .join('\n');
    const foundSkills = SKILLS.filter((skill) => {
        const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`\\b${escaped}\\b`, 'i').test(safeText);
    });

    const lines = safeText.split('\n');
    const education = lines.filter((line) =>
        /\b(university|college|institute|bachelor|bsc|msc|degree|diploma)\b/i.test(line)
    ).slice(0, 5);
    const experience = lines.filter((line) =>
        /\b(intern|developer|engineer|analyst|experience|worked|responsible)\b/i.test(line)
    ).slice(0, 5);
    const projects = lines.filter((line) =>
        /\b(project|github|repository|built|developed|implemented)\b/i.test(line)
    ).slice(0, 5);

    return {
        skills: foundSkills,
        education,
        projects,
        experience
    };
}

module.exports = { validatePdfPayload, extractSuggestedData, SKILLS };
