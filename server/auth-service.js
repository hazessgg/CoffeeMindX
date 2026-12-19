"use strict";

const { FieldValue } = require("firebase-admin/firestore");
const {
    AuthError,
    DAY_MS,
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
} = require("./auth-utils");

const OTP_COLLECTION = "authOtpChallenges";
const RATE_LIMIT_COLLECTION = "authRateLimits";
const USERS_COLLECTION = "users";
const SESSION_MAX_AGE_MS = 5 * 24 * 60 * 60 * 1000;
const SESSION_MAX_AGE_SHORT_MS = 12 * 60 * 60 * 1000;
const FLOW_COOKIE_MAX_AGE_MS = 10 * 60 * 1000;
const EMAIL_CHANGE_REAUTH_SECONDS = 5 * 60;

function hasProvider(user, providerId) {
    return user.providerData.some(provider => provider.providerId === providerId);
}

function authAdminPermissionError() {
    return new AuthError(
        503,
        "firebase_auth_permission_missing",
        "The server Firebase service account needs Firebase Authentication Admin permissions."
    );
}

async function updateAuthUser(auth, uid, updates) {
    try {
        return await auth.updateUser(uid, updates);
    } catch (error) {
        if (error.code === "auth/email-already-exists") {
            throw new AuthError(409, "email_in_use", "This Gmail is already registered.");
        }
        if (error.code === "auth/insufficient-permission") {
            throw authAdminPermissionError();
        }
        throw error;
    }
}

function usernameFrom(user) {
    const local = normalizeEmail(user.email).split("@")[0]
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, "")
        .slice(0, 24);
    return `${local || "coffee"}-${user.uid.slice(0, 6).toLowerCase()}`;
}

function createAuthService({ auth, db, mailer, config, clock = Date.now }) {
    const otpCollection = db.collection(OTP_COLLECTION);
    const rateLimitCollection = db.collection(RATE_LIMIT_COLLECTION);

    function requireOtpSecret() {
        if (typeof config.otpPepper !== "string" || config.otpPepper.length < 32) {
            throw new AuthError(
                503,
                "otp_not_configured",
                "Email verification is not configured on the server."
            );
        }
    }

    function requireMailer() {
        if (!mailer) {
            throw new AuthError(
                503,
                "email_not_configured",
                "Email delivery is not configured on the server."
            );
        }
    }

    async function reserveOtp(uid, email) {
        requireOtpSecret();
        requireMailer();

        const now = clock();
        const code = createOtp();
        const flowToken = createFlowToken();
        const otpHash = hashSecret(code, config.otpPepper);
        const flowTokenHash = hashSecret(flowToken, config.otpPepper);
        const reference = otpCollection.doc(uid);

        const reservation = await db.runTransaction(async transaction => {
            const snapshot = await transaction.get(reference);
            const previous = snapshot.exists ? snapshot.data() : {};
            const windowStartedAt = Number(previous.windowStartedAt) || now;
            const withinWindow = now - windowStartedAt < DAY_MS;
            const sends = withinWindow ? Number(previous.sendCount) || 0 : 0;
            const lastSentAt = Number(previous.lastSentAt) || 0;
            const retryAfterSeconds = Math.ceil(
                (OTP_RESEND_COOLDOWN_MS - (now - lastSentAt)) / 1000
            );

            if (retryAfterSeconds > 0) {
                throw new AuthError(
                    429,
                    "otp_cooldown",
                    "Please wait before requesting another verification code.",
                    { retryAfter: retryAfterSeconds }
                );
            }
            if (sends >= OTP_MAX_SENDS_PER_DAY) {
                throw new AuthError(
                    429,
                    "otp_send_limit",
                    "The daily verification-code limit has been reached."
                );
            }

            transaction.set(reference, {
                email,
                otpHash,
                flowTokenHash,
                status: "sending",
                expiresAt: now + OTP_TTL_MS,
                attempts: 0,
                sendCount: sends + 1,
                windowStartedAt: withinWindow ? windowStartedAt : now,
                lastSentAt: now,
                updatedAt: FieldValue.serverTimestamp()
            }, { merge: true });

            return { code, flowToken, expiresAt: now + OTP_TTL_MS };
        });

        try {
            await mailer.sendOtp(email, reservation.code);
        } catch (error) {
            await reference.set({
                otpHash: null,
                flowTokenHash: null,
                status: "send-failed",
                updatedAt: FieldValue.serverTimestamp()
            }, { merge: true });
            console.error("Verification email delivery failed.");
            throw new AuthError(
                503,
                "email_delivery_failed",
                "The verification email could not be sent. Please try again later."
            );
        }

        await reference.set({
            status: "active",
            updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });

        return {
            flowCookie: encodeFlowCookie(uid, reservation.flowToken),
            expiresAt: reservation.expiresAt,
            resendAfter: clock() + OTP_RESEND_COOLDOWN_MS,
            email
        };
    }

    async function decodeAndVerifyFlow(flowCookie) {
        requireOtpSecret();
        const decoded = decodeFlowCookie(flowCookie);
        if (!decoded) {
            throw new AuthError(401, "otp_flow_expired", "The verification flow has expired.");
        }

        const reference = otpCollection.doc(decoded.uid);
        const snapshot = await reference.get();
        if (!snapshot.exists) {
            throw new AuthError(401, "otp_flow_expired", "The verification flow has expired.");
        }

        const challenge = snapshot.data();
        const suppliedHash = hashSecret(decoded.token, config.otpPepper);
        if (!safeEqualHex(challenge.flowTokenHash, suppliedHash)) {
            throw new AuthError(401, "otp_flow_expired", "The verification flow has expired.");
        }

        return {
            uid: decoded.uid,
            reference,
            challenge,
            flowTokenHash: hashSecret(decoded.token, config.otpPepper)
        };
    }

    async function ensureProfile(user) {
        const reference = db.collection(USERS_COLLECTION).doc(user.uid);
        const profile = await db.runTransaction(async transaction => {
            const snapshot = await transaction.get(reference);
            if (snapshot.exists) {
                const existing = snapshot.data();
                transaction.set(reference, {
                    email: user.email,
                    fullname: existing.fullname || user.displayName || user.email.split("@")[0],
                    updatedAt: FieldValue.serverTimestamp()
                }, { merge: true });
                return { ...existing, email: user.email };
            }

            const initial = {
                uid: user.uid,
                fullname: user.displayName || user.email.split("@")[0],
                username: usernameFrom(user),
                email: user.email,
                role: "user",
                createdAt: FieldValue.serverTimestamp()
            };
            transaction.set(reference, initial);
            return initial;
        });
        return profile;
    }

    async function completeVerification(uid, verifiedEmail) {
        let user = await auth.getUser(uid);
        const targetEmail = normalizeEmail(verifiedEmail);
        if (!isGmailAddress(targetEmail)) {
            throw new AuthError(400, "gmail_required", "A valid Gmail address is required.");
        }
        if (normalizeEmail(user.email) !== targetEmail) {
            user = await updateAuthUser(auth, uid, {
                email: targetEmail,
                emailVerified: true
            });
        } else if (!user.emailVerified) {
            user = await updateAuthUser(auth, uid, { emailVerified: true });
        }
        await ensureProfile(user);
        let customToken;
        try {
            customToken = await auth.createCustomToken(uid);
        } catch (error) {
            if (error.code === "auth/insufficient-permission") {
                throw authAdminPermissionError();
            }
            throw error;
        }

        await otpCollection.doc(uid).set({
            otpHash: null,
            flowTokenHash: null,
            status: "verified",
            updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });

        return { verified: true, customToken };
    }

    async function createEmailAccount({ fullname, email, password, confirmPassword }) {
        requireOtpSecret();
        requireMailer();
        const displayName = typeof fullname === "string" ? fullname.trim() : "";
        const normalizedEmail = normalizeEmail(email);

        if (displayName.length < 2 || displayName.length > 80) {
            throw new AuthError(400, "invalid_name", "Enter a name between 2 and 80 characters.");
        }
        if (!isGmailAddress(normalizedEmail)) {
            throw new AuthError(400, "gmail_required", "Enter a valid Gmail address.");
        }
        if (typeof password !== "string" || password.length < 8 || password.length > 128) {
            throw new AuthError(400, "invalid_password", "Use a password between 8 and 128 characters.");
        }
        if (password !== confirmPassword) {
            throw new AuthError(400, "password_mismatch", "The passwords do not match.");
        }

        let user;
        try {
            user = await auth.createUser({
                email: normalizedEmail,
                password,
                displayName,
                emailVerified: false
            });
        } catch (error) {
            if (error.code === "auth/email-already-exists") {
                throw new AuthError(409, "email_in_use", "This Gmail is already registered.");
            }
            if (["auth/invalid-email", "auth/invalid-password"].includes(error.code)) {
                throw new AuthError(400, "invalid_registration", "Review the Gmail address and password.");
            }
            throw error;
        }

        try {
            const verification = await reserveOtp(user.uid, normalizedEmail);
            return { ...verification, email: normalizedEmail };
        } catch (error) {
            throw new AuthError(
                error.status || 503,
                error.code || "email_delivery_failed",
                "Your account was created, but the verification email was not sent. Sign in to request another code."
            );
        }
    }

    async function startVerification({ idToken, email }) {
        requireOtpSecret();
        requireMailer();
        if (typeof idToken !== "string" || idToken.length < 20) {
            throw new AuthError(401, "invalid_identity_token", "Sign in again before requesting a code.");
        }

        let decoded;
        try {
            decoded = await auth.verifyIdToken(idToken, true);
        } catch {
            throw new AuthError(401, "invalid_identity_token", "Sign in again before requesting a code.");
        }
        const user = await auth.getUser(decoded.uid);
        const requestedEmail = normalizeEmail(email);
        const targetEmail = requestedEmail || normalizeEmail(user.email);

        if (!isGmailAddress(targetEmail)) {
            throw new AuthError(400, "gmail_required", "Enter a valid Gmail address.");
        }
        if (!hasProvider(user, "password") && !hasProvider(user, "google.com")) {
            throw new AuthError(403, "unsupported_provider", "Use a supported sign-in method.");
        }

        if (normalizeEmail(user.email) !== targetEmail) {
            const authTime = Number(decoded.auth_time) || 0;
            const ageSeconds = Math.floor(Date.now() / 1000) - authTime;
            if (ageSeconds > EMAIL_CHANGE_REAUTH_SECONDS) {
                throw new AuthError(
                    401,
                    "recent_login_required",
                    "Sign in again before changing the Gmail on this account."
                );
            }

            try {
                const existing = await auth.getUserByEmail(targetEmail);
                if (existing.uid !== user.uid) {
                    throw new AuthError(409, "email_in_use", "This Gmail is already registered.");
                }
            } catch (error) {
                if (error instanceof AuthError) throw error;
                if (error.code !== "auth/user-not-found") throw error;
            }

            if (user.emailVerified) {
                await updateAuthUser(auth, user.uid, { emailVerified: false });
            }
        } else if (user.emailVerified) {
            throw new AuthError(409, "already_verified", "This account is already verified.");
        }

        return reserveOtp(user.uid, targetEmail);
    }

    async function getVerificationStatus(flowCookie) {
        const { challenge } = await decodeAndVerifyFlow(flowCookie);
        return {
            email: challenge.email,
            maskedEmail: maskEmail(challenge.email),
            status: challenge.status,
            expiresAt: challenge.expiresAt,
            resendAfter: Number(challenge.lastSentAt) + OTP_RESEND_COOLDOWN_MS,
            attemptsRemaining: Math.max(0, OTP_MAX_ATTEMPTS - (Number(challenge.attempts) || 0))
        };
    }

    async function resendVerification(flowCookie) {
        const { uid, challenge } = await decodeAndVerifyFlow(flowCookie);
        const user = await auth.getUser(uid);
        if (user.emailVerified) {
            throw new AuthError(409, "already_verified", "This account is already verified.");
        }
        return reserveOtp(uid, challenge.email);
    }

    async function verifyOtp(flowCookie, code) {
        const { uid, reference, flowTokenHash } = await decodeAndVerifyFlow(flowCookie);
        const suppliedCode = typeof code === "string" ? code.trim() : "";
        if (!/^\d{6}$/.test(suppliedCode)) {
            throw new AuthError(400, "invalid_code_format", "Enter the 6-digit verification code.");
        }

        const result = await db.runTransaction(async transaction => {
            const snapshot = await transaction.get(reference);
            if (!snapshot.exists) {
                throw new AuthError(401, "otp_flow_expired", "The verification flow has expired.");
            }
            const challenge = snapshot.data();
            if (!safeEqualHex(challenge.flowTokenHash, flowTokenHash)) {
                throw new AuthError(401, "otp_flow_expired", "The verification flow has expired.");
            }
            const now = clock();
            if (challenge.status === "verified") {
                return { verified: true, email: challenge.email };
            }
            if (challenge.status === "verifying") {
                return { verifying: true, email: challenge.email };
            }
            if (challenge.status !== "active") {
                throw new AuthError(410, "otp_expired", "Request a new verification code.");
            }
            if (Number(challenge.expiresAt) <= now) {
                transaction.update(reference, {
                    status: "expired",
                    otpHash: null,
                    updatedAt: FieldValue.serverTimestamp()
                });
                return { expired: true };
            }

            const suppliedHash = hashSecret(suppliedCode, config.otpPepper);
            if (!safeEqualHex(challenge.otpHash, suppliedHash)) {
                const attempts = (Number(challenge.attempts) || 0) + 1;
                transaction.update(reference, {
                    attempts,
                    status: attempts >= OTP_MAX_ATTEMPTS ? "locked" : "active",
                    otpHash: attempts >= OTP_MAX_ATTEMPTS ? null : challenge.otpHash,
                    updatedAt: FieldValue.serverTimestamp()
                });
                return {
                    invalid: true,
                    attemptsRemaining: Math.max(0, OTP_MAX_ATTEMPTS - attempts)
                };
            }

            transaction.update(reference, {
                status: "verifying",
                otpHash: null,
                updatedAt: FieldValue.serverTimestamp()
            });
            return { verifying: true, email: challenge.email };
        });

        if (result.expired) {
            throw new AuthError(410, "otp_expired", "The code has expired. Request a new one.");
        }
        if (result.invalid) {
            throw new AuthError(
                result.attemptsRemaining === 0 ? 429 : 400,
                result.attemptsRemaining === 0 ? "otp_attempts_exhausted" : "invalid_otp",
                result.attemptsRemaining === 0
                    ? "Too many incorrect codes. Request a new verification code."
                    : "That code is not correct.",
                { attemptsRemaining: result.attemptsRemaining }
            );
        }

        return completeVerification(uid, result.email);
    }

    async function changeVerificationEmail(flowCookie, email) {
        const { uid, challenge } = await decodeAndVerifyFlow(flowCookie);
        const targetEmail = normalizeEmail(email);
        if (!isGmailAddress(targetEmail)) {
            throw new AuthError(400, "gmail_required", "Enter a valid Gmail address.");
        }

        const user = await auth.getUser(uid);
        if (user.emailVerified) {
            throw new AuthError(409, "already_verified", "This account is already verified.");
        }
        if (targetEmail === normalizeEmail(challenge.email)) {
            throw new AuthError(400, "email_unchanged", "Enter a different Gmail address.");
        }

        try {
            const existing = await auth.getUserByEmail(targetEmail);
            if (existing.uid !== uid) {
                throw new AuthError(409, "email_in_use", "This Gmail is already registered.");
            }
        } catch (error) {
            if (error instanceof AuthError) throw error;
            if (error.code !== "auth/user-not-found") throw error;
        }

        if (user.emailVerified) {
            await auth.updateUser(uid, { emailVerified: false });
        }
        return reserveOtp(uid, targetEmail);
    }

    async function verifySessionCookie(cookie) {
        if (typeof cookie !== "string" || !cookie) {
            throw new AuthError(401, "unauthenticated", "Sign in to continue.");
        }

        let decoded;
        try {
            decoded = await auth.verifySessionCookie(cookie, true);
        } catch {
            throw new AuthError(401, "unauthenticated", "Sign in to continue.");
        }

        const user = await auth.getUser(decoded.uid);
        if (!user.emailVerified) {
            throw new AuthError(403, "email_unverified", "Verify your Gmail to continue.");
        }
        if (!isGmailAddress(user.email)) {
            throw new AuthError(403, "gmail_required", "A verified Gmail address is required.");
        }

        return { decoded, user };
    }

    async function createSession(idToken, persistent = true) {
        if (typeof idToken !== "string" || idToken.length < 20) {
            throw new AuthError(401, "invalid_identity_token", "Sign in again to continue.");
        }

let decoded;
try {
    decoded = await auth.verifyIdToken(idToken, true);
} catch (error) {
    console.error("Firebase ID token verification failed:", {
        code: error.code,
        message: error.message
    });

    throw new AuthError(
        401,
        "invalid_identity_token",
        "Sign in again to continue."
    );
}

        const user = await auth.getUser(decoded.uid);
        if (!user.email) {
            throw new AuthError(409, "email_required", "A verified Gmail address is required.");
        }
        if (!isGmailAddress(user.email)) {
            throw new AuthError(409, "gmail_required", "Use a Gmail address to continue.");
        }
        if (!user.emailVerified) {
            throw new AuthError(403, "email_unverified", "Verify your Gmail before signing in.");
        }
        if (!hasProvider(user, "password") && !hasProvider(user, "google.com")) {
            throw new AuthError(403, "unsupported_provider", "Use a supported sign-in method.");
        }
        if (
            ["password", "google.com"].includes(decoded.firebase?.sign_in_provider)
            && !hasProvider(user, decoded.firebase.sign_in_provider)
        ) {
            throw new AuthError(401, "invalid_identity_token", "Sign in again to continue.");
        }

        await ensureProfile(user);
        const maxAge = persistent ? SESSION_MAX_AGE_MS : SESSION_MAX_AGE_SHORT_MS;
        const sessionCookie = await auth.createSessionCookie(idToken, { expiresIn: maxAge });
        return {
            sessionCookie,
            maxAge,
            user: {
                uid: user.uid,
                email: user.email,
                displayName: user.displayName || "",
                photoURL: user.photoURL || "",
                emailVerified: user.emailVerified,
                createdAt: user.metadata.creationTime || null,
                providers: user.providerData.map(provider => provider.providerId)
            }
        };
    }

    async function getSession(cookie) {
        const { user } = await verifySessionCookie(cookie);
        const snapshot = await db.collection(USERS_COLLECTION).doc(user.uid).get();
        return {
            authenticated: true,
            user: {
                uid: user.uid,
                email: user.email,
                displayName: user.displayName || "",
                photoURL: user.photoURL || "",
                emailVerified: user.emailVerified,
                createdAt: user.metadata.creationTime || null,
                providers: user.providerData.map(provider => provider.providerId),
                profile: snapshot.exists ? snapshot.data() : null
            }
        };
    }

    async function requestPasswordReset(email) {
        requireOtpSecret();
        requireMailer();
        const normalizedEmail = normalizeEmail(email);
        if (!isGmailAddress(normalizedEmail)) {
            throw new AuthError(400, "gmail_required", "Enter a valid Gmail address.");
        }

        const limitId = hashSecret(`password-reset:${normalizedEmail}`, config.otpPepper);
        const limitReference = rateLimitCollection.doc(limitId);
        const now = clock();
        const allowed = await db.runTransaction(async transaction => {
            const snapshot = await transaction.get(limitReference);
            const previous = snapshot.exists ? snapshot.data() : {};
            const windowStartedAt = Number(previous.windowStartedAt) || now;
            const count = now - windowStartedAt < 60 * 60 * 1000
                ? Number(previous.count) || 0
                : 0;
            if (count >= 3) return false;
            transaction.set(limitReference, {
                count: count + 1,
                windowStartedAt: count ? windowStartedAt : now,
                updatedAt: FieldValue.serverTimestamp()
            });
            return true;
        });
        if (!allowed) return { accepted: true };

        try {
            const user = await auth.getUserByEmail(normalizedEmail);
            if (!user.emailVerified || !hasProvider(user, "password")) {
                return { accepted: true };
            }

            const actionLink = await auth.generatePasswordResetLink(normalizedEmail, {
                url: new URL("/reset-password.html", config.publicOrigin).toString()
            });
            const actionCode = new URL(actionLink).searchParams.get("oobCode");
            if (!actionCode) {
                console.error("Firebase did not return a password reset action code.");
                return { accepted: true };
            }

            const resetLink = new URL("/reset-password.html", config.publicOrigin);
            resetLink.searchParams.set("mode", "resetPassword");
            resetLink.searchParams.set("oobCode", actionCode);
            try {
                await mailer.sendPasswordReset(normalizedEmail, resetLink.toString());
            } catch {
                console.error("Password-reset email delivery failed.");
            }
        } catch (error) {
            if (error.code !== "auth/user-not-found") {
                console.error("Password-reset request could not be completed.");
            }
        }

        return { accepted: true };
    }

    return {
        changeVerificationEmail,
        createEmailAccount,
        createSession,
        getSession,
        getVerificationStatus,
        requestPasswordReset,
        resendVerification,
        startVerification,
        verifyOtp,
        verifySessionCookie
    };
}

module.exports = {
    FLOW_COOKIE_MAX_AGE_MS,
    SESSION_MAX_AGE_MS,
    SESSION_MAX_AGE_SHORT_MS,
    createAuthService
};
