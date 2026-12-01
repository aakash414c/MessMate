const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const verifier = path.join(__dirname, '..', 'scripts', 'verify-production.js');
const validEnvironment = {
    ...process.env,
    NODE_ENV: 'production',
    MONGODB_URI: 'mongodb+srv://messmate:encoded%21password@cluster0.mongodb.net/messplanner',
    QR_SIGNING_SECRET: 'q'.repeat(32),
    RAZORPAY_KEY_ID: 'rzp_live_example',
    RAZORPAY_KEY_SECRET: 'example-secret',
    VAPID_PUBLIC_KEY: '',
    VAPID_PRIVATE_KEY: '',
    BOOTSTRAP_ADMIN_USER_ID: '',
    BOOTSTRAP_ADMIN_PASSWORD: '',
    ALLOW_DEMO_PAYMENTS: 'false',
    MESSMATE_DEMO_MODE: 'false',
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

test('production verifier accepts an isolated simulated-payment demo deployment', () => {
    const result = verify({
        RAZORPAY_KEY_ID: '',
        RAZORPAY_KEY_SECRET: '',
        ALLOW_DEMO_PAYMENTS: 'true',
        MESSMATE_DEMO_MODE: 'true'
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
        MONGODB_URI: 'mongodb://messmate_app:encoded%21password@mongo:27017/messplanner?authSource=messplanner'
    });
    assert.equal(result.status, 0, result.stderr);
});

test('production verifier rejects local databases and partial optional credentials', () => {
    const result = verify({
        MONGODB_URI: 'mongodb://user:password@127.0.0.1:27017/messplanner',
        VAPID_PUBLIC_KEY: 'public-key',
        RAZORPAY_KEY_ID: 'rzp_test_placeholder'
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
            MONGODB_URI: 'mongodb://user:password@127.0.0.1:27017/messplanner'
        },
        encoding: 'utf8'
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /MONGODB_URI must point to a persistent database/);
    assert.doesNotMatch(result.stdout, /MongoDB connected/);
});
