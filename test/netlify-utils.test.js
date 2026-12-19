"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { normalizeNetlifyEvent } = require("../server/netlify-utils");

test("Netlify API rewrites are normalized to Express API paths", () => {
    const event = normalizeNetlifyEvent({
        path: "/.netlify/functions/api/api/auth/session",
        rawUrl: "https://mindxcoffe.netlify.app/.netlify/functions/api/api/auth/session?source=login",
        headers: { host: "mindxcoffe.netlify.app" }
    });

    assert.equal(event.path, "/api/auth/session");
    assert.equal(event.rawPath, "/api/auth/session");
    assert.equal(
        event.rawUrl,
        "https://mindxcoffe.netlify.app/api/auth/session?source=login"
    );
});

test("Netlify protected-page rewrites preserve the private route", () => {
    const event = normalizeNetlifyEvent({
        path: "/.netlify/functions/api/Google.html",
        rawUrl: "https://mindxcoffe.netlify.app/.netlify/functions/api/Google.html?next=order",
        headers: { host: "mindxcoffe.netlify.app" }
    });

    assert.equal(event.path, "/Google.html");
    assert.equal(event.rawUrl, "https://mindxcoffe.netlify.app/Google.html?next=order");
});

test("direct API paths remain unchanged when running outside Netlify rewrites", () => {
    const event = normalizeNetlifyEvent({
        path: "/api/health",
        rawUrl: "http://localhost:5500/api/health",
        headers: { host: "localhost:5500" }
    });

    assert.equal(event.path, "/api/health");
    assert.equal(event.rawUrl, "http://localhost:5500/api/health");
});
