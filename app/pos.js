// Tambayan Cafe - Offline-First Tablet POS Logic
// Compatible with iPadOS 16.7 Safari & Samsung/Android Chrome

(function () {
  const STORAGE_KEYS = {
    MENU: "tambayan_menu_v1",
    ORDERS: "tambayan_orders_v1",
    COUNTER: "tambayan_order_seq_v1",
    QR_URL: "tambayan_qr_url_v1"
  };

  // Register Service Worker when served over HTTP/HTTPS
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }

  // State
  let menuItems = loadMenu();
  let orders = loadOrders();
  let selectedCategory = "all";
  let searchQuery = "";
  let orderType = "Dine-In";
  let cart = [];
  let showCompletedOrders = false;

  // Active modifier modal state
  let pendingItem = null;
  let pendingSelections = {};
  let pendingNote = "";
  let pendingQty = 1;

  // Checkout state
  let selectedPayMethod = "Cash";

  function loadMenu() {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.MENU);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return JSON.parse(JSON.stringify(window.TAMBAYAN_DEFAULT_MENU));
  }

  function saveMenu() {
    localStorage.setItem(STORAGE_KEYS.MENU, JSON.stringify(menuItems));
  }

  function loadOrders() {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.ORDERS);
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return [];
  }

  function saveOrders() {
    localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(orders));
    updateActiveBadge();
  }

  function nextOrderNumber() {
    const today = localDateStr(new Date());
    let seq = { date: today, num: 0 };
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.COUNTER);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.date === today) seq = parsed;
      }
    } catch (e) {}
    seq.num += 1;
    localStorage.setItem(STORAGE_KEYS.COUNTER, JSON.stringify(seq));
    return seq.num;
  }

  function localDateStr(d) {
    const yr = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, "0");
    const da = String(d.getDate()).padStart(2, "0");
    return `${yr}-${mo}-${da}`;
  }

  function formatPHP(n) {
    const num = Number(n) || 0;
    return "₱" + (num % 1 === 0 ? num.toLocaleString("en-PH") : num.toFixed(2));
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // Clock & Network status
  function updateClockAndNet() {
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const dateStr = now.toLocaleDateString([], { month: "short", day: "numeric" });
    document.getElementById("clockDisplay").textContent = `${dateStr} • ${timeStr}`;

    const online = navigator.onLine;
    const dot = document.getElementById("netDot");
    const txt = document.getElementById("netText");
    if (online) {
      dot.classList.remove("offline");
      txt.textContent = "Online • Saved Locally";
    } else {
      dot.classList.add("offline");
      txt.textContent = "Offline Mode • Saving Locally";
    }
  }
  window.addEventListener("online", updateClockAndNet);
  window.addEventListener("offline", updateClockAndNet);
  setInterval(updateClockAndNet, 15000);
  updateClockAndNet();

  // Navigation Tabs
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".nav-tab").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".view-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      const tab = btn.dataset.tab;
      document.getElementById("tab-" + tab).classList.add("active");
      if (tab === "orders") renderOrders();
      if (tab === "sales") renderSales();
      if (tab === "menu-qr") {
        renderMenuManager();
        renderQrPreview();
      }
    });
  });

  // Categories & Register Grid
  function renderCategories() {
    const strip = document.getElementById("categoryStrip");
    strip.innerHTML = window.TAMBAYAN_CATEGORIES.map((cat) => {
      const cls = cat.id === selectedCategory ? "cat-pill active" : "cat-pill";
      return `<button class="${cls}" data-cat="${cat.id}">${cat.icon} ${escapeHtml(cat.name)}</button>`;
    }).join("");

    strip.querySelectorAll(".cat-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedCategory = btn.dataset.cat;
        renderCategories();
        renderMenuGrid();
      });
    });
  }

  function renderMenuGrid() {
    const grid = document.getElementById("itemsGrid");
    const q = searchQuery.trim().toLowerCase();
    const filtered = menuItems.filter((item) => {
      if (selectedCategory !== "all" && item.category !== selectedCategory) return false;
      if (q && !item.name.toLowerCase().includes(q) && !(item.desc || "").toLowerCase().includes(q)) return false;
      return true;
    });

    if (filtered.length === 0) {
      grid.innerHTML = `<div style="grid-column:1/-1;padding:32px;text-align:center;color:var(--text-muted);">No matching items found.</div>`;
      return;
    }

    grid.innerHTML = filtered.map((item) => {
      const hasMods = item.modifiers && item.modifiers.length > 0;
      let tagHtml = "";
      if (!item.available) {
        tagHtml = `<span class="item-tag soldout-tag">Sold Out</span>`;
      } else if (item.modifiers && item.modifiers.includes("temp")) {
        tagHtml = `<span class="item-tag">Hot / Iced</span>`;
      } else if (hasMods) {
        tagHtml = `<span class="item-tag">Options</span>`;
      } else if (item.badge) {
        tagHtml = `<span class="item-tag">${escapeHtml(item.badge)}</span>`;
      }

      return `
        <button class="item-card ${item.available ? "" : "sold-out"}" data-id="${escapeHtml(item.id)}">
          <div class="item-name">${escapeHtml(item.name)}</div>
          <div class="item-meta">
            <span class="item-price">${formatPHP(item.price)}</span>
            ${tagHtml}
          </div>
        </button>
      `;
    }).join("");

    grid.querySelectorAll(".item-card").forEach((card) => {
      card.addEventListener("click", () => {
        const item = menuItems.find((m) => m.id === card.dataset.id);
        if (!item) return;
        if (!item.available) {
          alert(`"${item.name}" is currently marked Sold Out. You can re-enable it in Menu & QR.`);
          return;
        }
        if (item.modifiers && item.modifiers.length > 0) {
          openModifierModal(item);
        } else {
          addToCart(item, [], 0, "", 1);
        }
      });
    });
  }

  // Search
  const searchInput = document.getElementById("searchInput");
  const clearSearchBtn = document.getElementById("clearSearchBtn");
  searchInput.addEventListener("input", () => {
    searchQuery = searchInput.value;
    clearSearchBtn.style.display = searchQuery ? "block" : "none";
    renderMenuGrid();
  });
  clearSearchBtn.addEventListener("click", () => {
    searchInput.value = "";
    searchQuery = "";
    clearSearchBtn.style.display = "none";
    renderMenuGrid();
  });

  // Order Type Toggle
  document.querySelectorAll(".type-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".type-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      orderType = btn.dataset.ordertype;
    });
  });

  // Modifier Modal
  function openModifierModal(item) {
    pendingItem = item;
    pendingSelections = {};
    pendingNote = "";
    pendingQty = 1;

    item.modifiers.forEach((groupId) => {
      const grp = window.TAMBAYAN_MODIFIER_GROUPS[groupId];
      if (!grp) return;
      if (grp.type === "single") {
        pendingSelections[groupId] = grp.defaultOption ? [grp.defaultOption] : [grp.options[0].name];
      } else {
        pendingSelections[groupId] = grp.min > 0 ? [grp.options[0].name] : [];
      }
    });

    document.getElementById("modModalTitle").textContent = `${item.name} (${formatPHP(item.price)})`;
    renderModifierBody();
    document.getElementById("modifierModal").classList.add("open");
  }

  function renderModifierBody() {
    const body = document.getElementById("modModalBody");
    let html = "";

    pendingItem.modifiers.forEach((groupId) => {
      const grp = window.TAMBAYAN_MODIFIER_GROUPS[groupId];
      if (!grp) return;
      const selected = pendingSelections[groupId] || [];
      html += `<div>
        <div class="mod-group-title">${escapeHtml(grp.label)}</div>
        <div class="mod-options">
          ${grp.options.map((opt) => {
            const isSel = selected.includes(opt.name);
            const extra = opt.price > 0 ? ` (+₱${opt.price})` : "";
            return `<button type="button" class="mod-opt-btn ${isSel ? "selected" : ""}" data-group="${groupId}" data-opt="${escapeHtml(opt.name)}">
              <span>${escapeHtml(opt.name)}${extra}</span>
            </button>`;
          }).join("")}
        </div>
      </div>`;
    });

    html += `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
        <span class="mod-group-title" style="margin:0;">Quantity</span>
        <div class="qty-group">
          <button type="button" class="qty-btn" id="modQtyMinus">-</button>
          <span class="qty-val" id="modQtyVal">${pendingQty}</span>
          <button type="button" class="qty-btn" id="modQtyPlus">+</button>
        </div>
      </div>
      <div>
        <div class="mod-group-title">Special Note (Optional)</div>
        <input type="text" id="modNoteInput" class="customer-input" style="width:100%;" placeholder="e.g. Less sweet, extra crispy..." value="${escapeHtml(pendingNote)}" />
      </div>
    `;
    body.innerHTML = html;

    body.querySelectorAll(".mod-opt-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const gId = btn.dataset.group;
        const optName = btn.dataset.opt;
        const grp = window.TAMBAYAN_MODIFIER_GROUPS[gId];
        pendingNote = document.getElementById("modNoteInput").value;

        if (grp.type === "single") {
          pendingSelections[gId] = [optName];
        } else {
          let arr = pendingSelections[gId] || [];
          if (arr.includes(optName)) {
            if (arr.length > (grp.min || 0)) {
              arr = arr.filter((x) => x !== optName);
            }
          } else {
            if (!grp.max || arr.length < grp.max) {
              arr = [...arr, optName];
            } else if (grp.max === 1) {
              arr = [optName];
            }
          }
          pendingSelections[gId] = arr;
        }
        renderModifierBody();
      });
    });

    document.getElementById("modQtyMinus").addEventListener("click", () => {
      if (pendingQty > 1) {
        pendingNote = document.getElementById("modNoteInput").value;
        pendingQty--;
        renderModifierBody();
      }
    });
    document.getElementById("modQtyPlus").addEventListener("click", () => {
      pendingNote = document.getElementById("modNoteInput").value;
      pendingQty++;
      renderModifierBody();
    });
  }

  function closeModModal() {
    document.getElementById("modifierModal").classList.remove("open");
    pendingItem = null;
  }

  document.getElementById("closeModModal").addEventListener("click", closeModModal);
  document.getElementById("cancelModBtn").addEventListener("click", closeModModal);
  document.getElementById("confirmModBtn").addEventListener("click", () => {
    if (!pendingItem) return;
    const note = document.getElementById("modNoteInput").value.trim();
    const modLabels = [];
    let extraPrice = 0;

    pendingItem.modifiers.forEach((gId) => {
      const grp = window.TAMBAYAN_MODIFIER_GROUPS[gId];
      if (!grp) return;
      const chosen = pendingSelections[gId] || [];
      chosen.forEach((cName) => {
        const optObj = grp.options.find((o) => o.name === cName);
        if (optObj) {
          modLabels.push(optObj.price > 0 ? `${cName} (+₱${optObj.price})` : cName);
          extraPrice += optObj.price;
        }
      });
    });

    addToCart(pendingItem, modLabels, extraPrice, note, pendingQty);
    closeModModal();
  });

  // Cart Operations
  function addToCart(item, modLabels, extraPrice, note, qty) {
    const unitPrice = Number(item.price) + Number(extraPrice || 0);
    const sig = `${item.id}::${modLabels.join("|")}::${note}`;
    const existing = cart.find((c) => c.sig === sig);
    if (existing) {
      existing.qty += qty;
    } else {
      cart.push({
        sig,
        itemId: item.id,
        name: item.name,
        unitPrice,
        mods: modLabels,
        note: note || "",
        qty
      });
    }
    renderCart();
  }

  function calculateTotals() {
    const subtotal = cart.reduce((sum, c) => sum + c.unitPrice * c.qty, 0);
    const count = cart.reduce((sum, c) => sum + c.qty, 0);
    const discType = document.getElementById("discountSelect").value;
    let discount = 0;
    if (discType === "sc_pwd") discount = subtotal * 0.2;
    else if (discType === "promo10") discount = subtotal * 0.1;
    else if (discType === "custom") {
      discount = Math.min(subtotal, Math.max(0, Number(document.getElementById("customDiscountInput").value) || 0));
    }
    const grandTotal = Math.max(0, subtotal - discount);
    return { subtotal, count, discount, discType, grandTotal };
  }

  function renderCart() {
    const list = document.getElementById("cartList");
    if (cart.length === 0) {
      list.innerHTML = `<div class="cart-empty">Tap any item on the left to build an order.</div>`;
    } else {
      list.innerHTML = cart.map((c, idx) => {
        const isPika = c.unitPrice <= 20;
        const details = [...c.mods, c.note ? `Note: ${c.note}` : ""].filter(Boolean).join(" • ");
        return `
          <div class="cart-item">
            <div class="cart-item-top">
              <span>${escapeHtml(c.name)}</span>
              <span>${formatPHP(c.unitPrice * c.qty)}</span>
            </div>
            ${details ? `<div class="cart-item-mods">${escapeHtml(details)}</div>` : ""}
            <div class="cart-item-controls">
              <div class="qty-group">
                <button class="qty-btn" data-act="dec" data-idx="${idx}">-</button>
                <span class="qty-val">${c.qty}</span>
                <button class="qty-btn" data-act="inc" data-idx="${idx}">+</button>
                ${isPika ? `<button class="qty-plus5" data-act="inc5" data-idx="${idx}">+5</button>` : ""}
              </div>
              <button class="note-link" data-act="note" data-idx="${idx}">${c.note ? "Edit Note" : "+ Note"}</button>
            </div>
          </div>
        `;
      }).join("");

      list.querySelectorAll("button[data-act]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.dataset.idx);
          const act = btn.dataset.act;
          if (!cart[idx]) return;
          if (act === "inc") cart[idx].qty += 1;
          else if (act === "inc5") cart[idx].qty += 5;
          else if (act === "dec") {
            cart[idx].qty -= 1;
            if (cart[idx].qty <= 0) cart.splice(idx, 1);
          } else if (act === "note") {
            const updated = prompt(`Special note for ${cart[idx].name}:`, cart[idx].note || "");
            if (updated !== null) cart[idx].note = updated.trim();
          }
          renderCart();
        });
      });
    }

    const { subtotal, count, discount, grandTotal } = calculateTotals();
    document.getElementById("cartCountLabel").textContent = count;
    document.getElementById("subtotalLabel").textContent = formatPHP(subtotal);
    const discLine = document.getElementById("discountLine");
    if (discount > 0) {
      discLine.style.display = "flex";
      document.getElementById("discountAmountLabel").textContent = "-" + formatPHP(discount);
    } else {
      discLine.style.display = "none";
    }
    document.getElementById("grandTotalLabel").textContent = formatPHP(grandTotal);

    const chargeBtn = document.getElementById("chargeBtn");
    chargeBtn.disabled = cart.length === 0;
    chargeBtn.textContent = cart.length === 0 ? "Charge ₱0" : `Charge ${formatPHP(grandTotal)}`;
  }

  document.getElementById("discountSelect").addEventListener("change", (e) => {
    document.getElementById("customDiscountRow").style.display = e.target.value === "custom" ? "block" : "none";
    renderCart();
  });
  document.getElementById("customDiscountInput").addEventListener("input", renderCart);

  document.getElementById("clearCartBtn").addEventListener("click", () => {
    if (cart.length === 0) return;
    cart = [];
    document.getElementById("customerNameInput").value = "";
    document.getElementById("discountSelect").value = "none";
    document.getElementById("customDiscountRow").style.display = "none";
    renderCart();
  });

  // Checkout Modal
  document.getElementById("chargeBtn").addEventListener("click", () => {
    if (cart.length === 0) return;
    const { grandTotal } = calculateTotals();
    document.getElementById("checkoutCustomerInput").value = document.getElementById("customerNameInput").value.trim();
    document.getElementById("checkoutTotalDue").textContent = formatPHP(grandTotal);
    document.getElementById("payRefInput").value = "";

    selectPayMethod("Cash");
    buildQuickCashButtons(grandTotal);
    document.getElementById("cashTenderedInput").value = Math.ceil(grandTotal);
    updateChangeBanner();
    document.getElementById("checkoutModal").classList.add("open");
    setTimeout(() => {
      const custField = document.getElementById("checkoutCustomerInput");
      if (!custField.value) custField.focus();
    }, 80);
  });

  function selectPayMethod(method) {
    selectedPayMethod = method;
    document.querySelectorAll(".pay-btn").forEach((b) => {
      b.classList.toggle("selected", b.dataset.pay === method);
    });
    document.getElementById("cashSection").style.display = method === "Cash" ? "block" : "none";
    document.getElementById("refSection").style.display = method === "Cash" ? "none" : "block";
    updateChangeBanner();
  }

  document.querySelectorAll(".pay-btn").forEach((btn) => {
    btn.addEventListener("click", () => selectPayMethod(btn.dataset.pay));
  });

  function buildQuickCashButtons(total) {
    const roundedExact = Math.ceil(total);
    const bills = [roundedExact, 50, 100, 200, 500, 1000].filter((v, i, arr) => v >= roundedExact && arr.indexOf(v) === i);
    const grid = document.getElementById("quickCashGrid");
    grid.innerHTML = bills.map((amt, idx) => {
      const label = idx === 0 && amt === roundedExact ? `Exact (₱${amt})` : `₱${amt}`;
      return `<button type="button" class="quick-cash-btn" data-amt="${amt}">${label}</button>`;
    }).join("");
    grid.querySelectorAll(".quick-cash-btn").forEach((b) => {
      b.addEventListener("click", () => {
        document.getElementById("cashTenderedInput").value = b.dataset.amt;
        updateChangeBanner();
      });
    });
  }

  function updateChangeBanner() {
    const { grandTotal } = calculateTotals();
    const completeBtn = document.getElementById("completeSaleBtn");
    if (selectedPayMethod !== "Cash") {
      completeBtn.disabled = false;
      return;
    }
    const tendered = Number(document.getElementById("cashTenderedInput").value) || 0;
    const diff = tendered - grandTotal;
    const banner = document.getElementById("changeBanner");
    const val = document.getElementById("changeDueValue");
    if (diff >= -0.005) {
      banner.classList.remove("insufficient");
      banner.firstElementChild.textContent = "Change Due";
      val.textContent = formatPHP(Math.max(0, diff));
      completeBtn.disabled = false;
    } else {
      banner.classList.add("insufficient");
      banner.firstElementChild.textContent = "Short By";
      val.textContent = formatPHP(Math.abs(diff));
      completeBtn.disabled = true;
    }
  }

  document.getElementById("cashTenderedInput").addEventListener("input", updateChangeBanner);
  document.getElementById("closeCheckoutModal").addEventListener("click", () => document.getElementById("checkoutModal").classList.remove("open"));
  document.getElementById("cancelCheckoutBtn").addEventListener("click", () => document.getElementById("checkoutModal").classList.remove("open"));

  document.getElementById("completeSaleBtn").addEventListener("click", () => {
    if (cart.length === 0) return;
    const seqNum = nextOrderNumber();
    const rawName = document.getElementById("checkoutCustomerInput").value.trim();
    const customerName = rawName || `Walk-in #${seqNum}`;
    const { subtotal, discount, discType, grandTotal } = calculateTotals();
    const tendered = selectedPayMethod === "Cash" ? Number(document.getElementById("cashTenderedInput").value) || grandTotal : grandTotal;
    const change = selectedPayMethod === "Cash" ? Math.max(0, tendered - grandTotal) : 0;

    const newOrder = {
      id: "ord_" + Date.now(),
      orderNumber: seqNum,
      customerName,
      orderType,
      items: JSON.parse(JSON.stringify(cart)),
      subtotal,
      discount,
      discountType: discType,
      total: grandTotal,
      paymentMethod: selectedPayMethod,
      paymentRef: document.getElementById("payRefInput").value.trim(),
      cashTendered: tendered,
      changeDue: change,
      status: "preparing", // preparing | ready | completed | voided
      createdAt: new Date().toISOString(),
      dateStr: localDateStr(new Date())
    };

    orders.unshift(newOrder);
    saveOrders();

    // Reset register
    cart = [];
    document.getElementById("customerNameInput").value = "";
    document.getElementById("discountSelect").value = "none";
    document.getElementById("customDiscountRow").style.display = "none";
    document.getElementById("checkoutModal").classList.remove("open");
    renderCart();
  });

  // Active Orders View
  function updateActiveBadge() {
    const activeCount = orders.filter((o) => o.status === "preparing" || o.status === "ready").length;
    document.getElementById("activeOrderBadge").textContent = activeCount;
  }

  document.getElementById("toggleCompletedOrdersBtn").addEventListener("click", (e) => {
    showCompletedOrders = !showCompletedOrders;
    e.target.textContent = showCompletedOrders ? "Hide Completed" : "Show Completed Today";
    renderOrders();
  });

  function renderOrders() {
    const grid = document.getElementById("ordersGrid");
    const today = localDateStr(new Date());
    const visible = orders.filter((o) => {
      if (o.status === "preparing" || o.status === "ready") return true;
      if (showCompletedOrders && o.status === "completed" && o.dateStr === today) return true;
      return false;
    });

    if (visible.length === 0) {
      grid.innerHTML = `<div style="grid-column:1/-1;padding:40px;text-align:center;color:var(--text-muted);background:#fff;border-radius:14px;border:1.5px solid var(--border);">
        No active orders waiting right now. New orders punched at the Register appear here by Customer Name.
      </div>`;
      return;
    }

    grid.innerHTML = visible.map((o) => {
      const time = new Date(o.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const minsAgo = Math.max(0, Math.floor((Date.now() - new Date(o.createdAt).getTime()) / 60000));
      const itemsHtml = o.items.map((it) => {
        const mods = [...(it.mods || []), it.note ? `Note: ${it.note}` : ""].filter(Boolean).join(", ");
        return `<div><strong>${it.qty}x ${escapeHtml(it.name)}</strong>${mods ? `<div style="font-size:12px;color:var(--text-muted);">${escapeHtml(mods)}</div>` : ""}</div>`;
      }).join("");

      let actionButtons = "";
      if (o.status === "preparing") {
        actionButtons = `<button class="btn-status btn-ready" data-oid="${o.id}" data-next="ready">🔔 Mark Ready</button>
                         <button class="btn-status btn-complete" data-oid="${o.id}" data-next="completed">✓ Served</button>`;
      } else if (o.status === "ready") {
        actionButtons = `<button class="btn-status btn-complete" data-oid="${o.id}" data-next="completed">✅ Complete / Picked Up</button>`;
      } else {
        actionButtons = `<button class="btn-secondary" style="width:100%;min-height:38px;padding:6px;" data-oid="${o.id}" data-next="preparing">↩ Reopen Order</button>`;
      }

      return `
        <div class="order-card ${o.status}">
          <div class="order-head">
            <div>
              <div class="order-customer">${escapeHtml(o.customerName)}</div>
              <div class="order-sub">#${o.orderNumber} • ${escapeHtml(o.orderType)} • ${time} (${minsAgo}m ago)</div>
            </div>
            <span class="pill ${o.status}">${o.status.toUpperCase()}</span>
          </div>
          <div class="order-items-list">${itemsHtml}</div>
          <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;">
            <span>${escapeHtml(o.paymentMethod)}</span>
            <span>${formatPHP(o.total)}</span>
          </div>
          <div class="order-actions">${actionButtons}</div>
        </div>
      `;
    }).join("");

    grid.querySelectorAll("button[data-oid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ord = orders.find((x) => x.id === btn.dataset.oid);
        if (!ord) return;
        ord.status = btn.dataset.next;
        saveOrders();
        renderOrders();
      });
    });
  }

  // Sales & Reports View
  const salesDateInput = document.getElementById("salesDateFilter");
  salesDateInput.value = localDateStr(new Date());
  salesDateInput.addEventListener("change", renderSales);

  function renderSales() {
    const targetDate = salesDateInput.value || localDateStr(new Date());
    const dayOrders = orders.filter((o) => o.dateStr === targetDate && o.status !== "voided");

    const gross = dayOrders.reduce((s, o) => s + o.total, 0);
    const byPay = { Cash: 0, GCash: 0, Maya: 0, "Bank / Card": 0 };
    const itemTally = {};

    dayOrders.forEach((o) => {
      byPay[o.paymentMethod] = (byPay[o.paymentMethod] || 0) + o.total;
      o.items.forEach((it) => {
        if (!itemTally[it.name]) itemTally[it.name] = { qty: 0, rev: 0 };
        itemTally[it.name].qty += it.qty;
        itemTally[it.name].rev += it.qty * it.unitPrice;
      });
    });

    document.getElementById("salesStatsGrid").innerHTML = `
      <div class="stat-card"><div class="stat-label">Total Sales (${escapeHtml(targetDate)})</div><div class="stat-value">${formatPHP(gross)}</div></div>
      <div class="stat-card"><div class="stat-label">Orders Count</div><div class="stat-value">${dayOrders.length}</div></div>
      <div class="stat-card"><div class="stat-label">Cash</div><div class="stat-value">${formatPHP(byPay["Cash"] || 0)}</div></div>
      <div class="stat-card"><div class="stat-label">GCash</div><div class="stat-value">${formatPHP(byPay["GCash"] || 0)}</div></div>
      <div class="stat-card"><div class="stat-label">Maya / Bank</div><div class="stat-value">${formatPHP((byPay["Maya"] || 0) + (byPay["Bank / Card"] || 0))}</div></div>
    `;

    const topItems = Object.entries(itemTally)
      .sort((a, b) => b[1].qty - a[1].qty)
      .slice(0, 8);
    document.getElementById("topItemsBody").innerHTML = topItems.length
      ? topItems.map(([name, st]) => `<tr><td><strong>${escapeHtml(name)}</strong></td><td>${st.qty}</td><td>${formatPHP(st.rev)}</td></tr>`).join("")
      : `<tr><td colspan="3" style="text-align:center;color:var(--text-muted);">No sales recorded for this date yet.</td></tr>`;

    const allForDate = orders.filter((o) => o.dateStr === targetDate);
    document.getElementById("transactionsBody").innerHTML = allForDate.length
      ? allForDate.map((o) => {
          const t = new Date(o.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          const summary = o.items.map((i) => `${i.qty}x ${i.name}`).join(", ");
          const voided = o.status === "voided";
          return `<tr style="${voided ? "opacity:0.45;text-decoration:line-through;" : ""}">
            <td>#${o.orderNumber} • ${t}</td>
            <td><strong>${escapeHtml(o.customerName)}</strong><div style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(o.orderType)}</div></td>
            <td>${escapeHtml(summary)}</td>
            <td>${escapeHtml(o.paymentMethod)}${o.paymentRef ? ` (${escapeHtml(o.paymentRef)})` : ""}</td>
            <td><strong>${formatPHP(o.total)}</strong></td>
            <td>
              ${voided ? "Voided" : `<button class="btn-secondary" style="min-height:32px;padding:4px 10px;font-size:12px;color:var(--red);" data-void="${o.id}">Void</button>`}
            </td>
          </tr>`;
        }).join("")
      : `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);">No transactions for this date.</td></tr>`;

    document.querySelectorAll("button[data-void]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ord = orders.find((x) => x.id === btn.dataset.void);
        if (!ord) return;
        if (confirm(`Void order #${ord.orderNumber} for ${ord.customerName} (${formatPHP(ord.total)})?`)) {
          ord.status = "voided";
          saveOrders();
          renderSales();
        }
      });
    });
  }

  document.getElementById("exportCsvBtn").addEventListener("click", () => {
    if (orders.length === 0) {
      alert("No sales transactions to export yet.");
      return;
    }
    const rows = [
      ["Date", "Time", "Order #", "Customer Name", "Type", "Status", "Payment Method", "Ref", "Subtotal", "Discount", "Total", "Items"]
    ];
    orders.forEach((o) => {
      const t = new Date(o.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const itemsStr = o.items.map((i) => `${i.qty}x ${i.name}${i.mods && i.mods.length ? " (" + i.mods.join("/") + ")" : ""}`).join("; ");
      rows.push([
        o.dateStr, t, o.orderNumber, o.customerName, o.orderType, o.status,
        o.paymentMethod, o.paymentRef || "", o.subtotal, o.discount, o.total, itemsStr
      ]);
    });
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tambayan-sales-${localDateStr(new Date())}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // Menu Manager & QR Code Generator
  const qrUrlInput = document.getElementById("qrUrlInput");
  const savedQrUrl = localStorage.getItem(STORAGE_KEYS.QR_URL);
  const defaultQrUrl = location.protocol.startsWith("http")
    ? new URL("menu.html", location.href).href
    : "https://tambayan-cafe.netlify.app/menu.html";
  qrUrlInput.value = savedQrUrl || defaultQrUrl;

  function renderQrPreview() {
    const url = qrUrlInput.value.trim() || defaultQrUrl;
    localStorage.setItem(STORAGE_KEYS.QR_URL, url);
    document.getElementById("qrCodeContainer").innerHTML = window.generateTambayanQRSVG(url, 175);
  }
  qrUrlInput.addEventListener("input", renderQrPreview);

  document.getElementById("printQrCardBtn").addEventListener("click", () => {
    const url = qrUrlInput.value.trim() || defaultQrUrl;
    const svg = window.generateTambayanQRSVG(url, 300);
    const area = document.getElementById("printableArea");
    area.innerHTML = `
      <div style="border:4px solid #2C1A12;border-radius:24px;padding:36px 44px;text-align:center;max-width:440px;font-family:Georgia,serif;">
        <div style="font-size:15px;letter-spacing:3px;color:#975324;font-weight:bold;">WELCOME TO</div>
        <div style="font-size:34px;font-weight:bold;color:#2C1A12;margin:6px 0 4px;">TAMBAYAN CAFE</div>
        <div style="font-size:14px;color:#6f5b4e;margin-bottom:20px;font-family:sans-serif;">Coffee • Matcha • Wings • Silogs • Bites</div>
        <div style="display:inline-block;padding:12px;border:2px solid #e2d5c4;border-radius:16px;">${svg}</div>
        <div style="font-size:20px;font-weight:bold;color:#2C1A12;margin-top:18px;font-family:sans-serif;">SCAN TO VIEW OUR MENU</div>
        <div style="font-size:12px;color:#6f5b4e;margin-top:6px;font-family:sans-serif;word-break:break-all;">${escapeHtml(url)}</div>
      </div>
    `;
    window.print();
  });

  function renderMenuManager() {
    document.getElementById("menuTotalCount").textContent = menuItems.length;
    const filterQ = document.getElementById("menuMgrSearch").value.trim().toLowerCase();
    const catMap = {};
    window.TAMBAYAN_CATEGORIES.forEach((c) => { catMap[c.id] = c.name; });

    const list = menuItems.filter((m) => !filterQ || m.name.toLowerCase().includes(filterQ) || (catMap[m.category] || "").toLowerCase().includes(filterQ));
    const tbody = document.getElementById("menuManagerBody");
    tbody.innerHTML = list.map((m) => `
      <tr>
        <td><strong>${escapeHtml(m.name)}</strong></td>
        <td>${escapeHtml(catMap[m.category] || m.category)}</td>
        <td><strong>${formatPHP(m.price)}</strong></td>
        <td>
          <button class="pill ${m.available ? "ready" : "preparing"}" style="border:none;cursor:pointer;padding:6px 12px;" data-toggle="${m.id}">
            ${m.available ? "✓ Available" : "✕ Sold Out"}
          </button>
        </td>
        <td>
          <button class="btn-secondary" style="min-height:34px;padding:5px 12px;font-size:12.5px;" data-edit="${m.id}">Edit</button>
        </td>
      </tr>
    `).join("");

    tbody.querySelectorAll("button[data-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = menuItems.find((x) => x.id === btn.dataset.toggle);
        if (!item) return;
        item.available = !item.available;
        saveMenu();
        renderMenuManager();
        renderMenuGrid();
      });
    });

    tbody.querySelectorAll("button[data-edit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = menuItems.find((x) => x.id === btn.dataset.edit);
        if (item) openEditItemModal(item);
      });
    });
  }

  document.getElementById("menuMgrSearch").addEventListener("input", renderMenuManager);

  // Edit / Add Item Modal
  function populateEditCategories() {
    const sel = document.getElementById("editItemCat");
    sel.innerHTML = window.TAMBAYAN_CATEGORIES
      .filter((c) => c.id !== "all")
      .map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`)
      .join("");
  }
  populateEditCategories();

  function openEditItemModal(item) {
    document.getElementById("editItemModalTitle").textContent = item ? "Edit Menu Item" : "Add New Menu Item";
    document.getElementById("editItemId").value = item ? item.id : "";
    document.getElementById("editItemName").value = item ? item.name : "";
    document.getElementById("editItemCat").value = item ? item.category : "classic-coffee";
    document.getElementById("editItemPrice").value = item ? item.price : "";
    document.getElementById("editItemDesc").value = item ? item.desc || "" : "";

    let preset = "";
    if (item && item.modifiers) {
      if (item.modifiers.includes("temp")) preset = "temp";
      else if (item.modifiers.includes("friesFlavor")) preset = "friesFlavor";
      else if (item.modifiers.includes("wingFlavorSingle")) preset = "wingCombo";
      else if (item.modifiers.includes("wingFlavorMulti")) preset = "wingPlatter";
    }
    document.getElementById("editItemModPreset").value = preset;
    document.getElementById("deleteItemBtn").style.display = item ? "block" : "none";
    document.getElementById("editItemModal").classList.add("open");
  }

  document.getElementById("addNewItemBtn").addEventListener("click", () => openEditItemModal(null));
  document.getElementById("closeEditItemModal").addEventListener("click", () => document.getElementById("editItemModal").classList.remove("open"));

  document.getElementById("saveItemBtn").addEventListener("click", () => {
    const id = document.getElementById("editItemId").value;
    const name = document.getElementById("editItemName").value.trim();
    const category = document.getElementById("editItemCat").value;
    const price = Number(document.getElementById("editItemPrice").value);
    const desc = document.getElementById("editItemDesc").value.trim();
    const preset = document.getElementById("editItemModPreset").value;

    if (!name || isNaN(price) || price < 0) {
      alert("Please enter a valid item name and price.");
      return;
    }

    let modifiers = [];
    if (preset === "temp") modifiers = ["temp"];
    else if (preset === "friesFlavor") modifiers = ["friesFlavor"];
    else if (preset === "wingCombo") modifiers = ["wingFlavorSingle", "comboDrink", "wingAddons"];
    else if (preset === "wingPlatter") modifiers = ["wingFlavorMulti", "wingAddons"];

    if (id) {
      const existing = menuItems.find((m) => m.id === id);
      if (existing) {
        existing.name = name;
        existing.category = category;
        existing.price = price;
        existing.desc = desc;
        existing.modifiers = modifiers;
      }
    } else {
      menuItems.unshift({
        id: "custom_" + Date.now(),
        category,
        name,
        price,
        modifiers,
        desc,
        available: true
      });
    }

    saveMenu();
    document.getElementById("editItemModal").classList.remove("open");
    renderMenuManager();
    renderMenuGrid();
  });

  document.getElementById("deleteItemBtn").addEventListener("click", () => {
    const id = document.getElementById("editItemId").value;
    const existing = menuItems.find((m) => m.id === id);
    if (!existing) return;
    if (confirm(`Delete "${existing.name}" from the menu?`)) {
      menuItems = menuItems.filter((m) => m.id !== id);
      saveMenu();
      document.getElementById("editItemModal").classList.remove("open");
      renderMenuManager();
      renderMenuGrid();
    }
  });

  document.getElementById("resetMenuBtn").addEventListener("click", () => {
    if (confirm("Reset menu back to the original Tambayan Cafe printed menu items and prices?")) {
      menuItems = JSON.parse(JSON.stringify(window.TAMBAYAN_DEFAULT_MENU));
      saveMenu();
      renderMenuManager();
      renderMenuGrid();
    }
  });

  // Initialize
  renderCategories();
  renderMenuGrid();
  renderCart();
  updateActiveBadge();
})();
