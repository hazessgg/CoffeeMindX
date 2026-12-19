"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { createApplication, createConfig } = require("../server");

test("Netlify environment defaults to HTTPS origin and trusted proxy", () => {
    const config = createConfig({
        NODE_ENV: "production",
        NETLIFY: "true",
        URL: "https://mindxcoffe.netlify.app"
    });
    assert.equal(config.publicOrigin, "https://mindxcoffe.netlify.app");
    assert.equal(config.cookieSecure, true);
    assert.equal(config.trustProxy, 1);
});

test("private HTML routes require a verified server session", async t => {
    const config = createConfig({
        NODE_ENV: "test",
        PUBLIC_ORIGIN: "http://127.0.0.1:5500",
        SESSION_COOKIE_SECURE: "false",
        TRUST_PROXY: "0",
        OTP_PEPPER: "a-test-secret-with-at-least-thirty-two-characters"
    });
    const app = createApplication({
        auth: null,
        db: null,
        service: null,
        mailer: null,
        config
    });
    const server = await new Promise(resolve => {
        const listeningServer = app.listen(0, "127.0.0.1", () => resolve(listeningServer));
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const origin = `http://127.0.0.1:${server.address().port}`;

    for (const [page, next] of [
        ["account.html", "account"],
        ["Google.html", "google"],
        ["order.html", "order"],
        ["admin.html", "admin"]
    ]) {
        const response = await fetch(`${origin}/${page}`, { redirect: "manual" });
        assert.equal(response.status, 302);
        assert.equal(
            response.headers.get("location"),
            `/login.html?next=${next}`
        );
    }

    const publicPage = await fetch(`${origin}/index.html`);
    assert.equal(publicPage.status, 200);
    for (const page of ["verify-email.html", "reset-password.html"]) {
        const response = await fetch(`${origin}/${page}`);
        assert.equal(response.status, 200);
    }

    const registration = await fetch(`${origin}/api/auth/register`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Origin: config.publicOrigin
        },
        body: JSON.stringify({ termsAccepted: true })
    });
    assert.equal(registration.status, 503);
    assert.equal((await registration.json()).error, "auth_backend_not_configured");
});

test("health checks expose configuration state without requiring secrets", async t => {
    const config = createConfig({
        NODE_ENV: "test",
        PUBLIC_ORIGIN: "http://127.0.0.1:5500",
        SESSION_COOKIE_SECURE: "false",
        TRUST_PROXY: "0",
        OTP_PEPPER: "a-test-secret-with-at-least-thirty-two-characters"
    });
    const app = createApplication({
        auth: null,
        db: null,
        service: null,
        mailer: null,
        config
    });
    const server = await new Promise(resolve => {
        const listeningServer = app.listen(0, "127.0.0.1", () => resolve(listeningServer));
    });
    t.after(() => new Promise(resolve => server.close(resolve)));

    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
        status: "ok",
        configured: {
            firebase: false,
            email: false,
            otpSecret: true
        }
    });
});

test("private feature pages require a complete personal profile", async t => {
    const config = createConfig({
        NODE_ENV: "test",
        PUBLIC_ORIGIN: "http://127.0.0.1:5500",
        SESSION_COOKIE_SECURE: "false",
        TRUST_PROXY: "0",
        OTP_PEPPER: "a-test-secret-with-at-least-thirty-two-characters"
    });
    let profile = null;
    const db = {
        collection() {
            return {
                doc() {
                    return {
                        async get() {
                            return { exists: Boolean(profile), data: () => profile };
                        }
                    };
                }
            };
        }
    };
    const service = {
        async verifySessionCookie() {
            return {
                user: { uid: "verified-user" },
                decoded: { uid: "verified-user" }
            };
        }
    };
    const app = createApplication({ auth: {}, db, service, mailer: null, config });
    const server = await new Promise(resolve => {
        const listeningServer = app.listen(0, "127.0.0.1", () => resolve(listeningServer));
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const sessionHeaders = { Cookie: "cmx_session=verified-session" };

    const incompleteProfileResponse = await fetch(`${origin}/Google.html`, {
        headers: sessionHeaders,
        redirect: "manual"
    });
    assert.equal(incompleteProfileResponse.status, 302);
    assert.equal(incompleteProfileResponse.headers.get("location"), "/account.html?next=google");

    const accountPage = await fetch(`${origin}/account.html`, {
        headers: sessionHeaders,
        redirect: "manual"
    });
    assert.equal(accountPage.status, 200);

    profile = {
        fullname: "Coffee User",
        phone: "+1 555 555 5555",
        birthDate: "1990-01-01",
        address: "123 Coffee Street"
    };
    const completeProfileResponse = await fetch(`${origin}/Google.html`, {
        headers: sessionHeaders,
        redirect: "manual"
    });
    assert.equal(completeProfileResponse.status, 200);
});
