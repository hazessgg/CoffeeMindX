import { db } from "./firebase.js";
import {
    doc,
    getDoc,
    serverTimestamp,
    setDoc
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";

export function isAccountVerified(user) {
    return Boolean(
        user?.emailVerified
        || user?.providerData?.some(provider => provider.providerId === "google.com")
    );
}

export async function ensureUserProfile(user, profile = {}) {
    const userRef = doc(db, "users", user.uid);
    const existingProfile = await getDoc(userRef);
    if (existingProfile.exists()) return existingProfile.data();

    const email = user.email || "";
    const fullname = profile.fullname || user.displayName || email.split("@")[0] || "Người dùng";
    const username = profile.username || (
        email
            ? email.split("@")[0].toLowerCase().replace(/[^a-z0-9._-]/g, "")
            : user.uid
    );

    const newProfile = {
        uid: user.uid,
        fullname,
        username,
        email,
        role: "user",
        createdAt: serverTimestamp()
    };

    await setDoc(userRef, newProfile);
    return newProfile;
}

export async function getUserProfile(user) {
    const snapshot = await getDoc(doc(db, "users", user.uid));
    return snapshot.exists() ? snapshot.data() : null;
}

export function isProfileComplete(profile) {
    const now = new Date();
    const today = [
        now.getFullYear(),
        String(now.getMonth() + 1).padStart(2, "0"),
        String(now.getDate()).padStart(2, "0")
    ].join("-");
    const birthDate = typeof profile?.birthDate === "string"
        ? new Date(`${profile.birthDate}T00:00:00.000Z`)
        : null;
    const validBirthDate = birthDate
        && Number.isFinite(birthDate.valueOf())
        && birthDate.toISOString().slice(0, 10) === profile.birthDate
        && profile.birthDate <= today;

    return Boolean(
        profile
        && typeof profile.fullname === "string"
        && profile.fullname.trim().length >= 2
        && profile.fullname.trim().length <= 80
        && typeof profile.phone === "string"
        && /^[0-9+(). -]{8,20}$/.test(profile.phone.trim())
        && validBirthDate
        && typeof profile.address === "string"
        && profile.address.trim().length >= 5
        && profile.address.trim().length <= 300
    );
}
