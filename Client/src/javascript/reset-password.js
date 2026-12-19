import { auth } from "./firebase.js";
import {
    confirmPasswordReset,
    verifyPasswordResetCode
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";

const form = document.getElementById("resetForm");
const message = document.getElementById("message");
const parameters = new URLSearchParams(location.search);
const actionCode = parameters.get("oobCode");
let actionCodeIsValid = false;

function setMessage(text, type = "error") {
    message.textContent = text;
    message.classList.toggle("success", type === "success");
}

document.querySelectorAll("[data-password-toggle]").forEach(button => {
    button.addEventListener("click", () => {
        const input = document.getElementById(button.dataset.passwordToggle);
        const reveal = input.type === "password";
        input.type = reveal ? "text" : "password";
        button.textContent = reveal ? "Ẩn" : "Hiện";
        button.setAttribute("aria-label", reveal ? "Ẩn mật khẩu" : "Hiện mật khẩu");
    });
});

async function validateActionCode() {
    if (parameters.get("mode") !== "resetPassword" || !actionCode) {
        setMessage("Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.");
        return;
    }

    try {
        const email = await verifyPasswordResetCode(auth, actionCode);
        document.getElementById("resetEmail").textContent = `Đặt mật khẩu mới cho ${email}.`;
        form.hidden = false;
        actionCodeIsValid = true;
    } catch (error) {
        console.error("Password-reset link validation failed:", error);
        setMessage("Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn. Hãy yêu cầu một liên kết mới.");
        document.getElementById("loginLink").hidden = false;
    }
}

form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!actionCodeIsValid || !form.reportValidity()) return;

    const password = document.getElementById("newPassword").value;
    const confirmation = document.getElementById("confirmPassword");
    if (password !== confirmation.value) {
        confirmation.setCustomValidity("Mật khẩu xác nhận không khớp.");
        confirmation.reportValidity();
        confirmation.setCustomValidity("");
        return;
    }

    const button = document.getElementById("resetButton");
    button.disabled = true;
    setMessage("");
    try {
        await confirmPasswordReset(auth, actionCode, password);
        form.hidden = true;
        document.getElementById("resetEmail").textContent = "";
        document.getElementById("loginLink").hidden = false;
        setMessage("Mật khẩu đã được cập nhật. Hãy đăng nhập bằng mật khẩu mới.", "success");
    } catch (error) {
        console.error("Password reset failed:", error);
        const messages = {
            "auth/expired-action-code": "Liên kết đã hết hạn. Hãy yêu cầu một liên kết mới.",
            "auth/invalid-action-code": "Liên kết không còn hợp lệ. Hãy yêu cầu một liên kết mới.",
            "auth/weak-password": "Mật khẩu chưa đáp ứng chính sách bảo mật."
        };
        setMessage(messages[error.code] || "Không thể đặt lại mật khẩu. Vui lòng thử lại.");
    } finally {
        button.disabled = false;
    }
});

validateActionCode();
