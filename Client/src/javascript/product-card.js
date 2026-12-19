export function formatPrice(price) {
    return new Intl.NumberFormat("vi-VN", {
        style: "currency",
        currency: "VND",
        maximumFractionDigits: 0
    }).format(price);
}

export function createProductCard(product, onAdd) {
    const card = document.createElement("article");
    card.className = "product-card";

    const imageBox = document.createElement("div");
    imageBox.className = "product-image";
    if (product.imageUrl) {
        const image = document.createElement("img");
        image.src = product.imageUrl;
        image.alt = product.name;
        image.loading = "lazy";
        image.decoding = "async";
        image.addEventListener("error", () => {
            image.remove();
            imageBox.classList.add("image-unavailable");
            imageBox.setAttribute("aria-label", "Không thể tải ảnh sản phẩm");
            const placeholder = document.createElement("span");
            placeholder.className = "product-placeholder";
            placeholder.setAttribute("aria-hidden", "true");
            placeholder.textContent = "C";
            imageBox.appendChild(placeholder);
        }, { once: true });
        imageBox.appendChild(image);
    } else {
        const placeholder = document.createElement("span");
        placeholder.className = "product-placeholder";
        placeholder.setAttribute("aria-hidden", "true");
        placeholder.textContent = "C";
        imageBox.appendChild(placeholder);
    }

    const info = document.createElement("div");
    info.className = "product-info";
    const meta = document.createElement("div");
    meta.className = "product-meta";

    const category = document.createElement("span");
    category.textContent = product.category || "Khác";
    const status = document.createElement("span");
    status.className = "product-status";
    status.textContent = "Đang bán";
    meta.append(category, status);

    const name = document.createElement("h3");
    name.textContent = product.name;
    const description = document.createElement("p");
    description.textContent = product.description;

    const bottom = document.createElement("div");
    bottom.className = "product-bottom";
    const price = document.createElement("strong");
    price.className = "product-price";
    price.textContent = formatPrice(product.price);

    const addButton = document.createElement("button");
    addButton.className = "add-cart-button";
    addButton.type = "button";
    addButton.textContent = "Thêm vào giỏ";
    addButton.setAttribute("aria-label", `Thêm ${product.name} vào giỏ hàng`);
    addButton.addEventListener("click", () => onAdd(product));
    bottom.append(price, addButton);

    info.append(meta, name, description, bottom);
    card.append(imageBox, info);
    return card;
}
