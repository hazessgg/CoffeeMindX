"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
    createFlowToken,
    createOtp,
    decodeFlowCookie,
    encodeFlowCookie,
    hashSecret,
    isGmailAddress,
    maskEmail,
    normalizeEmail,
    safeEqualHex
} = require("../server/auth-utils");

test("Gmail addresses are normalized and restricted to the Gmail domain", () => {
    assert.equal(normalizeEmail("  Coffee.User+1@GMAIL.COM "), "coffee.user+1@gmail.com");
    assert.equal(isGmailAddress("Coffee.User+1@gmail.com"), true);
    assert.equal(isGmailAddress("user@example.com"), false);
    assert.equal(isGmailAddress("not an email@gmail.com"), false);
});

test("OTP generation always returns six digits, including leading zeroes", () => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
        assert.match(createOtp(), /^\d{6}$/);
    }
});

test("OTP hashes are keyed and compared without accepting malformed values", () => {
    const digest = hashSecret("001234", "this-is-a-test-pepper-with-32-chars");
    assert.equal(digest.length, 64);
    assert.equal(
        safeEqualHex(digest, hashSecret("001234", "this-is-a-test-pepper-with-32-chars")),
        true
    );
    assert.equal(
        safeEqualHex(digest, hashSecret("001235", "this-is-a-test-pepper-with-32-chars")),
        false
    );
    assert.equal(safeEqualHex("not-a-hash", digest), false);
});

test("verification flow cookies reject malformed and tampered values", () => {
    const uid = "firebase_user-123";
    const token = createFlowToken();
    assert.equal(decodeFlowCookie(encodeFlowCookie(uid, token)).uid, uid);
    assert.equal(decodeFlowCookie(`${uid}.${token.slice(1)}`), null);
    assert.equal(decodeFlowCookie("uid.invalid"), null);
});

test("email masking preserves the domain and hides most local-part characters", () => {
    assert.equal(maskEmail("coffemindx@gmail.com"), "co********@gmail.com");
    assert.equal(maskEmail("a@gmail.com"), "a**@gmail.com");
    assert.equal(maskEmail("invalid"), "");
});

