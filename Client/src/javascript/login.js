import { auth } from "./firebase.js";
import {
    signInWithEmailAndPassword,
    setPersistence,
    browserLocalPersistence,
    browserSessionPersistence,
    sendPasswordResetEmail,
    GoogleAuthProvider,
    signInWithPopup
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";
import { ensureUserProfile, isAccountVerified, isProfileComplete } from "./auth-profile.js";
import { initializeSite } from "./site.js";

const form = document.getElementById("loginForm");
const message = document.getElementById("message");
const loginButton = document.getElementById("loginBtn");
const googleButton = document.getElementById("google-login");
const emailInput = document.getElementById("email");
const requestedDestination = new URLSearchParams(window.location.search).get("next");
const registerLink = document.querySelector(".auth-switch a");

initializeSite();

if (registerLink && ["order", "google"].includes(requestedDestination)) {
    registerLink.href = `./register.html?next=${requestedDestination}`;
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
        "auth/invalid-credential": "Email hoặc mật khẩu không chính xác.",
        "auth/user-not-found": "Không tìm thấy tài khoản.",
        "auth/wrong-password": "Mật khẩu không chính xác.",
        "auth/invalid-email": "Địa chỉ email chưa hợp lệ.",
        "auth/too-many-requests": "Bạn đã thử quá nhiều lần. Vui lòng thử lại sau.",
        "auth/network-request-failed": "Không thể kết nối mạng. Hãy thử lại.",
        "auth/popup-closed-by-user": "Bạn đã đóng cửa sổ đăng nhập Google.",
        "auth/popup-blocked": "Trình duyệt đã chặn cửa sổ đăng nhập. Hãy cho phép popup rồi thử lại.",
        "auth/unauthorized-domain": "Tên miền hiện tại chưa được cấp quyền trong Firebase Authentication.",
        "auth/account-exists-with-different-credential": "Email này đã được đăng ký bằng phương thức khác. Hãy đăng nhập bằng phương thức đó.",
        "permission-denied": "Đăng nhập thành công nhưng không thể lưu hồ sơ. Vui lòng kiểm tra Firestore Rules."
    };
    return messages[error.code] || "Không thể đăng nhập. Vui lòng thử lại.";
}

async function continueAfterSignIn(user) {
    const destination = requestedDestination;
    const profile = await ensureUserProfile(user);
    if (!isAccountVerified(user) || !isProfileComplete(profile)) {
        const setupNext = destination === "order" || destination === "google"
            ? `?next=${destination}`
            : "";
        window.location.assign(`./account.html${setupNext}`);
        return;
    }

    const destinations = {
        admin: "./admin.html",
        order: "./order.html",
        google: "./Google.html"
    };
    window.location.assign(destinations[destination] || "./index.html");
}

setPasswordToggles();

form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!form.reportValidity()) return;

    loginButton.disabled = true;
    loginButton.classList.add("is-loading");
    loginButton.textContent = "Đang đăng nhập…";
    message.textContent = "";

    try {
        await setPersistence(
            auth,
            document.getElementById("remember").checked
                ? browserLocalPersistence
                : browserSessionPersistence
        );
        const credential = await signInWithEmailAndPassword(
            auth,
            emailInput.value.trim(),
            document.getElementById("password").value
        );

        setMessage("Đăng nhập thành công. Đang chuyển trang…", "success");
        window.setTimeout(() => {
            continueAfterSignIn(credential.user).catch(error => {
                console.error("Could not load the account profile:", error);
                setMessage(errorMessage(error));
            });
        }, 450);
    } catch (error) {
        console.error("Email sign-in failed:", error);
        setMessage(errorMessage(error));
    } finally {
        loginButton.disabled = false;
        loginButton.classList.remove("is-loading");
        loginButton.innerHTML = 'Đăng nhập <span aria-hidden="true">→</span>';
    }
});

googleButton.addEventListener("click", async () => {
    googleButton.disabled = true;
    googleButton.querySelector("span").textContent = "Đang kết nối…";
    message.textContent = "";

    try {
        await setPersistence(
            auth,
            document.getElementById("remember").checked
                ? browserLocalPersistence
                : browserSessionPersistence
        );
        const result = await signInWithPopup(auth, new GoogleAuthProvider());
        setMessage("Đăng nhập Google thành công.", "success");
        await continueAfterSignIn(result.user);
    } catch (error) {
        console.error("Google sign-in failed:", error);
        setMessage(errorMessage(error));
    } finally {
        googleButton.disabled = false;
        googleButton.querySelector("span").textContent = "Tiếp tục với Google";
    }
});

document.getElementById("forgotPassword").addEventListener("click", async () => {
    if (!emailInput.value.trim() || !emailInput.checkValidity()) {
        emailInput.focus();
        setMessage("Vui lòng nhập một địa chỉ email hợp lệ trước.");
        return;
    }

    try {
        await sendPasswordResetEmail(auth, emailInput.value.trim());
        setMessage("Đã gửi email hướng dẫn đặt lại mật khẩu.", "success");
    } catch (error) {
        console.error("Password reset request failed:", error);
        setMessage(errorMessage(error));
    }
});
