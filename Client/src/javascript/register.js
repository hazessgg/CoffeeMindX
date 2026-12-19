import { auth } from "./firebase.js";
import {
    GoogleAuthProvider,
    signInWithPopup
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";
import {
    AuthApiError,
    authRequest,
    createServerSession
} from "./auth-api.js";
import { ensureUserProfile, isProfileComplete } from "./auth-profile.js";

const form = document.getElementById("registerForm");
const message = document.getElementById("message");
const submitButton = document.getElementById("registerBtn");
const googleButton = document.getElementById("google-login");
const requestedDestination = new URLSearchParams(window.location.search).get("next");
const loginLink = document.querySelector(".auth-switch a");
const safeDestination = ["order", "google", "admin"].includes(requestedDestination)
    ? requestedDestination
    : "";

if (loginLink && safeDestination) {
    loginLink.href = `./login.html?next=${encodeURIComponent(safeDestination)}`;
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

function registerErrorMessage(error) {
    if (error instanceof AuthApiError) {
        const messages = {
            email_in_use: "Gmail này đã được đăng ký. Hãy đăng nhập hoặc dùng Gmail khác.",
            gmail_required: "Vui lòng dùng một địa chỉ Gmail hợp lệ.",
            email_delivery_failed: "Tài khoản đã được tạo nhưng chưa gửi được mã. Hãy đăng nhập để yêu cầu gửi lại.",
            email_not_configured: "Dịch vụ gửi email chưa được cấu hình. Vui lòng liên hệ quản trị viên.",
            registration_rate_limited: "Bạn đã thử đăng ký quá nhiều lần. Hãy thử lại sau.",
            invalid_registration: "Vui lòng kiểm tra lại Gmail và mật khẩu.",
            password_mismatch: "Mật khẩu xác nhận không khớp.",
            invalid_name: "Họ tên cần có từ 2 đến 80 ký tự.",
            invalid_password: "Mật khẩu cần có từ 8 đến 128 ký tự.",
            terms_required: "Vui lòng đồng ý với điều khoản trước khi đăng ký.",
            auth_backend_not_configured: "Dịch vụ tài khoản chưa được cấu hình trên máy chủ."
        };
        return messages[error.code] || error.message;
    }

    const messages = {
        "auth/email-already-exists": "Gmail này đã được đăng ký. Hãy đăng nhập hoặc dùng Gmail khác.",
        "auth/invalid-email": "Địa chỉ Gmail chưa hợp lệ.",
        "auth/weak-password": "Mật khẩu chưa đáp ứng chính sách bảo mật.",
        "auth/network-request-failed": "Không thể kết nối mạng. Hãy thử lại.",
        "auth/popup-closed-by-user": "Bạn đã đóng cửa sổ đăng nhập Google.",
        "auth/popup-blocked": "Trình duyệt đã chặn cửa sổ đăng nhập. Hãy cho phép popup rồi thử lại.",
        "auth/unauthorized-domain": "Tên miền hiện tại chưa được cấp quyền trong Firebase Authentication.",
        "auth/account-exists-with-different-credential": "Gmail này đã có tài khoản. Hãy đăng nhập bằng phương thức đã dùng trước đó rồi liên kết Google trong phần tài khoản."
    };
    return messages[error.code] || "Không thể tạo tài khoản. Vui lòng thử lại.";
}

function verificationUrl(source = "register") {
    const query = new URLSearchParams({ source });
    if (safeDestination) query.set("next", safeDestination);
    return `./verify-email.html?${query.toString()}`;
}

function passwordMatches() {
    const password = document.getElementById("password");
    const confirmation = document.getElementById("confirmPassword");
    if (password.value === confirmation.value) return true;
    confirmation.setCustomValidity("Mật khẩu xác nhận không khớp.");
    confirmation.reportValidity();
    confirmation.setCustomValidity("");
    return false;
}

setPasswordToggles();

form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!form.reportValidity() || !passwordMatches()) return;

    const email = document.getElementById("email").value.trim();
    if (!/^[^\s@]+@gmail\.com$/i.test(email)) {
        document.getElementById("email").setCustomValidity("Vui lòng dùng một địa chỉ Gmail.");
        document.getElementById("email").reportValidity();
        document.getElementById("email").setCustomValidity("");
        return;
    }

    submitButton.disabled = true;
    submitButton.classList.add("is-loading");
    submitButton.textContent = "Đang tạo tài khoản…";
    message.textContent = "";

    try {
        await authRequest("/register", {
            method: "POST",
            body: {
                fullname: document.getElementById("fullname").value.trim(),
                email,
                password: document.getElementById("password").value,
                confirmPassword: document.getElementById("confirmPassword").value,
                termsAccepted: document.getElementById("terms").checked
            }
        });
        setMessage("Đã tạo tài khoản. Hãy nhập mã gửi đến Gmail để xác thực.", "success");
        window.location.assign(verificationUrl());
    } catch (error) {
        console.error("Email registration failed:", error);
        setMessage(registerErrorMessage(error));
    } finally {
        submitButton.disabled = false;
        submitButton.classList.remove("is-loading");
        submitButton.innerHTML = 'Tạo tài khoản <span aria-hidden="true">→</span>';
    }
});

googleButton.addEventListener("click", async () => {
    googleButton.disabled = true;
    googleButton.querySelector("span").textContent = "Đang kết nối…";
    message.textContent = "";

    try {
        const result = await signInWithPopup(auth, new GoogleAuthProvider());
        try {
            await createServerSession(result.user);
        } catch (error) {
            if (error instanceof AuthApiError && ["email_required", "gmail_required"].includes(error.code)) {
                window.location.assign(verificationUrl("google"));
                return;
            }
            throw error;
        }

        const profile = await ensureUserProfile(result.user);
        if (safeDestination && isProfileComplete(profile)) {
            const destinations = {
                order: "./order.html",
                google: "./Google.html",
                admin: "./admin.html"
            };
            window.location.assign(destinations[safeDestination]);
            return;
        }

        window.location.assign("./account.html");
    } catch (error) {
        console.error("Google registration failed:", error);
        setMessage(registerErrorMessage(error));
    } finally {
        googleButton.disabled = false;
        googleButton.querySelector("span").textContent = "Tiếp tục với Google";
    }
});
