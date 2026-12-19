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

function describeHttpError(status) {
    if (status === 404) {
        return "Không tìm thấy endpoint /api/auth (HTTP 404). Kiểm tra server hoặc proxy.";
    }
    if (status >= 500) {
        return `Lỗi máy chủ (HTTP ${status}). Xem terminal của server để biết chi tiết.`;
    }
    return `Yêu cầu thất bại (HTTP ${status}).`;
}

export async function authRequest(path, { method = "GET", body } = {}) {
    const headers = new Headers();
    if (body !== undefined) headers.set("Content-Type", "application/json");

    let response;
    try {
        response = await fetch(`/api/auth${path}`, {
            method,
            credentials: "same-origin",
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            cache: "no-store"
        });
    } catch {
        throw new AuthApiError({ status: 0 }, {
            error: "network_error",
            message: "Không kết nối được tới máy chủ. Kiểm tra server đã chạy chưa."
        });
    }

    if (response.status === 204) return null;

    // Đọc dạng text trước để không bị lỗi khi body rỗng (ví dụ 404)
    const text = await response.text();
    let responseBody = null;
    if (text) {
        try {
            responseBody = JSON.parse(text);
        } catch {
            responseBody = null;
        }
    }

    if (!response.ok) {
        throw new AuthApiError(response, responseBody ?? {
            error: "bad_response",
            message: describeHttpError(response.status)
        });
    }

    if (responseBody === null) {
        throw new AuthApiError(response, {
            error: "bad_response",
            message: "Máy chủ trả về phản hồi không phải JSON."
        });
    }

    return responseBody;
}

export async function createServerSession(user, remember = true) {
    const idToken = await user.getIdToken(true);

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
    try {
        await authRequest("/session", { method: "DELETE" });
    } finally {
        // Luôn đăng xuất Firebase, kể cả khi xóa session server thất bại
        await signOut(auth);
    }
}
