import { subscribeToPublishedProducts } from "./catalog.js";
import { addToCart } from "./cart.js";
import { initializeSite, showToast } from "./site.js";
import { createProductCard } from "./product-card.js";
import { initializeAuthNavigation } from "./auth-navigation.js";

initializeSite();
initializeAuthNavigation();

const productGrid = document.getElementById("menuProductList");
const searchInput = document.getElementById("productSearch");
const categoryFilter = document.getElementById("categoryFilter");
const statusFilter = document.getElementById("statusFilter");
const sortFilter = document.getElementById("sortFilter");
const minPriceInput = document.getElementById("minPrice");
const maxPriceInput = document.getElementById("maxPrice");
const resultsCount = document.getElementById("resultsCount");
const emptyState = document.getElementById("menuEmpty");
const dataWarning = document.getElementById("menuWarning");
const errorState = document.getElementById("menuError");
const loadingState = document.getElementById("menuLoading");

let products = [];
let invalidProductCount = 0;
let hasLoadedProducts = false;
let requestedCategory = new URLSearchParams(window.location.search).get("category") || "";

function normalizeText(value) {
    return value
        .toLocaleLowerCase("vi-VN")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d");
}

function populateCategories(items) {
    const categories = [...new Set(items.map(product => product.category).filter(Boolean))]
        .sort((first, second) => first.localeCompare(second, "vi"));
    const selected = categoryFilter.value;
    const initialSelection = requestedCategory;
    requestedCategory = "";

    categoryFilter.replaceChildren(new Option("Tất cả danh mục", ""));
    categories.forEach(category => categoryFilter.add(new Option(category, category)));
    if (categories.includes(selected)) categoryFilter.value = selected;
    else if (categories.includes(initialSelection)) categoryFilter.value = initialSelection;
}

function renderProducts() {
    if (!hasLoadedProducts) return;
    productGrid.replaceChildren();
    productGrid.setAttribute("aria-busy", "false");
    const minPrice = minPriceInput.value === "" ? null : Number(minPriceInput.value);
    const maxPrice = maxPriceInput.value === "" ? null : Number(maxPriceInput.value);

    if (
        (minPrice !== null && (!Number.isFinite(minPrice) || minPrice < 0))
        || (maxPrice !== null && (!Number.isFinite(maxPrice) || maxPrice < 0))
        || (minPrice !== null && maxPrice !== null && minPrice > maxPrice)
    ) {
        resultsCount.textContent = "Khoảng giá chưa hợp lệ. Vui lòng kiểm tra lại.";
        resultsCount.setAttribute("role", "alert");
        emptyState.hidden = true;
        return;
    }

    resultsCount.removeAttribute("role");
    const queryText = normalizeText(searchInput.value.trim());
    const selectedCategory = categoryFilter.value;
    const selectedStatus = statusFilter.value;

    const filtered = products.filter(product => {
        const searchable = normalizeText(`${product.name} ${product.description} ${product.category}`);
        return (!queryText || searchable.includes(queryText))
            && (!selectedCategory || product.category === selectedCategory)
            && (!selectedStatus || product.status === selectedStatus)
            && (minPrice === null || product.price >= minPrice)
            && (maxPrice === null || product.price <= maxPrice);
    });

    switch (sortFilter.value) {
        case "price-asc":
            filtered.sort((first, second) => first.price - second.price);
            break;
        case "price-desc":
            filtered.sort((first, second) => second.price - first.price);
            break;
        case "name":
            filtered.sort((first, second) => first.name.localeCompare(second.name, "vi"));
            break;
        default:
            filtered.sort((first, second) => second.createdAt - first.createdAt);
    }

    resultsCount.textContent = `${filtered.length} sản phẩm`;
    emptyState.hidden = filtered.length > 0 || (products.length === 0 && invalidProductCount > 0);
    emptyState.textContent = products.length === 0 && invalidProductCount === 0
        ? "Hiện chưa có sản phẩm được đăng bán. Hãy quay lại sau nhé."
        : "Chưa có món phù hợp với lựa chọn này. Thử thay đổi bộ lọc nhé.";
    filtered.forEach(product => {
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

[searchInput, categoryFilter, statusFilter, sortFilter, minPriceInput, maxPriceInput]
    .forEach(control => {
        control.addEventListener(control.tagName === "SELECT" ? "change" : "input", renderProducts);
    });

document.getElementById("resetFilters").addEventListener("click", () => {
    searchInput.value = "";
    categoryFilter.value = "";
    statusFilter.value = "";
    sortFilter.value = "newest";
    minPriceInput.value = "";
    maxPriceInput.value = "";
    renderProducts();
    searchInput.focus();
});

subscribeToPublishedProducts(({ products: loadedProducts, invalidCount }) => {
    products = loadedProducts;
    invalidProductCount = invalidCount;
    hasLoadedProducts = true;
    populateCategories(products);
    loadingState.classList.remove("is-visible");
    dataWarning.hidden = invalidCount === 0;
    if (invalidCount > 0) {
        dataWarning.textContent = "Một số sản phẩm chưa hiển thị do thông tin tên hoặc giá chưa hợp lệ.";
    }
    renderProducts();
}, error => {
    console.error("Could not load published products:", error);
    hasLoadedProducts = true;
    productGrid.replaceChildren();
    productGrid.setAttribute("aria-busy", "false");
    loadingState.classList.remove("is-visible");
    emptyState.hidden = true;
    dataWarning.hidden = true;
    errorState.textContent = "Chưa thể tải thực đơn. Vui lòng kiểm tra kết nối và thử lại.";
    errorState.hidden = false;
});
