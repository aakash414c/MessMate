const crypto = require('node:crypto');
const mongoose = require('mongoose');

class MongoRateLimitStore {
    constructor({ namespace, secret, collectionName = 'request_rate_limits', collectionProvider, now = Date.now }) {
        if (!namespace || !secret) throw new Error('Rate-limit namespace and hashing secret are required.');
        this.namespace = namespace;
        this.secret = secret;
        this.collectionName = collectionName;
        this.collectionProvider = collectionProvider || (() => {
            const database = mongoose.connection.db;
            if (!database) throw new Error('MongoDB must be connected before using the rate-limit store.');
            return database.collection(this.collectionName);
        });
        this.now = now;
        this.windowMs = 60_000;
        this.localKeys = false;
        this.indexReady = null;
    }

    init(options) {
        this.windowMs = options.windowMs;
    }

    async ensureIndex() {
        if (!this.indexReady) {
            this.indexReady = this.collectionProvider()
                .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
                .catch(error => {
                    this.indexReady = null;
                    throw error;
                });
        }
        await this.indexReady;
    }

    getWindow(key) {
        const now = this.now();
        const windowStart = Math.floor(now / this.windowMs) * this.windowMs;
        const resetTime = new Date(windowStart + this.windowMs);
        const digest = crypto.createHmac('sha256', this.secret).update(key).digest('hex');
        return {
            id: `${this.namespace}:${windowStart}:${digest}`,
            resetTime
        };
    }

    async get(key) {
        await this.ensureIndex();
        const { id, resetTime } = this.getWindow(key);
        const record = await this.collectionProvider().findOne({ _id: id });
        return record ? { totalHits: record.hits, resetTime } : undefined;
    }

    async increment(key) {
        await this.ensureIndex();
        const { id, resetTime } = this.getWindow(key);
        const collection = this.collectionProvider();
        const update = {
            $inc: { hits: 1 },
            $setOnInsert: { namespace: this.namespace, expiresAt: resetTime }
        };
        let result;
        try {
            result = await collection.findOneAndUpdate(
                { _id: id },
                update,
                { upsert: true, returnDocument: 'after' }
            );
        } catch (error) {
            if (error?.code !== 11000) throw error;
            result = await collection.findOneAndUpdate(
                { _id: id },
                { $inc: { hits: 1 } },
                { returnDocument: 'after' }
            );
        }
        const record = result?.value || result;
        if (!record || !Number.isSafeInteger(record.hits)) {
            throw new Error('MongoDB did not return the updated rate-limit record.');
        }
        return { totalHits: record.hits, resetTime };
    }

    async decrement(key) {
        await this.ensureIndex();
        const { id } = this.getWindow(key);
        const collection = this.collectionProvider();
        const result = await collection.updateOne(
            { _id: id, hits: { $gt: 1 } },
            { $inc: { hits: -1 } }
        );
        if (!result.modifiedCount) await collection.deleteOne({ _id: id, hits: 1 });
    }

    async resetKey(key) {
        await this.ensureIndex();
        const { id } = this.getWindow(key);
        await this.collectionProvider().deleteOne({ _id: id });
    }

    async resetAll() {
        await this.ensureIndex();
        await this.collectionProvider().deleteMany({ namespace: this.namespace });
    }
}

module.exports = MongoRateLimitStore;
