import { initializeAuthNavigation } from "./auth-navigation.js";
import { subscribeToPublishedProducts } from "./catalog.js";
import { addToCart } from "./cart.js";
import { initializeSite, showToast } from "./site.js";
import { createProductCard } from "./product-card.js";

initializeSite();
initializeAuthNavigation();

const productGrid = document.getElementById("product-list");
const emptyState = document.getElementById("emptyState");
const dataWarning = document.getElementById("dataWarning");
const loadingState = document.getElementById("loadingState");
const errorState = document.getElementById("errorState");
const categorySection = document.getElementById("categories");
const categoryGrid = document.getElementById("categoryGrid");

function renderCategories(products) {
    const categories = new Map();
    products.forEach(product => {
        const category = product.category.trim();
        if (!category) return;
        const current = categories.get(category) || [];
        current.push(product);
        categories.set(category, current);
    });

    const featured = [...categories.entries()]
        .sort((first, second) => second[1].length - first[1].length || first[0].localeCompare(second[0], "vi"))
        .slice(0, 5);
    categoryGrid.replaceChildren();
    categorySection.hidden = featured.length === 0;

    featured.forEach(([category, items]) => {
        const link = document.createElement("a");
        link.className = "category-card";
        link.href = `./menu.html?category=${encodeURIComponent(category)}`;
        link.setAttribute("aria-label", `Khám phá danh mục ${category}`);

        const imageBox = document.createElement("span");
        imageBox.className = "category-image";
        const imageUrl = items.find(item => item.imageUrl)?.imageUrl;
        if (imageUrl) {
            const image = document.createElement("img");
            image.src = imageUrl;
            image.alt = "";
            image.loading = "lazy";
            image.decoding = "async";
            image.addEventListener("error", () => image.remove(), { once: true });
            imageBox.appendChild(image);
        } else {
            imageBox.setAttribute("aria-hidden", "true");
            imageBox.textContent = "✦";
        }

        const copy = document.createElement("span");
        copy.className = "category-copy";
        const count = document.createElement("span");
        count.textContent = `${items.length} món`;
        const title = document.createElement("strong");
        title.textContent = category;
        copy.append(count, title);
        link.append(imageBox, copy);
        categoryGrid.appendChild(link);
    });
}

function renderProducts({ products, invalidCount }) {
    renderCategories(products);
    productGrid.replaceChildren();
    productGrid.setAttribute("aria-busy", "false");
    loadingState.classList.remove("is-visible");
    loadingState.hidden = true;
    dataWarning.hidden = invalidCount === 0;
    if (invalidCount > 0) {
        dataWarning.textContent = "Một số sản phẩm chưa hiển thị do thông tin tên hoặc giá chưa hợp lệ.";
    }

    const featuredProducts = products.slice(0, 3);
    emptyState.hidden = featuredProducts.length > 0 || invalidCount > 0;

    featuredProducts.forEach(product => {
        productGrid.appendChild(createProductCard(product, addProduct));
    });
}

function addProduct(product) {
    try {
        addToCart(product);
        showToast(`Đã thêm ${product.name} vào giỏ hàng.`);
    } catch (error) {
        console.error("Could not add product to cart:", error);
        showToast(error.message || "Không thể cập nhật giỏ hàng trên thiết bị này.", "error");
    }
}

subscribeToPublishedProducts(renderProducts, error => {
    console.error("Could not load published products:", error);
    productGrid.replaceChildren();
    productGrid.setAttribute("aria-busy", "false");
    loadingState.hidden = true;
    emptyState.hidden = true;
    dataWarning.hidden = true;
    categorySection.hidden = true;
    errorState.textContent = "Chưa thể tải thực đơn. Vui lòng kiểm tra kết nối và thử lại.";
    errorState.hidden = false;
});

