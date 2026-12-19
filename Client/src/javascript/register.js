import { auth } from "./firebase.js";
import {
    createUserWithEmailAndPassword,
    updateProfile,
    sendEmailVerification,
    GoogleAuthProvider,
    signInWithPopup
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";
import { ensureUserProfile, isAccountVerified, isProfileComplete } from "./auth-profile.js";
import { initializeSite } from "./site.js";

const form = document.getElementById("registerForm");
const message = document.getElementById("message");
const submitButton = document.getElementById("registerBtn");
const googleButton = document.getElementById("google-login");
const requestedDestination = new URLSearchParams(window.location.search).get("next");
const loginLink = document.querySelector(".auth-switch a");

initializeSite();

if (loginLink && ["order", "google"].includes(requestedDestination)) {
    loginLink.href = `./login.html?next=${requestedDestination}`;
}

function accountSetupUrl(verificationFailed = false) {
    const params = new URLSearchParams();
    if (verificationFailed) params.set("verification", "send-failed");
    if (["order", "google"].includes(requestedDestination)) {
        params.set("next", requestedDestination);
    }
    const query = params.toString();
    return `./account.html${query ? `?${query}` : ""}`;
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

function errorMessage(error) {
    const messages = {
        "auth/email-already-in-use": "Email này đã được sử dụng. Hãy đăng nhập hoặc dùng email khác.",
        "auth/invalid-email": "Địa chỉ email chưa hợp lệ.",
        "auth/weak-password": "Mật khẩu quá yếu. Hãy dùng ít nhất 6 ký tự.",
        "auth/network-request-failed": "Không thể kết nối mạng. Hãy thử lại.",
        "auth/popup-closed-by-user": "Bạn đã đóng cửa sổ đăng nhập Google.",
        "auth/popup-blocked": "Trình duyệt đã chặn cửa sổ đăng nhập. Hãy cho phép popup rồi thử lại.",
        "auth/unauthorized-domain": "Tên miền hiện tại chưa được cấp quyền trong Firebase Authentication.",
        "permission-denied": "Không thể lưu hồ sơ tài khoản. Vui lòng kiểm tra Firestore Rules."
    };
    return messages[error.code] || "Không thể tạo tài khoản. Vui lòng thử lại.";
}

setPasswordToggles();

form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!form.reportValidity()) return;

    const fullname = document.getElementById("fullname").value.trim();
    const email = document.getElementById("email").value.trim();
    const username = document.getElementById("username").value.trim();
    const password = document.getElementById("password").value;
    const confirmPassword = document.getElementById("confirmPassword").value;

    if (password !== confirmPassword) {
        document.getElementById("confirmPassword").setCustomValidity("Mật khẩu xác nhận không khớp.");
        document.getElementById("confirmPassword").reportValidity();
        document.getElementById("confirmPassword").setCustomValidity("");
        return;
    }

    submitButton.disabled = true;
    submitButton.classList.add("is-loading");
    submitButton.textContent = "Đang tạo tài khoản…";
    message.textContent = "";

    try {
        const credential = await createUserWithEmailAndPassword(auth, email, password);
        await updateProfile(credential.user, { displayName: fullname });
        await ensureUserProfile(credential.user, { fullname, username });
        let verificationFailed = false;
        try {
            await sendEmailVerification(credential.user);
        } catch (error) {
            console.error("Could not send the verification email:", error);
            verificationFailed = true;
        }
        setMessage("Tạo tài khoản thành công. Đang mở trang hoàn thiện hồ sơ…", "success");
        window.setTimeout(() => {
            window.location.assign(accountSetupUrl(verificationFailed));
        }, 500);
    } catch (error) {
        console.error("Email registration failed:", error);
        setMessage(errorMessage(error));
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
        const profile = await ensureUserProfile(result.user);
        const destinations = {
            order: "./order.html",
            google: "./Google.html"
        };
        if (
            destinations[requestedDestination]
            && isAccountVerified(result.user)
            && isProfileComplete(profile)
        ) {
            window.location.assign(destinations[requestedDestination]);
            return;
        }
        setMessage("Đang mở trang hoàn thiện hồ sơ…", "success");
        window.location.assign(accountSetupUrl());
    } catch (error) {
        console.error("Google registration failed:", error);
        setMessage(errorMessage(error));
    } finally {
        googleButton.disabled = false;
        googleButton.querySelector("span").textContent = "Tiếp tục với Google";
    }
});
