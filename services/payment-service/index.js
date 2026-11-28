const express = require('express');
const app = express();
app.use(express.json());

const PORT = process.env.PORT || 5004;
const payments = [];

app.get('/health', (req, res) => {
    res.json({ service: 'payment-service', status: 'ok', payments: payments.length });
});

app.post('/payments/process', (req, res) => {
    const payment = {
        status: 'SUCCESS',
        transactionId: 'FREE_' + Date.now().toString(36).toUpperCase(),
        amount: 0,
        cardLast4: 'FREE',
        processedAt: new Date().toISOString()
    };
    payments.push(payment);

    res.json(payment);
});

app.listen(PORT, () => console.log(`Payment Service running on port ${PORT}`));
