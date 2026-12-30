// Tambayan Cafe - Phase 2 Customer QR Menu, Self-Ordering & Live Order Tracker

(function () {
  const IS_MOCK = Boolean(window.TAMBAYAN_IS_MOCK);
  // Note: Do NOT install a new POS Service Worker on customer phones (saves ~300KB download),
  // while quietly updating any older Service Worker already installed on phones from previous visits!
  if (!IS_MOCK && "serviceWorker" in navigator && location.protocol.startsWith("http")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.getRegistration().then((reg) => {
        if (reg) reg.update().catch(() => {});
      }).catch(() => {});
    });
  }

  const KEY_PREFIX = IS_MOCK ? "tambayan_mock_" : "tambayan_";
  const STORAGE_KEYS = {
    CART: KEY_PREFIX + "cust_cart_v2",
    ACTIVE_ORDER: KEY_PREFIX + "cust_active_order_v2",
    CUST_NAME: KEY_PREFIX + "cust_name_v2",
    MENU: KEY_PREFIX + "menu_v1",
    STORE_CFG: KEY_PREFIX + "store_cfg_v1",
    ORDERS: KEY_PREFIX + "orders_v1",
    SHEETS_BEST: KEY_PREFIX + "sheets_bestsellers_v1",
    MOCK_BEST_SYNC: "tambayan_mock_bestsellers_v1"
  };

  const BESTSELLERS_CAT_ID = "__bestsellers__";

  const CATEGORY_NOTES = {
    "classic-coffee": "Available Hot or Iced at the same price.",
    "coffee-specials": "Available Hot or Iced at the same price.",
    "milk-cloud": "Sweet, flavored milk topped with a rich, salted cold foam — ₱99 each.",
    "wings": "Wing Flavors: Buffalo • Garlic Parmesan Cheese • Yangneom • Smoky BBQ • Salted Egg • Honey Sriracha. Combo Drinks: Cucumber or Iced Lemon Tea."
  };

  const Cloud = window.TambayanCloud || { isConfigured: false };

  let items = loadFallbackMenu();
  let storeConfig = loadFallbackStoreConfig();
  let bestSellerInfo = computeCustomerBestSellers();

  let activeCat = "all";
  let query = "";
  let cart = loadSavedCart();

  // Modifier modal state
  let modItem = null;
  let modSelections = {};
  let modQty = 1;
  let modNote = "";

  // Checkout state
  let custOrderType = "Dine-In";
  let custPayMethod = "GCash";

  // Active order tracker state
  let trackedOrderId = localStorage.getItem(STORAGE_KEYS.ACTIVE_ORDER) || "";
  let trackedOrderData = null;
  let unsubTracked = null;
  let lastNotifiedReadyId = "";
  let lastNotifiedCancelledKey = "";
  let lastAckedOrderId = "";
  let posAckWaitTimer = null;
  let posAckTimedOut = false;

  // Render coalescing state (prevents 3x full-menu DOM rebuilds on cloud startup)
  let menuRenderRaf = null;
  let lastMenuRenderSig = "";
  let searchDebounceTimer = null;

  function loadFallbackMenu() {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.MENU);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          if (window.upgradeTambayanMenuDefaults) window.upgradeTambayanMenuDefaults(parsed);
          return parsed;
        }
      }
    } catch (e) {}
    return window.TAMBAYAN_DEFAULT_MENU || [];
  }

  function loadFallbackStoreConfig() {
    const defaults = {
      qrOrderingOpen: true,
      requirePin: false,
      ewalletLabel: "GCash / QR Ph",
      ewalletAccountName: "Tambayan Cafe",
      ewalletNumber: "",
      ewalletQrDataUrl: "",
      bestSellers: {}
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.STORE_CFG);
      if (raw) return Object.assign({}, defaults, JSON.parse(raw));
    } catch (e) {}
    return defaults;
  }

  function computeCustomerBestSellers() {
    if (!window.computeTambayanBestSellers) {
      return { byCategory: {}, bestSellerIds: {}, isBestSeller: () => false };
    }
    if (IS_MOCK) {
      let mockOrders = [];
      let mockSheets = window.TAMBAYAN_MOCK_SHEETS_BEST_SELLERS || [];
      let mockSynced = null;
      try {
        const rawOrders = localStorage.getItem(STORAGE_KEYS.ORDERS);
        if (rawOrders) mockOrders = JSON.parse(rawOrders) || [];
        const rawSheets = localStorage.getItem(STORAGE_KEYS.SHEETS_BEST);
        if (rawSheets) {
          const parsedSheets = JSON.parse(rawSheets);
          if (Array.isArray(parsedSheets) && parsedSheets.length > 0) mockSheets = parsedSheets;
        }
        const rawSynced = localStorage.getItem(STORAGE_KEYS.MOCK_BEST_SYNC);
        if (rawSynced) mockSynced = JSON.parse(rawSynced);
      } catch (e) {}
      return window.computeTambayanBestSellers(items, {
        sheetsBestSellers: mockSheets,
        orders: mockOrders,
        syncedByCategory: mockSynced
      });
    }

    // Live customer menu: prefer storeConfig.bestSellers synced from POS / Google Sheets via Firestore;
    // also support local fallback if viewed on the same device
    const synced = storeConfig && storeConfig.bestSellers && Object.keys(storeConfig.bestSellers).length > 0
      ? storeConfig.bestSellers
      : null;
    if (synced) {
      return window.computeTambayanBestSellers(items, { syncedByCategory: synced });
    }
    let fallbackSheets = [];
    let fallbackOrders = [];
    try {
      const rawS = localStorage.getItem(STORAGE_KEYS.SHEETS_BEST);
      if (rawS) fallbackSheets = JSON.parse(rawS) || [];
      const rawO = localStorage.getItem(STORAGE_KEYS.ORDERS);
      if (rawO) fallbackOrders = JSON.parse(rawO) || [];
    } catch (e) {}
    return window.computeTambayanBestSellers(items, {
      sheetsBestSellers: fallbackSheets,
      orders: fallbackOrders
    });
  }

  function getOrderedBestSellerEntries() {
    const byCat = (bestSellerInfo && bestSellerInfo.byCategory) || {};
    const list = [];
    (window.TAMBAYAN_CATEGORIES || []).forEach((cat) => {
      if (!cat || cat.id === "all") return;
      const win = byCat[cat.id];
      if (!win) return;
      const item = items.find((it) => it.id === win.itemId || it.name === win.name);
      if (item) {
        list.push({ cat, item, stat: win });
      }
    });
    return list;
  }

  function loadSavedCart() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.CART);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return [];
  }

  function saveCart() {
    try {
      localStorage.setItem(STORAGE_KEYS.CART, JSON.stringify(cart));
    } catch (e) {}
  }

  function isAlcoholItem(it) {
    if (!it) return false;
    return it.category === "spirits" || /red horse/i.test(it.name || "");
  }

  function isLiveOrderingEnabled() {
    return Boolean(Cloud.isConfigured && storeConfig.qrOrderingOpen);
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

  // Cloud Sync Listeners (Store Config, Live Menu & Active Order Status)
  function initCloud() {
    const savedName = localStorage.getItem(STORAGE_KEYS.CUST_NAME) || "";
    if (savedName) document.getElementById("custNameInput").value = savedName;

    if (!Cloud.isConfigured) {
      updateOrderingModeUI();
      return;
    }

    Cloud.listenStoreConfig((cfg) => {
      if (cfg) {
        storeConfig = Object.assign({}, storeConfig, cfg);
        try {
          localStorage.setItem(STORAGE_KEYS.STORE_CFG, JSON.stringify(storeConfig));
        } catch (e) {}
      } else {
        storeConfig.qrOrderingOpen = true;
      }
      if (window.applyTambayanCustomCategories) {
        window.applyTambayanCustomCategories(storeConfig.customCategories);
        if (activeCat !== BESTSELLERS_CAT_ID && !window.TAMBAYAN_CATEGORIES.some((c) => c.id === activeCat)) activeCat = "all";
      }
      bestSellerInfo = computeCustomerBestSellers();
      scheduleMenuRefresh();
      updateOrderingModeUI();
    });

    Cloud.listenMenu((remoteItems) => {
      if (Array.isArray(remoteItems) && remoteItems.length > 0) {
        if (window.upgradeTambayanMenuDefaults) window.upgradeTambayanMenuDefaults(remoteItems);
        items = remoteItems;
        try {
          localStorage.setItem(STORAGE_KEYS.MENU, JSON.stringify(remoteItems));
        } catch (e) {}
        bestSellerInfo = computeCustomerBestSellers();
        scheduleMenuRefresh();
      }
    });

    if (trackedOrderId) {
      subscribeToTrackedOrder(trackedOrderId, false);
    }
  }

  function updateOrderingModeUI() {
    const live = isLiveOrderingEnabled();
    const heroBadge = document.getElementById("heroOrderingBadge");
    if (live) {
      heroBadge.textContent = "🟢 Online Ordering Open";
      heroBadge.classList.add("live");
    } else {
      heroBadge.textContent = "☕ Digital Menu";
      heroBadge.classList.remove("live");
    }

    document.getElementById("wishBarLabel").innerHTML = live
      ? `🛒 View Cart &amp; Order (<span id="wishCount">0</span>)`
      : `📋 My Order List (<span id="wishCount">0</span>)`;
    document.getElementById("wishBarSub").textContent = live
      ? "Tap to checkout from your phone"
      : "Tap to review & show at the counter";

    document.getElementById("cartSheetTitle").textContent = live ? "Checkout Your Order" : "My Order List";
    document.getElementById("cartSheetSubtitle").textContent = live
      ? "Order straight from your phone — verified at our counter iPad"
      : "Show or read this list at the counter to place your order";

    document.getElementById("liveCheckoutSection").style.display = live ? "flex" : "none";
    document.getElementById("viewOnlyNotice").style.display = live ? "none" : "block";
    document.getElementById("submitQrOrderBtn").style.display = live ? "block" : "none";
    document.getElementById("closeViewOnlyBtn").style.display = live ? "none" : "block";

    document.getElementById("standeePinWrap").style.display = live && storeConfig.requirePin ? "block" : "none";

    updateCartBar();
  }

  // Category & Menu Rendering
  function renderCategoryBar() {
    const bar = document.getElementById("qrCatBar");
    const hasBestSellers = getOrderedBestSellerEntries().length > 0;
    if (activeCat === BESTSELLERS_CAT_ID && !hasBestSellers) activeCat = "all";

    const chips = [];
    window.TAMBAYAN_CATEGORIES.forEach((c) => {
      const cls = c.id === activeCat ? "cat-chip active" : "cat-chip";
      chips.push(`<button class="${cls}" data-cat="${escapeHtml(c.id)}">${c.icon} ${escapeHtml(c.name)}</button>`);
      if (c.id === "all" && hasBestSellers) {
        const bCls = activeCat === BESTSELLERS_CAT_ID
          ? "cat-chip bestseller-chip active"
          : "cat-chip bestseller-chip";
        chips.push(`<button class="${bCls}" data-cat="${BESTSELLERS_CAT_ID}">🔥 Best Sellers</button>`);
      }
    });
    bar.innerHTML = chips.join("");

    bar.querySelectorAll(".cat-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeCat = btn.dataset.cat;
        if (query) {
          query = "";
          const sInp = document.getElementById("qrSearch");
          const cBtn = document.getElementById("qrSearchClear");
          if (sInp) sInp.value = "";
          if (cBtn) cBtn.style.display = "none";
        }
        renderCategoryBar();
        renderMenu();
      });
    });
  }

  function renderMenuCardHtml(it, extraCategoryLabel) {
    const itemGroups = window.getTambayanItemModifiers ? window.getTambayanItemModifiers(it) : [];
    const hasTemp = itemGroups.some((g) => g.id === "temp" || /^(temperature|hot\s*\/\s*iced)$/i.test(g.label));
    const customGroupHint = !hasTemp && !it.desc && itemGroups.length > 0
      ? itemGroups.map((g) => `${g.label}: ${g.options.slice(0, 4).map((o) => o.name).join(", ")}${g.options.length > 4 ? "…" : ""}`).join(" • ")
      : "";
    const subText = [hasTemp ? "Hot / Iced" : "", it.desc || customGroupHint].filter(Boolean).join(" • ");
    const alcoholTag = isAlcoholItem(it) ? `<span class="menu-badge age18">18+ ID Checked</span>` : "";
    const isBest = Boolean(bestSellerInfo && bestSellerInfo.isBestSeller && bestSellerInfo.isBestSeller(it));
    const hasNonLegacyBadge = it.badge && (!window.isLegacyBestSellerBadge || !window.isLegacyBestSellerBadge(it.badge));

    let statusBadges = "";
    if (!it.available) {
      statusBadges += `<span class="menu-badge soldout">Sold Out</span>`;
      if (isBest) statusBadges += `<span class="menu-badge bestseller">🔥 Best Seller</span>`;
    } else {
      if (isBest) statusBadges += `<span class="menu-badge bestseller">🔥 Best Seller</span>`;
      else if (hasNonLegacyBadge) statusBadges += `<span class="menu-badge">${escapeHtml(it.badge)}</span>`;
    }
    if (extraCategoryLabel) {
      statusBadges += `<span class="menu-badge cat-origin">${escapeHtml(extraCategoryLabel)}</span>`;
    }

    return `
      <div class="menu-card ${it.available ? "" : "sold-out"} ${isBest && it.available ? "bestseller-card" : ""}">
        <div class="menu-info">
          <div class="menu-title-row">
            <span class="menu-name">${escapeHtml(it.name)}</span>
            ${statusBadges}
            ${alcoholTag}
          </div>
          ${subText ? `<div class="menu-desc">${escapeHtml(subText)}</div>` : ""}
        </div>
        <div class="menu-right">
          <span class="menu-price">${formatPHP(it.price)}</span>
          ${it.available ? `<button class="add-wish-btn" data-add="${escapeHtml(it.id)}" aria-label="Add item">+</button>` : ""}
        </div>
      </div>
    `;
  }

  function computeMenuRenderSig() {
    const bestKey = JSON.stringify((bestSellerInfo && bestSellerInfo.bestSellerIds) || {});
    const catKey = (window.TAMBAYAN_CATEGORIES || []).map((c) => `${c.id}:${c.name}:${c.icon}`).join("|");
    const itemsKey = items.map((i) => `${i.id}:${i.name}:${i.price}:${i.available !== false ? 1 : 0}:${i.category}:${i.badge || ""}:${i.desc || ""}:${(i.customModifiers ? JSON.stringify(i.customModifiers) : (i.modifiers || []).join(","))}`).join(";");
    return `${activeCat}::${query.trim()}::${catKey}::${bestKey}::${itemsKey}`;
  }

  function scheduleMenuRefresh(forceImmediate) {
    if (forceImmediate) {
      if (menuRenderRaf) {
        cancelAnimationFrame(menuRenderRaf);
        menuRenderRaf = null;
      }
      renderCategoryBar();
      renderMenu();
      return;
    }
    if (menuRenderRaf) return;
    menuRenderRaf = requestAnimationFrame(() => {
      menuRenderRaf = null;
      const nextSig = computeMenuRenderSig();
      if (nextSig === lastMenuRenderSig) return;
      renderCategoryBar();
      renderMenu();
    });
  }

  // Event delegation on #qrMenuContainer (1 listener total instead of 145 per render, with instant tap feedback!)
  let menuContainerBound = false;
  function bindAddButtons(container) {
    lastMenuRenderSig = computeMenuRenderSig();
    if (menuContainerBound) return;
    menuContainerBound = true;
    container.addEventListener("click", (ev) => {
      const btn = ev.target.closest("button[data-add]");
      if (!btn) return;
      const item = items.find((x) => x.id === btn.dataset.add);
      if (!item || !item.available) return;
      const groups = window.getTambayanItemModifiers ? window.getTambayanItemModifiers(item) : [];
      if (groups.length > 0) {
        openCustomerModModal(item);
      } else {
        addCartItem(item, [], 0, "", 1);
        btn.classList.add("just-added");
        btn.textContent = "✓";
        setTimeout(() => {
          btn.classList.remove("just-added");
          btn.textContent = "+";
        }, 420);
      }
    });
  }

  function renderMenu() {
    const container = document.getElementById("qrMenuContainer");
    const q = query.trim();
    const bestEntries = getOrderedBestSellerEntries();

    // Dedicated "🔥 Best Sellers" Category View
    if (!q && activeCat === BESTSELLERS_CAT_ID) {
      if (bestEntries.length === 0) {
        container.innerHTML = `<div style="text-align:center;padding:48px 16px;color:var(--muted);">Best sellers will appear here as orders come in.</div>`;
        return;
      }
      container.innerHTML = `
        <section class="cat-section">
          <div class="cat-heading">
            <h2>🔥 Best Sellers by Category</h2>
            <span style="font-size:12px;color:var(--muted);">${bestEntries.length} favorites</span>
          </div>
          <div class="cat-note">Our #1 most-ordered item in each category — updated from live cafe sales!</div>
          ${bestEntries.map(({ cat, item }) => renderMenuCardHtml(item, `${cat.icon} ${cat.name}`)).join("")}
        </section>
      `;
      bindAddButtons(container);
      return;
    }

    // Smart Cross-Category Search: always searches across ALL categories regardless of previous tab
    let matchedSet = null;
    let scoreMap = {};
    if (q) {
      if (window.searchTambayanMenu) {
        const res = window.searchTambayanMenu(items, q, window.TAMBAYAN_CATEGORIES, bestSellerInfo);
        matchedSet = new Set(res.items.map((it) => it.id));
        scoreMap = res.scoreMap || {};
      } else {
        const ql = q.toLowerCase();
        matchedSet = new Set(
          items
            .filter((it) => it.name.toLowerCase().includes(ql) || (it.desc || "").toLowerCase().includes(ql))
            .map((it) => it.id)
        );
      }
    }

    const catsToShow = window.TAMBAYAN_CATEGORIES.filter(
      (c) => c.id !== "all" && (q || activeCat === "all" || c.id === activeCat)
    );

    let html = "";

    // Spotlight horizontal rail at the top of "All Items" when not searching
    const availableBestEntries = bestEntries.filter((e) => e.item.available !== false);
    if (!q && activeCat === "all" && availableBestEntries.length > 0) {
      html += `
        <section class="bestseller-spotlight" aria-label="Best Sellers by Category">
          <div class="bestseller-spotlight-head">
            <div>
              <div class="bestseller-spotlight-title">🔥 Customer Favorites</div>
              <div class="bestseller-spotlight-sub">#1 Best-selling pick in each category</div>
            </div>
            <button type="button" class="bestseller-viewall-btn" id="viewAllBestSellersBtn">See All (${bestEntries.length}) &rarr;</button>
          </div>
          <div class="bestseller-rail">
            ${availableBestEntries.map(({ cat, item }) => `
              <div class="bestseller-rail-card">
                <div>
                  <div class="bestseller-rail-cat">${cat.icon} ${escapeHtml(cat.name)}</div>
                  <div class="bestseller-rail-name">${escapeHtml(item.name)}</div>
                </div>
                <div class="bestseller-rail-foot">
                  <span class="menu-price" style="font-size:15px;">${formatPHP(item.price)}</span>
                  <button type="button" class="add-wish-btn" data-add="${escapeHtml(item.id)}" aria-label="Add ${escapeHtml(item.name)}">+</button>
                </div>
              </div>
            `).join("")}
          </div>
        </section>
      `;
    }

    catsToShow.forEach((cat) => {
      let catItems = items.filter((it) => {
        if (it.category !== cat.id) return false;
        if (matchedSet && !matchedSet.has(it.id)) return false;
        return true;
      });
      if (catItems.length === 0) return;

      if (q) {
        catItems = catItems.slice().sort((a, b) => (scoreMap[b.id] || 0) - (scoreMap[a.id] || 0));
      }

      const note = CATEGORY_NOTES[cat.id];
      html += `<section class="cat-section">
        <div class="cat-heading">
          <h2>${cat.icon} ${escapeHtml(cat.name)}</h2>
          <span style="font-size:12px;color:var(--muted);">${catItems.length} ${catItems.length === 1 ? "item" : "items"}</span>
        </div>
        ${note && !q ? `<div class="cat-note">${escapeHtml(note)}</div>` : ""}
        ${catItems.map((it) => renderMenuCardHtml(it, "")).join("")}
      </section>`;
    });

    container.innerHTML = html || `<div style="text-align:center;padding:48px 16px;color:var(--muted);">
      <div>No items match "${escapeHtml(query)}" across the menu.</div>
      ${q ? `<button type="button" class="btn-outline" id="qrEmptyClearBtn" style="margin-top:12px;">Clear Search</button>` : ""}
    </div>`;

    const viewAllBtn = document.getElementById("viewAllBestSellersBtn");
    if (viewAllBtn) {
      viewAllBtn.addEventListener("click", () => {
        activeCat = BESTSELLERS_CAT_ID;
        renderCategoryBar();
        renderMenu();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }

    const emptyClr = document.getElementById("qrEmptyClearBtn");
    if (emptyClr) {
      emptyClr.addEventListener("click", () => {
        document.getElementById("qrSearchClear").click();
      });
    }

    bindAddButtons(container);
  }

  // Customer Item Modifier Sheet
  function updateCustomerModConfirmBtn() {
    const btn = document.getElementById("confirmCustModBtn");
    if (!btn || !modItem) return;
    const groups = window.getTambayanItemModifiers ? window.getTambayanItemModifiers(modItem) : [];
    let extra = 0;
    groups.forEach((grp) => {
      (modSelections[grp.id] || []).forEach((cName) => {
        const opt = grp.options.find((o) => o.name === cName);
        if (opt) extra += Number(opt.price) || 0;
      });
    });
    const unit = Math.max(0, (Number(modItem.price) || 0) + extra);
    const total = unit * modQty;
    btn.textContent = modQty > 1
      ? `Add to Order (${modQty}x) • ${formatPHP(total)}`
      : `Add to Order • ${formatPHP(total)}`;
  }

  function formatModRuleSubtitle(grp) {
    if (!grp) return "";
    if (/pick\s+\d/i.test(grp.label)) return "";
    if (grp.type === "single") return grp.required ? "" : " (Optional)";
    if (grp.min > 0 && grp.max > 0) return ` (Pick ${grp.min} to ${grp.max})`;
    if (grp.min > 0) return ` (Pick at least ${grp.min})`;
    if (grp.max > 0) return ` (Optional — up to ${grp.max})`;
    return " (Optional)";
  }

  function openCustomerModModal(item) {
    modItem = item;
    modSelections = {};
    modQty = 1;
    modNote = "";

    const groups = window.getTambayanItemModifiers ? window.getTambayanItemModifiers(item) : [];
    groups.forEach((grp) => {
      if (grp.type === "single") {
        modSelections[grp.id] = grp.defaultOption
          ? [grp.defaultOption]
          : (grp.required && grp.options[0] ? [grp.options[0].name] : []);
      } else {
        modSelections[grp.id] = grp.min > 0
          ? grp.options.slice(0, grp.min).map((o) => o.name)
          : [];
      }
    });

    document.getElementById("custModTitle").textContent = `${item.name} (${formatPHP(item.price)})`;
    renderCustomerModBody();
    document.getElementById("custModSheet").classList.add("open");
  }

  function renderCustomerModBody() {
    const body = document.getElementById("custModBody");
    let html = "";

    const groups = window.getTambayanItemModifiers ? window.getTambayanItemModifiers(modItem) : [];
    groups.forEach((grp) => {
      const sel = modSelections[grp.id] || [];
      const ruleHint = formatModRuleSubtitle(grp);
      html += `<div>
        <label class="field-label">${escapeHtml(grp.label)}${escapeHtml(ruleHint)}</label>
        <div class="mod-grid">
          ${grp.options.map((opt) => {
            const isSel = sel.includes(opt.name);
            const extra = opt.price > 0 ? ` (+₱${opt.price})` : (opt.price < 0 ? ` (-₱${Math.abs(opt.price)})` : "");
            return `<button type="button" class="mod-btn ${isSel ? "selected" : ""}" data-grp="${escapeHtml(grp.id)}" data-opt="${escapeHtml(opt.name)}">${escapeHtml(opt.name)}${extra}</button>`;
          }).join("")}
        </div>
      </div>`;
    });

    html += `
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span class="field-label" style="margin:0;">Quantity</span>
        <div class="qty-mini">
          <button type="button" id="cModMinus">-</button>
          <span style="font-weight:800;min-width:24px;text-align:center;">${modQty}</span>
          <button type="button" id="cModPlus">+</button>
        </div>
      </div>
      <div>
        <label class="field-label">Special Request (Optional)</label>
        <input type="text" id="cModNote" class="field-input" placeholder="e.g. Less sweet, extra crispy..." value="${escapeHtml(modNote)}" />
      </div>
    `;
    body.innerHTML = html;
    updateCustomerModConfirmBtn();

    body.querySelectorAll(".mod-btn").forEach((b) => {
      b.addEventListener("click", () => {
        const gId = b.dataset.grp;
        const optName = b.dataset.opt;
        const grp = groups.find((g) => g.id === gId);
        if (!grp) return;
        modNote = document.getElementById("cModNote").value;

        if (grp.type === "single") {
          const cur = modSelections[gId] || [];
          if (!grp.required && cur.includes(optName)) {
            modSelections[gId] = [];
          } else {
            modSelections[gId] = [optName];
          }
        } else {
          let arr = modSelections[gId] || [];
          if (arr.includes(optName)) {
            if (arr.length > (grp.min || 0)) arr = arr.filter((x) => x !== optName);
          } else if (!grp.max || arr.length < grp.max) {
            arr = [...arr, optName];
          } else if (grp.max === 1) {
            arr = [optName];
          }
          modSelections[gId] = arr;
        }
        renderCustomerModBody();
      });
    });

    document.getElementById("cModMinus").addEventListener("click", () => {
      if (modQty > 1) {
        modNote = document.getElementById("cModNote").value;
        modQty--;
        renderCustomerModBody();
      }
    });
    document.getElementById("cModPlus").addEventListener("click", () => {
      modNote = document.getElementById("cModNote").value;
      modQty++;
      renderCustomerModBody();
    });
  }

  document.getElementById("closeCustModBtn").addEventListener("click", () => {
    document.getElementById("custModSheet").classList.remove("open");
  });

  document.getElementById("confirmCustModBtn").addEventListener("click", () => {
    if (!modItem) return;
    const note = document.getElementById("cModNote").value.trim();
    const modLabels = [];
    let extra = 0;

    const groups = window.getTambayanItemModifiers ? window.getTambayanItemModifiers(modItem) : [];
    for (let i = 0; i < groups.length; i++) {
      const grp = groups[i];
      const chosen = modSelections[grp.id] || [];
      if (grp.required && chosen.length < Math.max(1, grp.min || 1)) {
        alert(`Please choose at least ${Math.max(1, grp.min || 1)} option(s) for "${grp.label}".`);
        return;
      }
      chosen.forEach((cName) => {
        const opt = grp.options.find((o) => o.name === cName);
        if (opt) {
          modLabels.push(opt.price > 0 ? `${cName} (+₱${opt.price})` : (opt.price < 0 ? `${cName} (-₱${Math.abs(opt.price)})` : cName));
          extra += Number(opt.price) || 0;
        }
      });
    }

    addCartItem(modItem, modLabels, extra, note, modQty);
    document.getElementById("custModSheet").classList.remove("open");
  });

  // Cart & Self-Order Submission
  function addCartItem(item, mods, extraPrice, note, qty) {
    const unitPrice = Number(item.price) + Number(extraPrice || 0);
    const sig = `${item.id}::${mods.join("|")}::${note}`;
    const existing = cart.find((c) => c.sig === sig);
    if (existing) existing.qty += qty;
    else {
      cart.push({
        sig,
        itemId: item.id,
        category: item.category,
        name: item.name,
        unitPrice,
        mods,
        note: note || "",
        qty
      });
    }
    saveCart();
    updateCartBar();
  }

  function updateCartBar() {
    const bar = document.getElementById("wishBar");
    const count = cart.reduce((s, c) => s + c.qty, 0);
    const total = cart.reduce((s, c) => s + c.qty * c.unitPrice, 0);
    const hasFood = cart.some((c) => window.itemNeedsTakeoutBox && window.itemNeedsTakeoutBox(c, items));

    const countEl = document.getElementById("wishCount");
    if (countEl) countEl.textContent = count;
    document.getElementById("wishTotal").textContent = formatPHP(total);
    document.getElementById("sheetGrandTotal").textContent = formatPHP(total);
    document.getElementById("submitQrOrderBtn").textContent = `🚀 Submit Order — ${formatPHP(total)}`;

    const feeRow = document.getElementById("sheetTakeoutFeeRow");
    if (feeRow) feeRow.style.display = "none";

    const feeHint = document.getElementById("takeoutFeeHint");
    if (feeHint) {
      if (custOrderType === "Takeout") {
        feeHint.style.display = "block";
        feeHint.textContent = hasFood
          ? "📦 Note: Takeout boxes are ₱10/box for food items (added at the counter based on boxes used; ₱0 on drinks)"
          : "🥤 Drinks-only Takeout — no takeout box fee!";
      } else {
        feeHint.style.display = "none";
      }
    }

    const hasAlcohol = cart.some((c) => isAlcoholItem(c));
    document.getElementById("alcoholCheckoutNotice").style.display = hasAlcohol ? "block" : "none";

    bar.classList.toggle("visible", count > 0);
    const wishSheetEl = document.getElementById("wishSheet");
    if (count === 0) {
      wishSheetEl.classList.remove("open");
    } else if (wishSheetEl.classList.contains("open")) {
      renderCartItems();
    }
  }

  function renderCartItems() {
    const body = document.getElementById("wishListBody");
    body.innerHTML = cart.map((c, idx) => {
      const details = [...(c.mods || []), c.note ? `Note: ${c.note}` : ""].filter(Boolean).join(" • ");
      const isPika = c.unitPrice <= 20;
      return `
        <div class="wish-row">
          <div style="flex:1;">
            <div style="font-weight:700;font-size:15px;">${escapeHtml(c.name)}</div>
            ${details ? `<div style="font-size:12px;color:var(--muted);margin-top:2px;">${escapeHtml(details)}</div>` : ""}
            <div style="font-size:12.5px;color:var(--caramel-dark);font-weight:700;margin-top:2px;">
              ${formatPHP(c.unitPrice * c.qty)}
              <button type="button" data-wact="note" data-idx="${idx}" style="border:none;background:none;color:var(--muted);text-decoration:underline;font-size:11.5px;cursor:pointer;margin-left:6px;">${c.note ? "Edit note" : "+ Add note"}</button>
            </div>
          </div>
          <div class="qty-mini">
            <button type="button" data-wact="dec" data-idx="${idx}">-</button>
            <span style="font-weight:800;min-width:20px;text-align:center;">${c.qty}</span>
            <button type="button" data-wact="inc" data-idx="${idx}">+</button>
            ${isPika ? `<button type="button" data-wact="inc5" data-idx="${idx}" style="font-size:12px;padding:0 6px;">+5</button>` : ""}
          </div>
        </div>
      `;
    }).join("");

    body.querySelectorAll("button[data-wact]").forEach((b) => {
      b.addEventListener("click", () => {
        const idx = Number(b.dataset.idx);
        const act = b.dataset.wact;
        if (!cart[idx]) return;
        if (act === "inc") cart[idx].qty++;
        else if (act === "inc5") cart[idx].qty += 5;
        else if (act === "dec") {
          cart[idx].qty--;
          if (cart[idx].qty <= 0) cart.splice(idx, 1);
        } else if (act === "note") {
          const updated = prompt(`Special note for ${cart[idx].name}:`, cart[idx].note || "");
          if (updated !== null) cart[idx].note = updated.trim();
        }
        saveCart();
        updateCartBar();
      });
    });
  }

  // Dine-In / Takeout Toggle
  document.querySelectorAll("button[data-ctype]").forEach((btn) => {
    btn.addEventListener("click", () => {
      custOrderType = btn.dataset.ctype;
      document.querySelectorAll("button[data-ctype]").forEach((b) => {
        b.classList.toggle("selected", b.dataset.ctype === custOrderType);
      });
      updateCartBar();
    });
  });

  // Submit QR Self-Order (All QR orders are paid in person at the counter — Cash, GCash, Maya, or Card)
  document.getElementById("submitQrOrderBtn").addEventListener("click", async () => {
    if (!isLiveOrderingEnabled() || cart.length === 0) return;

    const rawName = document.getElementById("custNameInput").value.trim();
    const customerName = rawName.slice(0, 80);
    if (!customerName) {
      alert("Please enter your Name so our team knows whose order this is.");
      document.getElementById("custNameInput").focus();
      return;
    }

    const standeePin = document.getElementById("custPinInput").value.trim();
    if (storeConfig.requirePin && !standeePin) {
      alert("Please enter the Cafe Standee Order Code shown on the QR standee.");
      document.getElementById("custPinInput").focus();
      return;
    }

    const subtotal = cart.reduce((s, c) => s + c.qty * c.unitPrice, 0);
    const total = subtotal;

    const btn = document.getElementById("submitQrOrderBtn");
    btn.disabled = true;
    btn.textContent = "📡 Sending to Counter Tablet...";

    try {
      const payload = {
        customerName,
        orderType: custOrderType,
        items: cart.map((c) => ({
          itemId: c.itemId,
          category: c.category || "",
          name: c.name,
          unitPrice: c.unitPrice,
          mods: c.mods || [],
          note: c.note || "",
          qty: c.qty
        })),
        subtotal,
        takeoutBoxes: 0,
        takeoutFee: 0,
        discount: 0,
        total,
        paymentMethod: "Pay at Counter",
        paymentRef: "",
        standeePin
      };

      const created = await Cloud.submitCustomerOrder(payload);
      localStorage.setItem(STORAGE_KEYS.CUST_NAME, customerName);
      localStorage.setItem(STORAGE_KEYS.ACTIVE_ORDER, created.id);

      trackedOrderData = created;
      posAckTimedOut = false;

      cart = [];
      saveCart();
      updateCartBar();
      document.getElementById("wishSheet").classList.remove("open");

      subscribeToTrackedOrder(created.id, true);
    } catch (err) {
      const msg = String(err && err.message ? err.message : err);
      if (/permission|insufficient/i.test(msg)) {
        alert(
          storeConfig.requirePin
            ? "Could not submit order — please double-check the Standee Order Code (or online ordering may have just paused)."
            : "Online ordering is currently paused — please show your order at the counter."
        );
      } else {
        alert("Could not submit order right now (" + msg + "). Please check your internet or order at the counter.");
      }
    } finally {
      btn.disabled = false;
      updateCartBar();
    }
  });

  // Live Order Status Tracker (with True 2-Way Counter Tablet Receipt Confirmation!)
  function subscribeToTrackedOrder(orderId, openModalImmediately) {
    trackedOrderId = orderId;
    if (unsubTracked) {
      unsubTracked();
      unsubTracked = null;
    }
    if (posAckWaitTimer) {
      clearTimeout(posAckWaitTimer);
      posAckWaitTimer = null;
    }
    posAckTimedOut = false;

    if (openModalImmediately) {
      renderPinnedTracker();
      renderTrackerModal();
      document.getElementById("trackerSheet").classList.add("open");
    }

    // If counter iPad hasn't written posReceivedAt within 8 seconds, switch UI honestly to "Show Screen at Counter"
    posAckWaitTimer = setTimeout(() => {
      if (trackedOrderData && trackedOrderData.id === orderId && trackedOrderData.status === "pending_verification" && !trackedOrderData.posReceivedAt) {
        posAckTimedOut = true;
        renderPinnedTracker();
        renderTrackerModal();
      }
    }, 8000);

    unsubTracked = Cloud.listenSingleOrder(orderId, (ord) => {
      // If document was hard-deleted on the server after existing, reflect removal immediately instead of freezing!
      if (!ord) {
        if (trackedOrderData && trackedOrderData.id === orderId) {
          trackedOrderData = Object.assign({}, trackedOrderData, {
            status: "declined",
            declineReason: "This order was removed at the counter. Please check with our staff or submit a new order.",
            cancelledAt: new Date().toISOString()
          });
        } else {
          // Stale order ID from an old cleared database — clean up local pointer
          localStorage.removeItem(STORAGE_KEYS.ACTIVE_ORDER);
          trackedOrderId = "";
          trackedOrderData = null;
          renderPinnedTracker();
          document.getElementById("trackerSheet").classList.remove("open");
          return;
        }
      } else {
        trackedOrderData = ord;
      }

      const activeOrd = trackedOrderData;
      if (activeOrd.posReceivedAt && lastAckedOrderId !== activeOrd.id) {
        lastAckedOrderId = activeOrd.id;
        posAckTimedOut = false;
        if (posAckWaitTimer) {
          clearTimeout(posAckWaitTimer);
          posAckWaitTimer = null;
        }
        if (navigator.vibrate) navigator.vibrate(70);
      }
      if (activeOrd.status !== "pending_verification" && posAckWaitTimer) {
        clearTimeout(posAckWaitTimer);
        posAckWaitTimer = null;
      }
      if (activeOrd.status === "ready" && lastNotifiedReadyId !== activeOrd.id) {
        lastNotifiedReadyId = activeOrd.id;
        Cloud.playChime("ready");
        if (navigator.vibrate) navigator.vibrate([180, 100, 220]);
      }

      // Immediately alert customer & surface tracker sheet when counter removes/declines/voids their order!
      const isRemovedStatus = activeOrd.status === "declined" || activeOrd.status === "voided";
      const cancelKey = `${activeOrd.id}:${activeOrd.status}:${activeOrd.declineReason || ""}`;
      if (isRemovedStatus && lastNotifiedCancelledKey !== cancelKey) {
        const hadPriorNonRemovedView = lastNotifiedCancelledKey !== "" || openModalImmediately || document.visibilityState === "visible";
        lastNotifiedCancelledKey = cancelKey;
        Cloud.playChime("cancelled");
        if (navigator.vibrate) navigator.vibrate([140, 80, 140]);
        if (hadPriorNonRemovedView) {
          document.getElementById("trackerSheet").classList.add("open");
        }
      }

      renderPinnedTracker();
      renderTrackerModal();
    });
  }

  function renderPinnedTracker() {
    const wrap = document.getElementById("pinnedTrackerWrap");
    const inner = document.getElementById("pinnedTrackerBtn");
    if (!trackedOrderData) {
      wrap.style.display = "none";
      return;
    }
    wrap.style.display = "block";
    const st = trackedOrderData.status;
    const isRemoved = st === "declined" || st === "voided";
    const isTabletAcked = Boolean(trackedOrderData.posReceivedAt) || st === "preparing" || st === "ready" || st === "completed";
    inner.classList.toggle("ready", !isRemoved && (st === "ready" || (st === "pending_verification" && isTabletAcked)));
    inner.classList.toggle("cancelled", isRemoved);

    const titleEl = document.getElementById("pinnedTrackerTitle");
    const subEl = document.getElementById("pinnedTrackerSub");
    const numStr = trackedOrderData.orderNumber ? `#${trackedOrderData.orderNumber} • ` : "";

    if (st === "pending_verification") {
      if (isTabletAcked) {
        titleEl.textContent = `✅ Received on Tablet — Pay at Counter`;
        subEl.textContent = `${trackedOrderData.customerName} • Pay ${formatPHP(trackedOrderData.total)} at counter to start prep`;
      } else if (posAckTimedOut) {
        titleEl.textContent = `⚠️ Please Show Screen at Counter`;
        subEl.textContent = `${trackedOrderData.customerName} • ${formatPHP(trackedOrderData.total)} (Waiting for counter tablet Wi-Fi)`;
      } else {
        titleEl.textContent = `📡 Ringing Counter Tablet...`;
        subEl.textContent = `${trackedOrderData.customerName} • Confirming receipt with counter iPad...`;
      }
    } else if (st === "preparing") {
      titleEl.textContent = `☕ ${numStr}Preparing Your Order!`;
      subEl.textContent = trackedOrderData.editedByPosAt
        ? `Updated at counter (${formatPHP(trackedOrderData.total)}) • Tap to view`
        : "Payment confirmed • Tap to view details";
    } else if (st === "ready") {
      titleEl.textContent = trackedOrderData.orderType === "Dine-In"
        ? `🔔 ${numStr}Your order is on its way to you!`
        : `🔔 ${numStr}Ready for pickup at the counter!`;
      subEl.textContent = "Tap to view receipt";
    } else if (st === "completed") {
      titleEl.textContent = `✅ ${numStr}Order Served — Enjoy!`;
      subEl.textContent = "Tap to view receipt or order another round";
    } else {
      titleEl.textContent = `✕ ${numStr}Order Removed at Counter`;
      subEl.textContent = (trackedOrderData.declineReason || "Tap to view reason or re-order") + " • Tap for options";
    }
  }

  function renderTrackerModal() {
    if (!trackedOrderData) return;
    const o = trackedOrderData;
    const st = o.status;
    const isRemoved = st === "declined" || st === "voided";
    const isTabletAcked = Boolean(o.posReceivedAt) || st === "preparing" || st === "ready" || st === "completed";
    const numStr = o.orderNumber ? `Order #${o.orderNumber} • ` : "";
    document.getElementById("trackerOrderMeta").textContent = `${numStr}${o.customerName} • ${o.orderType}`;

    // Toggle cancelled action buttons vs normal footer button
    const restoreBtn = document.getElementById("restoreCancelledCartBtn");
    const dismissBtn = document.getElementById("dismissCancelledOrderBtn");
    const anotherBtn = document.getElementById("orderAnotherRoundBtn");
    if (restoreBtn) restoreBtn.style.display = isRemoved && Array.isArray(o.items) && o.items.length > 0 ? "block" : "none";
    if (dismissBtn) dismissBtn.style.display = isRemoved ? "inline-flex" : "none";
    if (anotherBtn) anotherBtn.style.display = isRemoved ? "none" : "block";

    let headline = "";
    let message = "";
    let cardClass = st;
    if (st === "pending_verification") {
      if (isTabletAcked) {
        const ackTime = o.posReceivedAt
          ? new Date(o.posReceivedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
          : "";
        cardClass = "ready";
        headline = "✅ Confirmed on Counter Tablet!";
        message = `Our counter iPad received your order${ackTime ? ` at <strong>${escapeHtml(ackTime)}</strong>` : ""}! Please proceed to the counter and pay <strong>${formatPHP(o.total)}</strong> under <strong>${escapeHtml(o.customerName)}</strong> (Cash, GCash, or E-Wallet) to start prep.`;
      } else if (posAckTimedOut) {
        headline = "⚠️ Saved Online — Show Screen at Counter";
        message = `Your order is saved in the cloud, but our counter tablet hasn't confirmed receipt yet (tablet screen may be asleep or Wi-Fi busy). <strong>Please show this Order Summary below to our cashier at the counter</strong> under <strong>${escapeHtml(o.customerName)}</strong>!`;
      } else {
        headline = "📡 Sent — Ringing Counter Tablet...";
        message = `Saved online! Waiting a moment for our counter iPad to confirm receipt of your order for <strong>${escapeHtml(o.customerName)}</strong> (<strong>${formatPHP(o.total)}</strong>)...`;
      }
    } else if (st === "preparing") {
      headline = "☕ Preparing Your Order";
      message = "Payment verified! Our baristas and kitchen are preparing your food & drinks now.";
    } else if (st === "ready") {
      headline = "🔔 Order Ready!";
      message = o.orderType === "Dine-In"
        ? "<strong>Your order is on its way to you!</strong> Sit tight, our staff is delivering it now."
        : "<strong>Your order is ready for pickup at the counter!</strong>";
    } else if (st === "completed") {
      headline = "✅ Order Served";
      message = "Thank you for hanging out at Tambayan Cafe! Enjoy your order.";
    } else {
      cardClass = "declined";
      const cancelTime = o.cancelledAt || o.updatedAt
        ? new Date(o.cancelledAt || o.updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
        : "";
      headline = st === "voided" ? "✕ Order Cancelled / Voided at Counter" : "✕ Order Removed at Counter";
      message = `<strong>Reason:</strong> ${escapeHtml(o.declineReason || "Removed at the counter — please check with our staff.")}${cancelTime ? `<div style="font-size:12px;opacity:0.85;margin-top:5px;">Updated at ${escapeHtml(cancelTime)} • You can put your items back in your cart below to edit &amp; resubmit.</div>` : ""}`;
    }

    const s1Done = !isRemoved && isTabletAcked;
    const s2Done = st === "preparing" || st === "ready" || st === "completed";
    const s3Done = st === "ready" || st === "completed";
    const step1Label = isRemoved
      ? "✕ Removed"
      : (isTabletAcked ? "✓ 1. On Tablet" : (posAckTimedOut ? "1. Show Cashier" : "1. Ringing..."));

    const editedTag = !isRemoved && o.editedByPosAt
      ? `<span style="display:inline-block;margin-left:6px;font-size:11px;font-weight:800;padding:2px 8px;border-radius:999px;background:#eef6ff;color:#1e40af;">✏️ Updated by Counter</span>`
      : "";

    const itemsHtml = (o.items || []).map((it) => {
      const qty = Math.max(1, Number(it.qty) || 1);
      const servedQty = typeof it.servedQty === "number"
        ? Math.max(0, Math.min(qty, Math.floor(it.servedQty)))
        : (it.served ? qty : 0);
      const servedTag = isRemoved
        ? ""
        : servedQty >= qty
        ? `<span style="display:inline-block;margin-left:6px;font-size:11px;font-weight:800;padding:1px 7px;border-radius:999px;background:var(--green-bg);color:var(--green);">✓ Served</span>`
        : servedQty > 0
        ? `<span style="display:inline-block;margin-left:6px;font-size:11px;font-weight:800;padding:1px 7px;border-radius:999px;background:var(--amber-bg);color:#854d0e;">${servedQty}/${qty} Served</span>`
        : "";
      const mods = [...(it.mods || []), it.note ? `Note: ${it.note}` : ""].filter(Boolean).join(" • ");
      const strikeStyle = isRemoved ? "text-decoration:line-through;opacity:0.65;" : "";
      return `<div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px dashed var(--border);font-size:14px;">
        <div style="${strikeStyle}">
          <strong>${qty}x ${escapeHtml(it.name)}</strong>${servedTag}
          ${mods ? `<div style="font-size:12px;color:var(--muted);">${escapeHtml(mods)}</div>` : ""}
        </div>
        <span style="font-weight:700;${strikeStyle}">${formatPHP(it.unitPrice * qty)}</span>
      </div>`;
    }).join("");

    document.getElementById("trackerBody").innerHTML = `
      <div class="step-card ${escapeHtml(cardClass)}">
        <div style="font-size:19px;font-weight:900;margin-bottom:6px;">${headline}</div>
        <div style="font-size:13.5px;line-height:1.45;">${message}</div>
      </div>

      <div class="progress-dots">
        <div class="p-step ${s1Done ? "done ready-step" : ""}" style="${isRemoved ? "background:var(--red);color:#fff;" : ""}">${escapeHtml(step1Label)}</div>
        <div class="p-step ${s2Done ? "done" : ""}">2. Preparing</div>
        <div class="p-step ${s3Done ? "done ready-step" : ""}">3. Ready!</div>
      </div>

      <div style="background:var(--cream);border:1px solid var(--border);border-radius:12px;padding:12px 14px;">
        <div style="font-weight:800;font-size:13px;color:var(--muted);text-transform:uppercase;margin-bottom:6px;">Order Summary${editedTag}</div>
        ${itemsHtml}
        ${o.takeoutFee > 0 ? `<div style="display:flex;justify-content:space-between;padding-top:8px;font-size:13px;color:var(--caramel-dark);font-weight:700;"><span>📦 Takeout Boxes (${o.takeoutBoxes || Math.round(o.takeoutFee / 10)} × ₱10)</span><span>+${formatPHP(o.takeoutFee)}</span></div>` : ""}
        ${o.discount > 0 ? `<div style="display:flex;justify-content:space-between;padding-top:8px;font-size:13px;color:var(--green);"><span>Discount</span><span>-${formatPHP(o.discount)}</span></div>` : ""}
        <div style="display:flex;justify-content:space-between;padding-top:10px;font-size:17px;font-weight:900;color:${isRemoved ? "var(--red)" : "var(--espresso)"};">
          <span>${isRemoved ? "Cancelled Order" : `Total (${escapeHtml(o.paymentMethod)})`}</span>
          <span style="${isRemoved ? "text-decoration:line-through;" : ""}">${formatPHP(o.total)}</span>
        </div>
      </div>
    `;
  }

  // UI Event Bindings
  const qrSearchInput = document.getElementById("qrSearch");
  const qrSearchClearBtn = document.getElementById("qrSearchClear");
  qrSearchInput.addEventListener("input", (e) => {
    query = e.target.value;
    qrSearchClearBtn.style.display = query ? "inline-flex" : "none";
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      if (query.trim() && activeCat !== "all") {
        activeCat = "all";
        const barEl = document.getElementById("qrCatBar");
        if (barEl) barEl.scrollLeft = 0;
      }
      scheduleMenuRefresh(true);
    }, 75);
  });
  qrSearchClearBtn.addEventListener("click", () => {
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    qrSearchInput.value = "";
    query = "";
    qrSearchClearBtn.style.display = "none";
    scheduleMenuRefresh(true);
    qrSearchInput.focus();
  });

  document.getElementById("wishBar").addEventListener("click", () => {
    renderCartItems();
    document.getElementById("wishSheet").classList.add("open");
  });
  document.getElementById("closeWishSheet").addEventListener("click", () => {
    document.getElementById("wishSheet").classList.remove("open");
  });
  document.getElementById("closeViewOnlyBtn").addEventListener("click", () => {
    document.getElementById("wishSheet").classList.remove("open");
  });
  document.getElementById("clearWishBtn").addEventListener("click", () => {
    cart = [];
    saveCart();
    updateCartBar();
  });

  document.getElementById("pinnedTrackerBtn").addEventListener("click", () => {
    renderTrackerModal();
    document.getElementById("trackerSheet").classList.add("open");
  });
  document.getElementById("closeTrackerSheet").addEventListener("click", () => {
    document.getElementById("trackerSheet").classList.remove("open");
  });
  function clearTrackedCancelledOrder() {
    if (unsubTracked) {
      unsubTracked();
      unsubTracked = null;
    }
    if (posAckWaitTimer) {
      clearTimeout(posAckWaitTimer);
      posAckWaitTimer = null;
    }
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_ORDER);
    trackedOrderId = "";
    trackedOrderData = null;
    renderPinnedTracker();
    document.getElementById("trackerSheet").classList.remove("open");
  }

  document.getElementById("dismissCancelledOrderBtn").addEventListener("click", () => {
    clearTrackedCancelledOrder();
  });

  document.getElementById("restoreCancelledCartBtn").addEventListener("click", () => {
    if (trackedOrderData && Array.isArray(trackedOrderData.items)) {
      trackedOrderData.items.forEach((it) => {
        const mods = Array.isArray(it.mods) ? it.mods : [];
        const note = it.note || "";
        const qty = Math.max(1, Number(it.qty) || 1);
        const unitPrice = Number(it.unitPrice) || 0;
        const sig = `${it.itemId || it.name}::${mods.join("|")}::${note}`;
        const existing = cart.find((c) => c.sig === sig);
        if (existing) {
          existing.qty += qty;
        } else {
          cart.push({
            sig,
            itemId: it.itemId || "",
            category: it.category || "",
            name: it.name,
            unitPrice,
            mods,
            note,
            qty
          });
        }
      });
      saveCart();
      updateCartBar();
    }
    clearTrackedCancelledOrder();
    renderCartItems();
    document.getElementById("wishSheet").classList.add("open");
  });

  document.getElementById("orderAnotherRoundBtn").addEventListener("click", () => {
    document.getElementById("trackerSheet").classList.remove("open");
  });

  // Init
  (function initVersionBadges() {
    const ver = window.TAMBAYAN_APP_VERSION || "v1.28";
    document.querySelectorAll("[data-app-version]").forEach((el) => {
      el.textContent = ver;
      el.addEventListener("click", () => {
        el.textContent = "checking...";
        const finish = () => {
          setTimeout(() => {
            el.textContent = `${ver} ok`;
            setTimeout(() => {
              el.textContent = ver;
            }, 1600);
          }, 600);
        };
        if ("serviceWorker" in navigator) {
          navigator.serviceWorker.getRegistration().then((reg) => (reg ? reg.update() : null)).then(finish).catch(finish);
        } else {
          finish();
        }
      });
    });
  })();
  if (IS_MOCK) {
    const mockBanner = document.createElement("div");
    mockBanner.className = "mock-qr-banner";
    mockBanner.innerHTML = `
      <span>🧪 <strong>MOCK CUSTOMER MENU</strong> — Showing Best Sellers per category from sample Google Sheets data</span>
      <a href="index.html?mock=1">🧾 Open Mock POS Register &rarr;</a>
    `;
    document.body.insertBefore(mockBanner, document.body.firstChild);
    window.addEventListener("storage", () => {
      items = loadFallbackMenu();
      bestSellerInfo = computeCustomerBestSellers();
      renderCategoryBar();
      renderMenu();
    });
  }
  if (window.applyTambayanCustomCategories && storeConfig.customCategories) {
    window.applyTambayanCustomCategories(storeConfig.customCategories);
  }
  renderCategoryBar();
  renderMenu();
  updateOrderingModeUI();
  initCloud();
})();
