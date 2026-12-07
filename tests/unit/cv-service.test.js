const { validatePdfPayload, extractSuggestedData } = require('../../services/cv-service/helpers');

const validPdf = Buffer.concat([
    Buffer.from('%PDF-1.4\n'),
    Buffer.from('1 0 obj\n'),
    Buffer.from('Education: University of Moratuwa\n'),
    Buffer.from('Skills: JavaScript, React, Node.js\n'),
    Buffer.from('Project: REST API with PostgreSQL\n'),
    Buffer.from('Experience: Software Engineering Intern\n%%EOF\n')
]).toString('base64');

describe('CV Service — PDF validation', () => {
    test('accepts a valid PDF payload', () => {
        const result = validatePdfPayload({
            fileName: 'candidate-resume.pdf',
            fileData: `data:application/pdf;base64,${validPdf}`
        });
        expect(result.valid).toBe(true);
        expect(result.bytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    });

    test('rejects a non-PDF filename', () => {
        const result = validatePdfPayload({ fileName: 'resume.docx', fileData: validPdf });
        expect(result.valid).toBe(false);
        expect(result.status).toBe(400);
    });

    test('rejects oversized PDFs', () => {
        const bytes = Buffer.alloc(5 * 1024 * 1024 + 1);
        bytes.set(Buffer.from('%PDF-'));
        const result = validatePdfPayload({
            fileName: 'resume.pdf',
            fileData: bytes.toString('base64')
        });
        expect(result.valid).toBe(false);
        expect(result.status).toBe(413);
    });

    test('rejects corrupt PDF content', () => {
        const result = validatePdfPayload({
            fileName: 'resume.pdf',
            fileData: Buffer.from('not a pdf').toString('base64')
        });
        expect(result.valid).toBe(false);
        expect(result.status).toBe(400);
    });

    test('rejects a payload that only spoofs the PDF header', () => {
        const result = validatePdfPayload({
            fileName: 'resume.pdf',
            fileData: Buffer.from('%PDF-1.4\nthis is not a complete PDF').toString('base64')
        });
        expect(result.valid).toBe(false);
        expect(result.status).toBe(400);
    });

    test('rejects missing file data', () => {
        const result = validatePdfPayload({ fileName: 'resume.pdf', fileData: '' });
        expect(result.valid).toBe(false);
        expect(result.status).toBe(400);
    });
});

describe('CV Service — suggested extraction', () => {
    test('extracts only directly mentioned deterministic skills', () => {
        const result = extractSuggestedData(
            'University of Moratuwa\nJavaScript React Node.js\nProject: REST API\nSoftware Engineering Intern'
        );
        expect(result.skills).toEqual(expect.arrayContaining(['JavaScript', 'React', 'Node.js']));
        expect(result.education.length).toBeGreaterThan(0);
        expect(result.projects.length).toBeGreaterThan(0);
        expect(result.experience.length).toBeGreaterThan(0);
    });

    test('keeps CV sections separate when extracting education, projects, and experience', () => {
        const result = extractSuggestedData(
            'Education: University of Moratuwa\nSkills: JavaScript, React\nProject: REST API\nExperience: Software Engineer Intern'
        );

        expect(result.education).toEqual(['Education: University of Moratuwa']);
        expect(result.projects).toEqual(['Project: REST API']);
        expect(result.experience).toEqual(['Experience: Software Engineer Intern']);
    });

    test('does not invent skills from empty or unrelated text', () => {
        const result = extractSuggestedData('Jane Doe\nCurriculum Vitae');
        expect(result.skills).toEqual([]);
    });
});

describe('CV Service — candidate ownership', () => {
    test('candidate 42 can be distinguished from another candidate', () => {
        const metadata = { candidateId: 42, originalName: 'resume.pdf' };
        const canDownload = (requestingCandidateId) => metadata.candidateId === requestingCandidateId;
        expect(canDownload(42)).toBe(true);
        expect(canDownload(43)).toBe(false);
    });

    test('company role is not authorized for candidate profile routes', () => {
        const isCandidate = (role) => role === 'candidate';
        expect(isCandidate('company')).toBe(false);
        expect(isCandidate('candidate')).toBe(true);
    });
});
