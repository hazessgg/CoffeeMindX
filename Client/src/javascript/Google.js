import { auth } from "./firebase.js";
import {
    GoogleAuthProvider,
    linkWithPopup,
    onAuthStateChanged,
    reload,
    unlink
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";
import { ensureUserProfile, isAccountVerified, isProfileComplete } from "./auth-profile.js";
import { signOutEverywhere } from "./auth-api.js";
import { initializeSite } from "./site.js";

initializeSite();
const linkButton = document.getElementById("link-google");
const unlinkButton = document.getElementById("unlink-google");
const message = document.getElementById("account-message");
const logoutButton = document.getElementById("logout-btn");
const googleProviderId = "google.com";

function showMessage(text, type = "") {
    message.textContent = text;
    message.className = `account-message${type ? ` ${type}` : ""}`;
}

function providerNames(user) {
    const names = new Set(user.providerData.map(provider => {
        if (provider.providerId === "password") return "Email và mật khẩu";
        if (provider.providerId === googleProviderId) return "Google";
        if (provider.providerId === "phone") return "Số điện thoại";
        return "Tài khoản liên kết";
    }));
    return [...names].join(", ") || "Firebase Authentication";
}

function renderUser(user) {
    const linkedGoogle = user.providerData.find(provider => provider.providerId === googleProviderId);
    const photo = document.getElementById("user-photo");
    const initials = document.getElementById("user-initials");
    const displayName = user.displayName || user.email?.split("@")[0] || "Tài khoản CoffeMindX";
    const userInitials = displayName
        .split(/\s+/)
        .slice(0, 2)
        .map(part => part[0])
        .join("")
        .toUpperCase();

    document.getElementById("user-name").textContent = displayName;
    document.getElementById("user-email").textContent = user.email || "Chưa có email";
    document.getElementById("info-name").textContent = displayName;
    document.getElementById("info-email").textContent = user.email || "Chưa có email";
    document.getElementById("login-method").textContent = providerNames(user);
    document.getElementById("account-status").textContent = user.emailVerified
        ? "Email đã xác minh"
        : isAccountVerified(user)
            ? "Đã xác thực bằng Google"
            : "Email chưa xác minh";

    const creationTime = user.metadata.creationTime;
    document.getElementById("created-at").textContent = creationTime
        ? new Intl.DateTimeFormat("vi-VN", { dateStyle: "long" }).format(new Date(creationTime))
        : "Không có thông tin";

    initials.textContent = userInitials;
    photo.hidden = !user.photoURL;
    initials.hidden = Boolean(user.photoURL);
    if (user.photoURL) {
        photo.src = user.photoURL;
        photo.addEventListener("error", () => {
            photo.hidden = true;
            initials.hidden = false;
        }, { once: true });
    } else {
        photo.removeAttribute("src");
    }

    document.getElementById("google-status").textContent = linkedGoogle
        ? "Đã liên kết với tài khoản Google."
        : "Chưa liên kết tài khoản Google.";
    document.getElementById("google-email").textContent = linkedGoogle?.email || "";
    linkButton.hidden = Boolean(linkedGoogle);
    unlinkButton.hidden = !linkedGoogle || user.providerData.length < 2;
    if (linkedGoogle && user.providerData.length < 2) {
        document.getElementById("google-status").textContent =
            "Google là phương thức đăng nhập duy nhất. Hãy thêm phương thức khác trước khi hủy liên kết.";
    }
}

function authErrorMessage(error) {
    const errors = {
        "auth/credential-already-in-use": "Tài khoản Google này đã liên kết với một tài khoản khác.",
        "auth/provider-already-linked": "Google đã được liên kết với tài khoản này.",
        "auth/popup-closed-by-user": "Bạn đã đóng cửa sổ Google.",
        "auth/popup-blocked": "Trình duyệt đã chặn cửa sổ đăng nhập. Hãy cho phép popup rồi thử lại.",
        "auth/requires-recent-login": "Vui lòng đăng nhập lại rồi thử thao tác này.",
        "auth/no-such-provider": "Tài khoản Google chưa được liên kết.",
        "auth/unauthorized-domain": "Tên miền hiện tại chưa được cấp quyền trong Firebase Authentication."
    };
    return errors[error.code] || "Không thể cập nhật phương thức đăng nhập. Vui lòng thử lại.";
}

onAuthStateChanged(auth, user => {
    if (!user) {
        window.location.replace("./login.html?next=google");
        return;
    }
    ensureUserProfile(user).then(profile => {
        if (!isAccountVerified(user) || !isProfileComplete(profile)) {
            window.location.replace("./account.html?next=google");
            return;
        }
        renderUser(user);
    }).catch(error => {
        console.error("Could not load the account profile:", error);
        showMessage("Không thể tải thông tin tài khoản. Vui lòng tải lại trang.", "error");
    });
}, error => {
    console.error("Could not read the Firebase sign-in state:", error);
    showMessage("Không thể tải thông tin tài khoản. Vui lòng tải lại trang.", "error");
});

linkButton.addEventListener("click", async () => {
    const user = auth.currentUser;
    if (!user) return;
    linkButton.disabled = true;
    showMessage("");

    try {
        const result = await linkWithPopup(user, new GoogleAuthProvider());
        await reload(result.user);
        const profile = await ensureUserProfile(result.user);
        if (!isAccountVerified(result.user) || !isProfileComplete(profile)) {
            window.location.assign("./account.html?next=google");
            return;
        }
        renderUser(result.user);
        showMessage("Đã liên kết Google thành công.", "success");
    } catch (error) {
        console.error("Could not link Google account:", error);
        showMessage(authErrorMessage(error), "error");
    } finally {
        linkButton.disabled = false;
    }
});

unlinkButton.addEventListener("click", async () => {
    const user = auth.currentUser;
    if (!user || user.providerData.length < 2) {
        showMessage("Hãy thêm phương thức đăng nhập khác trước khi hủy liên kết Google.", "error");
        return;
    }
    if (!window.confirm("Bạn có chắc muốn hủy liên kết tài khoản Google?")) return;

    unlinkButton.disabled = true;
    showMessage("");
    try {
        const result = await unlink(user, googleProviderId);
        renderUser(result.user);
        showMessage("Đã hủy liên kết Google.", "success");
    } catch (error) {
        console.error("Could not unlink Google account:", error);
        showMessage(authErrorMessage(error), "error");
    } finally {
        unlinkButton.disabled = false;
    }
});

logoutButton.addEventListener("click", async () => {
    logoutButton.disabled = true;
    try {
        await signOutEverywhere(auth);
    } catch (error) {
        console.error("Could not sign out:", error);
        showMessage("Không thể đăng xuất. Vui lòng thử lại.", "error");
        logoutButton.disabled = false;
    }
});
