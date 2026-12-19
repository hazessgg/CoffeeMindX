import { auth } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";
import { getUserProfile, isAccountVerified, isProfileComplete } from "./auth-profile.js";
import { showToast } from "./site.js";

export function initializeAuthNavigation() {
    const authActions = document.getElementById("authActions");
    if (!authActions) return;

    onAuthStateChanged(auth, async user => {
        if (!user) return;

        const accountLink = document.createElement("a");
        accountLink.href = "./account.html";
        accountLink.className = "text-link account-link";
        accountLink.setAttribute("aria-label", "Mở tài khoản");
        accountLink.textContent = "Tài khoản";
        authActions.classList.add("is-signed-in");
        authActions.replaceChildren(accountLink);

        try {
            const profile = await getUserProfile(user);
            if (!isAccountVerified(user) || !isProfileComplete(profile)) {
                const next = window.location.pathname.endsWith("/order.html") ? "?next=order" : "";
                window.location.replace(`./account.html${next}`);
            }
        } catch (error) {
            console.error("Could not verify account setup:", error);
            showToast("Không thể kiểm tra hồ sơ tài khoản. Vui lòng thử lại.", "error");
        }
    }, error => {
        console.error("Could not read the Firebase sign-in state:", error);
        showToast("Chưa thể kiểm tra trạng thái đăng nhập.", "error");
    });
}
