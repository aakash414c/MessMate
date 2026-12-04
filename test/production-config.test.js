const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const verifier = path.join(__dirname, '..', 'scripts', 'verify-production.js');
function authenticatedMongoUri(protocol, host, query = '') {
    const uri = new URL(`${protocol}//${host}/messplanner${query}`);
    uri.username = 'test-user';
    uri.password = 'test-password';
    return uri.toString();
}

const validEnvironment = {
    ...process.env,
    NODE_ENV: 'production',
    MONGODB_URI: authenticatedMongoUri('mongodb+srv:', 'cluster.example.invalid'),
    QR_SIGNING_SECRET: 'q'.repeat(32),
    SMTP_HOST: 'smtp.example.invalid',
    SMTP_PORT: '587',
    SMTP_SECURE: 'false',
    SMTP_FROM: 'messmate@example.invalid',
    SMTP_USER: 'placeholder-user',
    SMTP_PASS: 'placeholder-password',
    RAZORPAY_KEY_ID: ['rzp', 'live', 'example'].join('_'),
    RAZORPAY_KEY_SECRET: 'test-secret-placeholder',
    VAPID_PUBLIC_KEY: '',
    VAPID_PRIVATE_KEY: '',
    BOOTSTRAP_ADMIN_USER_ID: '',
    BOOTSTRAP_ADMIN_PASSWORD: '',
    ALLOW_DEMO_PAYMENTS: 'false',
    MESSMATE_DEMO_MODE: 'false',
    ALLOW_LATE_BOOKINGS: 'false',
    MESSMATE_PUBLIC_URL: ''
};

function verify(overrides = {}) {
    return spawnSync(process.execPath, [verifier], {
        cwd: path.join(__dirname, '..'),
        env: { ...validEnvironment, ...overrides },
        encoding: 'utf8'
    });
}

test('production verifier accepts a complete production environment', () => {
    const result = verify();
    assert.equal(result.status, 0, result.stderr);
});

test('production verifier requires complete SMTP settings and paired credentials', () => {
    const missingHost = verify({ SMTP_HOST: '' });
    assert.equal(missingHost.status, 1);
    assert.match(missingHost.stderr, /SMTP_HOST is required/);

    const partialCredentials = verify({ SMTP_PASS: '' });
    assert.equal(partialCredentials.status, 1);
    assert.match(partialCredentials.stderr, /both SMTP_USER and SMTP_PASS/);
});

test('production verifier accepts an isolated simulated-payment demo deployment', () => {
    const result = verify({
        RAZORPAY_KEY_ID: '',
        RAZORPAY_KEY_SECRET: '',
        ALLOW_DEMO_PAYMENTS: 'true',
        MESSMATE_DEMO_MODE: 'true',
        ALLOW_LATE_BOOKINGS: 'true'
    });
    assert.equal(result.status, 0, result.stderr);
});

test('production verifier rejects Razorpay credentials in simulated demo mode', () => {
    const result = verify({
        ALLOW_DEMO_PAYMENTS: 'true',
        MESSMATE_DEMO_MODE: 'true'
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /must not be configured in simulated demo mode/);
});

test('production verifier rejects late bookings on the live-payment service', () => {
    const result = verify({ ALLOW_LATE_BOOKINGS: 'true' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /permitted only in simulated demo mode/);
});

test('production verifier requires simulated payments to be enabled in demo mode', () => {
    const result = verify({
        ALLOW_DEMO_PAYMENTS: 'false',
        MESSMATE_DEMO_MODE: 'true'
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /requires ALLOW_DEMO_PAYMENTS=true/);
});

test('production verifier accepts the authenticated Docker database service URI', () => {
    const result = verify({
        MONGODB_URI: authenticatedMongoUri('mongodb:', 'mongo:27017', '?authSource=messplanner')
    });
    assert.equal(result.status, 0, result.stderr);
});

test('production verifier rejects local databases and partial optional credentials', () => {
    const result = verify({
        MONGODB_URI: authenticatedMongoUri('mongodb:', '127.0.0.1:27017'),
        VAPID_PUBLIC_KEY: 'public-key',
        RAZORPAY_KEY_ID: 'placeholder-test-key'
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /not localhost/);
    assert.match(result.stderr, /both VAPID keys/);
    assert.match(result.stderr, /must be a live Razorpay key/);
});

test('production verifier rejects partial bootstrap credentials and demo payments', () => {
    const result = verify({
        BOOTSTRAP_ADMIN_USER_ID: 'admin-user',
        ALLOW_DEMO_PAYMENTS: 'true'
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /both bootstrap admin values/);
    assert.match(result.stderr, /MESSMATE_DEMO_MODE=true/);
});

test('production launcher stops before application startup when verification fails', () => {
    const result = spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'start-production.js')], {
        cwd: path.join(__dirname, '..'),
        env: {
            ...validEnvironment,
            QR_SIGNING_SECRET: ''
        },
        encoding: 'utf8'
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /QR_SIGNING_SECRET is required/);
    assert.doesNotMatch(result.stdout, /MessMate listening/);
});

test('direct production server startup also rejects a local database URI', () => {
    const result = spawnSync(process.execPath, [path.join(__dirname, '..', 'server.js')], {
        cwd: path.join(__dirname, '..'),
        env: {
            ...validEnvironment,
            MONGODB_URI: authenticatedMongoUri('mongodb:', '127.0.0.1:27017')
        },
        encoding: 'utf8'
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /MONGODB_URI must point to a persistent database/);
    assert.doesNotMatch(result.stdout, /MongoDB connected/);
});
