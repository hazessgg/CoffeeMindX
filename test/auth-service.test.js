"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { AuthError, OTP_MAX_ATTEMPTS, OTP_TTL_MS } = require("../server/auth-utils");
const { createAuthService } = require("../server/auth-service");

class MemoryDocument {
    constructor(records, key) {
        this.records = records;
        this.key = key;
    }

    async get() {
        const record = this.records.get(this.key);
        return {
            exists: Boolean(record),
            data: () => (record ? { ...record } : undefined)
        };
    }

    async set(value, options = {}) {
        const previous = this.records.get(this.key) || {};
        this.records.set(this.key, options.merge ? { ...previous, ...value } : { ...value });
    }

    async update(value) {
        const previous = this.records.get(this.key);
        if (!previous) throw new Error("Document does not exist.");
        this.records.set(this.key, { ...previous, ...value });
    }

    async delete() {
        this.records.delete(this.key);
    }
}

class MemoryCollection {
    constructor(records) {
        this.records = records;
    }

    doc(id) {
        return new MemoryDocument(this.records, id);
    }
}

class MemoryFirestore {
    constructor() {
        this.collections = new Map();
    }

    collection(name) {
        if (!this.collections.has(name)) this.collections.set(name, new Map());
        return new MemoryCollection(this.collections.get(name));
    }

    async runTransaction(work) {
        const transaction = {
            get: reference => reference.get(),
            set: (reference, value, options) => reference.set(value, options),
            update: (reference, value) => reference.update(value)
        };
        return work(transaction);
    }

    read(collection, id) {
        return this.collections.get(collection)?.get(id) || null;
    }
}

function createHarness({ startTime = Date.now() } = {}) {
    let now = startTime;
    const sentCodes = [];
    const users = new Map();
    let sequence = 0;
    const auth = {
        async createUser({ email, password, displayName, emailVerified }) {
            if ([...users.values()].some(user => user.email === email)) {
                throw Object.assign(new Error("Already exists"), { code: "auth/email-already-exists" });
            }
            const user = {
                uid: `uid-${++sequence}`,
                email,
                password,
                displayName,
                emailVerified,
                providerData: [{ providerId: "password" }],
                metadata: { creationTime: new Date(now).toISOString() }
            };
            users.set(user.uid, user);
            return user;
        },
        async getUser(uid) {
            const user = users.get(uid);
            if (!user) throw Object.assign(new Error("Not found"), { code: "auth/user-not-found" });
            return { ...user, providerData: [...user.providerData], metadata: { ...user.metadata } };
        },
        async getUserByEmail(email) {
            const user = [...users.values()].find(record => record.email === email);
            if (!user) throw Object.assign(new Error("Not found"), { code: "auth/user-not-found" });
            return { ...user, providerData: [...user.providerData], metadata: { ...user.metadata } };
        },
        async updateUser(uid, updates) {
            const user = users.get(uid);
            if (
                updates.email
                && [...users.values()].some(other => other.uid !== uid && other.email === updates.email)
            ) {
                throw Object.assign(new Error("Already exists"), { code: "auth/email-already-exists" });
            }
            Object.assign(user, updates);
            return this.getUser(uid);
        },
        async createCustomToken(uid) {
            return `custom-token-for-${uid}`;
        },
        async verifyIdToken() {
            return { uid: [...users.keys()][0], auth_time: Math.floor(now / 1000) };
        },
        async createSessionCookie() {
            return "session-cookie";
        },
        async verifySessionCookie() {
            return { uid: [...users.keys()][0] };
        }
    };
    const db = new MemoryFirestore();
    const mailer = {
        async sendOtp(_email, code) {
            sentCodes.push(code);
        },
        async sendPasswordReset() {}
    };
    const service = createAuthService({
        auth,
        db,
        mailer,
        config: {
            otpPepper: "test-secret-with-more-than-thirty-two-characters",
            publicOrigin: "https://coffemindx.example"
        },
        clock: () => now
    });

    return {
        auth,
        db,
        service,
        sentCodes,
        setNow(value) {
            now = value;
        }
    };
}

async function createPendingAccount(harness, email = "test.user@gmail.com") {
    const result = await harness.service.createEmailAccount({
        fullname: "Coffee User",
        email,
        password: "A-long-test-password-2026",
        confirmPassword: "A-long-test-password-2026"
    });
    return { result, uid: "uid-1" };
}

test("registration stores only an OTP digest and verification unlocks a custom sign-in", async () => {
    const harness = createHarness();
    const { result, uid } = await createPendingAccount(harness);
    const challenge = harness.db.read("authOtpChallenges", uid);

    await assert.rejects(
        harness.service.createSession("a-valid-test-id-token"),
        error => error instanceof AuthError && error.code === "email_unverified"
    );
    assert.equal(result.email, "test.user@gmail.com");
    assert.equal("code" in result, false);
    assert.equal(challenge.status, "active");
    assert.match(challenge.otpHash, /^[a-f0-9]{64}$/);
    assert.equal(JSON.stringify(challenge).includes(harness.sentCodes[0]), false);

    const verified = await harness.service.verifyOtp(result.flowCookie, harness.sentCodes[0]);
    assert.equal(verified.verified, true);
    assert.equal(verified.customToken, `custom-token-for-${uid}`);
    assert.equal((await harness.auth.getUser(uid)).emailVerified, true);
    assert.equal(harness.db.read("users", uid).email, "test.user@gmail.com");
    const session = await harness.service.createSession("a-valid-test-id-token", false);
    assert.equal(session.maxAge, 12 * 60 * 60 * 1000);
});

test("incorrect OTPs consume attempts and lock the challenge after the maximum", async () => {
    const harness = createHarness();
    const { result, uid } = await createPendingAccount(harness);
    const incorrectCode = harness.sentCodes[0] === "000000" ? "000001" : "000000";

    for (let attempt = 1; attempt < OTP_MAX_ATTEMPTS; attempt += 1) {
        await assert.rejects(
            harness.service.verifyOtp(result.flowCookie, incorrectCode),
            error => error instanceof AuthError && error.code === "invalid_otp"
        );
    }
    await assert.rejects(
        harness.service.verifyOtp(result.flowCookie, incorrectCode),
        error => error instanceof AuthError && error.code === "otp_attempts_exhausted"
    );
    assert.equal(harness.db.read("authOtpChallenges", uid).status, "locked");
});

test("expired OTPs are invalidated and cannot verify an account", async () => {
    const startTime = 1_800_000_000_000;
    const harness = createHarness({ startTime });
    const { result, uid } = await createPendingAccount(harness);
    harness.setNow(startTime + OTP_TTL_MS + 1);

    await assert.rejects(
        harness.service.verifyOtp(result.flowCookie, harness.sentCodes[0]),
        error => error instanceof AuthError && error.code === "otp_expired"
    );
    assert.equal((await harness.auth.getUser(uid)).emailVerified, false);
    assert.equal(harness.db.read("authOtpChallenges", uid).otpHash, null);
});

test("resend cooldown and daily send caps are enforced server-side", async () => {
    const startTime = 1_800_000_000_000;
    const harness = createHarness({ startTime });
    const { result } = await createPendingAccount(harness);
    let flowCookie = result.flowCookie;

    await assert.rejects(
        harness.service.resendVerification(flowCookie),
        error => error instanceof AuthError && error.code === "otp_cooldown"
    );

    for (let send = 1; send < 5; send += 1) {
        harness.setNow(startTime + send * 61_000);
        const status = await harness.service.getVerificationStatus(flowCookie);
        const resent = await harness.service.resendVerification(flowCookie);
        assert.equal(resent.email, status.email);
        flowCookie = resent.flowCookie;
    }

    harness.setNow(startTime + 5 * 61_000);
    await assert.rejects(
        harness.service.resendVerification(flowCookie),
        error => error instanceof AuthError && error.code === "otp_send_limit"
    );
});

test("changing Gmail verifies the new inbox before updating the Firebase account", async () => {
    const startTime = 1_800_000_000_000;
    const harness = createHarness({ startTime });
    const { result, uid } = await createPendingAccount(harness);
    harness.setNow(startTime + 61_000);

    const changed = await harness.service.changeVerificationEmail(
        result.flowCookie,
        "new.address@gmail.com"
    );
    assert.equal((await harness.auth.getUser(uid)).email, "test.user@gmail.com");

    await assert.rejects(
        harness.service.verifyOtp(changed.flowCookie, harness.sentCodes[0]),
        error => error instanceof AuthError && error.code === "invalid_otp"
    );
    const verified = await harness.service.verifyOtp(
        changed.flowCookie,
        harness.sentCodes[1]
    );
    assert.equal(verified.verified, true);
    assert.equal((await harness.auth.getUser(uid)).email, "new.address@gmail.com");
    assert.equal(harness.db.read("users", uid).email, "new.address@gmail.com");
});

test("verification reports a Gmail collision and allows changing to an unused address", async () => {
    const startTime = 1_800_000_000_000;
    const harness = createHarness({ startTime });
    const { result, uid } = await createPendingAccount(harness);
    harness.setNow(startTime + 61_000);
    const changed = await harness.service.changeVerificationEmail(
        result.flowCookie,
        "taken.address@gmail.com"
    );
    await harness.auth.createUser({
        email: "taken.address@gmail.com",
        password: "A-long-test-password-2026",
        displayName: "Existing User",
        emailVerified: true
    });

    await assert.rejects(
        harness.service.verifyOtp(changed.flowCookie, harness.sentCodes[1]),
        error => error instanceof AuthError && error.code === "email_in_use"
    );

    harness.setNow(startTime + 122_000);
    const retry = await harness.service.changeVerificationEmail(
        changed.flowCookie,
        "available.address@gmail.com"
    );
    const verified = await harness.service.verifyOtp(retry.flowCookie, harness.sentCodes[2]);
    assert.equal(verified.verified, true);
    assert.equal((await harness.auth.getUser(uid)).email, "available.address@gmail.com");
});

test("Firebase Auth permission failures are reported as server configuration errors", async () => {
    const harness = createHarness();
    const { result } = await createPendingAccount(harness);
    harness.auth.updateUser = async () => {
        throw Object.assign(new Error("permission denied"), {
            code: "auth/insufficient-permission"
        });
    };

    await assert.rejects(
        harness.service.verifyOtp(result.flowCookie, harness.sentCodes[0]),
        error => error instanceof AuthError
            && error.status === 503
            && error.code === "firebase_auth_permission_missing"
    );
});
