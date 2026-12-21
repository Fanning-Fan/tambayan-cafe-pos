// Tambayan Cafe - Phase 2 Customer QR Menu, Self-Ordering & Live Order Tracker

(function () {
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!refreshing) {
        refreshing = true;
        window.location.reload();
      }
    });
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").then((reg) => {
        reg.update().catch(() => {});
      }).catch(() => {});
    });
  }

  const STORAGE_KEYS = {
    CART: "tambayan_cust_cart_v2",
    ACTIVE_ORDER: "tambayan_cust_active_order_v2",
    CUST_NAME: "tambayan_cust_name_v2"
  };

  const CATEGORY_NOTES = {
    "classic-coffee": "Available Hot or Iced at the same price.",
    "coffee-specials": "Available Hot or Iced at the same price.",
    "milk-cloud": "Sweet, flavored milk topped with a rich, salted cold foam — ₱99 each.",
    "wings": "Wing Flavors: Buffalo • Garlic Parmesan Cheese • Yangneom • Smoky BBQ • Salted Egg • Honey Sriracha. Combo Drinks: Cucumber or Iced Lemon Tea."
  };

  const Cloud = window.TambayanCloud || { isConfigured: false };

  let items = loadFallbackMenu();
  let storeConfig = {
    qrOrderingOpen: true,
    requirePin: false,
    ewalletLabel: "GCash / QR Ph",
    ewalletAccountName: "Tambayan Cafe",
    ewalletNumber: "",
    ewalletQrDataUrl: ""
  };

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

  function loadFallbackMenu() {
    try {
      const saved = localStorage.getItem("tambayan_menu_v1");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return window.TAMBAYAN_DEFAULT_MENU || [];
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
        // Auto-select Cash when no GCash details are configured yet, otherwise GCash
        const hasEwallet = Boolean(storeConfig.ewalletNumber || storeConfig.ewalletQrDataUrl);
        selectCustomerPayMethod(hasEwallet ? "GCash" : "Cash");
      } else {
        // Before staff unlock POS for the first time, allow ordering right away (Cash default)
        storeConfig.qrOrderingOpen = true;
        selectCustomerPayMethod("Cash");
      }
      updateOrderingModeUI();
    });

    Cloud.listenMenu((remoteItems) => {
      if (Array.isArray(remoteItems) && remoteItems.length > 0) {
        items = remoteItems;
        renderMenu();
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

    // Update E-Wallet details
    const ewLabel = storeConfig.ewalletLabel || "GCash / QR Ph";
    document.getElementById("payGcashBtn").textContent = "📱 " + ewLabel;

    let accHtml = "";
    if (storeConfig.ewalletAccountName) {
      accHtml += `<div>Account: <strong>${escapeHtml(storeConfig.ewalletAccountName)}</strong></div>`;
    }
    if (storeConfig.ewalletNumber) {
      accHtml += `<div style="margin-top:4px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span>Number: <strong id="ewalletNumText">${escapeHtml(storeConfig.ewalletNumber)}</strong></span>
        <button type="button" class="btn-outline" id="copyGcashNumBtn" style="padding:4px 9px;font-size:12px;">📋 Copy Number</button>
      </div>`;
    }
    if (!storeConfig.ewalletNumber && !storeConfig.ewalletQrDataUrl) {
      accHtml += `<div style="color:var(--muted);">Ask staff for our ${escapeHtml(ewLabel)} QR at the counter or choose Cash at Counter.</div>`;
    }
    document.getElementById("gcashAccountDetails").innerHTML = accHtml;

    const copyBtn = document.getElementById("copyGcashNumBtn");
    if (copyBtn) {
      copyBtn.addEventListener("click", () => {
        navigator.clipboard.writeText(storeConfig.ewalletNumber).then(() => {
          copyBtn.textContent = "✓ Copied!";
          setTimeout(() => { copyBtn.textContent = "📋 Copy Number"; }, 1800);
        }).catch(() => {});
      });
    }

    const qrWrap = document.getElementById("gcashQrImgWrap");
    if (storeConfig.ewalletQrDataUrl) {
      qrWrap.style.display = "block";
      document.getElementById("gcashQrImg").src = storeConfig.ewalletQrDataUrl;
      document.getElementById("downloadGcashQrLink").href = storeConfig.ewalletQrDataUrl;
    } else {
      qrWrap.style.display = "none";
    }

    updateCartBar();
  }

  // Category & Menu Rendering
  function renderCategoryBar() {
    const bar = document.getElementById("qrCatBar");
    bar.innerHTML = window.TAMBAYAN_CATEGORIES.map((c) => {
      const cls = c.id === activeCat ? "cat-chip active" : "cat-chip";
      return `<button class="${cls}" data-cat="${c.id}">${c.icon} ${escapeHtml(c.name)}</button>`;
    }).join("");

    bar.querySelectorAll(".cat-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeCat = btn.dataset.cat;
        renderCategoryBar();
        renderMenu();
      });
    });
  }

  function renderMenu() {
    const container = document.getElementById("qrMenuContainer");
    const q = query.trim().toLowerCase();
    const catsToShow = window.TAMBAYAN_CATEGORIES.filter(
      (c) => c.id !== "all" && (activeCat === "all" || c.id === activeCat)
    );

    let html = "";
    catsToShow.forEach((cat) => {
      const catItems = items.filter((it) => {
        if (it.category !== cat.id) return false;
        if (q && !it.name.toLowerCase().includes(q) && !(it.desc || "").toLowerCase().includes(q)) return false;
        return true;
      });
      if (catItems.length === 0) return;

      const note = CATEGORY_NOTES[cat.id];
      html += `<section class="cat-section">
        <div class="cat-heading">
          <h2>${cat.icon} ${escapeHtml(cat.name)}</h2>
          <span style="font-size:12px;color:var(--muted);">${catItems.length} items</span>
        </div>
        ${note ? `<div class="cat-note">${escapeHtml(note)}</div>` : ""}
        ${catItems.map((it) => {
          const hotIced = it.modifiers && it.modifiers.includes("temp") ? "Hot / Iced" : "";
          const subText = [hotIced, it.desc || ""].filter(Boolean).join(" • ");
          const alcoholTag = isAlcoholItem(it) ? `<span class="menu-badge age18">18+ ID Checked</span>` : "";
          return `
            <div class="menu-card ${it.available ? "" : "sold-out"}">
              <div class="menu-info">
                <div class="menu-title-row">
                  <span class="menu-name">${escapeHtml(it.name)}</span>
                  ${!it.available ? `<span class="menu-badge soldout">Sold Out</span>` : it.badge ? `<span class="menu-badge">${escapeHtml(it.badge)}</span>` : ""}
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
        }).join("")}
      </section>`;
    });

    container.innerHTML = html || `<div style="text-align:center;padding:48px 16px;color:var(--muted);">No items match "${escapeHtml(query)}".</div>`;

    container.querySelectorAll("button[data-add]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = items.find((x) => x.id === btn.dataset.add);
        if (!item || !item.available) return;
        if (item.modifiers && item.modifiers.length > 0) {
          openCustomerModModal(item);
        } else {
          addCartItem(item, [], 0, "", 1);
        }
      });
    });
  }

  // Customer Item Modifier Sheet
  function openCustomerModModal(item) {
    modItem = item;
    modSelections = {};
    modQty = 1;
    modNote = "";

    item.modifiers.forEach((gId) => {
      const grp = window.TAMBAYAN_MODIFIER_GROUPS[gId];
      if (!grp) return;
      if (grp.type === "single") {
        modSelections[gId] = grp.defaultOption ? [grp.defaultOption] : [grp.options[0].name];
      } else {
        modSelections[gId] = grp.min > 0 ? [grp.options[0].name] : [];
      }
    });

    document.getElementById("custModTitle").textContent = `${item.name} (${formatPHP(item.price)})`;
    renderCustomerModBody();
    document.getElementById("custModSheet").classList.add("open");
  }

  function renderCustomerModBody() {
    const body = document.getElementById("custModBody");
    let html = "";

    modItem.modifiers.forEach((gId) => {
      const grp = window.TAMBAYAN_MODIFIER_GROUPS[gId];
      if (!grp) return;
      const sel = modSelections[gId] || [];
      html += `<div>
        <label class="field-label">${escapeHtml(grp.label)}</label>
        <div class="mod-grid">
          ${grp.options.map((opt) => {
            const isSel = sel.includes(opt.name);
            const extra = opt.price > 0 ? ` (+₱${opt.price})` : "";
            return `<button type="button" class="mod-btn ${isSel ? "selected" : ""}" data-grp="${gId}" data-opt="${escapeHtml(opt.name)}">${escapeHtml(opt.name)}${extra}</button>`;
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

    body.querySelectorAll(".mod-btn").forEach((b) => {
      b.addEventListener("click", () => {
        const gId = b.dataset.grp;
        const optName = b.dataset.opt;
        const grp = window.TAMBAYAN_MODIFIER_GROUPS[gId];
        modNote = document.getElementById("cModNote").value;

        if (grp.type === "single") {
          modSelections[gId] = [optName];
        } else {
          let arr = modSelections[gId] || [];
          if (arr.includes(optName)) {
            if (arr.length > (grp.min || 0)) arr = arr.filter((x) => x !== optName);
          } else if (!grp.max || arr.length < grp.max) {
            arr = [...arr, optName];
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

    modItem.modifiers.forEach((gId) => {
      const grp = window.TAMBAYAN_MODIFIER_GROUPS[gId];
      if (!grp) return;
      (modSelections[gId] || []).forEach((cName) => {
        const opt = grp.options.find((o) => o.name === cName);
        if (opt) {
          modLabels.push(opt.price > 0 ? `${cName} (+₱${opt.price})` : cName);
          extra += opt.price;
        }
      });
    });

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

    const countEl = document.getElementById("wishCount");
    if (countEl) countEl.textContent = count;
    document.getElementById("wishTotal").textContent = formatPHP(total);
    document.getElementById("sheetGrandTotal").textContent = formatPHP(total);
    document.getElementById("gcashExactAmt").textContent = formatPHP(total);
    document.getElementById("submitQrOrderBtn").textContent = `🚀 Submit Order — ${formatPHP(total)}`;

    const hasAlcohol = cart.some((c) => isAlcoholItem(c));
    document.getElementById("alcoholCheckoutNotice").style.display = hasAlcohol ? "block" : "none";

    bar.classList.toggle("visible", count > 0);
    if (count === 0) document.getElementById("wishSheet").classList.remove("open");
    renderCartItems();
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

  // Dine-In / Takeout & Payment Method Toggles
  document.querySelectorAll("button[data-ctype]").forEach((btn) => {
    btn.addEventListener("click", () => {
      custOrderType = btn.dataset.ctype;
      document.querySelectorAll("button[data-ctype]").forEach((b) => {
        b.classList.toggle("selected", b.dataset.ctype === custOrderType);
      });
      document.getElementById("spotNoteWrap").style.display = custOrderType === "Dine-In" ? "block" : "none";
    });
  });

  function selectCustomerPayMethod(method) {
    custPayMethod = method;
    document.querySelectorAll("button[data-cpay]").forEach((b) => {
      b.classList.toggle("selected", b.dataset.cpay === custPayMethod);
    });
    document.getElementById("gcashPayBox").style.display = custPayMethod === "GCash" ? "block" : "none";
    document.getElementById("cashPayBox").style.display = custPayMethod === "Cash" ? "block" : "none";
  }

  document.querySelectorAll("button[data-cpay]").forEach((btn) => {
    btn.addEventListener("click", () => selectCustomerPayMethod(btn.dataset.cpay));
  });

  // Submit QR Self-Order
  document.getElementById("submitQrOrderBtn").addEventListener("click", async () => {
    if (!isLiveOrderingEnabled() || cart.length === 0) return;

    const customerName = document.getElementById("custNameInput").value.trim();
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

    const paymentRef = custPayMethod === "GCash" ? document.getElementById("gcashRefInput").value.trim() : "";
    if (custPayMethod === "GCash" && paymentRef.length < 4) {
      alert("Please enter at least the last 4 digits of your GCash / QR Ph Reference Number (or choose Cash at Counter).");
      document.getElementById("gcashRefInput").focus();
      return;
    }

    const total = cart.reduce((s, c) => s + c.qty * c.unitPrice, 0);
    const spotNote = custOrderType === "Dine-In" ? document.getElementById("custSpotInput").value.trim() : "";

    const btn = document.getElementById("submitQrOrderBtn");
    btn.disabled = true;
    btn.textContent = "Sending Order...";

    try {
      const payload = {
        customerName,
        orderType: custOrderType,
        spotNote,
        items: cart.map((c) => ({
          itemId: c.itemId,
          name: c.name,
          unitPrice: c.unitPrice,
          mods: c.mods || [],
          note: c.note || "",
          qty: c.qty
        })),
        subtotal: total,
        discount: 0,
        total,
        paymentMethod: custPayMethod === "GCash" ? (storeConfig.ewalletLabel || "GCash") : "Cash",
        paymentRef,
        standeePin
      };

      const created = await Cloud.submitCustomerOrder(payload);
      localStorage.setItem(STORAGE_KEYS.CUST_NAME, customerName);
      localStorage.setItem(STORAGE_KEYS.ACTIVE_ORDER, created.id);

      cart = [];
      saveCart();
      document.getElementById("gcashRefInput").value = "";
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

  // Live Order Status Tracker
  function subscribeToTrackedOrder(orderId, openModalImmediately) {
    trackedOrderId = orderId;
    if (unsubTracked) {
      unsubTracked();
      unsubTracked = null;
    }
    if (openModalImmediately) {
      document.getElementById("trackerSheet").classList.add("open");
    }

    unsubTracked = Cloud.listenSingleOrder(orderId, (ord) => {
      if (!ord) return;
      if (ord.status === "ready" && lastNotifiedReadyId !== ord.id) {
        lastNotifiedReadyId = ord.id;
        Cloud.playChime("ready");
        if (navigator.vibrate) navigator.vibrate([180, 100, 220]);
      }
      trackedOrderData = ord;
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
    inner.classList.toggle("ready", st === "ready");

    const titleEl = document.getElementById("pinnedTrackerTitle");
    const subEl = document.getElementById("pinnedTrackerSub");
    const numStr = trackedOrderData.orderNumber ? `#${trackedOrderData.orderNumber} • ` : "";

    if (st === "pending_verification") {
      titleEl.textContent = `⏳ ${trackedOrderData.customerName} — Waiting for Verification`;
      subEl.textContent = trackedOrderData.paymentMethod === "Cash"
        ? `Please pay ${formatPHP(trackedOrderData.total)} at the counter to start prep`
        : `Checking ${trackedOrderData.paymentMethod} Ref #${trackedOrderData.paymentRef}...`;
    } else if (st === "preparing") {
      titleEl.textContent = `☕ ${numStr}Preparing Your Order!`;
      subEl.textContent = "Payment confirmed • Tap to view details";
    } else if (st === "ready") {
      titleEl.textContent = trackedOrderData.orderType === "Dine-In"
        ? `🔔 ${numStr}Your order is on its way to you!`
        : `🔔 ${numStr}Ready for pickup at the counter!`;
      subEl.textContent = "Tap to view receipt";
    } else if (st === "completed") {
      titleEl.textContent = `✅ ${numStr}Order Served — Enjoy!`;
      subEl.textContent = "Tap to view receipt or order another round";
    } else {
      titleEl.textContent = `✕ Order Cancelled / Declined`;
      subEl.textContent = trackedOrderData.declineReason || "Please check with staff at the counter";
    }
  }

  function renderTrackerModal() {
    if (!trackedOrderData) return;
    const o = trackedOrderData;
    const st = o.status;
    const numStr = o.orderNumber ? `Order #${o.orderNumber} • ` : "";
    document.getElementById("trackerOrderMeta").textContent = `${numStr}${o.customerName} • ${o.orderType}`;

    let headline = "";
    let message = "";
    if (st === "pending_verification") {
      headline = "⏳ Waiting for Cashier Verification";
      message = o.paymentMethod === "Cash"
        ? `Please pay <strong>${formatPHP(o.total)}</strong> under <strong>${escapeHtml(o.customerName)}</strong> at the counter so we can start preparing your order!`
        : `We received your order! Verifying your <strong>${escapeHtml(o.paymentMethod)}</strong> payment (Ref: <strong>${escapeHtml(o.paymentRef)}</strong>)...`;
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
      headline = "✕ Order Not Confirmed";
      message = escapeHtml(o.declineReason || "Please check with our staff at the counter.");
    }

    const s1Done = st !== "declined" && st !== "voided";
    const s2Done = st === "preparing" || st === "ready" || st === "completed";
    const s3Done = st === "ready" || st === "completed";

    const itemsHtml = (o.items || []).map((it) => {
      const mods = [...(it.mods || []), it.note ? `Note: ${it.note}` : ""].filter(Boolean).join(" • ");
      return `<div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px dashed var(--border);font-size:14px;">
        <div>
          <strong>${it.qty}x ${escapeHtml(it.name)}</strong>
          ${mods ? `<div style="font-size:12px;color:var(--muted);">${escapeHtml(mods)}</div>` : ""}
        </div>
        <span style="font-weight:700;">${formatPHP(it.unitPrice * it.qty)}</span>
      </div>`;
    }).join("");

    document.getElementById("trackerBody").innerHTML = `
      <div class="step-card ${escapeHtml(st)}">
        <div style="font-size:19px;font-weight:900;margin-bottom:6px;">${headline}</div>
        <div style="font-size:13.5px;line-height:1.45;">${message}</div>
      </div>

      <div class="progress-dots">
        <div class="p-step ${s1Done ? "done" : ""}">1. Sent</div>
        <div class="p-step ${s2Done ? "done" : ""}">2. Preparing</div>
        <div class="p-step ${s3Done ? "done ready-step" : ""}">3. Ready!</div>
      </div>

      <div style="background:var(--cream);border:1px solid var(--border);border-radius:12px;padding:12px 14px;">
        <div style="font-weight:800;font-size:13px;color:var(--muted);text-transform:uppercase;margin-bottom:6px;">Order Summary</div>
        ${itemsHtml}
        ${o.discount > 0 ? `<div style="display:flex;justify-content:space-between;padding-top:8px;font-size:13px;color:var(--green);"><span>Discount</span><span>-${formatPHP(o.discount)}</span></div>` : ""}
        <div style="display:flex;justify-content:space-between;padding-top:10px;font-size:17px;font-weight:900;color:var(--espresso);">
          <span>Total (${escapeHtml(o.paymentMethod)})</span>
          <span>${formatPHP(o.total)}</span>
        </div>
      </div>
    `;
  }

  // UI Event Bindings
  document.getElementById("qrSearch").addEventListener("input", (e) => {
    query = e.target.value;
    renderMenu();
  });

  document.getElementById("wishBar").addEventListener("click", () => {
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
  document.getElementById("orderAnotherRoundBtn").addEventListener("click", () => {
    document.getElementById("trackerSheet").classList.remove("open");
  });

  // Init
  renderCategoryBar();
  renderMenu();
  updateOrderingModeUI();
  initCloud();
})();
