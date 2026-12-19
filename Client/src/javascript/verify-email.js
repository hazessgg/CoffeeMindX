import { auth } from "./firebase.js";
import {
    onAuthStateChanged,
    signInWithCustomToken,
    signOut
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";
import {
    AuthApiError,
    authRequest,
    createServerSession,
    startEmailVerification
} from "./auth-api.js";

const startForm = document.getElementById("startVerificationForm");
const startButton = document.getElementById("startVerificationButton");
const otpForm = document.getElementById("otpForm");
const verifyButton = document.getElementById("verifyButton");
const resendButton = document.getElementById("resendButton");
const changeButton = document.getElementById("changeEmailButton");
const changeEmailForm = document.getElementById("changeEmailForm");
const saveEmailButton = document.getElementById("saveEmailButton");
const message = document.getElementById("message");
const digits = [...document.querySelectorAll("[data-otp-digit]")];
const parameters = new URLSearchParams(location.search);
const source = parameters.get("source");
const requestedNext = parameters.get("next");
const next = ["order", "google", "admin"].includes(requestedNext) ? requestedNext : "";
let timerId = 0;
let currentEmail = "";
let currentExpiresAt = 0;
let currentResendAfter = 0;
let submitting = false;

function setMessage(text, type = "error") {
    message.textContent = text;
    message.classList.toggle("success", type === "success");
}

function formatTime(seconds) {
    const minutes = Math.floor(seconds / 60);
    const remainder = seconds % 60;
    return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

function maskEmail(email) {
    const [local, domain] = email.split("@");
    if (!local || !domain) return email;
    const visible = local.length > 2 ? local.slice(0, 2) : local.slice(0, 1);
    return `${visible}${"*".repeat(Math.max(2, local.length - visible.length))}@${domain}`;
}

function renderChallenge(challenge) {
    window.clearInterval(timerId);
    currentEmail = challenge.email;
    currentExpiresAt = challenge.expiresAt;
    currentResendAfter = challenge.resendAfter;
    startForm.hidden = true;
    otpForm.hidden = false;
    document.getElementById("verificationRecipient").textContent =
        challenge.maskedEmail || maskEmail(challenge.email);
    digits.forEach(input => {
        input.value = "";
        input.disabled = false;
    });
    verifyButton.disabled = false;
    setMessage("");
    updateCountdown();
    timerId = window.setInterval(updateCountdown, 1000);
    digits[0].focus();
}

function updateCountdown() {
    const now = Date.now();
    const remaining = Math.max(0, Math.ceil((currentExpiresAt - now) / 1000));
    const resendRemaining = Math.max(0, Math.ceil((currentResendAfter - now) / 1000));
    const countdown = document.getElementById("countdown");
    if (remaining === 0) {
        countdown.textContent = "Mã đã hết hạn. Hãy gửi lại mã mới.";
        resendButton.disabled = resendRemaining > 0;
    } else {
        countdown.textContent = `Mã hết hạn sau ${formatTime(remaining)}.`;
        resendButton.disabled = resendRemaining > 0 || submitting;
    }
    resendButton.textContent = resendRemaining > 0
        ? `Gửi lại mã (${formatTime(resendRemaining)})`
        : "Gửi lại mã";
}

function verificationError(error) {
    if (!(error instanceof AuthApiError)) return "Không thể kết nối dịch vụ xác thực. Vui lòng thử lại.";
    const messages = {
        invalid_otp: `Mã chưa chính xác${error.attemptsRemaining === null ? "." : `. Còn ${error.attemptsRemaining} lần thử.`}`,
        invalid_code_format: "Hãy nhập đủ 6 chữ số.",
        otp_attempts_exhausted: "Bạn đã nhập sai quá số lần cho phép. Hãy gửi mã mới.",
        otp_expired: "Mã đã hết hạn. Hãy gửi mã mới.",
        otp_cooldown: `Vui lòng đợi ${error.retryAfter} giây trước khi gửi lại mã.`,
        otp_send_limit: "Đã đạt giới hạn gửi mã hôm nay. Hãy thử lại vào ngày mai.",
        otp_flow_expired: "Phiên xác thực đã hết hạn. Hãy đăng nhập lại để bắt đầu.",
        email_in_use: "Gmail này đã được dùng cho một tài khoản khác.",
        email_unchanged: "Vui lòng nhập một Gmail khác.",
        recent_login_required: "Phiên đăng nhập đã cũ. Hãy đăng nhập lại rồi đổi Gmail.",
        email_delivery_failed: "Chưa gửi được email. Vui lòng đợi một phút rồi thử lại.",
        email_not_configured: "Dịch vụ gửi email chưa được cấu hình trên máy chủ.",
        auth_backend_not_configured: "Dịch vụ tài khoản chưa được cấu hình trên máy chủ.",
        otp_rate_limited: "Bạn đã yêu cầu mã quá nhiều lần. Hãy thử lại sau.",
        otp_verify_rate_limited: "Bạn đã thử xác thực quá nhiều lần. Hãy thử lại sau.",
        email_change_rate_limited: "Bạn đã đổi Gmail quá nhiều lần. Hãy thử lại sau.",
        unsupported_provider: "Phương thức đăng nhập này chưa được hỗ trợ.",
        invalid_identity_token: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.",
        already_verified: "Tài khoản này đã được xác thực.",
        firebase_auth_permission_missing: "Máy chủ chưa được cấp quyền quản trị Firebase Authentication. Vui lòng liên hệ quản trị viên."
    };
    return messages[error.code] || error.message;
}

async function loadChallenge() {
    try {
        const status = await authRequest("/otp/status");
        renderChallenge(status);
    } catch (error) {
        if (!(error instanceof AuthApiError) || !["otp_flow_expired", "unauthenticated"].includes(error.code)) {
            setMessage(verificationError(error));
        }

        const user = await getCurrentUser();
        if (user && ["google", "change"].includes(source)) {
            startForm.hidden = false;
            document.getElementById("verificationEmail").value = user.email || "";
            document.getElementById("verificationIntro").textContent =
                "Xác thực Gmail để hoàn tất đăng nhập và bảo vệ tài khoản.";
            return;
        }

        function getCurrentUser() {
            if (auth.currentUser) return Promise.resolve(auth.currentUser);
            return new Promise(resolve => {
                const unsubscribe = onAuthStateChanged(auth, user => {
                    unsubscribe();
                    resolve(user);
                }, () => {
                    unsubscribe();
                    resolve(null);
                });
            });
        }

        if (!user) {
            if (error instanceof AuthApiError && error.code === "otp_flow_expired") {
                setMessage("Phiên xác thực đã hết hạn. Hãy đăng nhập lại để yêu cầu mã mới.");
            }
            document.getElementById("loginAfterVerification").hidden = false;
        } else {
            startForm.hidden = false;
            document.getElementById("verificationEmail").value = user.email || "";
        }
    }
}

async function startChallenge(email) {
    const user = auth.currentUser;
    if (!user) {
        setMessage("Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.");
        document.getElementById("loginAfterVerification").hidden = false;
        return;
    }

    startButton.disabled = true;
    setMessage("");
    try {
        const result = await startEmailVerification(user, email);
        await signOut(auth);
        renderChallenge({
            ...result,
            maskedEmail: maskEmail(result.email)
        });
        setMessage("Mã xác thực đã được gửi.", "success");
    } catch (error) {
        console.error("Could not send the verification code:", error);
        setMessage(verificationError(error));
    } finally {
        startButton.disabled = false;
    }
}

startForm.addEventListener("submit", event => {
    event.preventDefault();
    if (!startForm.reportValidity()) return;
    startChallenge(document.getElementById("verificationEmail").value.trim());
});

digits.forEach((input, index) => {
    input.addEventListener("input", () => {
        input.value = input.value.replace(/\D/g, "").slice(-1);
        if (input.value && index < digits.length - 1) digits[index + 1].focus();
    });
    input.addEventListener("keydown", event => {
        if (event.key === "Backspace" && !input.value && index > 0) {
            digits[index - 1].focus();
        }
        if (event.key === "ArrowLeft" && index > 0) digits[index - 1].focus();
        if (event.key === "ArrowRight" && index < digits.length - 1) digits[index + 1].focus();
    });
    input.addEventListener("paste", event => {
        const pasted = event.clipboardData?.getData("text") || "";
        const code = pasted.replace(/\D/g, "").slice(0, digits.length);
        if (!code) return;
        event.preventDefault();
        code.split("").forEach((character, characterIndex) => {
            digits[characterIndex].value = character;
        });
        digits[Math.min(code.length, digits.length - 1)].focus();
    });
});

otpForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (submitting) return;
    if (!otpForm.reportValidity()) return;

    const code = digits.map(input => input.value).join("");
    if (!/^\d{6}$/.test(code)) {
        setMessage("Hãy nhập đủ 6 chữ số.");
        return;
    }

    submitting = true;
    verifyButton.disabled = true;
    setMessage("");
    try {
        const result = await authRequest("/otp/verify", {
            method: "POST",
            body: { code }
        });
        const credential = await signInWithCustomToken(auth, result.customToken);
        await createServerSession(credential.user);
        setMessage("Gmail đã được xác thực thành công.", "success");
        const destinations = {
            order: "./order.html",
            google: "./Google.html",
            admin: "./admin.html"
        };
        window.setTimeout(
            () => window.location.assign(destinations[next] || "./index.html"),
            700
        );
    } catch (error) {
        console.error("Gmail verification failed:", error);
        if (error instanceof AuthApiError && error.code === "otp_flow_expired") {
            document.getElementById("loginAfterVerification").hidden = false;
        }
        setMessage(verificationError(error));
    } finally {
        submitting = false;
        verifyButton.disabled = false;
        updateCountdown();
    }
});

resendButton.addEventListener("click", async () => {
    resendButton.disabled = true;
    setMessage("");
    try {
        const result = await authRequest("/otp/resend", { method: "POST", body: {} });
        renderChallenge({
            ...result,
            maskedEmail: maskEmail(result.email)
        });
        setMessage("Mã xác thực mới đã được gửi.", "success");
    } catch (error) {
        console.error("Could not resend the verification code:", error);
        setMessage(verificationError(error));
        if (error instanceof AuthApiError && error.retryAfter > 0) {
            currentResendAfter = Date.now() + error.retryAfter * 1000;
            window.clearInterval(timerId);
            updateCountdown();
            timerId = window.setInterval(updateCountdown, 1000);
        } else {
            resendButton.disabled = false;
        }
    }
});

changeButton.addEventListener("click", () => {
    changeEmailForm.hidden = !changeEmailForm.hidden;
    if (!changeEmailForm.hidden) {
        document.getElementById("newVerificationEmail").value = currentEmail;
        document.getElementById("newVerificationEmail").focus();
    }
});

saveEmailButton.addEventListener("click", async () => {
    const input = document.getElementById("newVerificationEmail");
    if (!input.reportValidity()) return;
    saveEmailButton.disabled = true;
    setMessage("");
    try {
        const result = await authRequest("/otp/change-email", {
            method: "POST",
            body: { email: input.value.trim() }
        });
        changeEmailForm.hidden = true;
        renderChallenge({
            ...result,
            maskedEmail: maskEmail(result.email)
        });
        setMessage("Mã mới đã được gửi đến Gmail vừa cập nhật.", "success");
    } catch (error) {
        console.error("Could not change the verification Gmail:", error);
        setMessage(verificationError(error));
    } finally {
        saveEmailButton.disabled = false;
    }
});

loadChallenge();
