const nodemailer = require('nodemailer');

function createEmailService(environment = process.env) {
    const host = (environment.SMTP_HOST || '').trim();
    const from = (environment.SMTP_FROM || '').trim();
    const username = (environment.SMTP_USER || '').trim();
    const password = environment.SMTP_PASS || '';
    const hasPartialAuth = Boolean(username) !== Boolean(password);
    const port = Number(environment.SMTP_PORT || 587);
    const secure = environment.SMTP_SECURE === 'true';
    const configured = Boolean(host && from && Number.isInteger(port) && port > 0 && port <= 65535 && !hasPartialAuth);
    const transport = configured ? nodemailer.createTransport({
        host,
        port,
        secure,
        ...(username ? { auth: { user: username, pass: password } } : {}),
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000
    }) : null;

    return {
        configured,
        async send({ to, subject, text }) {
            if (!transport) throw new Error('SMTP delivery is not configured.');
            return transport.sendMail({ from, to, subject, text });
        },
        close() {
            transport?.close();
        }
    };
}

module.exports = createEmailService;
