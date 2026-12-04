require('dotenv').config();

function validateProductionEnvironment(environment = process.env) {
    const errors = [];
    const demoMode = environment.MESSMATE_DEMO_MODE === 'true';
    const required = ['MONGODB_URI', 'QR_SIGNING_SECRET', 'SMTP_HOST', 'SMTP_FROM', 'SMTP_PORT'];
    if (!demoMode) required.push('RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET');

    for (const name of required) {
        if (!environment[name]?.trim()) errors.push(`${name} is required.`);
    }

    if (environment.NODE_ENV !== 'production') errors.push('Set NODE_ENV=production.');
    if (environment.MESSMATE_DEMO_MODE && !['true', 'false'].includes(environment.MESSMATE_DEMO_MODE)) {
        errors.push('MESSMATE_DEMO_MODE must be true or false.');
    }
    if (environment.ALLOW_LATE_BOOKINGS && !['true', 'false'].includes(environment.ALLOW_LATE_BOOKINGS)) {
        errors.push('ALLOW_LATE_BOOKINGS must be true or false.');
    }
    if (environment.ALLOW_LATE_BOOKINGS === 'true' && !demoMode) {
        errors.push('ALLOW_LATE_BOOKINGS=true is permitted only in simulated demo mode.');
    }
    if (environment.SMTP_HOST && (/\s/.test(environment.SMTP_HOST) || /^smtp(s)?:\/\//i.test(environment.SMTP_HOST))) {
        errors.push('SMTP_HOST must be a hostname without a protocol or whitespace.');
    }
    if (environment.SMTP_FROM && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(environment.SMTP_FROM)) {
        errors.push('SMTP_FROM must be a valid email address.');
    }
    const smtpPort = Number(environment.SMTP_PORT);
    if (environment.SMTP_PORT && (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535)) {
        errors.push('SMTP_PORT must be an integer between 1 and 65535.');
    }
    if (environment.SMTP_SECURE && !['true', 'false'].includes(environment.SMTP_SECURE)) {
        errors.push('SMTP_SECURE must be true or false.');
    }
    if (environment.SMTP_PORT === '465' && environment.SMTP_SECURE !== 'true') {
        errors.push('SMTP_SECURE=true is required when SMTP_PORT=465.');
    }
    if (Boolean(environment.SMTP_USER) !== Boolean(environment.SMTP_PASS)) {
        errors.push('Set both SMTP_USER and SMTP_PASS, or leave both empty.');
    }

    if (demoMode) {
        if (environment.ALLOW_DEMO_PAYMENTS !== 'true') {
            errors.push('MESSMATE_DEMO_MODE=true requires ALLOW_DEMO_PAYMENTS=true.');
        }
        if (environment.RAZORPAY_KEY_ID || environment.RAZORPAY_KEY_SECRET) {
            errors.push('Razorpay credentials must not be configured in simulated demo mode.');
        }
    } else {
        if (environment.RAZORPAY_KEY_ID && !/^rzp_live_[A-Za-z0-9]+$/.test(environment.RAZORPAY_KEY_ID)) {
            errors.push('RAZORPAY_KEY_ID must be a live Razorpay key.');
        }
        if (environment.ALLOW_DEMO_PAYMENTS === 'true') {
            errors.push('ALLOW_DEMO_PAYMENTS must not be true in production unless MESSMATE_DEMO_MODE=true.');
        }
    }

    const mongoUri = environment.MONGODB_URI || '';
    if (mongoUri && !/^mongodb(?:\+srv)?:\/\//i.test(mongoUri)) {
        errors.push('MONGODB_URI must use mongodb:// or mongodb+srv://.');
    } else if (mongoUri) {
        try {
            const parsed = new URL(mongoUri);
            const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
            if (!hostname || !parsed.pathname || parsed.pathname === '/' || !parsed.username || !parsed.password) {
                errors.push('MONGODB_URI must include a host, database name, and authenticated credentials.');
            }
            if (['localhost', '127.0.0.1', '::1', '0.0.0.0'].includes(hostname)) {
                errors.push('MONGODB_URI must point to a persistent database, not localhost.');
            }
        } catch {
            errors.push('MONGODB_URI is not a valid MongoDB connection URI.');
        }
    }

    const qrSecret = environment.QR_SIGNING_SECRET || '';
    if (qrSecret && Buffer.byteLength(qrSecret, 'utf8') < 32) {
        errors.push('QR_SIGNING_SECRET must contain at least 32 bytes.');
    }

    if (Boolean(environment.VAPID_PUBLIC_KEY) !== Boolean(environment.VAPID_PRIVATE_KEY)) {
        errors.push('Set both VAPID keys or leave both empty.');
    }

    if (Boolean(environment.BOOTSTRAP_ADMIN_USER_ID) !== Boolean(environment.BOOTSTRAP_ADMIN_PASSWORD)) {
        errors.push('Set both bootstrap admin values or leave both empty.');
    }

    if (environment.BOOTSTRAP_ADMIN_USER_ID && !/^[A-Za-z0-9_-]{4,32}$/.test(environment.BOOTSTRAP_ADMIN_USER_ID)) {
        errors.push('BOOTSTRAP_ADMIN_USER_ID must be 4-32 letters, digits, underscores, or hyphens.');
    }

    const bootstrapPassword = environment.BOOTSTRAP_ADMIN_PASSWORD || '';
    if (bootstrapPassword && (
        bootstrapPassword.length < 12 ||
        bootstrapPassword.length > 200 ||
        !/[a-z]/.test(bootstrapPassword) ||
        !/[A-Z]/.test(bootstrapPassword) ||
        !/\d/.test(bootstrapPassword) ||
        !/[^A-Za-z0-9]/.test(bootstrapPassword)
    )) {
        errors.push('BOOTSTRAP_ADMIN_PASSWORD must be 12-200 characters and include upper/lowercase letters, a number, and a symbol.');
    }

    const publicUrl = environment.MESSMATE_PUBLIC_URL;
    if (publicUrl) {
        try {
            const parsed = new URL(publicUrl);
            if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
                errors.push('MESSMATE_PUBLIC_URL must be an HTTPS origin without a path, query, or credentials.');
            }
        } catch {
            errors.push('MESSMATE_PUBLIC_URL must be a valid HTTPS origin.');
        }
    }

    return errors;
}

if (require.main === module) {
    const errors = validateProductionEnvironment();
    if (errors.length) {
        console.error('Production verification failed:');
        for (const error of errors) console.error(`- ${error}`);
        process.exit(1);
    }
    console.log('Production environment configuration passed validation.');
}

module.exports = validateProductionEnvironment;
