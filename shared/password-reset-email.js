const sendPasswordResetEmail = async (email, code) => {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.PASSWORD_RESET_FROM || process.env.RESEND_FROM;
    if (!apiKey || !from) throw new Error('Password reset email is not configured');
    const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
            from,
            to: [email],
            subject: 'Your NexusEvent password reset code',
            text: `Your password reset code is ${code}. It expires in 10 minutes. If you did not request this, ignore this email.`,
            html: `<p>Your password reset code is:</p><p style="font-size:24px;font-weight:bold;letter-spacing:4px">${code}</p><p>It expires in 10 minutes. If you did not request this, ignore this email.</p>`
        })
    });
    if (!response.ok) throw new Error(`Email delivery failed (${response.status})`);
};

module.exports = { sendPasswordResetEmail };
