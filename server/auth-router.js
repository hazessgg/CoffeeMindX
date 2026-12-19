"use strict";

const express = require("express");
const rateLimit = require("express-rate-limit");
const { AuthError } = require("./auth-utils");
const { FLOW_COOKIE_MAX_AGE_MS } = require("./auth-service");

const SESSION_COOKIE = "cmx_session";
const FLOW_COOKIE = "cmx_otp_flow";

function createAuthRouter({ service, mailer, config }) {
    const router = express.Router();
    router.use((_request, response, next) => {
        response.set("Cache-Control", "no-store");
        response.set("Pragma", "no-cache");
        next();
    });

    function limiter(windowMs, max, code, message) {
        return rateLimit({
            windowMs,
            max,
            standardHeaders: true,
            legacyHeaders: false,
            handler(_request, response) {
                response.status(429).json({ error: code, message });
            }
        });
    }

    function sameOrigin(request, response, next) {
        const origin = request.get("origin");
        const requestOrigin = `${request.protocol}://${request.get("host")}`;
        if (!origin || (origin !== config.publicOrigin && origin !== requestOrigin)) {
            response.status(403).json({
                error: "invalid_origin",
                message: "This request could not be verified."
            });
            return;
        }
        next();
    }

    function requireService(request, response, next) {
        if (!service) {
            response.status(503).json({
                error: "auth_backend_not_configured",
                message: "Account services are not configured on the server."
            });
            return;
        }
        next();
    }

    function requireMail(request, response, next) {
        if (!mailer || typeof config.otpPepper !== "string" || config.otpPepper.length < 32) {
            response.status(503).json({
                error: "email_not_configured",
                message: "Email delivery is not configured on the server."
            });
            return;
        }
        next();
    }

    function getCookie(request, name) {
        const cookieHeader = request.headers.cookie || "";
        for (const part of cookieHeader.split(";")) {
            const separator = part.indexOf("=");
            if (separator < 0) continue;
            if (part.slice(0, separator).trim() === name) {
                return part.slice(separator + 1).trim();
            }
        }
        return "";
    }

    function flowCookie(request) {
        return getCookie(request, FLOW_COOKIE);
    }

    function setFlowCookie(response, value) {
        response.cookie(FLOW_COOKIE, value, {
            httpOnly: true,
            secure: config.cookieSecure,
            sameSite: "strict",
            path: "/",
            maxAge: FLOW_COOKIE_MAX_AGE_MS
        });
    }

    function clearFlowCookie(response) {
        response.clearCookie(FLOW_COOKIE, {
            httpOnly: true,
            secure: config.cookieSecure,
            sameSite: "strict",
            path: "/"
        });
    }

    function setSessionCookie(response, value, maxAge) {
        response.cookie(SESSION_COOKIE, value, {
            httpOnly: true,
            secure: config.cookieSecure,
            sameSite: "lax",
            path: "/",
            maxAge
        });
    }

    function clearSessionCookie(response) {
        response.clearCookie(SESSION_COOKIE, {
            httpOnly: true,
            secure: config.cookieSecure,
            sameSite: "lax",
            path: "/"
        });
    }

    function endpoint(handler) {
        return async (request, response, next) => {
            try {
                await handler(request, response);
            } catch (error) {
                next(error);
            }
        };
    }

    router.post(
        "/register",
        limiter(60 * 60 * 1000, 5, "registration_rate_limited", "Too many registration attempts."),
        sameOrigin,
        requireService,
        requireMail,
        endpoint(async (request, response) => {
            const body = request.body || {};
            if (body.termsAccepted !== true) {
                throw new AuthError(400, "terms_required", "Accept the terms before registering.");
            }
            const result = await service.createEmailAccount(body);
            setFlowCookie(response, result.flowCookie);
            response.status(201).json({
                accepted: true,
                email: result.email,
                expiresAt: result.expiresAt,
                resendAfter: result.resendAfter
            });
        })
    );

    router.post(
        "/otp/send",
        limiter(15 * 60 * 1000, 5, "otp_rate_limited", "Too many code requests. Try again later."),
        sameOrigin,
        requireService,
        requireMail,
        endpoint(async (request, response) => {
            const result = await service.startVerification({
                idToken: request.body?.idToken,
                email: request.body?.email
            });
            setFlowCookie(response, result.flowCookie);
            response.status(200).json({
                accepted: true,
                email: result.email,
                expiresAt: result.expiresAt,
                resendAfter: result.resendAfter
            });
        })
    );

    router.get(
        "/otp/status",
        limiter(15 * 60 * 1000, 60, "otp_status_rate_limited", "Too many status requests."),
        requireService,
        requireMail,
        endpoint(async (request, response) => {
            const status = await service.getVerificationStatus(flowCookie(request));
            response.set("Cache-Control", "no-store");
            response.json(status);
        })
    );

    router.post(
        "/otp/resend",
        limiter(15 * 60 * 1000, 5, "otp_rate_limited", "Too many code requests. Try again later."),
        sameOrigin,
        requireService,
        requireMail,
        endpoint(async (request, response) => {
            const result = await service.resendVerification(flowCookie(request));
            setFlowCookie(response, result.flowCookie);
            response.json({
                accepted: true,
                email: result.email,
                expiresAt: result.expiresAt,
                resendAfter: result.resendAfter
            });
        })
    );

    router.post(
        "/otp/verify",
        limiter(15 * 60 * 1000, 10, "otp_verify_rate_limited", "Too many verification attempts."),
        sameOrigin,
        requireService,
        endpoint(async (request, response) => {
            const result = await service.verifyOtp(flowCookie(request), request.body?.code);
            clearFlowCookie(response);
            response.set("Cache-Control", "no-store");
            response.json(result);
        })
    );

    router.post(
        "/otp/change-email",
        limiter(15 * 60 * 1000, 5, "email_change_rate_limited", "Too many email-change attempts."),
        sameOrigin,
        requireService,
        requireMail,
        endpoint(async (request, response) => {
            const result = await service.changeVerificationEmail(
                flowCookie(request),
                request.body?.email
            );
            setFlowCookie(response, result.flowCookie);
            response.json({
                accepted: true,
                email: result.email,
                expiresAt: result.expiresAt,
                resendAfter: result.resendAfter
            });
        })
    );

    router.post(
        "/password-reset",
        limiter(60 * 60 * 1000, 5, "password_reset_rate_limited", "Too many reset requests."),
        sameOrigin,
        requireService,
        requireMail,
        endpoint(async (request, response) => {
            const result = await service.requestPasswordReset(request.body?.email);
            response.set("Cache-Control", "no-store");
            response.status(202).json(result);
        })
    );

    router.post(
        "/session",
        limiter(15 * 60 * 1000, 30, "session_rate_limited", "Too many sign-in attempts."),
        sameOrigin,
        requireService,
        endpoint(async (request, response) => {
            const result = await service.createSession(
                request.body?.idToken,
                request.body?.remember !== false
            );
            setSessionCookie(response, result.sessionCookie, result.maxAge);
            response.set("Cache-Control", "no-store");
            response.json({ authenticated: true, user: result.user });
        })
    );

    router.get(
        "/session",
        limiter(15 * 60 * 1000, 60, "session_rate_limited", "Too many session requests."),
        requireService,
        endpoint(async (request, response) => {
            const result = await service.getSession(getCookie(request, SESSION_COOKIE));
            response.set("Cache-Control", "no-store");
            response.json(result);
        })
    );

    router.delete("/session", sameOrigin, (_request, response) => {
        clearSessionCookie(response);
        clearFlowCookie(response);
        response.status(204).end();
    });

    router.use((error, request, response, _next) => {
        if (error instanceof AuthError) {
            response.status(error.status).json({
                error: error.code,
                message: error.message,
                ...error.details
            });
            return;
        }
        console.error("Account API request failed.", {
            method: request.method,
            path: request.path,
            errorName: typeof error?.name === "string" ? error.name : "Error",
            errorCode: typeof error?.code === "string" ? error.code : "unknown"
        });
        const diagnostic = {
            errorName: typeof error?.name === "string" ? error.name : "Error",
            errorCode: typeof error?.code === "string" ? error.code : "unknown"
        };
        response.status(500).json({
            error: "internal_error",
            message: "The request could not be completed. Please try again.",
            ...(config.nodeEnvironment === "production" ? {} : { diagnostic })
        });
    });

    return router;
}

module.exports = {
    FLOW_COOKIE,
    SESSION_COOKIE,
    createAuthRouter
};
