"use strict";

const assert = require("node:assert/strict");
const express = require("express");
const test = require("node:test");
const { createAuthRouter } = require("../server/auth-router");

const sessionCookieValue = "firebase-session-cookie";
const flowCookieValue = "user123.flow-token";

test("account API sets HttpOnly cookies and does not return the OTP", async t => {
    let registerCalls = 0;
    const service = {
        async createEmailAccount() {
            registerCalls += 1;
            return {
                flowCookie: flowCookieValue,
                email: "person@gmail.com",
                expiresAt: Date.now() + 300000,
                resendAfter: Date.now() + 60000
            };
        },
        async createSession(_idToken, remember) {
            return {
                sessionCookie: sessionCookieValue,
                maxAge: remember ? 5000 : 1000,
                user: { uid: "user123", email: "person@gmail.com" }
            };
        }
    };
    const app = express();
    const config = {
        publicOrigin: "http://127.0.0.1",
        otpPepper: "a-test-secret-with-at-least-thirty-two-characters",
        cookieSecure: false
    };
    app.use(express.json());
    app.use("/api/auth", createAuthRouter({ service, mailer: {}, config }));
    const server = await new Promise(resolve => {
        const listeningServer = app.listen(0, "127.0.0.1", () => resolve(listeningServer));
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const origin = `http://127.0.0.1:${server.address().port}`;

    const registration = await fetch(`${origin}/api/auth/register`, {
        method: "POST",
        headers: {
            Origin: origin,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({ termsAccepted: true })
    });
    assert.equal(registration.status, 201);
    assert.match(registration.headers.get("set-cookie"), /HttpOnly/i);
    assert.match(registration.headers.get("set-cookie"), /SameSite=Strict/i);
    const registrationBody = await registration.json();
    assert.equal(registrationBody.accepted, true);
    assert.equal("otp" in registrationBody, false);
    assert.equal(registerCalls, 1);

    const session = await fetch(`${origin}/api/auth/session`, {
        method: "POST",
        headers: {
            Origin: origin,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({ idToken: "a-valid-test-token", remember: false })
    });
    assert.equal(session.status, 200);
    assert.match(session.headers.get("set-cookie"), /HttpOnly/i);
    assert.match(session.headers.get("set-cookie"), /SameSite=Lax/i);
    assert.match(session.headers.get("set-cookie"), /Max-Age=1/i);
});

test("state-changing account endpoints reject cross-origin requests", async t => {
    let called = false;
    const service = {
        async createEmailAccount() {
            called = true;
            return {
                flowCookie: flowCookieValue,
                email: "person@gmail.com",
                expiresAt: Date.now() + 300000,
                resendAfter: Date.now() + 60000
            };
        }
    };
    const app = express();
    app.use(express.json());
    app.use("/api/auth", createAuthRouter({
        service,
        mailer: {},
        config: {
            publicOrigin: "http://127.0.0.1",
            otpPepper: "a-test-secret-with-at-least-thirty-two-characters",
            cookieSecure: false
        }
    }));
    const server = await new Promise(resolve => {
        const listeningServer = app.listen(0, "127.0.0.1", () => resolve(listeningServer));
    });
    t.after(() => new Promise(resolve => server.close(resolve)));

    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/register`, {
        method: "POST",
        headers: {
            Origin: "https://attacker.example",
            "Content-Type": "application/json"
        },
        body: JSON.stringify({ termsAccepted: true })
    });
    assert.equal(response.status, 403);
    assert.equal(called, false);
});

test("development API errors expose only a safe diagnostic code", async t => {
    const app = express();
    app.use(express.json());
    app.use("/api/auth", createAuthRouter({
        service: {
            async verifyOtp() {
                throw Object.assign(new Error("sensitive provider details"), {
                    code: "permission-denied"
                });
            }
        },
        mailer: {},
        config: {
            nodeEnvironment: "development",
            publicOrigin: "http://127.0.0.1",
            otpPepper: "a-test-secret-with-at-least-thirty-two-characters",
            cookieSecure: false
        }
    }));
    const server = await new Promise(resolve => {
        const listeningServer = app.listen(0, "127.0.0.1", () => resolve(listeningServer));
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const origin = `http://127.0.0.1:${server.address().port}`;

    const response = await fetch(`${origin}/api/auth/otp/verify`, {
        method: "POST",
        headers: {
            Origin: origin,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({ code: "123456" })
    });
    const body = await response.json();
    assert.equal(response.status, 500);
    assert.deepEqual(body.diagnostic, {
        errorName: "Error",
        errorCode: "permission-denied"
    });
    assert.equal(JSON.stringify(body).includes("sensitive provider details"), false);
});
