"use strict";

const crypto = require("node:crypto");

const OTP_LENGTH = 6;
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_MAX_SENDS_PER_DAY = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

class AuthError extends Error {
    constructor(status, code, message, details = {}) {
        super(message);
        this.name = "AuthError";
        this.status = status;
        this.code = code;
        this.details = details;
    }
}

function normalizeEmail(value) {
    return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function isGmailAddress(value) {
    return /^[^\s@]+@gmail\.com$/i.test(normalizeEmail(value));
}

function createOtp() {
    return crypto.randomInt(0, 10 ** OTP_LENGTH).toString().padStart(OTP_LENGTH, "0");
}

function createFlowToken() {
    return crypto.randomBytes(32).toString("base64url");
}

function hashSecret(value, pepper) {
    return crypto.createHmac("sha256", pepper).update(value).digest("hex");
}

function safeEqualHex(first, second) {
    if (typeof first !== "string" || typeof second !== "string") return false;
    if (!/^[a-f0-9]{64}$/i.test(first) || !/^[a-f0-9]{64}$/i.test(second)) return false;

    return crypto.timingSafeEqual(
        Buffer.from(first, "hex"),
        Buffer.from(second, "hex")
    );
}

function encodeFlowCookie(uid, token) {
    return `${uid}.${token}`;
}

function decodeFlowCookie(value) {
    if (typeof value !== "string") return null;
    const match = /^([A-Za-z0-9_-]{1,128})\.([A-Za-z0-9_-]{43})$/.exec(value);
    if (!match) return null;
    return { uid: match[1], token: match[2] };
}

function maskEmail(value) {
    const email = normalizeEmail(value);
    const separator = email.indexOf("@");
    if (separator <= 0) return "";
    const local = email.slice(0, separator);
    const visible = local.length > 2 ? local.slice(0, 2) : local.slice(0, 1);
    return `${visible}${"*".repeat(Math.max(2, local.length - visible.length))}${email.slice(separator)}`;
}

module.exports = {
    AuthError,
    DAY_MS,
    OTP_LENGTH,
    OTP_MAX_ATTEMPTS,
    OTP_MAX_SENDS_PER_DAY,
    OTP_RESEND_COOLDOWN_MS,
    OTP_TTL_MS,
    createFlowToken,
    createOtp,
    decodeFlowCookie,
    encodeFlowCookie,
    hashSecret,
    isGmailAddress,
    maskEmail,
    normalizeEmail,
    safeEqualHex
};
