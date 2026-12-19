import { auth, db } from "./firebase.js";
import {
    onIdTokenChanged
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";
import { signOutEverywhere } from "./auth-api.js";
import {
    addDoc,
    collection,
    deleteDoc,
    doc,
    onSnapshot,
    orderBy,
    query,
    serverTimestamp,
    updateDoc
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";
const gate = document.getElementById("adminGate");
const app = document.getElementById("adminApp");
const gateLogin = document.getElementById("gateLogin");
const gateLogout = document.getElementById("gateLogout");
const ordersTable = document.getElementById("ordersTable");
const recentOrders = document.getElementById("recentOrders");
const adminProducts = document.getElementById("adminProducts");
const productDialog = document.getElementById("productDialog");
const orderDialog = document.getElementById("orderDialog");
const OWNER_UID = "vLIrgia6byZTP7qB34A5ZaLXoCn2";

const DELIVERY_LABELS = {
    pending: "Chờ xác nhận",
    preparing: "Đang chuẩn bị",
    ready: "Sẵn sàng",
    delivering: "Đang giao",
    delivered: "Đã giao",
    cancelled: "Đã hủy"
};
const PAYMENT_LABELS = {
    unpaid: "Chưa thanh toán",
    paid: "Đã nhận tiền",
    refunded: "Đã hoàn tiền"
};
const PAYMENT_METHOD_LABELS = {
    cash_on_delivery: "Tiền mặt khi nhận",
    bank_transfer: "Chuyển khoản"
};
const DELIVERY_NEXT = {
    pending: "preparing",
    preparing: "ready",
    ready: "delivering",
    delivering: "delivered"
};

let adminUser = null;
let orders = [];
let products = [];
let activeOrder = null;
let orderUnsubscribe = null;
let productUnsubscribe = null;
let previewObjectUrl = null;

function showGate(title, message, canLogin = false, canLogout = false) {
    gate.hidden = false;
    app.hidden = true;
    adminUser = null;
    orders = [];
    products = [];
    activeOrder = null;
    document.getElementById("gateTitle").textContent = title;
    document.getElementById("gateMessage").textContent = message;
    gateLogin.hidden = !canLogin;
    gateLogout.hidden = !canLogout;
    stopSubscriptions();
}

function stopSubscriptions() {
    if (orderUnsubscribe) orderUnsubscribe();
    if (productUnsubscribe) productUnsubscribe();
    orderUnsubscribe = null;
    productUnsubscribe = null;
}

function escapeError(error) {
    console.error("Admin dashboard operation failed:", error);
    if (error.code === "permission-denied") {
        return "Quyền bị từ chối. Kiểm tra UID chủ tài khoản hoặc claim admin và triển khai Firestore/Storage Rules mới.";
    }
    if (error.code === "unavailable" || error.code === "auth/network-request-failed") {
        return "Không thể kết nối Firebase. Kiểm tra mạng và thử lại.";
    }
    if (error.code === "storage/unauthorized") {
        return "Không có quyền tải ảnh. Kiểm tra quyền quản trị và Storage Rules.";
    }
    return error.message || "Thao tác chưa hoàn tất. Vui lòng thử lại.";
}

function toast(message, type = "") {
    const region = document.getElementById("adminToastRegion");
    const node = document.createElement("div");
    node.className = `admin-toast${type ? ` ${type}` : ""}`;
    node.setAttribute("role", type === "error" ? "alert" : "status");
    node.textContent = message;
    region.appendChild(node);
    window.setTimeout(() => node.remove(), 3800);
}

function formatPrice(value) {
    if (!Number.isSafeInteger(value)) return "—";
    return new Intl.NumberFormat("vi-VN", {
        style: "currency",
        currency: "VND",
        maximumFractionDigits: 0
    }).format(value);
}

function orderDate(timestamp) {
    const date = timestamp?.toDate?.();
    if (!date || Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat("vi-VN", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric"
    }).format(date);
}

function orderDateTime(timestamp) {
    const date = timestamp?.toDate?.();
    if (!date || Number.isNaN(date.getTime())) return "Đang đồng bộ thời gian…";
    return new Intl.DateTimeFormat("vi-VN", {
        dateStyle: "medium",
        timeStyle: "short"
    }).format(date);
}

function statusPill(status, labels, prefix) {
    const pill = document.createElement("span");
    pill.className = `status-pill status-${status}`;
    pill.textContent = labels[status] || "Không xác định";
    pill.setAttribute("aria-label", `${prefix}: ${pill.textContent}`);
    return pill;
}

function initials(value) {
    return (value || "Admin")
        .split(/[\s@._-]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(part => part[0])
        .join("")
        .toUpperCase();
}

function normalizeSearch(value) {
    return value
        .toLocaleLowerCase("vi-VN")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d");
}

function showApp(user) {
    if (adminUser?.uid !== user.uid) {
        stopSubscriptions();
        orders = [];
        products = [];
    }
    adminUser = user;
    gate.hidden = true;
    app.hidden = false;
    document.getElementById("adminEmail").textContent = user.email || "Admin";
    document.getElementById("adminInitials").textContent = initials(user.displayName || user.email);
    document.getElementById("topbarInitials").textContent = initials(user.displayName || user.email);
    startSubscriptions();
}

function startSubscriptions() {
    if (orderUnsubscribe || productUnsubscribe) return;

    adminProducts.setAttribute("aria-busy", "true");
    adminProducts.innerHTML = '<div class="product-skeleton" aria-hidden="true"></div><div class="product-skeleton" aria-hidden="true"></div><div class="product-skeleton" aria-hidden="true"></div>';
    orderUnsubscribe = onSnapshot(
        query(collection(db, "orders"), orderBy("createdAt", "desc")),
        snapshot => {
            orders = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
            renderDashboard();
        },
        error => {
            document.getElementById("ordersError").textContent = escapeError(error);
            document.getElementById("ordersError").hidden = false;
            ordersTable.replaceChildren();
            recentOrders.replaceChildren();
        }
    );

    productUnsubscribe = onSnapshot(
        collection(db, "products"),
        snapshot => {
            products = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
            renderDashboard();
        },
        error => {
            document.getElementById("productsError").textContent = escapeError(error);
            document.getElementById("productsError").hidden = false;
            adminProducts.setAttribute("aria-busy", "false");
        }
    );
}

function renderDashboard() {
    renderMetrics();
    renderChart();
    renderTopProducts();
    renderRecentOrders();
    renderOrders();
    renderProducts();
}

function renderMetrics() {
    const revenue = orders.reduce((sum, order) =>
        order.paymentStatus === "paid" && Number.isSafeInteger(order.total)
            ? sum + order.total
            : sum, 0);
    const published = products.filter(product => product.status === "published").length;
    const drafts = products.length - published;
    const undelivered = orders.filter(order =>
        !["delivered", "cancelled"].includes(order.status)
    ).length;
    const awaiting = orders.filter(order => order.status === "pending").length;
    const customers = new Set(orders.map(order => order.userId).filter(Boolean)).size;

    document.getElementById("revenueMetric").textContent = formatPrice(revenue);
    document.getElementById("ordersMetric").textContent = String(orders.length);
    document.getElementById("productsMetric").textContent = String(published);
    document.getElementById("draftProductsNote").textContent =
        `${drafts} bản nháp · ${products.length} mặt hàng`;
    document.getElementById("undeliveredMetric").textContent = String(undelivered);
    document.getElementById("customersMetric").textContent = String(customers);
    document.getElementById("awaitingOrdersNote").textContent = `${awaiting} đơn chờ xác nhận`;
    document.getElementById("pendingOrderCount").textContent = String(awaiting);
    document.getElementById("metricGrid").setAttribute("aria-busy", "false");
}

function renderChart() {
    const container = document.getElementById("revenueChart");
    const now = new Date();
    const days = [];
    const range = document.getElementById("revenueRange").value;
    const monthRange = range === "12";
    const count = Number(range);
    document.getElementById("revenueChartTitle").textContent = monthRange
        ? "Doanh thu 12 tháng"
        : `Doanh thu ${count} ngày`;
    for (let offset = count - 1; offset >= 0; offset -= 1) {
        const period = monthRange
            ? new Date(now.getFullYear(), now.getMonth() - offset, 1)
            : new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
        const end = monthRange
            ? new Date(period.getFullYear(), period.getMonth() + 1, 1).getTime()
            : new Date(period.getFullYear(), period.getMonth(), period.getDate() + 1).getTime();
        const start = period.getTime();
        const amount = orders.reduce((sum, order) => {
            const date = (order.paidAt || order.createdAt)?.toDate?.();
            return order.paymentStatus === "paid"
                && date
                && date.getTime() >= start
                && date.getTime() < end
                && Number.isSafeInteger(order.total)
                ? sum + order.total
                : sum;
        }, 0);
        days.push({ period, amount });
    }

    if (days.every(item => item.amount === 0)) {
        container.replaceChildren();
        const empty = document.createElement("div");
        empty.className = "chart-empty";
        empty.textContent = monthRange
            ? "Chưa có thanh toán nào được đối soát trong 12 tháng qua."
            : `Chưa có thanh toán nào được đối soát trong ${count} ngày qua.`;
        container.appendChild(empty);
        return;
    }

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 700 174");
    svg.setAttribute("role", "presentation");
    const max = Math.max(...days.map(item => item.amount), 1);
    const barWidth = monthRange ? 25 : count === 30 ? 11 : 35;
    const spacing = 630 / Math.max(days.length - 1, 1);
    const labelEvery = count === 30 ? 5 : 1;
    [35, 75, 115, 150].forEach(y => {
        const line = document.createElementNS(svgNS, "line");
        line.setAttribute("x1", "25");
        line.setAttribute("x2", "690");
        line.setAttribute("y1", String(y));
        line.setAttribute("y2", String(y));
        line.setAttribute("stroke", "#eee8e0");
        line.setAttribute("stroke-dasharray", "3 5");
        svg.appendChild(line);
    });

    days.forEach((item, index) => {
        const x = 35 + index * spacing;
        const height = item.amount === 0 ? 2 : Math.max(4, (item.amount / max) * 102);
        const bar = document.createElementNS(svgNS, "rect");
        bar.setAttribute("x", String(x - barWidth / 2));
        bar.setAttribute("y", String(150 - height));
        bar.setAttribute("width", String(barWidth));
        bar.setAttribute("height", String(height));
        bar.setAttribute("rx", "3");
        bar.setAttribute("fill", index === days.length - 1 ? "#2b1d18" : "#b98250");
        bar.setAttribute("opacity", item.amount === 0 ? ".2" : ".85");
        const tooltip = document.createElementNS(svgNS, "title");
        const periodLabel = monthRange
            ? new Intl.DateTimeFormat("vi-VN", { month: "long", year: "numeric" }).format(item.period)
            : new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium" }).format(item.period);
        tooltip.textContent = `${periodLabel}: ${formatPrice(item.amount)} đã đối soát`;
        bar.appendChild(tooltip);
        svg.appendChild(bar);

        if (index % labelEvery !== 0 && index !== days.length - 1) return;
        const label = document.createElementNS(svgNS, "text");
        label.setAttribute("x", String(x));
        label.setAttribute("y", "169");
        label.setAttribute("text-anchor", "middle");
        label.setAttribute("fill", "#91867c");
        label.setAttribute("font-size", "9");
        label.textContent = monthRange
            ? new Intl.DateTimeFormat("vi-VN", { month: "short" }).format(item.period)
            : count === 30
                ? new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit" }).format(item.period)
                : new Intl.DateTimeFormat("vi-VN", { weekday: "short" }).format(item.period).replace(".", "");
        svg.appendChild(label);
    });

    container.replaceChildren(svg);
}

function renderTopProducts() {
    const container = document.getElementById("topProducts");
    const quantities = new Map();
    orders.filter(order => order.status !== "cancelled").forEach(order => {
        (Array.isArray(order.items) ? order.items : []).forEach(item => {
            if (typeof item.name !== "string" || !Number.isSafeInteger(item.quantity)) return;
            quantities.set(item.name, (quantities.get(item.name) || 0) + item.quantity);
        });
    });

    const top = [...quantities.entries()]
        .sort((first, second) => second[1] - first[1])
        .slice(0, 4);
    container.replaceChildren();
    if (top.length === 0) {
        const empty = document.createElement("p");
        empty.className = "top-empty";
        empty.textContent = "Sản phẩm sẽ xếp hạng sau khi có đơn hàng.";
        container.appendChild(empty);
        return;
    }

    top.forEach(([name, count], index) => {
        const row = document.createElement("div");
        row.className = "top-product-row";
        const rank = document.createElement("span");
        rank.className = "top-product-rank";
        rank.textContent = String(index + 1).padStart(2, "0");
        const info = document.createElement("div");
        info.className = "top-product-info";
        const productName = document.createElement("strong");
        productName.textContent = name;
        const productSubtitle = document.createElement("span");
        productSubtitle.textContent = "Tổng số lượng trong đơn";
        info.append(productName, productSubtitle);
        const amount = document.createElement("span");
        amount.className = "top-product-count";
        amount.textContent = `${count} món`;
        row.append(rank, info, amount);
        container.appendChild(row);
    });
}

function appendOrderCells(row, order, compact = false) {
    const idCell = document.createElement("td");
    const orderId = document.createElement("span");
    orderId.className = "table-order-id";
    orderId.textContent = `#${order.id.slice(0, 8).toUpperCase()}`;
    idCell.appendChild(orderId);

    const customerCell = document.createElement("td");
    const customer = document.createElement("span");
    customer.className = "table-customer";
    customer.textContent = order.customerName || "Khách hàng";
    const phone = document.createElement("span");
    phone.className = "table-subline";
    phone.textContent = order.phone || "";
    customerCell.append(customer, phone);

    const items = Array.isArray(order.items) ? order.items : [];
    if (compact) {
        const dateCell = document.createElement("td");
        dateCell.textContent = orderDate(order.createdAt);
        const amountCell = document.createElement("td");
        amountCell.className = "table-amount";
        amountCell.textContent = formatPrice(order.total);
        const paymentCell = document.createElement("td");
        paymentCell.appendChild(statusPill(order.paymentStatus, PAYMENT_LABELS, "Thanh toán"));
        const deliveryCell = document.createElement("td");
        deliveryCell.appendChild(statusPill(order.status, DELIVERY_LABELS, "Giao hàng"));
        row.append(idCell, customerCell, dateCell, amountCell, paymentCell, deliveryCell);
        return;
    }

    const itemCell = document.createElement("td");
    const itemSummary = document.createElement("span");
    itemSummary.className = "table-items";
    itemSummary.textContent = items.map(item =>
        `${item.name || "Mặt hàng"} × ${item.quantity || 0}`
    ).join(", ") || "Không có sản phẩm";
    itemCell.appendChild(itemSummary);
    const amountCell = document.createElement("td");
    amountCell.className = "table-amount";
    amountCell.textContent = formatPrice(order.total);
    const paymentCell = document.createElement("td");
    paymentCell.appendChild(statusPill(order.paymentStatus, PAYMENT_LABELS, "Thanh toán"));
    const deliveryCell = document.createElement("td");
    deliveryCell.appendChild(statusPill(order.status, DELIVERY_LABELS, "Giao hàng"));
    const actionCell = document.createElement("td");
    actionCell.className = "table-actions";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "row-action";
    button.textContent = "Chi tiết";
    button.addEventListener("click", () => openOrder(order.id));
    actionCell.appendChild(button);
    row.append(idCell, customerCell, itemCell, amountCell, paymentCell, deliveryCell, actionCell);
}

function renderRecentOrders() {
    recentOrders.replaceChildren();
    if (orders.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 6;
        cell.className = "table-placeholder";
        cell.textContent = "Chưa có đơn hàng nào.";
        row.appendChild(cell);
        recentOrders.appendChild(row);
        return;
    }

    orders.slice(0, 5).forEach(order => {
        const row = document.createElement("tr");
        row.tabIndex = 0;
        row.setAttribute("aria-label", `Mở đơn hàng ${order.id.slice(0, 8)}`);
        row.addEventListener("click", () => openOrder(order.id));
        row.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                openOrder(order.id);
            }
        });
        appendOrderCells(row, order, true);
        recentOrders.appendChild(row);
    });
}

function renderOrders() {
    const queryText = normalizeSearch(document.getElementById("orderSearch").value.trim());
    const delivery = document.getElementById("deliveryFilter").value;
    const payment = document.getElementById("paymentFilter").value;
    const filtered = orders.filter(order =>
        (!delivery || order.status === delivery)
        && (!payment || order.paymentStatus === payment)
        && (
            !queryText
            || normalizeSearch(order.id).includes(queryText)
            || normalizeSearch(order.customerName || "").includes(queryText)
            || normalizeSearch(order.phone || "").includes(queryText)
        )
    );

    ordersTable.replaceChildren();
    document.getElementById("ordersEmpty").hidden = filtered.length > 0;
    if (filtered.length === 0) return;

    filtered.forEach(order => {
        const row = document.createElement("tr");
        appendOrderCells(row, order);
        ordersTable.appendChild(row);
    });
}

function renderProducts() {
    const queryText = normalizeSearch(document.getElementById("productSearch").value.trim());
    const status = document.getElementById("productStatusFilter").value;
    const filtered = products.filter(product =>
        (!status || product.status === status)
        && (
            !queryText
            || normalizeSearch(product.name || "").includes(queryText)
            || normalizeSearch(product.category || "").includes(queryText)
        )
    );
    adminProducts.setAttribute("aria-busy", "false");
    adminProducts.replaceChildren();
    document.getElementById("productsEmpty").hidden = filtered.length > 0;
    if (filtered.length === 0) return;

    filtered.forEach(product => {
        const card = document.createElement("article");
        card.className = "admin-product-card";
        const imageBox = document.createElement("div");
        imageBox.className = "admin-product-image";
        if (product.imageUrl) {
            const image = document.createElement("img");
            image.src = product.imageUrl;
            image.alt = product.name || "Ảnh sản phẩm";
            image.loading = "lazy";
            image.addEventListener("error", () => {
                image.remove();
                imageBox.setAttribute("aria-label", "Không thể tải ảnh sản phẩm");
            }, { once: true });
            imageBox.appendChild(image);
        } else {
            imageBox.textContent = "C";
        }
        imageBox.appendChild(statusPill(
            product.status === "published" ? "paid" : "unpaid",
            { paid: "Đang bán", unpaid: "Bản nháp" },
            "Trạng thái"
        ));

        const copy = document.createElement("div");
        copy.className = "admin-product-copy";
        const name = document.createElement("h3");
        name.textContent = product.name || "Sản phẩm";
        const category = document.createElement("p");
        category.className = "admin-product-category";
        category.textContent = product.category || "Chưa phân loại";
        const footer = document.createElement("div");
        footer.className = "admin-product-footer";
        const price = document.createElement("strong");
        price.className = "admin-product-price";
        price.textContent = formatPrice(product.price);
        const actions = document.createElement("div");
        actions.className = "admin-product-actions";
        const edit = document.createElement("button");
        edit.type = "button";
        edit.className = "row-action";
        edit.textContent = "Sửa";
        edit.addEventListener("click", () => openProduct(product));
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "row-action";
        remove.textContent = "Xóa";
        remove.addEventListener("click", () => deleteProduct(product));
        actions.append(edit, remove);
        footer.append(price, actions);
        copy.append(name, category, footer);
        card.append(imageBox, copy);
        adminProducts.appendChild(card);
    });
}

function openOrder(orderId) {
    activeOrder = orders.find(order => order.id === orderId);
    if (!activeOrder) return;

    document.getElementById("orderDialogTitle").textContent =
        `#${activeOrder.id.slice(0, 8).toUpperCase()}`;
    document.getElementById("orderActionMessage").hidden = true;
    document.getElementById("orderActionMessage").textContent = "";
    const content = document.getElementById("orderDetailContent");
    content.replaceChildren();

    const grid = document.createElement("div");
    grid.className = "order-detail-grid";
    [
        ["Khách hàng", activeOrder.customerName],
        ["Điện thoại", activeOrder.phone],
        ["Địa chỉ", activeOrder.address],
        ["Ngày đặt", orderDateTime(activeOrder.createdAt)],
        ["Thanh toán", PAYMENT_LABELS[activeOrder.paymentStatus] || "Không xác định"],
        ["Phương thức", PAYMENT_METHOD_LABELS[activeOrder.paymentMethod] || "Không xác định"],
        ["Giao hàng", DELIVERY_LABELS[activeOrder.status] || "Không xác định"],
        ...(activeOrder.paidAt ? [["Đã đối soát lúc", orderDateTime(activeOrder.paidAt)]] : []),
        ...(activeOrder.refundedAt ? [["Hoàn tiền lúc", orderDateTime(activeOrder.refundedAt)]] : []),
        ...(activeOrder.adminNote ? [["Ghi chú nội bộ", activeOrder.adminNote]] : [])
    ].forEach(([label, value]) => {
        const pair = document.createElement("div");
        pair.className = "detail-pair";
        const key = document.createElement("span");
        key.textContent = label;
        const val = document.createElement("strong");
        val.textContent = value || "—";
        pair.append(key, val);
        grid.appendChild(pair);
    });

    const table = document.createElement("table");
    table.className = "detail-items";
    const head = document.createElement("thead");
    const headerRow = document.createElement("tr");
    ["Mặt hàng", "Đơn giá", "SL", "Thành tiền"].forEach(label => {
        const th = document.createElement("th");
        th.textContent = label;
        headerRow.appendChild(th);
    });
    head.appendChild(headerRow);
    const body = document.createElement("tbody");
    (Array.isArray(activeOrder.items) ? activeOrder.items : []).forEach(item => {
        const row = document.createElement("tr");
        [item.name || "Mặt hàng", formatPrice(item.unitPrice), String(item.quantity), formatPrice(item.unitPrice * item.quantity)]
            .forEach((value, index) => {
                const cell = document.createElement("td");
                cell.textContent = value;
                if (index === 0) cell.style.color = "var(--espresso)";
                row.appendChild(cell);
            });
        body.appendChild(row);
    });
    table.append(head, body);
    const total = document.createElement("div");
    total.className = "detail-total";
    const totalLabel = document.createElement("span");
    totalLabel.textContent = "Tổng đơn";
    const totalAmount = document.createElement("strong");
    totalAmount.textContent = formatPrice(activeOrder.total);
    total.append(totalLabel, totalAmount);
    content.append(grid, table, total);
    renderOrderActions();
    orderDialog.showModal();
}

function addOrderAction(container, label, action, className = "admin-button-quiet") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `admin-button ${className}`;
    button.textContent = label;
    button.addEventListener("click", action);
    container.appendChild(button);
}

function renderOrderActions() {
    const actions = document.getElementById("orderActions");
    actions.replaceChildren();
    const order = activeOrder;
    if (!order) return;

    const nextStatus = DELIVERY_NEXT[order.status];
    if (nextStatus) {
        addOrderAction(
            actions,
            `Chuyển: ${DELIVERY_LABELS[nextStatus]}`,
            () => changeOrder(order, { status: nextStatus }),
            "admin-button-primary"
        );
    }
    if (order.status !== "cancelled" && order.status !== "delivered"
        && (order.paymentStatus === "unpaid" || order.paymentStatus === "refunded")) {
        addOrderAction(actions, "Hủy đơn", () => cancelOrder(order), "admin-button-danger");
    }
    if (order.paymentStatus === "unpaid" && order.status !== "cancelled") {
        const paymentAction = order.paymentMethod === "bank_transfer"
            ? "Xác nhận đã nhận chuyển khoản"
            : "Xác nhận đã thu tiền";
        addOrderAction(actions, paymentAction, () => confirmPayment(order), "admin-button-primary");
    } else if (order.paymentStatus === "paid") {
        addOrderAction(actions, "Ghi nhận hoàn tiền", () => refundPayment(order), "admin-button-danger");
    }

    const note = document.createElement("input");
    note.className = "admin-note-input";
    note.id = "adminOrderNote";
    note.type = "text";
    note.maxLength = 500;
    note.placeholder = "Ghi chú nội bộ (tùy chọn)";
    note.value = order.adminNote || "";
    actions.appendChild(note);
    addOrderAction(actions, "Lưu ghi chú", () => saveOrderNote(order), "admin-button-quiet");
}

async function changeOrder(order, changes) {
    const nextStatus = changes.status;
    if (nextStatus && !window.confirm(`Cập nhật trạng thái giao hàng thành “${DELIVERY_LABELS[nextStatus]}”?`)) return;
    try {
        await updateDoc(doc(db, "orders", order.id), {
            ...changes,
            updatedAt: serverTimestamp()
        });
        toast("Đã cập nhật trạng thái đơn hàng.", "success");
    } catch (error) {
        showOrderActionError(escapeError(error));
    }
}

function showOrderActionError(message) {
    const element = document.getElementById("orderActionMessage");
    element.textContent = message;
    element.hidden = false;
}

async function confirmPayment(order) {
    const payment = PAYMENT_METHOD_LABELS[order.paymentMethod] || "thanh toán";
    if (!window.confirm(
        `Chỉ tiếp tục nếu bạn đã xác minh thực tế ${payment.toLocaleLowerCase("vi-VN")} bên ngoài website.\n\nĐánh dấu đơn #${order.id.slice(0, 8)} đã nhận ${formatPrice(order.total)}?`
    )) return;
    await changeOrder(order, {
        paymentStatus: "paid",
        paidAt: serverTimestamp()
    });
}

async function refundPayment(order) {
    if (!window.confirm(
        `Chỉ tiếp tục nếu khoản hoàn tiền ${formatPrice(order.total)} đã được thực hiện bên ngoài website.\n\nGhi nhận hoàn tiền cho đơn #${order.id.slice(0, 8)}?`
    )) return;
    await changeOrder(order, {
        paymentStatus: "refunded",
        refundedAt: serverTimestamp()
    });
}

async function cancelOrder(order) {
    if (!window.confirm(`Bạn có chắc muốn hủy đơn #${order.id.slice(0, 8)}?`)) return;
    await changeOrder(order, { status: "cancelled" });
}

async function saveOrderNote(order) {
    const note = document.getElementById("adminOrderNote").value.trim();
    try {
        await updateDoc(doc(db, "orders", order.id), {
            adminNote: note,
            updatedAt: serverTimestamp()
        });
        toast("Đã lưu ghi chú nội bộ.", "success");
    } catch (error) {
        showOrderActionError(escapeError(error));
    }
}

function openProduct(product = null) {
    document.getElementById("productForm").reset();
    document.getElementById("productFormMessage").hidden = true;
    document.getElementById("productFormMessage").textContent = "";
    document.getElementById("productId").value = product?.id || "";
    document.getElementById("productDialogTitle").textContent = product ? "Chỉnh sửa sản phẩm" : "Thêm sản phẩm";
    document.getElementById("productName").value = product?.name || "";
    document.getElementById("productCategory").value = product?.category || "";
    document.getElementById("productPrice").value = Number.isSafeInteger(product?.price) ? product.price : "";
    document.getElementById("productDescription").value = product?.description || "";
    document.getElementById("productStatus").value = product?.status === "draft" ? "draft" : "published";
    document.getElementById("productImage").value = "";
    setImagePreview(product?.imageUrl || "", product?.imageUrl ? "Ảnh hiện tại" : "");
    productDialog.showModal();
    document.getElementById("productName").focus();
}

function setImagePreview(url, label) {
    const preview = document.getElementById("productImagePreview");
    const image = document.getElementById("productPreviewImage");
    const nextObjectUrl = url.startsWith("blob:") ? url : null;
    if (previewObjectUrl && previewObjectUrl !== nextObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
    }
    previewObjectUrl = nextObjectUrl;
    if (!url) {
        preview.hidden = true;
        image.removeAttribute("src");
        return;
    }
    image.src = url;
    document.getElementById("productPreviewLabel").textContent = label;
    preview.hidden = false;
}

document.getElementById("productImage").addEventListener("change", event => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
        event.target.value = "";
        showProductError("Ảnh phải là JPG, PNG hoặc WebP và không vượt quá 5 MB.");
        return;
    }
    setImagePreview(URL.createObjectURL(file), file.name);
});

function showProductError(message) {
    const element = document.getElementById("productFormMessage");
    element.textContent = message;
    element.hidden = false;
}

function firebaseProductError(error) {
    if (error.code === "permission-denied") {
        return "Firestore từ chối lưu. Xác nhận bạn đang dùng tài khoản chủ cửa hàng và đã triển khai Firestore Rules mới.";
    }
    return escapeError(error);
}

const MAX_INLINE_IMAGE_LENGTH = 500000;

function readBlobAsDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.addEventListener("load", () => {
            if (typeof reader.result !== "string") {
                reject(new Error("Không thể đọc ảnh đã nén."));
                return;
            }
            resolve(reader.result);
        }, { once: true });
        reader.addEventListener("error", () => reject(new Error("Không thể đọc ảnh đã nén.")), { once: true });
        reader.readAsDataURL(blob);
    });
}

async function compressProductImage(file) {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    try {
        image.src = objectUrl;
        await image.decode();
    } catch {
        throw new Error("Không thể mở ảnh này. Hãy chọn một ảnh JPG, PNG hoặc WebP khác.");
    } finally {
        URL.revokeObjectURL(objectUrl);
    }

    let scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Trình duyệt không hỗ trợ xử lý ảnh.");

    for (let attempt = 0; attempt < 7; attempt += 1) {
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        context.fillStyle = "#fff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);

        for (const quality of [0.82, 0.72, 0.62, 0.52]) {
            const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
            if (!blob) throw new Error("Không thể nén ảnh. Hãy thử chọn ảnh khác.");
            const dataUrl = await readBlobAsDataUrl(blob);
            if (dataUrl.length <= MAX_INLINE_IMAGE_LENGTH) return dataUrl;
        }

        scale *= 0.8;
    }

    throw new Error("Ảnh vẫn quá lớn sau khi nén. Hãy chọn ảnh nhỏ hơn.");
}

function validateProductForm() {
    const name = document.getElementById("productName").value.trim();
    const category = document.getElementById("productCategory").value.trim();
    const price = Number(document.getElementById("productPrice").value);
    const description = document.getElementById("productDescription").value.trim();
    const file = document.getElementById("productImage").files?.[0] || null;

    if (!name || name.length > 120 || !category || category.length > 60) {
        throw new Error("Tên sản phẩm và danh mục là bắt buộc.");
    }
    if (!Number.isSafeInteger(price) || price < 0 || price > 1000000000) {
        throw new Error("Giá phải là số nguyên từ 0 đến 1.000.000.000 đồng.");
    }
    if (description.length > 1000) throw new Error("Mô tả không được dài quá 1.000 ký tự.");
    if (file && (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024)) {
        throw new Error("Ảnh phải là JPG, PNG hoặc WebP và không vượt quá 5 MB.");
    }
    return { name, category, price, description, file };
}

document.getElementById("productForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;

    const saveButton = document.getElementById("saveProductButton");
    const editingId = document.getElementById("productId").value;
    const existing = editingId ? products.find(item => item.id === editingId) : null;

    saveButton.disabled = true;
    try {
        const values = validateProductForm();
        let imageUrl = existing?.imageUrl || "";

        if (values.file) {
            saveButton.textContent = "Đang tối ưu ảnh…";
            imageUrl = await compressProductImage(values.file);
        }

        saveButton.textContent = "Đang lưu…";
        const fields = {
            name: values.name,
            category: values.category,
            description: values.description,
            price: values.price,
            imageUrl,
            imagePath: imageUrl.startsWith("data:image/") ? "" : existing?.imagePath || "",
            status: document.getElementById("productStatus").value,
            updatedAt: serverTimestamp()
        };

        if (existing) {
            await updateDoc(doc(db, "products", existing.id), fields);
        } else {
            await addDoc(collection(db, "products"), {
                ...fields,
                createdAt: serverTimestamp()
            });
        }

        productDialog.close();
        toast(existing ? "Đã cập nhật sản phẩm." : "Đã thêm sản phẩm vào thực đơn.", "success");
    } catch (error) {
        console.error("Product save failed:", error);
        showProductError(firebaseProductError(error));
    } finally {
        saveButton.disabled = false;
        saveButton.textContent = "Lưu sản phẩm";
    }
});

async function deleteProduct(product) {
    if (!window.confirm(
        `Xóa sản phẩm “${product.name}” khỏi thực đơn?\n\nCác đơn hàng cũ vẫn giữ thông tin sản phẩm đã đặt.`
    )) return;

    try {
        await deleteDoc(doc(db, "products", product.id));
    } catch (error) {
        toast(firebaseProductError(error), "error");
        return;
    }

    toast("Đã xóa sản phẩm.", "success");
}

function setupNavigation() {
    const sidebar = document.getElementById("adminSidebar");
    const toggle = document.getElementById("sidebarToggle");
    const scrim = document.getElementById("sidebarScrim");
    const closeSidebar = () => {
        sidebar.classList.remove("is-open");
        scrim.classList.remove("is-open");
        toggle.setAttribute("aria-expanded", "false");
    };

    toggle.addEventListener("click", () => {
        const open = !sidebar.classList.contains("is-open");
        sidebar.classList.toggle("is-open", open);
        scrim.classList.toggle("is-open", open);
        toggle.setAttribute("aria-expanded", String(open));
    });
    scrim.addEventListener("click", closeSidebar);
    document.querySelectorAll(".sidebar-link[data-section]").forEach(link => {
        link.addEventListener("click", () => {
            document.querySelectorAll(".sidebar-link[data-section]").forEach(item =>
                item.classList.toggle("active", item === link)
            );
            closeSidebar();
        });
    });
    document.querySelectorAll("[data-navigate]").forEach(link => {
        link.addEventListener("click", () => {
            document.querySelector(`[data-section="${link.dataset.navigate}"]`)?.click();
        });
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape") closeSidebar();
    });
}

document.querySelectorAll("[data-open-product]").forEach(button => {
    button.addEventListener("click", () => openProduct());
});
document.querySelectorAll("[data-close-dialog]").forEach(button => {
    button.addEventListener("click", () => document.getElementById(button.dataset.closeDialog).close());
});
productDialog.addEventListener("click", event => {
    if (event.target === productDialog) productDialog.close();
});
orderDialog.addEventListener("click", event => {
    if (event.target === orderDialog) orderDialog.close();
});
document.getElementById("orderSearch").addEventListener("input", renderOrders);
document.getElementById("deliveryFilter").addEventListener("change", renderOrders);
document.getElementById("paymentFilter").addEventListener("change", renderOrders);
document.getElementById("revenueRange").addEventListener("change", renderChart);
document.getElementById("productSearch").addEventListener("input", renderProducts);
document.getElementById("productStatusFilter").addEventListener("change", renderProducts);
document.getElementById("adminLogout").addEventListener("click", async () => {
    try {
        await signOutEverywhere(auth);
        showGate("Đã đăng xuất", "Phiên quản trị đã kết thúc.", true);
    } catch (error) {
        toast(escapeError(error), "error");
    }
});
gateLogout.addEventListener("click", async () => {
    gateLogout.disabled = true;
    try {
        await signOutEverywhere(auth);
        showGate("Đã đăng xuất", "Phiên tài khoản này đã kết thúc.", true);
    } catch (error) {
        document.getElementById("gateMessage").textContent = escapeError(error);
    } finally {
        gateLogout.disabled = false;
    }
});
setupNavigation();

onIdTokenChanged(auth, user => {
    if (!user) {
        adminUser = null;
        showGate("Đăng nhập để tiếp tục.", "Chỉ tài khoản chủ cửa hàng mới được truy cập khu vực quản trị.", true);
        return;
    }

    if (user.uid !== OWNER_UID) {
        adminUser = null;
        showGate(
            "Tài khoản không có quyền quản trị.",
            "Chỉ tài khoản chủ cửa hàng đã cấu hình mới được truy cập.",
            false,
            true
        );
        return;
    }

    showApp(user);
});
