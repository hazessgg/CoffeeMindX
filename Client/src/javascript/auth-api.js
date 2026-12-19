import { signOut } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";

export class AuthApiError extends Error {
    constructor(response, body) {
        super(body?.message || "Không thể kết nối dịch vụ tài khoản.");
        this.name = "AuthApiError";
        this.status = response.status;
        this.code = body?.error || "request_failed";
        this.retryAfter = Number(body?.retryAfter) || 0;
        this.attemptsRemaining = Number.isInteger(body?.attemptsRemaining)
            ? body.attemptsRemaining
            : null;
        this.diagnostic = body?.diagnostic || null;
    }
}

export async function authRequest(path, { method = "GET", body } = {}) {
    const headers = new Headers();
    if (body !== undefined) headers.set("Content-Type", "application/json");

    const response = await fetch(`/api/auth${path}`, {
        method,
        credentials: "same-origin",
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store"
    });

    if (response.status === 204) return null;
    const responseBody = await response.json();
    if (!response.ok) throw new AuthApiError(response, responseBody);
    return responseBody;
}

export async function createServerSession(user, remember = true) {
    const idToken = await user.getIdToken();
    return authRequest("/session", {
        method: "POST",
        body: { idToken, remember }
    });
}

export async function startEmailVerification(user, email = "") {
    const idToken = await user.getIdToken();
    return authRequest("/otp/send", {
        method: "POST",
        body: { idToken, email }
    });
}

export async function signOutEverywhere(auth) {
    await authRequest("/session", { method: "DELETE" });
    await signOut(auth);
}
