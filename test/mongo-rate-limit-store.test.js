const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const MongoRateLimitStore = require('../lib/mongo-rate-limit-store');

test('MongoDB rate-limit counters are shared across store instances and expire by window', async t => {
    const mongo = await MongoMemoryServer.create();
    const client = new mongoose.mongo.MongoClient(mongo.getUri());
    await client.connect();
    t.after(async () => {
        await client.close();
        await mongo.stop();
    });

    const collection = client.db('messmate_test').collection('rate_limits');
    let now = 120_000;
    const createStore = namespace => {
        const store = new MongoRateLimitStore({
            namespace,
            secret: 'test-secret',
            collectionProvider: () => collection,
            now: () => now
        });
        store.init({ windowMs: 60_000 });
        return store;
    };

    const first = createStore('auth');
    const second = createStore('auth');
    const separatePolicy = createStore('payments');
    const key = 'client-address';

    await Promise.all(Array.from({ length: 10 }, (_, index) =>
        (index % 2 ? first : second).increment(key)));
    assert.equal((await first.get(key)).totalHits, 10);
    assert.equal((await separatePolicy.get(key)), undefined);

    now += 60_000;
    assert.equal(await first.get(key), undefined);
    assert.equal((await second.increment(key)).totalHits, 1);
});

test('MongoDB rate-limit store resets and decrements only its current client key', async t => {
    const mongo = await MongoMemoryServer.create();
    const client = new mongoose.mongo.MongoClient(mongo.getUri());
    await client.connect();
    t.after(async () => {
        await client.close();
        await mongo.stop();
    });

    const collection = client.db('messmate_test').collection('rate_limits');
    const store = new MongoRateLimitStore({
        namespace: 'writes',
        secret: 'test-secret',
        collectionProvider: () => collection
    });
    store.init({ windowMs: 60_000 });

    await store.increment('client-a');
    await store.decrement('client-a');
    assert.equal(await store.get('client-a'), undefined);

    await store.increment('client-a');
    await store.resetKey('client-a');
    assert.equal(await store.get('client-a'), undefined);
});
