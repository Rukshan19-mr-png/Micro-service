const express = require('express');
const axios = require('axios');
const { buildMetrics } = require('./metrics');
const app = express();
app.use(express.json());

const PORT = process.env.PORT || 5006;
const configuredTimeout = Number(process.env.SERVICE_REQUEST_TIMEOUT_MS);
axios.defaults.timeout = Number.isInteger(configuredTimeout) && configuredTimeout > 0
  ? configuredTimeout
  : 5000;
const SERVICES = {
  internships: process.env.EVENT_SERVICE_URL || 'http://localhost:5002',
  applications: process.env.BOOKING_SERVICE_URL || 'http://localhost:5003'
};

app.get('/health', (req, res) => {
  res.json({ service: 'analytics-service', status: 'ok' });
});

app.get('/metrics', async (req, res) => {
  try {
    const [internshipsRes, applicationsRes] = await Promise.all([
      axios.get(`${SERVICES.internships}/internships`),
      axios.get(`${SERVICES.applications}/bookings`)
    ]);

    const internships = internshipsRes.data || [];
    const applications = applicationsRes.data || [];
    res.json(buildMetrics(internships, applications));
  } catch (err) {
    console.error('Error fetching analytics metrics:', err.message || err);
    res.status(502).json({ error: 'Unable to retrieve analytics metrics' });
  }
});

app.listen(PORT, () => console.log(`Analytics Service running on port ${PORT}`));
