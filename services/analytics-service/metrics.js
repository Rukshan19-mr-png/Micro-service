function buildMetrics(internships, applications) {
    return {
        totalInternships: internships.length,
        openSlots: internships.reduce((sum, internship) => sum + (internship.available || 0), 0),
        activeCompanies: new Set(internships.map((internship) => internship.company)).size,
        totalApplications: applications.length,
        totalStudents: new Set(applications.map((application) => application.userId)).size
    };
}

module.exports = { buildMetrics };
