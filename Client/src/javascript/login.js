import { auth } from "./firebase.js";
import {
    GoogleAuthProvider,
    onAuthStateChanged,
    setPersistence,
    browserLocalPersistence,
    browserSessionPersistence,
    signInWithEmailAndPassword,
    signInWithPopup,
    signOut
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";
import {
    AuthApiError,
    authRequest,
    createServerSession,
    startEmailVerification
} from "./auth-api.js";

const form = document.getElementById("loginForm");
const message = document.getElementById("message");
const loginButton = document.getElementById("loginBtn");
const googleButton = document.getElementById("google-login");
const emailInput = document.getElementById("email");
const requestedDestination = new URLSearchParams(window.location.search).get("next");
const registerLink = document.querySelector(".auth-switch a");
const safeDestination = ["order", "google", "admin"].includes(requestedDestination)
    ? requestedDestination
    : "";
let authenticationInProgress = false;
let restoringExistingUser = false;

if (registerLink && safeDestination) {
    registerLink.href = `./register.html?next=${encodeURIComponent(safeDestination)}`;
}

function setMessage(text, type = "error") {
    message.textContent = text;
    message.classList.toggle("success", type === "success");
}

function setPasswordToggles() {
    document.querySelectorAll("[data-password-toggle]").forEach(button => {
        button.addEventListener("click", () => {
            const input = document.getElementById(button.dataset.passwordToggle);
            if (!input) return;
            const reveal = input.type === "password";
            input.type = reveal ? "text" : "password";
            button.textContent = reveal ? "Ẩn" : "Hiện";
            button.setAttribute("aria-label", reveal ? "Ẩn mật khẩu" : "Hiện mật khẩu");
        });
    });
}

function verificationUrl(source = "login") {
    const query = new URLSearchParams({ source });
    if (safeDestination) query.set("next", safeDestination);
    return `./verify-email.html?${query.toString()}`;
}

function errorMessage(error) {
    if (error instanceof AuthApiError) {
        const messages = {
            email_unverified: "Gmail chưa được xác thực. Đang gửi mã xác thực…",
            email_required: "Vui lòng xác thực Gmail để hoàn tất đăng nhập.",
            gmail_required: "Tài khoản cần được xác thực bằng Gmail trước khi tiếp tục.",
            email_not_configured: "Dịch vụ gửi email chưa được cấu hình. Vui lòng liên hệ quản trị viên.",
            auth_backend_not_configured: "Dịch vụ tài khoản chưa được cấu hình trên máy chủ.",
            recent_login_required: "Hãy đăng nhập lại trước khi thay đổi Gmail.",
            unsupported_provider: "Phương thức đăng nhập này chưa được hỗ trợ.",
            invalid_identity_token: "Phiên đăng nhập không hợp lệ. Hãy đăng nhập lại."
        };
        return messages[error.code] || error.message;
    }

    const messages = {
        "auth/invalid-credential": "Email hoặc mật khẩu không chính xác.",
        "auth/user-not-found": "Email hoặc mật khẩu không chính xác.",
        "auth/wrong-password": "Email hoặc mật khẩu không chính xác.",
        "auth/invalid-email": "Địa chỉ email chưa hợp lệ.",
        "auth/too-many-requests": "Bạn đã thử quá nhiều lần. Vui lòng thử lại sau.",
        "auth/network-request-failed": "Không thể kết nối mạng. Hãy thử lại.",
        "auth/popup-closed-by-user": "Bạn đã đóng cửa sổ đăng nhập Google.",
        "auth/popup-blocked": "Trình duyệt đã chặn cửa sổ đăng nhập. Hãy cho phép popup rồi thử lại.",
        "auth/unauthorized-domain": "Tên miền hiện tại chưa được cấp quyền trong Firebase Authentication.",
        "auth/account-exists-with-different-credential": "Gmail này đã được đăng ký bằng phương thức khác. Hãy đăng nhập bằng phương thức đó rồi liên kết Google trong trang tài khoản."
    };
    return messages[error.code] || "Không thể đăng nhập. Vui lòng thử lại.";
}

function destinationUrl() {
    const destinations = {
        admin: "./admin.html",
        order: "./order.html",
        google: "./Google.html"
    };
    return destinations[safeDestination] || "./index.html";
}

async function handleUnverifiedAccount(user) {
    try {
        await startEmailVerification(user);
        await signOut(auth);
        window.location.assign(verificationUrl());
    } catch (error) {
        console.error("Could not start Gmail verification:", error);
        if (error instanceof AuthApiError && ["gmail_required", "email_required"].includes(error.code)) {
            window.location.assign(verificationUrl("change"));
            return;
        }
        setMessage(errorMessage(error));
    }
}

async function finishSignIn(user) {
    try {
        await createServerSession(user, document.getElementById("remember").checked);
        window.location.assign(destinationUrl());
    } catch (error) {
        if (error instanceof AuthApiError && error.code === "email_unverified") {
            await handleUnverifiedAccount(user);
            return;
        }
        if (error instanceof AuthApiError && ["email_required", "gmail_required"].includes(error.code)) {
            window.location.assign(verificationUrl("change"));
            return;
        }

        console.error("Could not create the server session:", error);
        setMessage(errorMessage(error));
    }
}

async function usePersistence() {
    await setPersistence(
        auth,
        document.getElementById("remember").checked
            ? browserLocalPersistence
            : browserSessionPersistence
    );
}

setPasswordToggles();

form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!form.reportValidity()) return;

    authenticationInProgress = true;
    loginButton.disabled = true;
    loginButton.classList.add("is-loading");
    loginButton.textContent = "Đang đăng nhập…";
    message.textContent = "";

    try {
        await usePersistence();
        const credential = await signInWithEmailAndPassword(
            auth,
            emailInput.value.trim(),
            document.getElementById("password").value
        );
        await finishSignIn(credential.user);
    } catch (error) {
        console.error("Email sign-in failed:", error);
        setMessage(errorMessage(error));
    } finally {
        authenticationInProgress = false;
        loginButton.disabled = false;
        loginButton.classList.remove("is-loading");
        loginButton.innerHTML = 'Đăng nhập <span aria-hidden="true">→</span>';
    }
});

googleButton.addEventListener("click", async () => {
    authenticationInProgress = true;
    googleButton.disabled = true;
    googleButton.querySelector("span").textContent = "Đang kết nối…";
    message.textContent = "";

    try {
        await usePersistence();
        const result = await signInWithPopup(auth, new GoogleAuthProvider());
        await finishSignIn(result.user);
    } catch (error) {
        console.error("Google sign-in failed:", error);
        setMessage(errorMessage(error));
    } finally {
        authenticationInProgress = false;
        googleButton.disabled = false;
        googleButton.querySelector("span").textContent = "Tiếp tục với Google";
    }
});

document.getElementById("forgotPassword").addEventListener("click", async () => {
    if (!emailInput.value.trim() || !emailInput.checkValidity()) {
        emailInput.focus();
        setMessage("Vui lòng nhập Gmail hợp lệ trước.");
        return;
    }

    const forgotButton = document.getElementById("forgotPassword");
    forgotButton.disabled = true;
    setMessage("");
    try {
        await authRequest("/password-reset", {
            method: "POST",
            body: { email: emailInput.value.trim() }
        });
        setMessage(
            "Nếu Gmail thuộc một tài khoản, hướng dẫn đặt lại sẽ được gửi. Hãy kiểm tra cả thư rác.",
            "success"
        );
    } catch (error) {
        console.error("Password-reset request failed:", error);
        setMessage(errorMessage(error));
    } finally {
        forgotButton.disabled = false;
    }
});

onAuthStateChanged(auth, user => {
    if (!user || authenticationInProgress || restoringExistingUser) return;
    restoringExistingUser = true;
    finishSignIn(user).finally(() => {
        restoringExistingUser = false;
    });
});
