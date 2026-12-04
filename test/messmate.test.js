const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const PORT = 3101;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const QR_SIGNING_SECRET = 'messmate-integration-test-qr-secret-32-bytes';
let server;

async function login(userId, type) {
    const response = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId, password: 'MessMateDemo!2026', type })
    });
    assert.equal(response.status, 200);
    const cookie = response.headers.get('set-cookie')?.split(';', 1)[0];
    assert.ok(cookie);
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
            RAZORPAY_KEY_ID: '',
            RAZORPAY_KEY_SECRET: '',
            ALLOW_DEMO_PAYMENTS: 'true',
            ALLOW_LATE_BOOKINGS: 'true',
            VAPID_PUBLIC_KEY: '',
            VAPID_PRIVATE_KEY: ''
        },
        stdio: 'pipe'
    });
    await waitForServer();
});

test.after(() => {
    if (server && !server.killed) server.kill('SIGINT');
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

test('project ZIP is not exposed as a product download', async () => {
    const response = await fetch(`${BASE_URL}/download/project.zip`);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('content-disposition'), null);
});

test('seeded student credentials authenticate', async () => {
    const response = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: '240010130009', password: 'MessMateDemo!2026', type: 'student' })
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body.user, { userId: '240010130009', type: 'student' });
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

    const missing = await fetch(`${BASE_URL}/api/not-a-route`);
    assert.equal(missing.status, 404);
});

test('live update endpoint requires auth and streams connected event', async () => {
    const login = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: '240010130009', password: 'MessMateDemo!2026', type: 'student' })
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie')?.split(';', 1)[0];
    assert.ok(cookie);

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
    const registration = await fetch(`${BASE_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: '240010130010', password: 'MessMateDemo!2026' })
    });
    assert.equal(registration.status, 201);
    const login = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: '240010130010', password: 'MessMateDemo!2026', type: 'student' })
    });
    const cookie = login.headers.get('set-cookie')?.split(';', 1)[0];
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
    const bill = (await verify.json()).bill;
    assert.equal(bill.status, 'paid');
    assert.equal(bill.provider, 'demo');
    assert.equal(bill.demoMethod, 'upi');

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

test('demo wallet credits settle a fee once and record the remaining balance', async () => {
    const adminCookie = await login('BH4256836', 'admin');
    const credit = await fetch(`${BASE_URL}/api/users/240010130009/wallet/credit`, {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ amount: 2500, note: 'Integration test fee credit' })
    });
    assert.equal(credit.status, 201);
    assert.equal((await credit.json()).walletBalance, 2500);

    const studentCookie = await login('240010130009', 'student');
    const settle = () => fetch(`${BASE_URL}/api/payments/wallet`, {
        method: 'POST',
        headers: { cookie: studentCookie, 'content-type': 'application/json' },
        body: '{}'
    });
    const first = await settle();
    assert.equal(first.status, 200);
    const firstBody = await first.json();
    assert.equal(firstBody.bill.status, 'paid');
    assert.equal(firstBody.bill.provider, 'wallet');
    assert.equal(firstBody.walletBalance, 0);

    const repeated = await settle();
    assert.equal(repeated.status, 200);
    assert.equal((await repeated.json()).bill.id, firstBody.bill.id);

    const wallet = await fetch(`${BASE_URL}/api/wallet/me`, { headers: { cookie: studentCookie } });
    assert.equal(wallet.status, 200);
    const walletBody = await wallet.json();
    assert.equal(walletBody.balance, 0);
    assert.equal(walletBody.transactions.filter(item => item.kind === 'fee_payment').length, 1);
});
