const STORAGE_KEY = "coffemindx.cart.v1";

function emitCartChange() {
    window.dispatchEvent(new CustomEvent("coffemindx:cart-change"));
}

export function readCart() {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (!stored) return [];

    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed)) {
        throw new Error("Giỏ hàng đã lưu không đúng định dạng.");
    }

    const isValid = parsed.every(item =>
        item
        && typeof item.id === "string"
        && typeof item.name === "string"
        && typeof item.price === "number"
        && Number.isSafeInteger(item.price)
        && item.price >= 0
        && typeof item.category === "string"
        && typeof item.imageUrl === "string"
        && Number.isInteger(item.quantity)
        && item.quantity > 0
    );
    if (!isValid) throw new Error("Giỏ hàng đã lưu có dữ liệu không hợp lệ.");
    return parsed;
}

function saveCart(items) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    emitCartChange();
}

export function addToCart(product) {
    if (
        !product
        || typeof product.id !== "string"
        || typeof product.name !== "string"
        || !Number.isSafeInteger(product.price)
        || product.price < 0
    ) {
        throw new Error("Sản phẩm không có thông tin giá hợp lệ.");
    }

    const items = readCart();
    const existing = items.find(item => item.id === product.id);
    if (existing) {
        if (existing.quantity >= 20) {
            throw new Error("Mỗi mặt hàng tối đa 20 sản phẩm trong một đơn.");
        }
        existing.quantity += 1;
    } else {
        items.push({
            id: product.id,
            name: product.name,
            category: product.category || "",
            imageUrl: product.imageUrl || "",
            price: product.price,
            quantity: 1
        });
    }
    saveCart(items);
}

export function updateCartQuantity(productId, quantity) {
    const items = readCart();
    const itemIndex = items.findIndex(item => item.id === productId);
    if (itemIndex === -1) return;

    if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > 20) {
        throw new Error("Số lượng sản phẩm không hợp lệ.");
    }
    if (quantity === 0) {
        items.splice(itemIndex, 1);
    } else {
        items[itemIndex].quantity = quantity;
    }
    saveCart(items);
}

export function removeFromCart(productId) {
    saveCart(readCart().filter(item => item.id !== productId));
}

export function clearCart() {
    saveCart([]);
}

export function cartItemCount(items) {
    const count = items.reduce((total, item) => total + item.quantity, 0);
    if (!Number.isSafeInteger(count)) {
        throw new Error("Tổng số lượng vượt quá giới hạn tính toán.");
    }
    return count;
}

export function cartSubtotal(items) {
    const total = items.reduce((subtotal, item) => subtotal + item.price * item.quantity, 0);
    if (!Number.isSafeInteger(total)) {
        throw new Error("Tổng tiền vượt quá giới hạn tính toán.");
    }
    return total;
}
