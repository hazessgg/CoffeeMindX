import { cartItemCount, readCart } from "./cart.js";

export function showToast(message, type = "") {
    const region = document.getElementById("toastRegion");
    if (!region) return;

    const toast = document.createElement("div");
    toast.className = `toast${type ? ` ${type}` : ""}`;
    toast.setAttribute("role", type === "error" ? "alert" : "status");
    toast.textContent = message;
    region.appendChild(toast);
    window.setTimeout(() => {
        toast.remove();
    }, 3600);
}

export function updateCartBadges() {
    let count = 0;
    try {
        count = cartItemCount(readCart());
    } catch (error) {
        console.error("Could not read the saved cart:", error);
        showToast("Không thể đọc giỏ hàng đã lưu trên thiết bị này.", "error");
    }

    document.querySelectorAll("[data-cart-count]").forEach(badge => {
        badge.textContent = String(count);
    });
}

function initializeImageFallbacks() {
    document.addEventListener("error", event => {
        const image = event.target;
        if (!(image instanceof HTMLImageElement) || image.dataset.imageFallback) return;

        image.dataset.imageFallback = "true";
        image.src = new URL("../img/header-bg.jpg.png", import.meta.url).href;
    }, true);
}

export function initializeSite() {
    const toggle = document.getElementById("menuToggle");
    const links = document.getElementById("navLinks");
    const landingHeader = document.querySelector(".site-header--landing");

    if (landingHeader) {
        const updateHeader = () => landingHeader.classList.toggle("is-scrolled", window.scrollY > 24);
        updateHeader();
        window.addEventListener("scroll", updateHeader, { passive: true });
    }

    if (toggle && links) {
        const closeMenu = () => {
            toggle.setAttribute("aria-expanded", "false");
            toggle.setAttribute("aria-label", "Mở menu");
            links.classList.remove("show");
        };

        toggle.addEventListener("click", () => {
            const isExpanded = toggle.getAttribute("aria-expanded") === "true";
            toggle.setAttribute("aria-expanded", String(!isExpanded));
            toggle.setAttribute("aria-label", isExpanded ? "Mở menu" : "Đóng menu");
            links.classList.toggle("show", !isExpanded);
        });

        links.querySelectorAll("a").forEach(link => link.addEventListener("click", closeMenu));
        document.addEventListener("keydown", event => {
            if (event.key === "Escape") closeMenu();
        });
        document.addEventListener("click", event => {
            if (!links.contains(event.target) && !toggle.contains(event.target)) closeMenu();
        });
    }

    const year = document.getElementById("currentYear");
    if (year) year.textContent = String(new Date().getFullYear());

    const revealTargets = document.querySelectorAll(".reveal");
    if ("IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        document.documentElement.classList.add("reveal-ready");
        const observer = new IntersectionObserver(entries => {
            entries.forEach(entry => {
                if (!entry.isIntersecting) return;
                entry.target.classList.add("is-visible");
                observer.unobserve(entry.target);
            });
        }, { threshold: 0.12 });
        revealTargets.forEach(target => observer.observe(target));
    } else {
        revealTargets.forEach(target => target.classList.add("is-visible"));
    }

    initializeImageFallbacks();
    updateCartBadges();
    window.addEventListener("coffemindx:cart-change", updateCartBadges);
    window.addEventListener("storage", event => {
        if (event.key === "coffemindx.cart.v1") updateCartBadges();
    });
}
