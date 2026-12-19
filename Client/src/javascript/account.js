import { auth, db } from "./firebase.js";
import {
    EmailAuthProvider,
    linkWithCredential,
    onAuthStateChanged,
    reauthenticateWithCredential,
    reload,
    updatePassword,
    updateProfile
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";
import {
    doc,
    serverTimestamp,
    updateDoc
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";
import { ensureUserProfile, isAccountVerified, isProfileComplete } from "./auth-profile.js";
import { signOutEverywhere } from "./auth-api.js";
import { initializeSite } from "./site.js";

initializeSite();

const avatar = document.getElementById("accountAvatar");
const name = document.getElementById("accountName");
const email = document.getElementById("accountEmail");
const logoutButton = document.getElementById("logoutBtn");
const message = document.getElementById("accountMessage");
const profileForm = document.getElementById("profileForm");
const saveProfileButton = document.getElementById("saveProfileBtn");
const verificationCard = document.getElementById("verificationCard");
const sendVerificationButton = document.getElementById("sendVerificationBtn");
const checkVerificationButton = document.getElementById("checkVerificationBtn");
const passwordCard = document.getElementById("passwordCard");
const passwordForm = document.getElementById("passwordForm");
const savePasswordButton = document.getElementById("savePasswordBtn");
const birthDateInput = document.getElementById("profileBirthDate");

let signedInUser = null;
let profileWasIncomplete = false;

function showMessage(text, type = "") {
    message.textContent = text;
    message.className = `account-message${type ? ` ${type}` : ""}`;
}

function initials(user) {
    return (user.displayName || user.email || "?")
        .split(/\s+/)
        .slice(0, 2)
        .map(part => part[0])
        .join("")
        .toUpperCase();
}

function renderAvatar(user) {
    avatar.replaceChildren();
    if (user.photoURL) {
        const image = document.createElement("img");
        image.src = user.photoURL;
        image.alt = "";
        image.addEventListener("error", () => {
            const fallback = document.createElement("span");
            fallback.className = "account-avatar-fallback";
            fallback.textContent = initials(user);
            avatar.replaceChildren(fallback);
        }, { once: true });
        avatar.appendChild(image);
        return;
    }

    const fallback = document.createElement("span");
    fallback.className = "account-avatar-fallback";
    fallback.textContent = initials(user);
    avatar.appendChild(fallback);
}

function renderAccountMetadata(user) {
    const status = document.getElementById("accountVerificationStatus");
    status.textContent = user.emailVerified ? "Gmail đã xác thực" : "Gmail chưa xác thực";
    status.classList.toggle("is-unverified", !user.emailVerified);

    const providers = new Set(user.providerData.map(provider => {
        if (provider.providerId === "password") return "Gmail và mật khẩu";
        if (provider.providerId === "google.com") return "Google";
        return "Tài khoản liên kết";
    }));
    document.getElementById("accountLoginMethod").textContent =
        [...providers].join(", ") || "Không xác định";

    const creationTime = user.metadata.creationTime;
    document.getElementById("accountCreatedAt").textContent = creationTime
        ? new Intl.DateTimeFormat("vi-VN", { dateStyle: "long" }).format(new Date(creationTime))
        : "Không có thông tin";
}

function hasPasswordProvider(user) {
    return user.providerData.some(provider => provider.providerId === "password");
}

function updateVerificationState(user) {
    const requiresVerification = Boolean(user.email && !isAccountVerified(user));
    verificationCard.hidden = !requiresVerification;
    if (requiresVerification && new URLSearchParams(location.search).get("verification") === "send-failed") {
        showMessage("Tài khoản đã tạo nhưng email xác minh chưa gửi được. Hãy thử gửi lại.", "error");
    }
}

function renderPasswordForm(user) {
    if (!user.email) {
        passwordCard.hidden = true;
        return;
    }

    const hasPassword = hasPasswordProvider(user);
    passwordCard.hidden = false;
    document.getElementById("currentPasswordGroup").hidden = !hasPassword;
    document.getElementById("currentPassword").required = hasPassword;
    document.getElementById("passwordTitle").textContent = hasPassword
        ? "Đổi mật khẩu"
        : "Tạo mật khẩu đăng nhập";
    document.getElementById("passwordHelp").textContent = hasPassword
        ? "Nhập mật khẩu hiện tại để xác nhận thay đổi."
        : "Tài khoản Google của bạn có thể liên kết thêm mật khẩu để đăng nhập bằng email.";
    savePasswordButton.textContent = hasPassword ? "Cập nhật mật khẩu" : "Tạo mật khẩu";
}

function nextDestination() {
    const destination = new URLSearchParams(location.search).get("next");
    if (destination === "order") return "./order.html";
    if (destination === "google") return "./Google.html";
    if (destination === "admin") return "./admin.html";
    if (destination === "balance") return "./balance.html";
    return "./index.html";
}

function hasPendingDestination() {
    return ["order", "google", "admin", "balance"].includes(
        new URLSearchParams(location.search).get("next")
    );
}

function continueAfterAccountSetup() {
    if (!isAccountVerified(signedInUser)) return;
    window.location.assign(nextDestination());
}

async function loadAccount(user) {
    signedInUser = user;
    const profile = await ensureUserProfile(user);
    profileWasIncomplete = !isProfileComplete(profile);
    const displayName = profile.fullname || user.displayName || user.email || "Tài khoản CoffeMindX";
    name.textContent = displayName;
    email.textContent = user.email || "";
    renderAvatar(user);
    renderAccountMetadata(user);

    document.getElementById("profileFullname").value = profile.fullname || user.displayName || "";
    document.getElementById("profilePhone").value = profile.phone || "";
    birthDateInput.value = profile.birthDate || "";
    document.getElementById("profileAddress").value = profile.address || "";
    const today = new Date();
    birthDateInput.max = [
        today.getFullYear(),
        String(today.getMonth() + 1).padStart(2, "0"),
        String(today.getDate()).padStart(2, "0")
    ].join("-");

    updateVerificationState(user);
    renderPasswordForm(user);
    if (isAccountVerified(user) && !profileWasIncomplete && hasPendingDestination()) {
        continueAfterAccountSetup();
    }
}

function authErrorMessage(error) {
    const errors = {
        "auth/invalid-email": "Địa chỉ email chưa hợp lệ.",
        "auth/invalid-credential": "Mật khẩu hiện tại không chính xác.",
        "auth/wrong-password": "Mật khẩu hiện tại không chính xác.",
        "auth/weak-password": "Mật khẩu mới cần có ít nhất 8 ký tự.",
        "auth/requires-recent-login": "Phiên đăng nhập đã cũ. Hãy đăng xuất, đăng nhập lại rồi thử lại.",
        "auth/email-already-in-use": "Email này đã được dùng cho một tài khoản khác.",
        "auth/credential-already-in-use": "Email này đã liên kết với một tài khoản khác.",
        "auth/provider-already-linked": "Phương thức mật khẩu đã được liên kết.",
        "auth/too-many-requests": "Bạn đã thử quá nhiều lần. Vui lòng thử lại sau.",
        "auth/operation-not-allowed": "Đăng nhập bằng email và mật khẩu chưa được bật trong Firebase Authentication.",
        "auth/network-request-failed": "Không thể kết nối mạng. Hãy thử lại.",
        "permission-denied": "Không thể lưu hồ sơ. Vui lòng kiểm tra Firestore Rules."
    };
    return errors[error.code] || "Thao tác chưa hoàn tất. Vui lòng thử lại.";
}

onAuthStateChanged(auth, user => {
    if (!user) {
        window.location.replace("./login.html");
        return;
    }

    loadAccount(user).catch(error => {
        console.error("Could not load the account profile:", error);
        showMessage("Không thể tải thông tin tài khoản. Vui lòng tải lại trang.", "error");
    });
}, error => {
    console.error("Could not read the Firebase sign-in state:", error);
    showMessage("Không thể tải thông tin tài khoản. Vui lòng tải lại trang.", "error");
});

profileForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (!signedInUser || !profileForm.reportValidity()) return;

    saveProfileButton.disabled = true;
    showMessage("");
    const profile = {
        fullname: document.getElementById("profileFullname").value.trim(),
        phone: document.getElementById("profilePhone").value.trim(),
        birthDate: birthDateInput.value,
        address: document.getElementById("profileAddress").value.trim()
    };

    try {
        await updateDoc(doc(db, "users", signedInUser.uid), {
            ...profile,
            updatedAt: serverTimestamp()
        });

        try {
            await updateProfile(signedInUser, { displayName: profile.fullname });
        } catch (error) {
            console.error("Profile saved, but the Firebase display name could not be updated:", error);
            name.textContent = profile.fullname;
            showMessage("Đã lưu hồ sơ nhưng chưa đồng bộ được tên hiển thị. Vui lòng tải lại trang.", "error");
            return;
        }

        name.textContent = profile.fullname;
        renderAvatar(signedInUser);
        showMessage("Đã lưu thông tin cá nhân.", "success");
        if ((profileWasIncomplete || hasPendingDestination()) && isAccountVerified(signedInUser)) {
            continueAfterAccountSetup();
        }
        profileWasIncomplete = false;
    } catch (error) {
        console.error("Could not save the account profile:", error);
        showMessage(authErrorMessage(error), "error");
    } finally {
        saveProfileButton.disabled = false;
    }
});

sendVerificationButton.addEventListener("click", async () => {
    if (!signedInUser || !signedInUser.email) return;
    sendVerificationButton.disabled = true;
    showMessage("");
    try {
        window.location.assign("./verify-email.html?source=change");
    } catch (error) {
        console.error("Could not open Gmail verification:", error);
        showMessage("Không thể mở trang xác thực. Vui lòng thử lại.", "error");
        sendVerificationButton.disabled = false;
    }
});

checkVerificationButton.addEventListener("click", async () => {
    if (!signedInUser) return;
    checkVerificationButton.disabled = true;
    showMessage("");
    try {
        await reload(signedInUser);
        signedInUser = auth.currentUser;
        await signedInUser.getIdToken(true);
        if (!isAccountVerified(signedInUser)) {
            showMessage("Gmail chưa được xác minh. Hãy nhập mã gửi trong email.", "error");
            return;
        }

        verificationCard.hidden = true;
        showMessage("Email đã được xác minh.", "success");
        if (!profileWasIncomplete) {
            continueAfterAccountSetup();
        }
    } catch (error) {
        console.error("Could not refresh the email verification state:", error);
        showMessage(authErrorMessage(error), "error");
    } finally {
        checkVerificationButton.disabled = false;
    }
});

passwordForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (!signedInUser || !passwordForm.reportValidity()) return;

    const newPassword = document.getElementById("newPassword").value;
    const confirmation = document.getElementById("confirmNewPassword");
    if (newPassword !== confirmation.value) {
        confirmation.setCustomValidity("Mật khẩu xác nhận không khớp.");
        confirmation.reportValidity();
        confirmation.setCustomValidity("");
        return;
    }

    savePasswordButton.disabled = true;
    showMessage("");
    const alreadyHasPassword = hasPasswordProvider(signedInUser);
    try {
        if (alreadyHasPassword) {
            const credential = EmailAuthProvider.credential(
                signedInUser.email,
                document.getElementById("currentPassword").value
            );
            await reauthenticateWithCredential(signedInUser, credential);
            await updatePassword(signedInUser, newPassword);
        } else {
            const credential = EmailAuthProvider.credential(signedInUser.email, newPassword);
            const result = await linkWithCredential(signedInUser, credential);
            signedInUser = result.user;
            renderPasswordForm(signedInUser);
        }

        passwordForm.reset();
        showMessage(
            alreadyHasPassword
                ? "Đã cập nhật mật khẩu."
                : "Đã liên kết mật khẩu với tài khoản.",
            "success"
        );
    } catch (error) {
        console.error("Could not update the account password:", error);
        showMessage(authErrorMessage(error), "error");
    } finally {
        savePasswordButton.disabled = false;
    }
});

logoutButton.addEventListener("click", async () => {
    logoutButton.disabled = true;
    showMessage("");
    try {
        await signOutEverywhere(auth);
    } catch (error) {
        console.error("Logout failed:", error);
        showMessage("Không thể đăng xuất. Vui lòng thử lại.", "error");
        logoutButton.disabled = false;
    }
});
