const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { SMTPServer } = require('smtp-server');

const PORT = 3101;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const QR_SIGNING_SECRET = 'messmate-integration-test-qr-secret-32-bytes';
let server;
let smtpServer;
const loginCookies = new Map();
const receivedEmails = [];

function testEmailForUser(userId) {
    return `messmate-${Buffer.from(userId).toString('hex')}@example.test`;
}

function latestOtp(email) {
    const message = [...receivedEmails].reverse().find(item => item.to.includes(email));
    assert.ok(message, `Expected a verification email for ${email}`);
    const match = /verification code is (\d{6})/i.exec(message.text);
    assert.ok(match, 'Expected a six-digit verification code in the email');
    return match[1];
}

async function login(userId, type) {
    const key = `${userId}:${type}`;
    if (loginCookies.has(key)) return loginCookies.get(key);
    const email = testEmailForUser(userId);
    const response = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId, password: 'MessMateDemo!2026', type, email })
    });
    const challenge = await response.json();
    assert.equal(response.status, 202, JSON.stringify(challenge));
    assert.equal(challenge.requiresOtp, true);
    const verification = await fetch(`${BASE_URL}/api/auth/login/verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ challengeId: challenge.challengeId, code: latestOtp(email) })
    });
    assert.equal(verification.status, 200);
    const cookie = verification.headers.get('set-cookie')?.split(';', 1)[0];
    assert.ok(cookie);
    loginCookies.set(key, cookie);
    return cookie;
}

function campusDate() {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(new Date());
    const part = type => parts.find(item => item.type === type).value;
    return `${part('year')}-${part('month')}-${part('day')}`;
}

function signedQrText(payload) {
    const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signature = crypto.createHmac('sha256', QR_SIGNING_SECRET).update(encoded).digest('base64url');
    return `MESSMATE_QR|${encoded}.${signature}`;
}

async function waitForServer(timeoutMs = 60000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const response = await fetch(`${BASE_URL}/api/health`);
            if (response.ok) return;
        } catch {}
        await new Promise(resolve => setTimeout(resolve, 250));
    }
    throw new Error('MessMate test server did not become ready.');
}

test.before(async () => {
    smtpServer = new SMTPServer({
        authOptional: true,
        disabledCommands: ['AUTH'],
        onData(stream, session, callback) {
            const chunks = [];
            stream.on('data', chunk => chunks.push(chunk));
            stream.on('end', () => {
                receivedEmails.push({
                    to: session.envelope.rcptTo.map(recipient => recipient.address),
                    text: Buffer.concat(chunks).toString('utf8')
                });
                callback(null);
            });
        }
    });
    await new Promise((resolve, reject) => {
        smtpServer.once('error', reject);
        smtpServer.listen(0, '127.0.0.1', () => {
            smtpServer.removeListener('error', reject);
            resolve();
        });
    });
    const smtpPort = smtpServer.server.address().port;
    server = spawn(process.execPath, ['run-memory-db.js'], {
        cwd: process.cwd(),
        env: {
            ...process.env,
            NODE_ENV: 'test',
            PORT: String(PORT),
            TZ: 'Asia/Kolkata',
            DEMO_ACCOUNT_PASSWORD: 'MessMateDemo!2026',
            QR_SIGNING_SECRET,
            BREAKFAST_CUTOFF: '23:59',
            LUNCH_CUTOFF: '00:00',
            SNACKS_CUTOFF: '23:59',
            DINNER_CUTOFF: '23:59',
            MESS_MONTHLY_FEE: '2500',
            GEMINI_API_KEY: '',
            GEMINI_MODEL: 'gemini-3.5-flash-lite',
            RAZORPAY_KEY_ID: '',
            RAZORPAY_KEY_SECRET: '',
            ALLOW_DEMO_PAYMENTS: 'true',
            ALLOW_LATE_BOOKINGS: 'true',
            VAPID_PUBLIC_KEY: '',
            VAPID_PRIVATE_KEY: '',
            SMTP_HOST: '127.0.0.1',
            SMTP_PORT: String(smtpPort),
            SMTP_SECURE: 'false',
            SMTP_FROM: 'MessMate Tests <messmate@example.test>',
            SMTP_USER: '',
            SMTP_PASS: ''
        },
        stdio: 'pipe'
    });
    server.stderr.on('data', chunk => process.stderr.write(chunk));
    await waitForServer();
});

test.after(() => {
    if (server && !server.killed) server.kill('SIGINT');
    if (smtpServer) smtpServer.close();
});

test('health reports a ready database', async () => {
    const response = await fetch(`${BASE_URL}/api/health`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.database, 'connected');

    const ready = await fetch(`${BASE_URL}/api/ready`);
    assert.equal(ready.status, 200);
    assert.equal((await ready.json()).ready, true);
});

test('production policy rejects inline script and style while allowing declared sources', async () => {
    const response = await fetch(`${BASE_URL}/`);
    assert.equal(response.status, 200);
    const policy = response.headers.get('content-security-policy');
    assert.ok(policy);
    assert.match(policy, /script-src-attr 'none'/);
    assert.match(policy, /style-src 'self' 'sha256-VYoJM\+B5VwF3YDs5YIEt5XASBqk8M2apkiuz5wugOu4='/);
    assert.match(policy, /style-src-attr 'none'/);
    assert.match(policy, /frame-ancestors 'none'/);
    assert.match(policy, /https:\/\/checkout\.razorpay\.com/);
    assert.match(policy, /https:\/\/cdn\.razorpay\.com/);
    assert.doesNotMatch(policy, /unsafe-inline|unsafe-eval/i);

    const pages = fs.readdirSync(path.join(__dirname, '..')).filter(file => file.endsWith('.html'));
    for (const page of pages) {
        const html = fs.readFileSync(path.join(__dirname, '..', page), 'utf8');
        assert.doesNotMatch(html, /\son[a-z]+\s*=/i, `${page} contains an inline event handler`);
        assert.doesNotMatch(html, /\sstyle\s*=/i, `${page} contains an inline style`);
    }
});

test('project ZIP is not exposed as a product download', async () => {
    const response = await fetch(`${BASE_URL}/download/project.zip`);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('content-disposition'), null);
});

test('sign-in requires a one-time email code and seeded credentials authenticate', async () => {
    const email = testEmailForUser('240010130009');
    const response = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: '240010130009', password: 'MessMateDemo!2026', type: 'student', email })
    });
    const challenge = await response.json();
    assert.equal(response.status, 202, JSON.stringify(challenge));
    assert.equal(challenge.requiresOtp, true);
    const verification = await fetch(`${BASE_URL}/api/auth/login/verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ challengeId: challenge.challengeId, code: latestOtp(email) })
    });
    assert.equal(verification.status, 200);
    assert.ok(verification.headers.get('set-cookie'));
    assert.deepEqual((await verification.json()).user, { userId: '240010130009', type: 'student', themePreference: null });
});

test('email OTPs reject replay and become unusable after five incorrect attempts', async () => {
    const replayEmail = testEmailForUser('240010130024');
    const replayStart = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: '240010130024', password: 'MessMateDemo!2026', type: 'student', email: replayEmail })
    });
    assert.equal(replayStart.status, 202);
    const replayChallenge = await replayStart.json();
    const replayCode = latestOtp(replayEmail);
    const firstUse = await fetch(`${BASE_URL}/api/auth/login/verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ challengeId: replayChallenge.challengeId, code: replayCode })
    });
    assert.equal(firstUse.status, 200);
    const replay = await fetch(`${BASE_URL}/api/auth/login/verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ challengeId: replayChallenge.challengeId, code: replayCode })
    });
    assert.equal(replay.status, 400);
    assert.match((await replay.json()).message, /expired or reached its attempt limit|already been used/);

    const attemptsEmail = testEmailForUser('BH4256855');
    const attemptStart = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: 'BH4256855', password: 'MessMateDemo!2026', type: 'staff', email: attemptsEmail })
    });
    assert.equal(attemptStart.status, 202);
    const attemptChallenge = await attemptStart.json();
    const correctCode = latestOtp(attemptsEmail);
    for (let attempt = 0; attempt < 5; attempt += 1) {
        const incorrect = await fetch(`${BASE_URL}/api/auth/login/verify`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ challengeId: attemptChallenge.challengeId, code: '000000' })
        });
        assert.equal(incorrect.status, 400);
        assert.match((await incorrect.json()).message, /incorrect/);
    }
    const exhausted = await fetch(`${BASE_URL}/api/auth/login/verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ challengeId: attemptChallenge.challengeId, code: correctCode })
    });
    assert.equal(exhausted.status, 400);
    assert.match((await exhausted.json()).message, /expired or reached its attempt limit/);
});

test('waste summary explains the monthly CO₂e estimate basis correctly', async () => {
    const managerCookie = await login('BH4256838', 'manager');
    const response = await fetch(`${BASE_URL}/api/waste`, {
        headers: { cookie: managerCookie }
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.match(body.basis, /Monthly CO₂e estimates/);
    assert.doesNotMatch(body.basis, /Γé/);
});

test('search results display readable separators', async () => {
    const managerCookie = await login('BH4256838', 'manager');
    const date = new Date(`${campusDate()}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + 1);
    const dateKey = date.toISOString().slice(0, 10);
    const menu = await fetch(`${BASE_URL}/api/menu/${dateKey}`, {
        method: 'PUT',
        headers: { cookie: managerCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
            breakfast: 'searchseparatorprobe',
            lunch: 'Lunch',
            snacks: 'Snacks',
            dinner: 'Dinner'
        })
    });
    assert.equal(menu.status, 200);

    try {
        const response = await fetch(`${BASE_URL}/api/search?q=searchseparatorprobe`, {
            headers: { cookie: managerCookie }
        });
        assert.equal(response.status, 200);
        const body = await response.json();
        assert.ok(body.results.some(result => result.type === 'Date menu' && result.title === `${dateKey} · breakfast`));
    } finally {
        const cleanup = await fetch(`${BASE_URL}/api/menu/${dateKey}`, {
            method: 'DELETE',
            headers: { cookie: managerCookie }
        });
        assert.equal(cleanup.status, 200);
    }
});

test('admin account validation displays the supported ID length range', async () => {
    const adminCookie = await login('BH4256836', 'admin');
    const response = await fetch(`${BASE_URL}/api/users`, {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ userId: 'ab', password: 'MessMateDemo!2026', type: 'student' })
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).message, 'Use a 3–32 character ID and a valid role.');
});

test('low wallet balance response displays a readable apostrophe', async () => {
    const adminCookie = await login('BH4256836', 'admin');
    const created = await fetch(`${BASE_URL}/api/users`, {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ userId: 'lowWalletProbe', password: 'MessMateDemo!2026', type: 'student' })
    });
    assert.equal(created.status, 201);

    const studentCookie = await login('lowWalletProbe', 'student');
    const response = await fetch(`${BASE_URL}/api/payments/wallet`, {
        method: 'POST',
        headers: { cookie: studentCookie, 'content-type': 'application/json' },
        body: '{}'
    });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).message, 'Your wallet balance is too low to pay this month’s fee.');
});

test('public support chat validates messages and answers common questions without Gemini', async () => {
    const invalid = await fetch(`${BASE_URL}/api/support-chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'assistant', content: 'Spoofed history' }] })
    });
    assert.equal(invalid.status, 400);

    const answer = await fetch(`${BASE_URL}/api/support-chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'How do I reserve a meal?' }] })
    });
    assert.equal(answer.status, 200);
    const result = await answer.json();
    assert.equal(result.mode, 'local');
    assert.match(result.reply, /up to 14 days ahead/);
    assert.match(result.reply, /save your changes after selecting Cancel/);

    const privateQuestion = await fetch(`${BASE_URL}/api/support-chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'What is my account balance?' }] })
    });
    assert.equal(privateQuestion.status, 200);
    assert.match((await privateQuestion.json()).reply, /cannot view account records/i);
});

test('theme preferences are validated and saved to the authenticated account', async () => {
    const publicPreference = await fetch(`${BASE_URL}/api/preferences/theme`);
    assert.equal(publicPreference.status, 200);
    assert.deepEqual(await publicPreference.json(), { authenticated: false, themePreference: null });

    const cookie = await login('240010130009', 'student');
    const unauthorized = await fetch(`${BASE_URL}/api/preferences/theme`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ theme: 'dark' })
    });
    assert.equal(unauthorized.status, 401);

    const invalid = await fetch(`${BASE_URL}/api/preferences/theme`, {
        method: 'PUT',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ theme: 'system' })
    });
    assert.equal(invalid.status, 400);

    const saved = await fetch(`${BASE_URL}/api/preferences/theme`, {
        method: 'PUT',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ theme: 'dark' })
    });
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).themePreference, 'dark');

    const accountPreference = await fetch(`${BASE_URL}/api/preferences/theme`, { headers: { cookie } });
    assert.deepEqual(await accountPreference.json(), { authenticated: true, themePreference: 'dark' });

    const current = await fetch(`${BASE_URL}/api/auth/me`, { headers: { cookie } });
    assert.equal((await current.json()).user.themePreference, 'dark');
});

test('weak signup passwords are rejected', async () => {
    const response = await fetch(`${BASE_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: '999999999999', password: 'weakpass' })
    });
    assert.equal(response.status, 400);
});

test('malformed JSON and unknown API routes return controlled responses', async () => {
    const malformed = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"bad":'
    });
    assert.equal(malformed.status, 400);

    const scalarBody = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '[]'
    });
    assert.equal(scalarBody.status, 400);
    assert.equal((await scalarBody.json()).message, 'Request body must be a JSON object.');

    const missing = await fetch(`${BASE_URL}/api/not-a-route`);
    assert.equal(missing.status, 404);
});

test('live update endpoint requires auth and streams connected event', async () => {
    const cookie = await login('240010130009', 'student');

    const events = await fetch(`${BASE_URL}/api/events`, {
        headers: { cookie }
    });
    assert.equal(events.status, 200);
    assert.match(events.headers.get('content-type') || '', /text\/event-stream/);
    const reader = events.body.getReader();
    const firstChunk = await reader.read();
    const content = new TextDecoder().decode(firstChunk.value);
    await reader.cancel();
    assert.match(content, /event: connected/);
});

test('demo checkout settles a fee without claiming a real payment', async () => {
    const email = testEmailForUser('240010130010');
    const registration = await fetch(`${BASE_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: '240010130010', password: 'MessMateDemo!2026', email })
    });
    assert.equal(registration.status, 202);
    const signupChallenge = await registration.json();
    assert.equal(signupChallenge.requiresOtp, true);
    const signupVerification = await fetch(`${BASE_URL}/api/auth/register/verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ challengeId: signupChallenge.challengeId, code: latestOtp(email) })
    });
    assert.equal(signupVerification.status, 201);
    const cookie = signupVerification.headers.get('set-cookie')?.split(';', 1)[0];
    assert.ok(cookie);

    const summary = await fetch(`${BASE_URL}/api/payments/me`, { headers: { cookie } });
    assert.equal(summary.status, 200);
    assert.equal((await summary.json()).gateway, 'demo');

    const checkout = await fetch(`${BASE_URL}/api/payments/checkout`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: '{}'
    });
    assert.equal(checkout.status, 200);
    const checkoutBody = await checkout.json();
    assert.equal(checkoutBody.gateway, 'demo');
    assert.equal(checkoutBody.order.amount, 250000);

    const invalidDemoMethod = await fetch(`${BASE_URL}/api/payments/verify`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ paymentRecordId: checkoutBody.bill.id, demoMethod: 'razorpay' })
    });
    assert.equal(invalidDemoMethod.status, 400);

    const verify = await fetch(`${BASE_URL}/api/payments/verify`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ paymentRecordId: checkoutBody.bill.id, demoMethod: 'upi' })
    });
    assert.equal(verify.status, 200);
    const verifiedPayment = await verify.json();
    assert.equal(verifiedPayment.receiptEmailSent, true);
    const bill = verifiedPayment.bill;
    assert.equal(bill.status, 'paid');
    assert.equal(bill.provider, 'demo');
    assert.equal(bill.demoMethod, 'upi');
    const receiptEmail = [...receivedEmails].reverse().find(item => item.to.includes(email));
    assert.ok(receiptEmail);
    assert.match(receiptEmail.text, /MessMate payment receipt/);
    assert.match(receiptEmail.text, /no money was transferred/i);

    const retryReceiptEmail = await fetch(`${BASE_URL}/api/payments/${bill.id}/receipt/email`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: '{}'
    });
    assert.equal(retryReceiptEmail.status, 200);
    assert.equal((await retryReceiptEmail.json()).emailSent, true);

    const receipt = await fetch(`${BASE_URL}/api/payments/${bill.id}/receipt`, { headers: { cookie } });
    assert.equal(receipt.status, 200);
    const receiptHtml = await receipt.text();
    assert.match(receiptHtml, /<title>MessMate receipt · \d{4}-\d{2}<\/title>/);
    assert.match(receipt.headers.get('content-security-policy'), /script-src 'self'; script-src-attr 'none'; style-src 'self'; style-src-attr 'none'/);
    assert.doesNotMatch(receipt.headers.get('content-security-policy'), /unsafe-inline/);
    assert.doesNotMatch(receiptHtml, /<style|style=|onclick=/i);

    const repeatCheckout = await fetch(`${BASE_URL}/api/payments/checkout`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ repeatDemoPayment: true })
    });
    assert.equal(repeatCheckout.status, 200);
    const repeatBody = await repeatCheckout.json();
    assert.equal(repeatBody.gateway, 'demo');
    assert.equal(repeatBody.alreadyPaid, undefined);
    assert.equal(repeatBody.bill.status, 'created');
    assert.equal(repeatBody.bill.id, checkoutBody.bill.id);
    assert.notEqual(repeatBody.order.id, checkoutBody.order.id);
    assert.equal(repeatBody.bill.paymentId, undefined);
    assert.equal(repeatBody.bill.demoMethod, undefined);

    const repeatVerify = await fetch(`${BASE_URL}/api/payments/verify`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ paymentRecordId: repeatBody.bill.id, demoMethod: 'card' })
    });
    assert.equal(repeatVerify.status, 200);
    const repeatBill = (await repeatVerify.json()).bill;
    assert.equal(repeatBill.status, 'paid');
    assert.equal(repeatBill.demoMethod, 'card');

    const alreadyPaid = await fetch(`${BASE_URL}/api/payments/checkout`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: '{}'
    });
    assert.equal(alreadyPaid.status, 200);
    assert.equal((await alreadyPaid.json()).alreadyPaid, true);
});

test('demo mode permits late same-day bookings and still enforces the date window', async () => {
    const studentCookie = await login('240010130009', 'student');
    const date = campusDate();
    const lateToday = await fetch(`${BASE_URL}/api/bookings/me`, {
        method: 'PUT',
        headers: { cookie: studentCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ date, meal: 'lunch', booked: true })
    });
    assert.equal(lateToday.status, 200);
    assert.equal((await lateToday.json()).lateBookingsAllowed, true);

    const futureDate = new Date(`${date}T00:00:00.000Z`);
    futureDate.setUTCDate(futureDate.getUTCDate() + 1);
    const tomorrow = futureDate.toISOString().slice(0, 10);
    const savedFutureBooking = await fetch(`${BASE_URL}/api/bookings/me`, {
        method: 'PUT',
        headers: { cookie: studentCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ date: tomorrow, meal: 'lunch', booked: true })
    });
    assert.equal(savedFutureBooking.status, 200);
    assert.equal((await savedFutureBooking.json()).timeZone, 'Asia/Kolkata');

    const futureCutoff = new Date(`${date}T00:00:00.000Z`);
    futureCutoff.setUTCDate(futureCutoff.getUTCDate() + 14);
    const beyondWindow = await fetch(`${BASE_URL}/api/bookings/me`, {
        method: 'PUT',
        headers: { cookie: studentCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ date: new Date(futureCutoff.getTime() + 86400000).toISOString().slice(0, 10), meal: 'breakfast', booked: true })
    });
    assert.equal(beyondWindow.status, 400);
});

test('signed QR passes require an active booking and reject duplicate check-ins', async () => {
    const studentCookie = await login('240010130009', 'student');
    const staffCookie = await login('BH4256854', 'staff');
    const date = campusDate();
    const passWithoutBooking = await fetch(`${BASE_URL}/api/check-ins/qr-pass`, {
        method: 'POST',
        headers: { cookie: studentCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ date, meal: 'breakfast' })
    });
    assert.equal(passWithoutBooking.status, 409);

    const booking = await fetch(`${BASE_URL}/api/bookings/me`, {
        method: 'PUT',
        headers: { cookie: studentCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ date, meal: 'breakfast', booked: true })
    });
    assert.equal(booking.status, 200);

    const pass = await fetch(`${BASE_URL}/api/check-ins/qr-pass`, {
        method: 'POST',
        headers: { cookie: studentCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ date, meal: 'breakfast' })
    });
    assert.equal(pass.status, 200);
    const passBody = await pass.json();
    assert.match(passBody.qrDataUrl, /^data:image\/png;base64,/);
    assert.equal(passBody.date, date);
    assert.ok(passBody.expiresAt > Date.now());
    assert.ok(passBody.expiresInSeconds > 0);

    const futureDate = new Date(`${date}T00:00:00.000Z`);
    futureDate.setUTCDate(futureDate.getUTCDate() + 1);
    const tomorrow = futureDate.toISOString().slice(0, 10);
    const futureBooking = await fetch(`${BASE_URL}/api/bookings/me`, {
        method: 'PUT',
        headers: { cookie: studentCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ date: tomorrow, meal: 'lunch', booked: true })
    });
    assert.equal(futureBooking.status, 200);
    const futurePass = await fetch(`${BASE_URL}/api/check-ins/qr-pass`, {
        method: 'POST',
        headers: { cookie: studentCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ date: tomorrow, meal: 'lunch' })
    });
    assert.equal(futurePass.status, 200);
    const futurePassBody = await futurePass.json();
    assert.equal(futurePassBody.date, tomorrow);
    assert.ok(futurePassBody.expiresAt > Date.now() + 60_000);
    const earlyScan = await fetch(`${BASE_URL}/api/check-ins/scan`, {
        method: 'POST',
        headers: { cookie: staffCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
            qrText: signedQrText({
                userId: '240010130009',
                date: tomorrow,
                meal: 'lunch',
                exp: futurePassBody.expiresAt,
                nonce: 'future-booking'
            })
        })
    });
    assert.equal(earlyScan.status, 400);

    const qrText = signedQrText({
        userId: '240010130009',
        date,
        meal: 'breakfast',
        exp: Date.now() + 60_000,
        nonce: 'integration-test'
    });
    const scan = () => fetch(`${BASE_URL}/api/check-ins/scan`, {
        method: 'POST',
        headers: { cookie: staffCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ qrText })
    });
    assert.equal((await scan()).status, 201);
    assert.equal((await scan()).status, 409);

    const invalid = await fetch(`${BASE_URL}/api/check-ins/scan`, {
        method: 'POST',
        headers: { cookie: staffCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ qrText: 'MESSMATE_QR|invalid.signature' })
    });
    assert.equal(invalid.status, 400);
});

test('complaint images are stored and served only through the authorized image route', async () => {
    const studentCookie = await login('240010130009', 'student');
    const staffCookie = await login('BH4256854', 'staff');
    const imageData = `data:image/png;base64,${Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString('base64')}`;
    const created = await fetch(`${BASE_URL}/api/complaints`, {
        method: 'POST',
        headers: { cookie: studentCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
            meal: 'lunch',
            subject: 'Integration test complaint',
            description: 'Verifying image attachment storage.',
            imageData
        })
    });
    assert.equal(created.status, 201);
    const { complaint } = await created.json();
    assert.equal(complaint.hasAttachment, true);
    assert.equal(Object.hasOwn(complaint, 'attachmentData'), false);

    const image = await fetch(`${BASE_URL}/api/complaints/${complaint.id}/image`, {
        headers: { cookie: staffCookie }
    });
    assert.equal(image.status, 200);
    assert.match(image.headers.get('content-type') || '', /image\/png/);
    assert.equal(image.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
});

test('staff replies to complaints and feedback persist and email the verified student', async () => {
    const userId = '240010130048';
    const email = testEmailForUser(userId);
    const studentCookie = await login(userId, 'student');
    const staffCookie = await login('BH4256856', 'staff');
    const headers = { cookie: studentCookie, 'content-type': 'application/json' };
    const complaintResponse = await fetch(`${BASE_URL}/api/complaints`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
            meal: 'dinner',
            subject: 'Reply email complaint',
            description: 'Please clarify this meal issue.'
        })
    });
    assert.equal(complaintResponse.status, 201);
    const complaint = (await complaintResponse.json()).complaint;
    const reviewResponse = await fetch(`${BASE_URL}/api/reviews`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ meal: 'dinner', rating: 3, comment: 'Reply email feedback test.' })
    });
    assert.equal(reviewResponse.status, 201);
    const review = (await reviewResponse.json()).review;

    const complaintReply = await fetch(`${BASE_URL}/api/complaints/${complaint.id}/reply`, {
        method: 'POST',
        headers: { cookie: staffCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ response: 'We have reviewed your complaint.' })
    });
    assert.equal(complaintReply.status, 200);
    const complaintReplyBody = await complaintReply.json();
    assert.equal(complaintReplyBody.emailSent, true);
    assert.equal(complaintReplyBody.complaint.response, 'We have reviewed your complaint.');

    const reviewReply = await fetch(`${BASE_URL}/api/reviews/${review.id}/reply`, {
        method: 'POST',
        headers: { cookie: staffCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ response: 'Thank you for sharing your feedback.' })
    });
    assert.equal(reviewReply.status, 200);
    const reviewReplyBody = await reviewReply.json();
    assert.equal(reviewReplyBody.emailSent, true);
    assert.equal(reviewReplyBody.review.response, 'Thank you for sharing your feedback.');

    const studentComplaints = await fetch(`${BASE_URL}/api/complaints/me`, { headers: { cookie: studentCookie } });
    assert.equal((await studentComplaints.json()).complaints[0].response, 'We have reviewed your complaint.');
    const studentReviews = await fetch(`${BASE_URL}/api/reviews`, { headers: { cookie: studentCookie } });
    assert.equal((await studentReviews.json()).reviews[0].response, 'Thank you for sharing your feedback.');

    const sentMessages = receivedEmails.filter(item => item.to.includes(email));
    assert.ok(sentMessages.some(item => /replied to your complaint/i.test(item.text) && /We have reviewed your complaint/.test(item.text)));
    assert.ok(sentMessages.some(item => /replied to your feedback/i.test(item.text) && /Thank you for sharing your feedback/.test(item.text)));

    const forbiddenReply = await fetch(`${BASE_URL}/api/complaints/${complaint.id}/reply`, {
        method: 'POST',
        headers: { cookie: studentCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ response: 'Unauthorized response' })
    });
    assert.equal(forbiddenReply.status, 403);
});

test('demo wallet credits settle a fee once and record the remaining balance', async () => {
    const adminCookie = await login('BH4256836', 'admin');
    const credit = await fetch(`${BASE_URL}/api/users/240010130009/wallet/credit`, {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ amount: 5000, note: 'Integration test fee credit' })
    });
    assert.equal(credit.status, 201);
    assert.equal((await credit.json()).walletBalance, 5000);

    const studentCookie = await login('240010130009', 'student');
    const settle = () => fetch(`${BASE_URL}/api/payments/wallet`, {
        method: 'POST',
        headers: { cookie: studentCookie, 'content-type': 'application/json' },
        body: '{}'
    });
    const responses = await Promise.all([settle(), settle()]);
    assert.deepEqual(responses.map(response => response.status), [200, 200]);
    const bodies = await Promise.all(responses.map(response => response.json()));
    assert.ok(bodies.every(body => body.bill.status === 'paid' && body.bill.provider === 'wallet'));
    assert.equal(bodies[0].bill.id, bodies[1].bill.id);

    const repeated = await settle();
    assert.equal(repeated.status, 200);
    assert.equal((await repeated.json()).bill.id, bodies[0].bill.id);

    const wallet = await fetch(`${BASE_URL}/api/wallet/me`, { headers: { cookie: studentCookie } });
    assert.equal(wallet.status, 200);
    const walletBody = await wallet.json();
    assert.equal(walletBody.balance, 2500);
    assert.equal(walletBody.transactions.filter(item => item.kind === 'fee_payment').length, 1);
});

test('concurrent purchase-order receipt updates stock once', async () => {
    const managerCookie = await login('BH4256838', 'manager');
    const headers = { cookie: managerCookie, 'content-type': 'application/json' };
    const itemResponse = await fetch(`${BASE_URL}/api/inventory`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'Concurrent receipt probe', unit: 'kg', quantity: 5, minimumQuantity: 1 })
    });
    assert.equal(itemResponse.status, 201);
    const item = (await itemResponse.json()).item;

    const supplierResponse = await fetch(`${BASE_URL}/api/suppliers`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'Concurrent receipt supplier' })
    });
    assert.equal(supplierResponse.status, 201);
    const supplier = (await supplierResponse.json()).supplier;

    const orderResponse = await fetch(`${BASE_URL}/api/purchase-orders`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ supplierId: supplier.id, items: [{ itemId: item.id, quantity: 3, unitPrice: 10 }] })
    });
    assert.equal(orderResponse.status, 201);
    const order = (await orderResponse.json()).order;

    const receive = () => fetch(`${BASE_URL}/api/purchase-orders/${order.id}/receive`, {
        method: 'PATCH',
        headers: { cookie: managerCookie }
    });
    const responses = await Promise.all([receive(), receive()]);
    assert.deepEqual(responses.map(response => response.status).sort(), [200, 409]);

    const inventoryResponse = await fetch(`${BASE_URL}/api/inventory`, { headers: { cookie: managerCookie } });
    assert.equal(inventoryResponse.status, 200);
    const inventory = await inventoryResponse.json();
    assert.equal(inventory.items.find(row => row.id === item.id).quantity, 8);
    assert.equal(inventory.transactions.filter(row => row.note === `Purchase order ${order.id}`).length, 1);
});

test('concurrent stock transactions preserve quantities and reject overspending stock', async () => {
    const managerCookie = await login('BH4256838', 'manager');
    const headers = { cookie: managerCookie, 'content-type': 'application/json' };
    const createItem = async name => {
        const response = await fetch(`${BASE_URL}/api/inventory`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ name, unit: 'kg', quantity: 5, minimumQuantity: 1 })
        });
        assert.equal(response.status, 201);
        return (await response.json()).item;
    };
    const record = (itemId, kind, quantity) => fetch(`${BASE_URL}/api/inventory/${itemId}/transactions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ kind, quantity, note: 'Concurrent stock test' })
    });

    const usedItem = await createItem('Concurrent stock use probe');
    const usageResponses = await Promise.all([
        record(usedItem.id, 'used', 4),
        record(usedItem.id, 'used', 4)
    ]);
    assert.deepEqual(usageResponses.map(response => response.status).sort(), [201, 400]);

    const receivedItem = await createItem('Concurrent stock receipt probe');
    const receiptResponses = await Promise.all([
        record(receivedItem.id, 'received', 4),
        record(receivedItem.id, 'received', 4)
    ]);
    assert.deepEqual(receiptResponses.map(response => response.status), [201, 201]);

    const inventoryResponse = await fetch(`${BASE_URL}/api/inventory`, { headers: { cookie: managerCookie } });
    assert.equal(inventoryResponse.status, 200);
    const inventory = await inventoryResponse.json();
    assert.equal(inventory.items.find(row => row.id === usedItem.id).quantity, 1);
    assert.equal(inventory.items.find(row => row.id === receivedItem.id).quantity, 13);
    assert.equal(inventory.transactions.filter(row => row.itemId === usedItem.id && row.note === 'Concurrent stock test').length, 1);
    assert.equal(inventory.transactions.filter(row => row.itemId === receivedItem.id && row.note === 'Concurrent stock test').length, 2);
});

test('invalid purchase-order lines and missing duty assignees return validation errors', async () => {
    const managerCookie = await login('BH4256838', 'manager');
    const headers = { cookie: managerCookie, 'content-type': 'application/json' };
    const supplierResponse = await fetch(`${BASE_URL}/api/suppliers`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'Validation probe supplier' })
    });
    assert.equal(supplierResponse.status, 201);
    const supplier = (await supplierResponse.json()).supplier;

    const purchaseOrder = await fetch(`${BASE_URL}/api/purchase-orders`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ supplierId: supplier.id, items: [null] })
    });
    assert.equal(purchaseOrder.status, 400);

    const duty = await fetch(`${BASE_URL}/api/duties`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ title: 'Missing assignee probe' })
    });
    assert.equal(duty.status, 400);
});

test('malformed inventory, duty, and complaint IDs return not found', async () => {
    const managerCookie = await login('BH4256838', 'manager');
    const headers = { cookie: managerCookie, 'content-type': 'application/json' };
    const responses = await Promise.all([
        fetch(`${BASE_URL}/api/inventory/not-an-object-id`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ minimumQuantity: 1, supplier: '' })
        }),
        fetch(`${BASE_URL}/api/duties/not-an-object-id`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ status: 'completed' })
        }),
        fetch(`${BASE_URL}/api/complaints/not-an-object-id`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ status: 'resolved' })
        })
    ]);
    assert.deepEqual(responses.map(response => response.status), [404, 404, 404]);
});

test('waste records and staff duties persist their reported values', async () => {
    const managerCookie = await login('BH4256838', 'manager');
    const wasteResponse = await fetch(`${BASE_URL}/api/waste`, {
        method: 'POST',
        headers: { cookie: managerCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
            date: campusDate(),
            meal: 'lunch',
            category: 'discarded',
            kilograms: 2.5,
            co2ePerKg: 3.2,
            factorSource: 'Integration test factor',
            note: 'Waste workflow probe'
        })
    });
    assert.equal(wasteResponse.status, 201);

    const wasteSummary = await fetch(`${BASE_URL}/api/waste`, { headers: { cookie: managerCookie } });
    assert.equal(wasteSummary.status, 200);
    const waste = await wasteSummary.json();
    assert.equal(waste.totals.discarded, 2.5);
    assert.equal(waste.totals.carbonKgCo2e, 8);
    assert.ok(waste.logs.some(row => row.note === 'Waste workflow probe'));

    const dutyResponse = await fetch(`${BASE_URL}/api/duties`, {
        method: 'POST',
        headers: { cookie: managerCookie, 'content-type': 'application/json' },
        body: JSON.stringify({
            title: 'Duty workflow probe',
            assigneeUserId: 'BH4256854',
            dueAt: new Date(Date.now() + 86400000).toISOString()
        })
    });
    assert.equal(dutyResponse.status, 201);
    const duty = (await dutyResponse.json()).duty;

    const staffCookie = await login('BH4256854', 'staff');
    const assigned = await fetch(`${BASE_URL}/api/duties`, { headers: { cookie: staffCookie } });
    assert.equal(assigned.status, 200);
    assert.ok((await assigned.json()).duties.some(row => row.id === duty.id));

    const completed = await fetch(`${BASE_URL}/api/duties/${duty.id}`, {
        method: 'PATCH',
        headers: { cookie: staffCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'completed' })
    });
    assert.equal(completed.status, 200);
    const updatedDuty = (await completed.json()).duty;
    assert.equal(updatedDuty.status, 'completed');
    assert.ok(updatedDuty.completedAt);
});

test('marking the same announcement read concurrently is idempotent', async () => {
    const managerCookie = await login('BH4256838', 'manager');
    const created = await fetch(`${BASE_URL}/api/announcements`, {
        method: 'POST',
        headers: { cookie: managerCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'Notification workflow probe', body: 'Test read state.' })
    });
    assert.equal(created.status, 201);
    const announcement = (await created.json()).announcement;
    const studentCookie = await login('240010130009', 'student');
    const markRead = () => fetch(`${BASE_URL}/api/notifications/${announcement.id}/read`, {
        method: 'POST',
        headers: { cookie: studentCookie }
    });

    const responses = await Promise.all([markRead(), markRead()]);
    assert.deepEqual(responses.map(response => response.status), [200, 200]);
    const notifications = await fetch(`${BASE_URL}/api/notifications`, { headers: { cookie: studentCookie } });
    assert.equal(notifications.status, 200);
    const body = await notifications.json();
    assert.equal(body.unreadCount, 0);
    assert.ok(body.notifications.find(row => row.id === announcement.id).read);
});

test('payment reports reject impossible month values', async () => {
    const adminCookie = await login('BH4256836', 'admin');
    const headers = { cookie: adminCookie };
    const [summary, csv] = await Promise.all([
        fetch(`${BASE_URL}/api/payments/admin?month=2026-99`, { headers }),
        fetch(`${BASE_URL}/api/reports/fees.csv?month=2026-99`, { headers })
    ]);
    assert.equal(summary.status, 400);
    assert.equal(csv.status, 400);
});

test('operations reports and CSV exports share the selected booking filters', async () => {
    const userId = '240010130009';
    const studentCookie = await login(userId, 'student');
    const staffCookie = await login('BH4256854', 'staff');
    const date = campusDate();
    const booking = await fetch(`${BASE_URL}/api/bookings/me`, {
        method: 'PUT',
        headers: { cookie: studentCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ date, meal: 'snacks', booked: true })
    });
    assert.equal(booking.status, 200);

    const checkIn = await fetch(`${BASE_URL}/api/check-ins`, {
        method: 'POST',
        headers: { cookie: staffCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ userId, date, meal: 'snacks' })
    });
    assert.equal(checkIn.status, 201);

    const query = new URLSearchParams({ from: date, to: date, meal: 'snacks', status: 'booked', q: userId });
    const report = await fetch(`${BASE_URL}/api/reports/operations?${query}`, { headers: { cookie: staffCookie } });
    assert.equal(report.status, 200);
    const reportBody = await report.json();
    assert.equal(reportBody.bookings.length, 1);
    assert.equal(reportBody.checkIns.length, 1);

    const [bookingsCsv, checkInsCsv] = await Promise.all([
        fetch(`${BASE_URL}/api/reports/bookings.csv?${query}`, { headers: { cookie: staffCookie } }),
        fetch(`${BASE_URL}/api/reports/check-ins.csv?${query}`, { headers: { cookie: staffCookie } })
    ]);
    assert.equal(bookingsCsv.status, 200);
    assert.equal(checkInsCsv.status, 200);
    assert.match(await bookingsCsv.text(), /"date","meal","studentId","status"/);
    assert.match(await checkInsCsv.text(), /"date","meal","studentId","checkedInBy","checkedInAt"/);
});
