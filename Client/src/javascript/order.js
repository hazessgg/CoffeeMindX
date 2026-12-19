import { auth, db } from "./firebase.js";
import {
    addDoc,
    collection,
    doc,
    getDoc,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";
import { onAuthStateChanged, reload } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";
import { cartItemCount, cartSubtotal, clearCart, readCart, removeFromCart, updateCartQuantity } from "./cart.js";
import { initializeSite, showToast, updateCartBadges } from "./site.js";
import { formatPrice } from "./product-card.js";
import { initializeAuthNavigation } from "./auth-navigation.js";
import { getUserProfile, isProfileComplete } from "./auth-profile.js";

initializeSite();
initializeAuthNavigation();

const itemsContainer = document.getElementById("cartItems");
const emptyState = document.getElementById("emptyCart");
const errorState = document.getElementById("cartError");
const checkoutForm = document.getElementById("checkoutForm");
const checkoutLogin = document.getElementById("checkoutLogin");
const checkoutAccountNotice = document.getElementById("checkoutAccountNotice");
const checkoutMessage = document.getElementById("checkoutMessage");
const submitOrderButton = document.getElementById("submitOrder");
let authenticatedUser = null;

function createCartRow(item) {
    const row = document.createElement("article");
    row.className = "cart-row";

    const imageBox = document.createElement("div");
    imageBox.className = "cart-row-image";
    if (item.imageUrl) {
        const image = document.createElement("img");
        image.src = item.imageUrl;
        image.alt = item.name;
        image.loading = "lazy";
        image.addEventListener("error", () => {
            image.remove();
            imageBox.textContent = "C";
            imageBox.setAttribute("aria-label", "Không thể tải ảnh sản phẩm");
        }, { once: true });
        imageBox.appendChild(image);
    } else {
        imageBox.textContent = "C";
        imageBox.setAttribute("aria-hidden", "true");
    }

    const details = document.createElement("div");
    const name = document.createElement("h3");
    name.className = "cart-row-name";
    name.textContent = item.name;
    const category = document.createElement("p");
    category.className = "cart-row-category";
    category.textContent = item.category || "CoffeMindX";
    const price = document.createElement("p");
    price.className = "cart-row-price";
    price.textContent = formatPrice(item.price * item.quantity);
    details.append(name, category, price);

    const actions = document.createElement("div");
    actions.className = "cart-row-actions";
    const quantity = document.createElement("div");
    quantity.className = "quantity-control";

    const decrease = document.createElement("button");
    decrease.type = "button";
    decrease.textContent = "−";
    decrease.setAttribute("aria-label", `Giảm số lượng ${item.name}`);
    decrease.addEventListener("click", () => changeQuantity(item.id, item.quantity - 1));

    const amount = document.createElement("output");
    amount.textContent = String(item.quantity);
    amount.setAttribute("aria-label", "Số lượng");

    const increase = document.createElement("button");
    increase.type = "button";
    increase.textContent = "+";
    increase.setAttribute("aria-label", `Tăng số lượng ${item.name}`);
    increase.addEventListener("click", () => changeQuantity(item.id, item.quantity + 1));
    quantity.append(decrease, amount, increase);

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-item";
    remove.textContent = "Xóa";
    remove.setAttribute("aria-label", `Xóa ${item.name} khỏi giỏ hàng`);
    remove.addEventListener("click", () => {
        try {
            removeFromCart(item.id);
            showToast(`Đã xóa ${item.name} khỏi giỏ hàng.`);
        } catch (error) {
            reportCartError(error);
        }
    });

    actions.append(quantity, remove);
    row.append(imageBox, details, actions);
    return row;
}

function changeQuantity(productId, quantity) {
    try {
        updateCartQuantity(productId, quantity);
    } catch (error) {
        reportCartError(error);
    }
}

function reportCartError(error) {
    console.error("Could not update the saved cart:", error);
    const message = error instanceof SyntaxError
        ? "Giỏ hàng đã lưu bị lỗi định dạng. Hãy dùng nút Xóa giỏ hàng để làm mới."
        : /^(Giỏ hàng|Số lượng|Tổng số lượng|Tổng tiền)/.test(error.message || "")
            ? error.message
            : "Không thể cập nhật giỏ hàng trên thiết bị này.";
    errorState.textContent = message;
    errorState.hidden = false;
    showToast(errorState.textContent, "error");
}

function renderCart() {
    let items;
    let quantity;
    let subtotal;
    try {
        items = readCart();
        quantity = cartItemCount(items);
        subtotal = cartSubtotal(items);
    } catch (error) {
        itemsContainer.replaceChildren();
        emptyState.hidden = true;
        errorState.hidden = false;
        reportCartError(error);
        return;
    }

    errorState.hidden = true;
    itemsContainer.replaceChildren();
    items.forEach(item => itemsContainer.appendChild(createCartRow(item)));
    emptyState.hidden = items.length > 0;
    document.getElementById("cartQuantity").textContent = `${quantity} món`;
    document.getElementById("cartTotal").textContent = formatPrice(subtotal);
    document.getElementById("clearCart").disabled = items.length === 0;
    submitOrderButton.disabled = items.length === 0;
    updateCartBadges();
}

document.getElementById("clearCart").addEventListener("click", () => {
    if (!window.confirm("Bạn có chắc muốn xóa toàn bộ sản phẩm trong giỏ hàng?")) return;
    try {
        clearCart();
        showToast("Đã xóa toàn bộ giỏ hàng.");
    } catch (error) {
        reportCartError(error);
    }
});

function showCheckoutMessage(text, type = "error") {
    checkoutMessage.textContent = text;
    checkoutMessage.classList.toggle("success", type === "success");
}

function orderErrorMessage(error) {
    const messages = {
        "permission-denied": "Không thể gửi đơn. Một sản phẩm có thể đã hết bán hoặc giá đã thay đổi; hãy cập nhật giỏ hàng và thử lại.",
        "unavailable": "Dịch vụ cửa hàng hiện chưa khả dụng. Đơn chưa được gửi; vui lòng thử lại.",
        "auth/network-request-failed": "Mất kết nối mạng. Đơn chưa được gửi; vui lòng thử lại."
    };
    return messages[error.code] || error.message || "Không thể gửi đơn hàng. Vui lòng thử lại.";
}

onAuthStateChanged(auth, async user => {
    authenticatedUser = null;
    checkoutForm.hidden = true;
    checkoutLogin.hidden = Boolean(user);
    checkoutAccountNotice.hidden = true;

    if (user) {
        try {
            await reload(user);
            user = auth.currentUser;
            const token = await user.getIdTokenResult(true);
            const profile = await getUserProfile(user);
            const hasVerifiedIdentity = user.emailVerified
                || token.claims.firebase?.sign_in_provider === "google.com";
            if (!hasVerifiedIdentity || !isProfileComplete(profile)) {
                document.getElementById("checkoutAccountMessage").textContent = !hasVerifiedIdentity
                    ? "Xác minh email hoặc đăng nhập bằng Google và hoàn thiện hồ sơ trước khi đặt hàng."
                    : "Hãy bổ sung họ tên, số điện thoại, ngày sinh và địa chỉ trước khi đặt hàng.";
                checkoutAccountNotice.hidden = false;
                return;
            }

            authenticatedUser = user;
            checkoutForm.hidden = false;
            checkoutLogin.hidden = true;
            const nameInput = document.getElementById("customerName");
            const phoneInput = document.getElementById("customerPhone");
            const addressInput = document.getElementById("customerAddress");
            if (!nameInput.value) nameInput.value = profile.fullname || user.displayName || "";
            if (!phoneInput.value) phoneInput.value = profile.phone || "";
            if (!addressInput.value) addressInput.value = profile.address || "";
            showCheckoutMessage("");
        } catch (error) {
            console.error("Could not check checkout account requirements:", error);
            checkoutLogin.hidden = true;
            checkoutAccountNotice.hidden = false;
            document.getElementById("checkoutAccountMessage").textContent =
                "Không thể kiểm tra hồ sơ tài khoản. Vui lòng thử lại.";
        }
    }
}, error => {
    console.error("Could not check checkout authentication:", error);
    checkoutForm.hidden = true;
    checkoutLogin.hidden = true;
    checkoutAccountNotice.hidden = false;
    document.getElementById("checkoutAccountMessage").textContent =
        "Không thể kiểm tra tài khoản. Vui lòng tải lại trang.";
    showCheckoutMessage("Không thể kiểm tra tài khoản. Vui lòng tải lại trang.");
});

checkoutForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (!authenticatedUser || authenticatedUser.uid !== auth.currentUser?.uid) {
        checkoutLogin.hidden = false;
        showCheckoutMessage("Phiên đăng nhập đã hết hạn. Đăng nhập lại trước khi gửi đơn.");
        return;
    }
    if (!checkoutForm.reportValidity()) return;

    const phone = document.getElementById("customerPhone").value.trim();
    if (!/^[0-9+().\-\s]{8,20}$/.test(phone)) {
        showCheckoutMessage("Số điện thoại chỉ gồm số, dấu +, dấu ngoặc, dấu chấm, khoảng trắng hoặc dấu gạch ngang.");
        document.getElementById("customerPhone").focus();
        return;
    }

    submitOrderButton.disabled = true;
    submitOrderButton.textContent = "Đang xác minh món…";
    showCheckoutMessage("");

    try {
        const cart = readCart();
        if (cart.length === 0) throw new Error("Giỏ hàng đang trống.");
        if (cart.length > 10) throw new Error("Một đơn hàng tối đa gồm 10 mặt hàng khác nhau.");

        const items = await Promise.all(cart.map(async cartItem => {
            const productSnapshot = await getDoc(doc(db, "products", cartItem.id));
            if (!productSnapshot.exists()) {
                throw new Error(`“${cartItem.name}” không còn trong thực đơn. Hãy xóa món này khỏi giỏ.`);
            }

            const product = productSnapshot.data();
            if (
                product.status !== "published"
                || product.name !== cartItem.name
                || product.price !== cartItem.price
                || !Number.isSafeInteger(product.price)
            ) {
                throw new Error(`Thông tin “${cartItem.name}” đã thay đổi. Hãy xóa món khỏi giỏ rồi thêm lại từ thực đơn.`);
            }

            return {
                productId: cartItem.id,
                name: product.name,
                unitPrice: product.price,
                quantity: cartItem.quantity
            };
        }));

        const total = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
        if (!Number.isSafeInteger(total) || total > 10000000000) {
            throw new Error("Tổng đơn vượt quá giới hạn tính toán. Vui lòng liên hệ cửa hàng để được hỗ trợ.");
        }

        submitOrderButton.textContent = "Đang gửi đơn…";
        const order = await addDoc(collection(db, "orders"), {
            userId: authenticatedUser.uid,
            customerName: document.getElementById("customerName").value.trim(),
            phone,
            address: document.getElementById("customerAddress").value.trim(),
            items,
            total,
            paymentMethod: document.getElementById("paymentMethod").value,
            paymentStatus: "unpaid",
            status: "pending",
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
        });

        let cartWarning = "";
        try {
            clearCart();
        } catch (error) {
            console.error("Order was created but the local cart could not be cleared:", error);
            cartWarning = "Đơn đã được tạo thành công, nhưng giỏ hàng trên thiết bị chưa thể xóa. Vui lòng kiểm tra mã đơn trước khi gửi lại.";
        }
        checkoutForm.hidden = true;
        const confirmation = document.getElementById("orderConfirmation");
        confirmation.replaceChildren();
        const heading = document.createElement("h3");
        heading.textContent = "Đã gửi đơn đến cửa hàng.";
        const status = document.createElement("p");
        status.textContent = "Đơn đang chờ cửa hàng xác nhận và hiện chưa được thanh toán.";
        const reference = document.createElement("p");
        reference.textContent = `Mã đơn: ${order.id}`;
        const paymentNote = document.createElement("p");
        paymentNote.textContent = document.getElementById("paymentMethod").value === "bank_transfer"
            ? "Nhân viên sẽ hướng dẫn chuyển khoản và cập nhật trạng thái sau khi đối soát."
            : "Thanh toán tiền mặt khi nhận hàng; nhân viên sẽ cập nhật sau khi thu tiền.";
        const menuLink = document.createElement("a");
        menuLink.href = "./menu.html";
        menuLink.textContent = "Quay lại thực đơn →";
        confirmation.append(heading, status, reference, paymentNote);
        if (cartWarning) {
            const warning = document.createElement("p");
            warning.textContent = cartWarning;
            confirmation.appendChild(warning);
        }
        confirmation.appendChild(menuLink);
        confirmation.hidden = false;
        showToast(cartWarning || "Đơn hàng đã được gửi.", cartWarning ? "error" : "");
    } catch (error) {
        console.error("Order submission failed:", error);
        showCheckoutMessage(orderErrorMessage(error));
    } finally {
        try {
            submitOrderButton.disabled = readCart().length === 0;
        } catch (error) {
            console.error("Could not verify the saved cart after checkout:", error);
            submitOrderButton.disabled = true;
            showCheckoutMessage("Không thể đọc giỏ hàng đã lưu. Vui lòng tải lại trang trước khi gửi đơn.");
        }
        submitOrderButton.innerHTML = 'Gửi đơn hàng <span aria-hidden="true">→</span>';
    }
});

window.addEventListener("coffemindx:cart-change", renderCart);
renderCart();
