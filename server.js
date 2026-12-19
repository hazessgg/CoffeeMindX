"use strict";

require("dotenv").config();

const express = require("express");
const helmet = require("helmet");
const nodemailer = require("nodemailer");
const path = require("node:path");
const { createAuthRouter, SESSION_COOKIE } = require("./server/auth-router");
const { createAuthService } = require("./server/auth-service");
const { initializeFirebaseAdmin } = require("./server/firebase-admin");

const publicRoot = path.resolve(__dirname, "Client");
const OWNER_UID = process.env.ADMIN_UID || "vLIrgia6byZTP7qB34A5ZaLXoCn2";

function envBoolean(value, fallback = false) {
    if (typeof value !== "string" || value.trim() === "") return fallback;
    return value.trim().toLowerCase() === "true";
}

function createConfig(environment = process.env) {
    const nodeEnvironment = environment.NODE_ENV || "development";
    const publicOrigin = environment.PUBLIC_ORIGIN
        || environment.URL
        || environment.DEPLOY_PRIME_URL
        || "http://localhost:5500";
    let parsedOrigin;
    try {
        parsedOrigin = new URL(publicOrigin);
    } catch {
        throw new Error("PUBLIC_ORIGIN must be a valid absolute URL.");
    }
    if (!["http:", "https:"].includes(parsedOrigin.protocol)) {
        throw new Error("PUBLIC_ORIGIN must use HTTP or HTTPS.");
    }
    if (nodeEnvironment === "production" && parsedOrigin.protocol !== "https:") {
        throw new Error("PUBLIC_ORIGIN must use HTTPS in production.");
    }

    const cookieSecure = envBoolean(
        environment.SESSION_COOKIE_SECURE,
        nodeEnvironment === "production"
    );
    if (nodeEnvironment === "production" && !cookieSecure) {
        throw new Error("SESSION_COOKIE_SECURE must be true in production.");
    }

    return {
        nodeEnvironment,
        publicOrigin: parsedOrigin.origin,
        projectId: environment.FIREBASE_PROJECT_ID,
        otpPepper: environment.OTP_PEPPER || "",
        cookieSecure,
        trustProxy: /^\d+$/.test(environment.TRUST_PROXY || "")
            ? Number(environment.TRUST_PROXY)
            : environment.TRUST_PROXY || (environment.NETLIFY === "true" ? 1 : false),
        adminUid: environment.ADMIN_UID || OWNER_UID
    };
}

function createMailer(environment = process.env) {
    const host = environment.SMTP_HOST;
    const user = environment.SMTP_USER;
    const password = environment.SMTP_PASS;
    const from = environment.MAIL_FROM;
    if (!host || !user || !password || !from) return null;

    const port = Number(environment.SMTP_PORT || 587);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error("SMTP_PORT must be a valid TCP port.");
    }

    const transport = nodemailer.createTransport({
        host,
        port,
        secure: envBoolean(environment.SMTP_SECURE, port === 465),
        requireTLS: port !== 465 && !envBoolean(environment.SMTP_SECURE, false),
        auth: { user, pass: password },
        tls: { minVersion: "TLSv1.2" }
    });

    return {
        sendOtp(email, code) {
            return transport.sendMail({
                from,
                to: email,
                subject: "Mã xác thực tài khoản CoffeeMindX",
                text: `Mã xác thực CoffeeMindX của bạn là ${code}. Mã có hiệu lực trong 5 phút. Nếu bạn không yêu cầu mã này, hãy bỏ qua email.`,
                html: `<div style="font-family:Arial,sans-serif;color:#2b1d16;line-height:1.6"><p>Xin chào,</p><p>Mã xác thực tài khoản CoffeeMindX của bạn:</p><p style="font-size:30px;font-weight:700;letter-spacing:8px;color:#593b2d">${code}</p><p>Mã có hiệu lực trong 5 phút. Không chia sẻ mã này với bất kỳ ai.</p><p>Nếu bạn không yêu cầu mã, hãy bỏ qua email này.</p></div>`
            });
        },
        sendPasswordReset(email, link) {
            return transport.sendMail({
                from,
                to: email,
                subject: "Đặt lại mật khẩu CoffeeMindX",
                text: `Dùng liên kết sau để đặt lại mật khẩu CoffeeMindX: ${link}\nNếu bạn không yêu cầu thao tác này, hãy bỏ qua email.`,
                html: `<div style="font-family:Arial,sans-serif;color:#2b1d16;line-height:1.6"><p>Xin chào,</p><p>Chọn nút bên dưới để đặt lại mật khẩu CoffeeMindX. Liên kết có thời hạn theo chính sách của Firebase Authentication.</p><p><a href="${link}" style="display:inline-block;padding:12px 20px;background:#2b1d16;color:#fff;text-decoration:none">Đặt lại mật khẩu</a></p><p>Nếu bạn không yêu cầu thao tác này, hãy bỏ qua email.</p></div>`
            });
        }
    };
}

function readCookie(request, name) {
    const header = request.headers.cookie || "";
    for (const part of header.split(";")) {
        const separator = part.indexOf("=");
        if (separator >= 0 && part.slice(0, separator).trim() === name) {
            return part.slice(separator + 1).trim();
        }
    }
    return "";
}

function isCompleteAccountProfile(profile) {
    const birthDate = typeof profile?.birthDate === "string"
        ? new Date(`${profile.birthDate}T00:00:00.000Z`)
        : null;
    const today = new Date().toISOString().slice(0, 10);
    const validBirthDate = birthDate
        && Number.isFinite(birthDate.valueOf())
        && birthDate.toISOString().slice(0, 10) === profile.birthDate
        && profile.birthDate <= today;

    return Boolean(
        profile
        && typeof profile.fullname === "string"
        && profile.fullname.trim().length >= 2
        && profile.fullname.trim().length <= 80
        && typeof profile.phone === "string"
        && /^[0-9+(). -]{8,20}$/.test(profile.phone.trim())
        && validBirthDate
        && typeof profile.address === "string"
        && profile.address.trim().length >= 5
        && profile.address.trim().length <= 300
    );
}

function createApplication({ auth, db, service, mailer, config }) {
    const app = express();
    app.disable("x-powered-by");
    app.set("trust proxy", config.trustProxy);

    app.use(helmet({
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                baseUri: ["'self'"],
                objectSrc: ["'none'"],
                frameAncestors: ["'none'"],
                upgradeInsecureRequests: null,
                scriptSrc: ["'self'", "https://www.gstatic.com", "https://apis.google.com"],
                styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
                fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"],
                imgSrc: ["'self'", "data:", "https:"],
                connectSrc: [
                    "'self'",
                    "https://*.googleapis.com",
                    "https://*.firebaseapp.com",
                    "https://*.firebaseio.com",
                    "wss://*.firebaseio.com",
                    "https://www.gstatic.com"
                ],
                frameSrc: [
                    "'self'",
                    "https://*.firebaseapp.com",
                    "https://accounts.google.com",
                    "https://*.google.com"
                ],
                formAction: ["'self'", "https://*.firebaseapp.com"]
            }
        },
        crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
        crossOriginResourcePolicy: { policy: "cross-origin" },
        hsts: config.nodeEnvironment === "production"
    }));

    app.use(express.json({ limit: "16kb", strict: true }));
    app.get("/api/health", (_request, response) => {
        response.set("Cache-Control", "no-store");
        response.json({
            status: "ok",
            configured: {
                firebase: Boolean(auth && db),
                email: Boolean(mailer),
                otpSecret: config.otpPepper.length >= 32
            }
        });
    });
    app.use("/api/auth", createAuthRouter({ service, mailer, config }));

    const privatePages = new Map([
        ["/account.html", "account"],
        ["/google.html", "google"],
        ["/order.html", "order"],
        ["/balance.html", "balance"],
        ["/admin.html", "admin"],
        ["/admin_order.html", "admin"]
    ]);

    app.use(async (request, response, next) => {
        const access = privatePages.get(request.path.toLowerCase());
        if (!access) {
            next();
            return;
        }

        const sessionCookie = readCookie(request, SESSION_COOKIE);
        if (!sessionCookie) {
            response.redirect(302, `/login.html?next=${encodeURIComponent(access)}`);
            return;
        }
        if (!service) {
            response.status(503).type("text").send("Account authentication is not configured.");
            return;
        }

        try {
            const session = await service.verifySessionCookie(sessionCookie);
            if (access === "admin") {
                const isAdmin = session.user.uid === config.adminUid
                    || session.decoded.admin === true;
                if (!isAdmin) {
                    response.status(403).type("text").send("Forbidden");
                    return;
                }
            }
            if (access !== "account") {
                if (!db) {
                    response.status(503).type("text").send("Account profiles are not configured.");
                    return;
                }
                const profile = await db.collection("users").doc(session.user.uid).get();
                if (!profile.exists || !isCompleteAccountProfile(profile.data())) {
                    const destination = `/account.html?next=${encodeURIComponent(access)}`;
                    response.redirect(302, destination);
                    return;
                }
            }
            response.set("Cache-Control", "no-store");
            next();
        } catch {
            response.clearCookie(SESSION_COOKIE, {
                httpOnly: true,
                secure: config.cookieSecure,
                sameSite: "lax",
                path: "/"
            });
            response.redirect(302, `/login.html?next=${encodeURIComponent(access)}`);
        }
    });

    app.use(express.static(publicRoot, {
        fallthrough: true,
        index: "index.html",
        setHeaders(response, filePath) {
            if (path.extname(filePath).toLowerCase() === ".html") {
                response.setHeader("Cache-Control", "no-store");
            }
        }
    }));

    app.use((error, request, response, _next) => {
        if (response.headersSent) return;
        if (request.path.startsWith("/api/")) {
            if (error.type === "entity.parse.failed") {
                response.status(400).json({
                    error: "invalid_json",
                    message: "The request body must be valid JSON."
                });
                return;
            }
            if (error.type === "entity.too.large") {
                response.status(413).json({
                    error: "request_too_large",
                    message: "The request body is too large."
                });
                return;
            }
            console.error("HTTP API request failed.");
            response.status(500).json({
                error: "internal_error",
                message: "The request could not be completed."
            });
            return;
        }
        if (error.code === "ENOENT" || error.code === "ENOTDIR") {
            response.status(404).type("text").send("Not Found");
            return;
        }
        console.error("Static file request failed.");
        response.status(500).type("text").send("Internal Server Error");
    });

    return app;
}

let firebaseServices = null;
try {
    firebaseServices = initializeFirebaseAdmin();
} catch (error) {
    console.warn(`Firebase Admin is unavailable: ${error.message}`);
}

let mailer = null;
try {
    mailer = createMailer(process.env);
} catch (error) {
    console.error(`SMTP configuration is invalid: ${error.message}`);
}

let config;
try {
    config = createConfig(process.env);
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
    config = createConfig({
        ...process.env,
        PUBLIC_ORIGIN: "http://localhost:5500",
        NODE_ENV: "development"
    });
}

const service = firebaseServices
    ? createAuthService({
        ...firebaseServices,
        mailer,
        config
    })
    : null;

const app = createApplication({
    ...firebaseServices,
    service,
    mailer,
    config
});

if (require.main === module && process.exitCode !== 1) {
    const port = Number(process.env.PORT || 5500);
    const host = process.env.HOST || "127.0.0.1";
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        console.error("PORT must be an integer between 1 and 65535.");
        process.exitCode = 1;
    } else {
        const server = app.listen(port, host, () => {
            console.log(`CoffeMindX is running at http://${host}:${port}`);
        });
        server.on("error", error => {
            console.error(`Could not start server: ${error.message}`);
            process.exitCode = 1;
        });
    }
}

module.exports = {
    app,
    config,
    createApplication,
    createConfig,
    createMailer
};
