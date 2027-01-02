// Tambayan Cafe - Offline-First + Phase 2 Live QR Self-Ordering Tablet POS
// Compatible with iPadOS 16.7 Safari & Samsung/Android Chrome

(function () {
  const IS_MOCK = Boolean(window.TAMBAYAN_IS_MOCK);
  const KEY_PREFIX = IS_MOCK ? "tambayan_mock_" : "tambayan_";
  const STORAGE_KEYS = {
    MENU: KEY_PREFIX + "menu_v1",
    ORDERS: KEY_PREFIX + "orders_v1",
    COUNTER: KEY_PREFIX + "order_seq_v1",
    QR_URL: KEY_PREFIX + "qr_url_v1",
    STORE_CFG: KEY_PREFIX + "store_cfg_v1",
    SHEETS_CFG: KEY_PREFIX + "sheets_cfg_v1",
    SHEETS_SYNC_MAP: KEY_PREFIX + "sheets_synced_v1",
    CLOUD_SYNC_MAP: KEY_PREFIX + "cloud_synced_v1",
    SHEETS_META: KEY_PREFIX + "sheets_meta_v1",
    SHEETS_BEST: KEY_PREFIX + "sheets_bestsellers_v1",
    MOCK_BEST_SYNC: "tambayan_mock_bestsellers_v1",
    SCREEN_LIFT: "tambayan_screen_lift_v1"
  };

  const ROUTINE_HEARTBEAT_MS = 20 * 1000;       // Check every 20s for unsynced orders or recovered ISP signal
  const ROUTINE_FULL_SYNC_MS = 10 * 60 * 1000;  // Lightweight 2-way reconciliation every 10 min on stable Wi-Fi/data
  const WAKE_FULL_SYNC_MS = 5 * 60 * 1000;      // Lightweight 2-way reconciliation on iPad wake if >= 5 min
  const FETCH_TIMEOUT_MS = 25 * 1000;           // Prevent stalled Wi-Fi packets from ever wedging future syncs

  const isLocalDevHost = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  let pendingSwReload = false;
  function trySafeSwReload() {
    if (!pendingSwReload) return;
    const custInp = document.getElementById("customerNameInput");
    const typingCustName = Boolean(custInp && custInp.value && custInp.value.trim().length > 0);
    const focusedInput = typeof isEditableInput === "function" && isEditableInput(document.activeElement);
    const syncBusy = Boolean(
      (typeof sheetsSyncInFlight !== "undefined" && sheetsSyncInFlight) ||
      (typeof cloudBatchPushInFlight !== "undefined" && cloudBatchPushInFlight)
    );
    const hasActiveWork =
      (Array.isArray(cart) && cart.length > 0) ||
      Boolean(editingQrOrder) ||
      typingCustName ||
      focusedInput ||
      syncBusy ||
      Boolean(document.querySelector(".modal-backdrop.open"));
    if (!hasActiveWork) {
      pendingSwReload = false;
      window.location.reload();
    }
  }
  if (!IS_MOCK && !isLocalDevHost && "serviceWorker" in navigator && location.protocol.startsWith("http")) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!refreshing) {
        refreshing = true;
        pendingSwReload = true;
        trySafeSwReload();
        setInterval(trySafeSwReload, 4000);
      }
    });
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").then((reg) => {
        reg.update().catch(() => {});
        setInterval(() => reg.update().catch(() => {}), 45000);
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") reg.update().catch(() => {});
        });
      }).catch(() => {});
    });
  }

  const Cloud = window.TambayanCloud || { isConfigured: false };

  // State
  let menuItems = loadMenu();
  let orders = loadOrders();
  let storeConfig = loadLocalStoreConfig();
  if (window.applyTambayanCustomCategories) window.applyTambayanCustomCategories(storeConfig.customCategories);
  let sheetsConfig = loadLocalSheetsConfig();
  let sheetsBestSellers = loadSheetsBestSellers();
  let bestSellerInfo = { byCategory: {}, bestSellerIds: {}, isBestSeller: () => false };
  let lastCloudPushedBestSellersJson = "";
  let selectedCategory = "all";
  let searchQuery = "";
  let orderType = "Dine-In";
  let cart = [];
  let takeoutBoxes = 0;
  let takeoutBoxesManual = false;
  let showCompletedOrders = false;
  let screenLiftSetting = loadScreenLiftSetting();

  function loadScreenLiftSetting() {
    try {
      const val = localStorage.getItem(STORAGE_KEYS.SCREEN_LIFT);
      if (val && ["auto", "0", "32", "64", "92", "120"].includes(val)) return val;
    } catch (e) {}
    return "auto";
  }

  function isInstalledStandaloneApp() {
    try {
      if (window.navigator.standalone === true) return true;
      if (window.matchMedia && (window.matchMedia("(display-mode: standalone)").matches || window.matchMedia("(display-mode: fullscreen)").matches || window.matchMedia("(display-mode: minimal-ui)").matches)) {
        return true;
      }
    } catch (e) {}
    return false;
  }

  function isAndroidOrSamsungTouchDevice() {
    const ua = navigator.userAgent || "";
    const hasTouch = (navigator.maxTouchPoints || 0) > 0 || ("ontouchstart" in window);
    if (!hasTouch) return false;
    if (/Android|SamsungBrowser/i.test(ua)) return true;
    // Chrome on Samsung/Android tablets (>10") uses a Desktop "X11; Linux x86_64" UA by default
    if (/Linux/i.test(ua) && !/Windows|Macintosh|iPad|iPhone/i.test(ua)) return true;
    return false;
  }

  function computeEffectiveBottomLiftPx() {
    if (screenLiftSetting !== "auto") {
      return Math.max(0, Number(screenLiftSetting) || 0);
    }
    // Installed standalone PWA on Samsung / Android tablets runs edge-to-edge behind the system nav/taskbar
    if (isInstalledStandaloneApp() && isAndroidOrSamsungTouchDevice()) {
      return 64;
    }
    return 0;
  }

  function isEditableInput(el) {
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toUpperCase();
    if (tag === "TEXTAREA") return !el.disabled && !el.readOnly;
    if (tag === "INPUT") {
      const t = (el.type || "text").toLowerCase();
      const nonKeyboard = [
        "button", "checkbox", "radio", "range", "file", "submit", "reset",
        "color", "hidden", "image", "date", "time", "datetime-local", "month", "week"
      ];
      return !nonKeyboard.includes(t) && !el.disabled && !el.readOnly;
    }
    return el.isContentEditable === true;
  }

  function isVirtualKeyboardOpen() {
    if (document.documentElement.classList.contains("keyboard-open")) return true;
    const vv = window.visualViewport;
    const layoutH = window.innerHeight || document.documentElement.clientHeight || 0;
    if (vv && vv.height && layoutH - vv.height > 110) return true;
    return false;
  }

  // Synchronously focuses an input inside a user gesture (never inside setTimeout, which breaks iPadOS standalone keyboard!)
  function focusEditableInput(el, selectAll) {
    if (!el) return;
    // Force synchronous layout flush if parent modal just became display:flex
    void el.offsetHeight;
    try {
      el.focus({ preventScroll: true });
    } catch (e) {
      el.focus();
    }
    if (selectAll && typeof el.select === "function") {
      try { el.select(); } catch (e) {}
    }
  }

  // iPadOS / iOS Home Screen Standalone ("Add to Home Screen") Keyboard Wake Safeguard:
  // 1) If an input is already document.activeElement while the software keyboard is closed (e.g. after
  //    tapping the iPad keyboard-hide key, screen sleep/wake, or an alert/confirm), WebKit ignores taps.
  //    Blurring & re-focusing synchronously inside touchend forces UIKit to open the virtual keyboard.
  // 2) In iOS/iPadOS standalone Web.app mode (navigator.standalone === true), inputs inside position:fixed
  //    containers can fail to promote to UIKit first responder on tap unless focused synchronously in touchend.
  let lastInputTouchStart = null;
  document.addEventListener("touchstart", (ev) => {
    if (!ev.touches || ev.touches.length !== 1) {
      lastInputTouchStart = null;
      return;
    }
    const t = ev.touches[0];
    lastInputTouchStart = {
      target: ev.target,
      x: t.clientX,
      y: t.clientY,
      time: Date.now()
    };
  }, { passive: true });

  document.addEventListener("touchend", (ev) => {
    if (!lastInputTouchStart || !ev.changedTouches || ev.changedTouches.length !== 1) return;
    const start = lastInputTouchStart;
    lastInputTouchStart = null;
    const el = ev.target && ev.target.closest
      ? ev.target.closest("input, textarea, [contenteditable='true']")
      : ev.target;
    if (!el || (el !== start.target && !(el.contains && el.contains(start.target)))) return;
    if (!isEditableInput(el)) return;

    const t = ev.changedTouches[0];
    const moved = Math.hypot(t.clientX - start.x, t.clientY - start.y);
    const elapsed = Date.now() - start.time;
    if (moved > 12 || elapsed > 650) return;

    if (!isVirtualKeyboardOpen()) {
      if (document.activeElement === el) {
        el.blur();
        focusEditableInput(el, false);
      } else if (window.navigator.standalone === true || isInstalledStandaloneApp()) {
        focusEditableInput(el, false);
      }
    }
  }, { passive: true });

  function keepFocusedInputVisible() {
    const el = document.activeElement;
    if (!isEditableInput(el)) return;
    const container = el.closest(".modal-body, .page-scroll, .ticket-sidebar, .lock-overlay");
    if (!container) return;
    const cRect = container.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    if (cRect.height <= 0) return;
    const pad = 14;
    if (eRect.top < cRect.top + pad || eRect.bottom > cRect.bottom - pad) {
      const targetOffset = (eRect.top - cRect.top) - Math.max(12, (cRect.height - eRect.height) / 2);
      container.scrollTop = Math.max(0, container.scrollTop + targetOffset);
    }
  }

  function syncViewportAndScreenLift(skipScrollReset) {
    if (!skipScrollReset && (window.scrollY !== 0 || window.scrollX !== 0)) {
      window.scrollTo(0, 0);
    }
    const vv = window.visualViewport;
    const layoutH = window.innerHeight || document.documentElement.clientHeight || 0;
    const h = vv && vv.height ? Math.round(vv.height) : layoutH;
    const vvTop = vv && typeof vv.offsetTop === "number" ? Math.max(0, Math.round(vv.offsetTop)) : 0;
    const vvLeft = vv && typeof vv.offsetLeft === "number" ? Math.max(0, Math.round(vv.offsetLeft)) : 0;

    if (h > 0) {
      document.documentElement.style.setProperty("--app-height", `${h}px`);
    }
    document.documentElement.style.setProperty("--vv-top", `${vvTop}px`);
    document.documentElement.style.setProperty("--vv-left", `${vvLeft}px`);

    const activeEditable = isEditableInput(document.activeElement);
    const keyboardOpen = (layoutH - h > 130) || (activeEditable && (vvTop > 16 || (h > 0 && h < 500)));
    document.documentElement.classList.toggle("keyboard-open", keyboardOpen);

    const configuredLiftPx = computeEffectiveBottomLiftPx();
    const activeLiftPx = keyboardOpen ? 0 : configuredLiftPx;
    document.documentElement.style.setProperty("--bottom-safe-lift", `${activeLiftPx}px`);

    const topLabel = document.getElementById("topLiftLabel");
    if (topLabel) {
      topLabel.textContent = screenLiftSetting === "auto"
        ? (configuredLiftPx > 0 ? `Auto +${configuredLiftPx}` : "Fit")
        : (configuredLiftPx > 0 ? `+${configuredLiftPx}` : "0px");
    }

    document.querySelectorAll(".screen-lift-preset-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.lift === screenLiftSetting);
    });

    const hintEl = document.getElementById("screenFitHint");
    if (hintEl) {
      const modeDesc = screenLiftSetting === "auto"
        ? `Auto mode active (currently applying +${configuredLiftPx}px bottom clearance on this device).`
        : `Manual +${configuredLiftPx}px bottom clearance active on this device.`;
      hintEl.textContent = `${modeDesc} Lifts Clear, Charge & Confirm buttons above your tablet's full-screen navigation bar or taskbar.`;
    }
  }

  function setScreenLiftSetting(nextVal) {
    screenLiftSetting = ["auto", "0", "32", "64", "92", "120"].includes(nextVal) ? nextVal : "auto";
    try {
      localStorage.setItem(STORAGE_KEYS.SCREEN_LIFT, screenLiftSetting);
    } catch (e) {}
    syncViewportAndScreenLift();
  }

  window.addEventListener("resize", () => syncViewportAndScreenLift(false));
  window.addEventListener("scroll", () => syncViewportAndScreenLift(false), { passive: true });
  window.addEventListener("orientationchange", () => {
    syncViewportAndScreenLift(false);
    setTimeout(() => syncViewportAndScreenLift(false), 250);
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", () => {
      syncViewportAndScreenLift(false);
      keepFocusedInputVisible();
    });
    window.visualViewport.addEventListener("scroll", () => {
      syncViewportAndScreenLift(false);
      keepFocusedInputVisible();
    });
  }
  document.addEventListener("focusin", (ev) => {
    if (!isEditableInput(ev.target)) return;
    // Do NOT call window.scrollTo(0,0) synchronously mid-focusin — let iPadOS WebKit finish launching the keyboard first
    setTimeout(() => {
      syncViewportAndScreenLift(true);
      keepFocusedInputVisible();
    }, 100);
    setTimeout(() => {
      syncViewportAndScreenLift(false);
      keepFocusedInputVisible();
    }, 320);
  });
  document.addEventListener("focusout", () => {
    setTimeout(syncViewportAndScreenLift, 60);
    setTimeout(syncViewportAndScreenLift, 300);
  });

  // Phase 2 live QR & Sheets state
  let staffUser = null;
  let unsubOrders = null;
  let unsubStore = null;
  let unsubMenu = null;
  let unsubSheets = null;
  let sheetsSyncInFlight = false;
  let sheetsSyncTimer = null;
  let lastSheetsSyncFailed = false;
  let sessionInitialFullSyncDone = false;
  let knownPendingIds = new Set();
  let initialCloudSyncDone = false;
  let editingQrOrder = null; // Set when cashier clicks "Take Cash / Edit" on an incoming QR order

  // Active modifier & custom additionals/substitutions modal state
  let pendingItem = null;
  let editingCartIdx = null;
  let pendingSelections = {};
  let pendingCustomExtras = [];
  let pendingDraftKind = "Add";
  let pendingDraftName = "";
  let pendingDraftPrice = "";
  let pendingDraftSavePreset = false;
  let presetEditMode = false;
  let pendingNote = "";
  let pendingQty = 1;

  // Checkout state
  let selectedPayMethod = "Cash";
  let noteModalOrderId = null;
  let postOrderToastOrderId = null;
  let postOrderToastTimer = null;

  function loadMenu() {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.MENU);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          if (window.upgradeTambayanMenuDefaults && window.upgradeTambayanMenuDefaults(parsed)) {
            localStorage.setItem(STORAGE_KEYS.MENU, JSON.stringify(parsed));
          }
          return parsed;
        }
      }
    } catch (e) {}
    return JSON.parse(JSON.stringify(window.TAMBAYAN_DEFAULT_MENU));
  }

  function saveMenu(pushToCloud) {
    localStorage.setItem(STORAGE_KEYS.MENU, JSON.stringify(menuItems));
    if (pushToCloud !== false && Cloud.isConfigured && staffUser) {
      Cloud.pushMenu(menuItems).catch(() => {});
    }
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
    updateActiveBadgeAndBanner();
    refreshBestSellersAndSync(true);
    if (document.getElementById("itemsGrid")) renderMenuGrid();
    scheduleSheetsSync(false);
  }

  function loadSheetsBestSellers() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SHEETS_BEST);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    if (IS_MOCK && Array.isArray(window.TAMBAYAN_MOCK_SHEETS_BEST_SELLERS)) {
      return JSON.parse(JSON.stringify(window.TAMBAYAN_MOCK_SHEETS_BEST_SELLERS));
    }
    return [];
  }

  function saveSheetsBestSellers(rows) {
    if (!Array.isArray(rows)) return;
    sheetsBestSellers = rows;
    try {
      localStorage.setItem(STORAGE_KEYS.SHEETS_BEST, JSON.stringify(rows));
    } catch (e) {}
  }

  function refreshBestSellersAndSync(pushToCloud) {
    if (!window.computeTambayanBestSellers) return;
    const extraOrders = sheetsBestSellers.length > 0 ? getUnsyncedOrders(false) : orders;
    bestSellerInfo = window.computeTambayanBestSellers(menuItems, {
      sheetsBestSellers,
      orders: extraOrders,
      syncedByCategory: storeConfig.bestSellers
    });

    const nextMap = bestSellerInfo.byCategory || {};
    if (IS_MOCK) {
      try {
        localStorage.setItem(STORAGE_KEYS.MOCK_BEST_SYNC, JSON.stringify(nextMap));
      } catch (e) {}
    }

    const prevJson = JSON.stringify(storeConfig.bestSellers || {});
    const nextJson = JSON.stringify(nextMap);
    if (prevJson !== nextJson && Object.keys(nextMap).length > 0) {
      storeConfig.bestSellers = nextMap;
      saveLocalStoreConfig();
    }
    if (
      pushToCloud !== false &&
      Cloud.isConfigured &&
      staffUser &&
      Cloud.updateStoreConfig &&
      Object.keys(nextMap).length > 0 &&
      nextJson !== lastCloudPushedBestSellersJson
    ) {
      lastCloudPushedBestSellersJson = nextJson;
      Cloud.updateStoreConfig({ bestSellers: nextMap }).catch(() => {
        lastCloudPushedBestSellersJson = "";
      });
    }
  }

  function loadLocalSheetsConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SHEETS_CFG);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return {
      sheetUrl: "",
      webhookUrl: "",
      syncSecret: ""
    };
  }

  function saveLocalSheetsConfig() {
    localStorage.setItem(STORAGE_KEYS.SHEETS_CFG, JSON.stringify(sheetsConfig));
  }

  function loadSheetsSyncedMap() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SHEETS_SYNC_MAP);
      if (raw) return JSON.parse(raw) || {};
    } catch (e) {}
    return {};
  }

  function saveSheetsSyncedMap(mapObj) {
    localStorage.setItem(STORAGE_KEYS.SHEETS_SYNC_MAP, JSON.stringify(mapObj || {}));
  }

  function loadSheetsSyncMeta() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SHEETS_META);
      if (raw) return JSON.parse(raw) || {};
    } catch (e) {}
    return { lastSyncAt: "", lastFullSyncAt: 0 };
  }

  function saveSheetsSyncMeta(patch) {
    const next = Object.assign({}, loadSheetsSyncMeta(), patch || {});
    localStorage.setItem(STORAGE_KEYS.SHEETS_META, JSON.stringify(next));
    return next;
  }

  function loadLocalStoreConfig() {
    const defaults = {
      qrOrderingOpen: true,
      requirePin: false,
      requireCustomerName: true,
      ewalletLabel: "GCash / QR Ph",
      ewalletAccountName: "Tambayan Cafe",
      ewalletNumber: "",
      ewalletQrDataUrl: "",
      addonPresets: [],
      customCategories: [],
      bestSellers: {}
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.STORE_CFG);
      if (raw) return Object.assign({}, defaults, JSON.parse(raw));
    } catch (e) {}
    return defaults;
  }

  function saveLocalStoreConfig() {
    localStorage.setItem(STORAGE_KEYS.STORE_CFG, JSON.stringify(storeConfig));
  }

  function isCustomerNameRequired() {
    return storeConfig.requireCustomerName !== false;
  }

  function clearCustomerNameValidationError() {
    const chkInput = document.getElementById("checkoutCustomerInput");
    const regInput = document.getElementById("customerNameInput");
    const errBox = document.getElementById("checkoutCustomerError");
    if (chkInput) chkInput.classList.remove("input-error");
    if (regInput) regInput.classList.remove("input-error");
    if (errBox) errBox.style.display = "none";
  }

  function updateCustomerNameRequirementUI() {
    const required = isCustomerNameRequired();
    const regInput = document.getElementById("customerNameInput");
    if (regInput) {
      regInput.placeholder = required
        ? "Customer Name * (Required)"
        : "Customer Name (Optional)";
    }

    const chkLabel = document.getElementById("checkoutCustomerLabel");
    const chkInput = document.getElementById("checkoutCustomerInput");
    if (chkLabel) {
      chkLabel.textContent = required
        ? "Customer Name * (Required — Ask Customer)"
        : "Customer Name (Optional — defaults to Walk-in #)";
    }
    if (chkInput) {
      chkInput.placeholder = required
        ? "Ask & enter customer name (e.g. Maria)"
        : "Optional (defaults to Walk-in # if blank)";
    }
    if (!required) {
      clearCustomerNameValidationError();
    }

    const badge = document.getElementById("requireCustNameBadge");
    const hint = document.getElementById("requireCustNameHint");
    const toggleBtn = document.getElementById("toggleRequireCustNameBtn");
    if (badge) {
      badge.textContent = required ? "🟢 REQUIRED: ON" : "⚪ OPTIONAL: OFF";
      badge.className = required ? "pill ready" : "pill completed";
    }
    if (hint) {
      hint.textContent = required
        ? "Cashier must ask and enter the customer's name before confirming an order (prevents unnamed Walk-in tickets)."
        : "Mandatory customer name is currently OFF — cashier can leave the name blank to default to Walk-in #.";
    }
    if (toggleBtn) {
      toggleBtn.textContent = required
        ? "Turn Off Mandatory Name"
        : "Turn On Mandatory Name";
      toggleBtn.classList.toggle("is-on", required);
      toggleBtn.classList.toggle("is-off", !required);
    }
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
    // Also ensure seq is ahead of any verified orders already loaded from cloud today
    orders.forEach((o) => {
      if (o.dateStr === today && Number(o.orderNumber) > seq.num) {
        seq.num = Number(o.orderNumber);
      }
    });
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

  // Clock & Network Status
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
      txt.textContent = IS_MOCK
        ? "Sandbox • Ready"
        : !Cloud.isConfigured
        ? "Local • Ready"
        : staffUser
        ? "Live QR • Synced"
        : "Online • PIN Locked";
    } else {
      dot.classList.add("offline");
      txt.textContent = "Offline • Saving Locally";
    }
    const staffWarnBanner = document.getElementById("staffSyncWarningBanner");
    if (staffWarnBanner) {
      staffWarnBanner.style.display = Cloud.isConfigured && !IS_MOCK && !staffUser ? "flex" : "none";
    }
  }
  function loadCloudSyncedMap() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.CLOUD_SYNC_MAP);
      if (raw) return JSON.parse(raw) || {};
    } catch (e) {}
    return {};
  }

  function saveCloudSyncedMap(mapObj) {
    try {
      localStorage.setItem(STORAGE_KEYS.CLOUD_SYNC_MAP, JSON.stringify(mapObj || {}));
    } catch (e) {}
  }

  function markOrdersCloudSynced(orderList) {
    if (!Array.isArray(orderList) || orderList.length === 0) return;
    const map = loadCloudSyncedMap();
    orderList.forEach((o) => {
      if (o && o.id) {
        map[o.id] = Math.max(Number(map[o.id]) || 0, getOrderVersionStamp(o));
      }
    });
    saveCloudSyncedMap(map);
  }

  function getUnsyncedCloudOrders() {
    const map = loadCloudSyncedMap();
    return orders.filter((o) => {
      if (!o || !o.id || o.status === "pending_verification") return false;
      const prevStamp = Number(map[o.id]) || 0;
      return prevStamp < getOrderVersionStamp(o);
    });
  }

  async function upsertSingleOrderAndTrack(ord) {
    if (!navigator.onLine || !Cloud.isConfigured || !staffUser || !Cloud.upsertOrder || !ord || !ord.id) return;
    await Cloud.upsertOrder(ord);
    markOrdersCloudSynced([ord]);
  }

  let cloudBatchPushInFlight = false;
  async function batchUpsertOrdersToCloud(orderList, forceRun, onlyUnsynced) {
    if (!navigator.onLine || !Cloud.isConfigured || !staffUser || !Cloud.upsertOrder) return 0;
    if (cloudBatchPushInFlight && !forceRun) return 0;
    const cloudMap = onlyUnsynced ? loadCloudSyncedMap() : null;
    const list = (orderList || []).filter((ord) => {
      if (!ord || !ord.id || ord.status === "pending_verification") return false;
      if (cloudMap && (Number(cloudMap[ord.id]) || 0) >= getOrderVersionStamp(ord)) return false;
      return true;
    });
    if (list.length === 0) return 0;
    cloudBatchPushInFlight = true;
    let pushed = 0;
    const syncedNow = [];
    const CHUNK = 15;
    try {
      for (let i = 0; i < list.length; i += CHUNK) {
        const slice = list.slice(i, i + CHUNK);
        await Promise.all(
          slice.map((ord) =>
            Cloud.upsertOrder(ord)
              .then(() => {
                pushed += 1;
                syncedNow.push(ord);
              })
              .catch(() => {})
          )
        );
      }
      if (syncedNow.length > 0) markOrdersCloudSynced(syncedNow);
    } finally {
      cloudBatchPushInFlight = false;
    }
    return pushed;
  }

  // Delta-only Cloud push: writes ONLY orders created or modified locally (prevents burning Firebase 20k/day Spark quota!)
  function pushAllLocalOrdersToCloud() {
    if (!navigator.onLine || !Cloud.isConfigured || !staffUser || !Cloud.upsertOrder) return;
    const dirty = getUnsyncedCloudOrders();
    if (dirty.length === 0) return;
    batchUpsertOrdersToCloud(dirty, false, true).catch(() => {});
  }

  function handleNetworkRecovered() {
    updateClockAndNet();
    updateSheetsSyncUI();
    // Wait 2.5s for Wi-Fi DHCP / Mobile Data handshake to stabilize, then flush ONLY dirty orders & pull recent updates
    setTimeout(() => {
      if (navigator.onLine) {
        pushAllLocalOrdersToCloud();
        if (sheetsConfig.webhookUrl) {
          if (getUnsyncedOrders(false).length > 0) syncOrdersToGoogleSheet(false, false);
          else pullBestSellersFromGoogleSheet(false, 3);
        }
      }
    }, 2500);
    setTimeout(() => {
      if (navigator.onLine && sheetsConfig.webhookUrl && (lastSheetsSyncFailed || getUnsyncedOrders(false).length > 0)) {
        syncOrdersToGoogleSheet(false, false);
      }
    }, 10000);
  }

  function runRoutineAutoSyncTick(isWakeEvent) {
    if (!navigator.onLine || !sheetsConfig.webhookUrl || sheetsSyncInFlight) return;

    const meta = loadSheetsSyncMeta();
    const elapsedSinceFull = Date.now() - (Number(meta.lastFullSyncAt) || 0);
    const fullThreshold = isWakeEvent ? WAKE_FULL_SYNC_MS : ROUTINE_FULL_SYNC_MS;

    // 1. Flush any locally-created/edited orders immediately (delta-only, never re-writes unchanged historical orders!)
    if (lastSheetsSyncFailed || getUnsyncedOrders(false).length > 0) {
      pushAllLocalOrdersToCloud();
      syncOrdersToGoogleSheet(false, false);
      return;
    }

    // 2. Lightweight multi-device pull every 5–10 min (or initial session connect) to catch orders from sibling tablets
    if (!sessionInitialFullSyncDone || elapsedSinceFull >= fullThreshold) {
      sessionInitialFullSyncDone = true;
      saveSheetsSyncMeta({ lastFullSyncAt: Date.now() });
      pushAllLocalOrdersToCloud();
      pullBestSellersFromGoogleSheet(false, 3);
    }
  }

  window.addEventListener("online", handleNetworkRecovered);
  window.addEventListener("offline", () => {
    updateClockAndNet();
    updateSheetsSyncUI();
  });
  if (navigator.connection && typeof navigator.connection.addEventListener === "function") {
    navigator.connection.addEventListener("change", () => {
      if (navigator.onLine) handleNetworkRecovered();
    });
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      updateClockAndNet();
      pollPendingQrOrdersFromServer();
      runRoutineAutoSyncTick(true);
    }
  });
  window.addEventListener("focus", () => {
    pollPendingQrOrdersFromServer();
    runRoutineAutoSyncTick(true);
  });
  window.addEventListener("pageshow", () => {
    pollPendingQrOrdersFromServer();
    runRoutineAutoSyncTick(true);
  });

  setInterval(updateClockAndNet, 15000);
  setInterval(() => runRoutineAutoSyncTick(false), ROUTINE_HEARTBEAT_MS);
  updateClockAndNet();

  // Phase 2: Staff PIN Auth & Real-Time Listeners
  function initCloudIntegration() {
    document.querySelectorAll("button[data-togglepin]").forEach((tBtn) => {
      tBtn.addEventListener("click", () => {
        const inp = document.getElementById(tBtn.dataset.togglepin);
        if (!inp) return;
        const nextType = inp.type === "password" ? "text" : "password";
        inp.type = nextType;
        tBtn.textContent = nextType === "text" ? "🙈" : "👁";
        inp.focus();
      });
    });

    const badge = document.getElementById("cloudConnectionBadge");
    if (!Cloud.isConfigured) {
      badge.textContent = "Setup Needed for Live QR (See FIREBASE_SETUP_STEPS.md)";
      badge.className = "pill preparing";
      populateQrSettingsForm();
      return;
    }

    const lockOverlay = document.getElementById("staffLockOverlay");
    const qrToggleBtn = document.getElementById("qrLiveToggleBtn");
    const lockPosBtn = document.getElementById("lockPosBtn");

    Cloud.onStaffAuthChanged(async (user) => {
      staffUser = user;
      updateClockAndNet();

      if (!user) {
        lockOverlay.style.display = "flex";
        qrToggleBtn.style.display = "none";
        lockPosBtn.style.display = "none";
        teardownCloudListeners();
        return;
      }

      lockOverlay.style.display = "none";
      qrToggleBtn.style.display = "inline-flex";
      lockPosBtn.style.display = "inline-flex";
      badge.textContent = "🟢 Live QR Self-Ordering Connected";
      badge.className = "pill ready";

      try {
        await Cloud.ensureInitialDocs(menuItems);
        const pin = await Cloud.getStandeePin();
        document.getElementById("standeePinInput").value = pin;
      } catch (e) {}

      startCloudListeners();
    });

    document.getElementById("staffLoginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const pinInp = document.getElementById("staffPinInput");
      const pinVal = pinInp.value;
      const errEl = document.getElementById("staffLoginError");
      const btn = document.getElementById("staffUnlockBtn");
      errEl.style.display = "none";
      btn.disabled = true;
      btn.textContent = "Unlocking...";
      try {
        await Cloud.signInStaffWithPin(pinVal);
        pinInp.value = "";
        pinInp.type = "password";
        const visBtn = document.getElementById("toggleStaffPinVisBtn");
        if (visBtn) visBtn.textContent = "👁";
      } catch (err) {
        errEl.textContent = (err && err.message)
          ? err.message
          : "Incorrect Staff PIN — tap 👁 to check typed digits or check tablet Wi-Fi.";
        errEl.style.display = "block";
      } finally {
        btn.disabled = false;
        btn.textContent = "🔓 Unlock POS";
      }
    });

    const unlockBannerBtn = document.getElementById("unlockFromBannerBtn");
    if (unlockBannerBtn) {
      unlockBannerBtn.addEventListener("click", () => {
        lockOverlay.style.display = "flex";
        const pinInp = document.getElementById("staffPinInput");
        if (pinInp) focusEditableInput(pinInp, false);
      });
    }

    lockPosBtn.addEventListener("click", () => {
      if (window.TambayanSafety) {
        window.TambayanSafety.confirmProtectedAction({
          tone: "amber",
          title: "🔒 Lock This POS Tablet?",
          summaryHtml: `Locking signs out the counter screen until a Staff PIN is entered again.<div style="font-size:12px;color:var(--text-muted);margin-top:4px;">Note: Live QR Phone Order alerts &amp; Cloud Sync pause while locked.</div>`,
          cooldownSec: 0,
          confirmLabel: "🔒 Lock POS Now",
          cancelLabel: "Stay Unlocked",
          onConfirm: async () => {
            window.TambayanSafety.lockAdminSession();
            await Cloud.signOutStaff();
          }
        });
      } else if (confirm("Lock this POS tablet?")) {
        Cloud.signOutStaff();
      }
    });

    qrToggleBtn.addEventListener("click", () => {
      const currentlyOpen = Boolean(storeConfig.qrOrderingOpen);
      const applyQrOpenToggle = async (nextOpen) => {
        recordAutoSafetySnapshot(nextOpen ? "Before re-opening QR Phone Ordering" : "Before pausing QR Phone Ordering", false);
        storeConfig.qrOrderingOpen = nextOpen;
        saveLocalStoreConfig();
        renderQrTogglePill();
        try {
          await Cloud.updateStoreConfig({ qrOrderingOpen: nextOpen });
        } catch (e) {
          alert("Could not update QR status — check internet connection.");
        }
      };

      if (currentlyOpen && window.TambayanSafety) {
        window.TambayanSafety.confirmProtectedAction({
          tone: "amber",
          title: "⏸️ Pause Customer Phone QR Ordering?",
          summaryHtml: `<strong>Customers scanning table QR codes will NOT be able to submit orders</strong> while QR ordering is paused.`,
          checkboxText: "I want to temporarily pause customer phone self-ordering.",
          cooldownSec: 2,
          requirePin: !isAdminUnlockedNow(),
          verifyPinFn: requireVerifiedStaffPin,
          confirmLabel: "⏸️ Pause QR Ordering",
          cancelLabel: "Keep QR Open",
          onConfirm: () => applyQrOpenToggle(false)
        });
      } else {
        guardAdminAction("Re-open Customer Phone QR Ordering", () => applyQrOpenToggle(true));
      }
    });
  }

  let unsubIncomingQr = null;
  let qrWatchdogInterval = null;
  let qrReminderChimeInterval = null;
  const ackedQrIdsInSession = new Set();

  function ackAndIngestIncomingQrOrders(incomingList, shouldChimeOnNew) {
    if (!Array.isArray(incomingList)) return;
    let changed = false;
    let playBell = false;

    incomingList.forEach((cOrd) => {
      if (!cOrd || !cOrd.id) return;
      if (!cOrd.dateStr && cOrd.createdAt) {
        cOrd.dateStr = localDateStr(new Date(cOrd.createdAt));
      }
      // Immediately send receipt confirmation back to Firestore so customer's phone flips to "✅ Confirmed on Counter Tablet!"
      if (cOrd.status === "pending_verification" && !cOrd.posReceivedAt && !ackedQrIdsInSession.has(cOrd.id) && navigator.onLine && Cloud.ackIncomingOrder) {
        ackedQrIdsInSession.add(cOrd.id);
        cOrd.posReceivedAt = new Date().toISOString();
        Cloud.ackIncomingOrder(cOrd.id).catch(() => {
          ackedQrIdsInSession.delete(cOrd.id);
        });
      }
      if (cOrd.status === "pending_verification" && !knownPendingIds.has(cOrd.id)) {
        knownPendingIds.add(cOrd.id);
        if (shouldChimeOnNew) playBell = true;
      }
      const existingIdx = orders.findIndex((o) => o.id === cOrd.id);
      if (existingIdx === -1) {
        orders.unshift(cOrd);
        changed = true;
      } else if (orders[existingIdx].status === "pending_verification") {
        orders[existingIdx] = Object.assign({}, orders[existingIdx], cOrd);
        changed = true;
      }
    });

    if (changed) {
      orders.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      saveOrders();
      if (document.getElementById("tab-orders").classList.contains("active")) {
        renderOrders();
      }
    }
    if (playBell) {
      Cloud.playChime("incoming");
    }
  }

  async function pollPendingQrOrdersFromServer() {
    if (!navigator.onLine || !Cloud.isConfigured || !staffUser || !Cloud.fetchPendingQrOrdersFromServer) return;
    try {
      const serverPending = await Cloud.fetchPendingQrOrdersFromServer();
      ackAndIngestIncomingQrOrders(serverPending, true);
    } catch (e) {}
  }

  function teardownCloudListeners() {
    if (unsubOrders) { unsubOrders(); unsubOrders = null; }
    if (unsubIncomingQr) { unsubIncomingQr(); unsubIncomingQr = null; }
    if (unsubStore) { unsubStore(); unsubStore = null; }
    if (unsubMenu) { unsubMenu(); unsubMenu = null; }
    if (unsubSheets) { unsubSheets(); unsubSheets = null; }
    if (qrWatchdogInterval) { clearInterval(qrWatchdogInterval); qrWatchdogInterval = null; }
    if (qrReminderChimeInterval) { clearInterval(qrReminderChimeInterval); qrReminderChimeInterval = null; }
    initialCloudSyncDone = false;
  }

  function startCloudListeners() {
    teardownCloudListeners();

    if (Cloud.listenIncomingQrOrders) {
      unsubIncomingQr = Cloud.listenIncomingQrOrders((incomingList) => {
        ackAndIngestIncomingQrOrders(incomingList, true);
      });
    }

    // 15s server watchdog ensures iPad catches QR orders even if iOS Safari dropped a WebSocket during screen dim/sleep
    qrWatchdogInterval = setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine && storeConfig.qrOrderingOpen) {
        pollPendingQrOrdersFromServer();
      }
    }, 15000);

    // Gentle 30s reminder chime while an unverified QR order is still waiting at the counter
    qrReminderChimeInterval = setInterval(() => {
      const waiting = orders.filter((o) => o.status === "pending_verification");
      if (waiting.length > 0 && document.visibilityState === "visible") {
        Cloud.playChime("incoming");
      }
    }, 30000);

    if (Cloud.listenSheetsConfig) {
      unsubSheets = Cloud.listenSheetsConfig((cfg) => {
        if (!cfg) return;
        const prevWebhook = sheetsConfig.webhookUrl;
        sheetsConfig = Object.assign({}, sheetsConfig, {
          sheetUrl: cfg.sheetUrl || "",
          webhookUrl: cfg.webhookUrl || "",
          syncSecret: cfg.syncSecret || ""
        });
        saveLocalSheetsConfig();
        updateSheetsSyncUI();
        if (sheetsConfig.webhookUrl && (sheetsConfig.webhookUrl !== prevWebhook || !sessionInitialFullSyncDone)) {
          pullBestSellersFromGoogleSheet();
          scheduleSheetsSync(true);
        }
      });
    }

    unsubStore = Cloud.listenStoreConfig((cfg) => {
      if (!cfg) return;
      lastCloudPushedBestSellersJson = JSON.stringify(cfg.bestSellers || {});
      storeConfig = Object.assign({}, storeConfig, cfg);
      saveLocalStoreConfig();
      refreshBestSellersAndSync(true);
      renderQrTogglePill();
      populateQrSettingsForm();
      renderSavedPresetsManager();
      refreshCategoriesEverywhere();
    });

    unsubMenu = Cloud.listenMenu((remoteItems) => {
      if (Array.isArray(remoteItems) && remoteItems.length > 0) {
        const upgraded = Boolean(window.upgradeTambayanMenuDefaults && window.upgradeTambayanMenuDefaults(remoteItems));
        menuItems = remoteItems;
        saveMenu(upgraded);
        refreshBestSellersAndSync(false);
        renderMenuGrid();
        if (document.getElementById("tab-menu-qr").classList.contains("active")) {
          renderMenuManager();
        }
      }
    });

    unsubOrders = Cloud.listenStaffOrders((cloudList) => {
      // Merge cloud orders with any offline-punched local orders
      const byId = new Map();
      orders.forEach((localOrd) => byId.set(localOrd.id, localOrd));

      let hasBrandNewPending = false;
      cloudList.forEach((cOrd) => {
        if (!cOrd.dateStr && cOrd.createdAt) {
          cOrd.dateStr = localDateStr(new Date(cOrd.createdAt));
        }
        if (cOrd.status === "pending_verification") {
          if (!cOrd.posReceivedAt && !ackedQrIdsInSession.has(cOrd.id) && navigator.onLine && Cloud.ackIncomingOrder) {
            ackedQrIdsInSession.add(cOrd.id);
            cOrd.posReceivedAt = new Date().toISOString();
            Cloud.ackIncomingOrder(cOrd.id).catch(() => {
              ackedQrIdsInSession.delete(cOrd.id);
            });
          }
          if (!knownPendingIds.has(cOrd.id)) {
            knownPendingIds.add(cOrd.id);
            if (initialCloudSyncDone) hasBrandNewPending = true;
          }
        }
        const localPrev = byId.get(cOrd.id);
        if (
          localPrev &&
          localPrev.updatedAt &&
          cOrd.updatedAt &&
          new Date(localPrev.updatedAt).getTime() > new Date(cOrd.updatedAt).getTime()
        ) {
          if (navigator.onLine) upsertSingleOrderAndTrack(localPrev).catch(() => {});
        } else {
          byId.set(cOrd.id, cOrd);
        }
      });

      // Record all cloud-delivered orders in CLOUD_SYNC_MAP so we never waste writes re-uploading them!
      markOrdersCloudSynced(cloudList);

      // Push ONLY genuinely local-only orders to cloud in background
      const cloudIds = new Set(cloudList.map((c) => c.id));
      const localOnly = orders.filter((localOrd) => localOrd && localOrd.id && !cloudIds.has(localOrd.id));
      if (localOnly.length > 0 && navigator.onLine) {
        batchUpsertOrdersToCloud(localOnly, false, true).catch(() => {});
      }

      orders = Array.from(byId.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      initialCloudSyncDone = true;
      saveOrders();

      if (hasBrandNewPending) {
        Cloud.playChime("incoming");
      }
      if (document.getElementById("tab-orders").classList.contains("active")) {
        renderOrders();
      }
      if (document.getElementById("tab-sales").classList.contains("active")) {
        renderSales();
      }
    });
  }

  function renderQrTogglePill() {
    const btn = document.getElementById("qrLiveToggleBtn");
    if (storeConfig.qrOrderingOpen) {
      btn.classList.remove("paused");
      btn.textContent = "📲 QR Orders: OPEN";
    } else {
      btn.classList.add("paused");
      btn.textContent = "⏸️ QR Orders: PAUSED";
    }
  }

  // Navigation Tabs & Organized Settings Hub Sub-Navigation
  let activeSettingsSection = "menu";

  function switchSettingsSection(sectionKey) {
    const valid = ["menu", "printer", "qr", "pos", "backups"];
    activeSettingsSection = valid.includes(sectionKey) ? sectionKey : "menu";

    document.querySelectorAll("#settingsSubNav .settings-nav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.snav === activeSettingsSection);
    });
    document.querySelectorAll(".settings-pane").forEach((pane) => {
      pane.classList.toggle("active", pane.id === "spane-" + activeSettingsSection);
    });

    const scrollWrap = document.getElementById("settingsContentScroll");
    if (scrollWrap) scrollWrap.scrollTop = 0;

    if (activeSettingsSection === "menu") {
      renderMenuManager();
      renderSavedPresetsManager();
    } else if (activeSettingsSection === "qr") {
      renderQrPreview();
      populateQrSettingsForm();
    } else if (activeSettingsSection === "pos") {
      populateQrSettingsForm();
    } else if (activeSettingsSection === "backups") {
      renderSnapshotsTimeline();
    }
  }

  function openSettingsSection(sectionKey) {
    switchToTab("menu-qr");
    switchSettingsSection(sectionKey);
  }

  function switchToTab(tabName) {
    const resolvedTab = tabName === "settings" ? "menu-qr" : tabName;
    document.querySelectorAll(".nav-tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === resolvedTab);
    });
    document.querySelectorAll(".view-panel").forEach((p) => p.classList.remove("active"));
    document.getElementById("tab-" + resolvedTab).classList.add("active");
    if (resolvedTab === "orders") renderOrders();
    if (resolvedTab === "sales") {
      renderSales();
      runRoutineAutoSyncTick(true);
    }
    if (resolvedTab === "menu-qr") {
      renderMenuManager();
      renderQrPreview();
      populateQrSettingsForm();
      renderSavedPresetsManager();
      renderSnapshotsTimeline();
      updateAdminGuardBannerUI();
      switchSettingsSection(activeSettingsSection);
    }
  }

  document.querySelectorAll("#settingsSubNav .settings-nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchSettingsSection(btn.dataset.snav));
  });

  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchToTab(btn.dataset.tab));
  });

  document.getElementById("viewIncomingBtn").addEventListener("click", () => switchToTab("orders"));

  // Categories & Register Grid
  function renderCategories() {
    const strip = document.getElementById("categoryStrip");
    if (!window.TAMBAYAN_CATEGORIES.some((c) => c.id === selectedCategory)) selectedCategory = "all";
    strip.innerHTML = window.TAMBAYAN_CATEGORIES.map((cat) => {
      const cls = cat.id === selectedCategory ? "cat-pill active" : "cat-pill";
      return `<button class="${cls}" data-cat="${cat.id}">${cat.icon} ${escapeHtml(cat.name)}</button>`;
    }).join("");

    strip.querySelectorAll(".cat-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedCategory = btn.dataset.cat;
        if (searchQuery) {
          searchQuery = "";
          const sInp = document.getElementById("searchInput");
          const cBtn = document.getElementById("clearSearchBtn");
          if (sInp) sInp.value = "";
          if (cBtn) cBtn.style.display = "none";
        }
        renderCategories();
        renderMenuGrid();
      });
    });
  }

  function renderMenuGrid() {
    const grid = document.getElementById("itemsGrid");
    const q = searchQuery.trim();
    const catLookup = {};
    window.TAMBAYAN_CATEGORIES.forEach((c) => {
      if (c && c.id) catLookup[c.id] = c;
    });

    let filtered = [];
    if (q) {
      // Smart search always searches across ALL categories so staff are never stuck in the wrong tab
      const result = window.searchTambayanMenu
        ? window.searchTambayanMenu(menuItems, q, window.TAMBAYAN_CATEGORIES, bestSellerInfo)
        : { items: menuItems.filter((it) => it.name.toLowerCase().includes(q.toLowerCase()) || (it.desc || "").toLowerCase().includes(q.toLowerCase())) };
      filtered = result.items;
    } else {
      filtered = menuItems.filter((item) => selectedCategory === "all" || item.category === selectedCategory);
    }

    if (filtered.length === 0) {
      grid.innerHTML = `<div style="grid-column:1/-1;padding:32px;text-align:center;color:var(--text-muted);">
        <div>No items matching "${escapeHtml(q)}" across the menu.</div>
        ${q ? `<button type="button" class="btn-secondary" id="emptyClearSearchBtn" style="margin-top:10px;min-height:36px;padding:6px 14px;font-size:13px;">Clear Search</button>` : ""}
      </div>`;
      const emptyClr = document.getElementById("emptyClearSearchBtn");
      if (emptyClr) {
        emptyClr.addEventListener("click", () => {
          document.getElementById("clearSearchBtn").click();
        });
      }
      return;
    }

    grid.innerHTML = filtered.map((item) => {
      const itemGroups = window.getTambayanItemModifiers(item);
      const hasMods = itemGroups.length > 0;
      const isBest = bestSellerInfo && bestSellerInfo.isBestSeller && bestSellerInfo.isBestSeller(item);
      let tagHtml = "";
      if (!item.available) {
        tagHtml = `<span class="item-tag soldout-tag">Sold Out</span>`;
      }
      // Plain items: no grid button — add-ons/subs are added from the order list's "+ Add-on / Sub" button.

      let badgeTop = "";
      if (isBest && item.available) {
        badgeTop = `<div class="pos-bestseller-tag" title="Best Seller in its category">🔥 Best Seller</div>`;
      } else if (item.badge && !window.isLegacyBestSellerBadge(item.badge) && item.available && (!hasMods || item.customBadge)) {
        badgeTop = `<div style="font-size:10.5px;font-weight:800;color:var(--caramel-dark);margin-top:2px;">★ ${escapeHtml(item.badge)}</div>`;
      }

      const catObj = q ? catLookup[item.category] : null;
      const catHint = catObj ? `<div class="item-cat-hint">${catObj.icon || ""} ${escapeHtml(catObj.name)}</div>` : "";

      return `
        <div class="item-card ${item.available ? "" : "sold-out"} ${isBest && item.available ? "is-bestseller" : ""}" role="button" tabindex="0" data-id="${escapeHtml(item.id)}">
          <div>
            <div class="item-name">${escapeHtml(item.name)}</div>
            ${catHint}
            ${badgeTop}
          </div>
          <div class="item-meta">
            <span class="item-price">${formatPHP(item.price)}</span>
            ${tagHtml}
          </div>
        </div>
      `;
    }).join("");

    grid.querySelectorAll(".item-card").forEach((card) => {
      card.addEventListener("click", () => {
        const item = menuItems.find((m) => m.id === card.dataset.id);
        if (!item) return;
        if (!item.available) {
          alert(`"${item.name}" is currently marked Sold Out. You can re-enable it in Settings → Menu & Add-Ons.`);
          return;
        }
        if (window.getTambayanItemModifiers(item).length > 0) {
          openModifierModal(item, null);
        } else {
          addToCart(item, [], 0, [], "", 1);
        }
      });
    });
  }

  // Search (Smart cross-category search: ignores active tab and jumps to All Items whenever typing)
  const searchInput = document.getElementById("searchInput");
  const clearSearchBtn = document.getElementById("clearSearchBtn");
  searchInput.addEventListener("input", () => {
    searchQuery = searchInput.value;
    clearSearchBtn.style.display = searchQuery ? "inline-flex" : "none";
    if (searchQuery.trim() && selectedCategory !== "all") {
      selectedCategory = "all";
      renderCategories();
      const stripEl = document.getElementById("categoryStrip");
      if (stripEl) stripEl.scrollLeft = 0;
    }
    renderMenuGrid();
  });
  clearSearchBtn.addEventListener("click", () => {
    searchInput.value = "";
    searchQuery = "";
    clearSearchBtn.style.display = "none";
    renderMenuGrid();
    searchInput.focus();
  });

  // Order Type Toggle & Takeout Box Counter (₱10 per box used)
  const BOX_UNIT_PRICE = window.TAMBAYAN_TAKEOUT_BOX_FEE || 10;

  function cartHasFood() {
    return cart.some((c) => (Number(c.qty) || 0) > 0 && window.itemNeedsTakeoutBox && window.itemNeedsTakeoutBox(c, menuItems));
  }

  function syncDefaultTakeoutBoxes() {
    if (orderType !== "Takeout" || cart.length === 0) {
      takeoutBoxes = 0;
      takeoutBoxesManual = false;
      return;
    }
    if (!takeoutBoxesManual) {
      takeoutBoxes = cartHasFood() ? 1 : 0;
    }
  }

  function setTakeoutBoxes(nextCount) {
    takeoutBoxesManual = true;
    takeoutBoxes = Math.max(0, Math.floor(Number(nextCount) || 0));
    renderCart();
    if (document.getElementById("checkoutModal").classList.contains("open")) {
      refreshCheckoutTotalsAfterBoxChange();
    }
  }

  function setOrderTypeUI(typeVal) {
    orderType = typeVal;
    if (orderType !== "Takeout") {
      takeoutBoxes = 0;
      takeoutBoxesManual = false;
    } else {
      syncDefaultTakeoutBoxes();
    }
    document.querySelectorAll(".type-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.ordertype === typeVal);
    });
    renderCart();
  }

  document.querySelectorAll(".type-btn").forEach((btn) => {
    btn.addEventListener("click", () => setOrderTypeUI(btn.dataset.ordertype));
  });

  // Self-Priced Additionals & Substitutions Helpers
  function sanitizeExtraName(raw) {
    return String(raw || "")
      .replace(/[\[\]]/g, (ch) => (ch === "[" ? "(" : ")"))
      .trim();
  }

  function formatCustomExtraLabel(ex) {
    const clean = sanitizeExtraName(ex && ex.name);
    const prefix = ex && ex.kind === "Sub" ? `Sub: ${clean}` : `+ ${clean}`;
    const p = Number(ex && ex.price) || 0;
    if (p > 0) return `${prefix} (+${formatPHP(p)})`;
    if (p < 0) return `${prefix} (-${formatPHP(Math.abs(p))})`;
    return prefix;
  }

  function sumCustomExtras(extrasArr) {
    if (!Array.isArray(extrasArr)) return 0;
    return extrasArr.reduce((s, ex) => s + (Number(ex && ex.price) || 0), 0);
  }

  function getAddonPresets() {
    return Array.isArray(storeConfig.addonPresets) ? storeConfig.addonPresets : [];
  }

  function saveAddonPresets(nextList) {
    storeConfig.addonPresets = Array.isArray(nextList) ? nextList : [];
    saveLocalStoreConfig();
    if (Cloud.isConfigured && staffUser && Cloud.updateStoreConfig) {
      Cloud.updateStoreConfig({ addonPresets: storeConfig.addonPresets }).catch(() => {});
    }
    renderSavedPresetsManager();
  }

  function upsertSinglePreset(kind, name, price, scope) {
    const cleanName = sanitizeExtraName(name);
    if (!cleanName) return;
    const numPrice = Number(price) || 0;
    const list = getAddonPresets().slice();
    const existingIdx = list.findIndex(
      (p) => p.kind === kind && String(p.name || "").toLowerCase() === cleanName.toLowerCase()
    );
    const entry = {
      id: existingIdx >= 0 ? list[existingIdx].id : "preset_" + Date.now() + "_" + Math.floor(Math.random() * 999),
      kind: kind === "Sub" ? "Sub" : "Add",
      name: cleanName,
      price: numPrice,
      scope: scope || "all"
    };
    if (existingIdx >= 0) list[existingIdx] = entry;
    else list.push(entry);
    saveAddonPresets(list);
  }

  // Edit an existing saved preset in place (keeps its id). Returns true on success.
  function updateAddonPreset(presetId, patch) {
    const list = getAddonPresets();
    const current = list.find((p) => p.id === presetId);
    if (!current) return false;
    const kind = (patch.kind || current.kind) === "Sub" ? "Sub" : "Add";
    const cleanName = sanitizeExtraName(patch.name !== undefined ? patch.name : current.name);
    if (!cleanName) {
      alert("Please enter a name for the additional or substitution.");
      return false;
    }
    const dup = list.some(
      (p) => p.id !== presetId && p.kind === kind && String(p.name || "").toLowerCase() === cleanName.toLowerCase()
    );
    if (dup) {
      alert(`A saved ${kind === "Sub" ? "substitution" : "additional"} named "${cleanName}" already exists.`);
      return false;
    }
    saveAddonPresets(list.map((p) =>
      p.id === presetId
        ? Object.assign({}, p, {
            kind,
            name: cleanName,
            price: patch.price !== undefined ? Number(patch.price) || 0 : Number(p.price) || 0,
            scope: patch.scope || p.scope || "all"
          })
        : p
    ));
    return true;
  }

  function isItemFood(entry) {
    return Boolean(window.itemNeedsTakeoutBox && window.itemNeedsTakeoutBox(entry, menuItems));
  }

  // Modifier & Additionals / Substitutions Modal (Works for ALL menu items & existing cart items)
  function openModifierModal(item, cartIdx) {
    editingCartIdx = typeof cartIdx === "number" && cartIdx >= 0 ? cartIdx : null;
    const existingCartLine = editingCartIdx !== null ? cart[editingCartIdx] : null;

    pendingItem = item;
    pendingSelections = {};
    pendingDraftKind = "Add";
    pendingDraftName = "";
    pendingDraftPrice = "";
    pendingDraftSavePreset = false;
    presetEditMode = false;

    const itemModGroups = window.getTambayanItemModifiers(item);

    if (existingCartLine) {
      pendingNote = existingCartLine.note || "";
      pendingQty = Number(existingCartLine.qty) || 1;
      pendingCustomExtras = Array.isArray(existingCartLine.customExtras)
        ? existingCartLine.customExtras.map((ex) => ({
            kind: ex.kind === "Sub" ? "Sub" : "Add",
            name: sanitizeExtraName(ex.name),
            price: Number(ex.price) || 0
          }))
        : [];

      const priorBaseMods = Array.isArray(existingCartLine.baseMods)
        ? existingCartLine.baseMods
        : (existingCartLine.mods || []);

      itemModGroups.forEach((grp) => {
        const matched = grp.options
          .filter((opt) => {
            const withPrice = opt.price > 0 ? `${opt.name} (+₱${opt.price})` : (opt.price < 0 ? `${opt.name} (-₱${Math.abs(opt.price)})` : opt.name);
            return priorBaseMods.includes(opt.name) || priorBaseMods.includes(withPrice);
          })
          .map((opt) => opt.name);

        if (matched.length > 0) {
          pendingSelections[grp.id] = grp.type === "single" ? [matched[0]] : matched;
        } else if (grp.type === "single") {
          pendingSelections[grp.id] = grp.defaultOption
            ? [grp.defaultOption]
            : (grp.required && grp.options[0] ? [grp.options[0].name] : []);
        } else {
          pendingSelections[grp.id] = grp.min > 0
            ? grp.options.slice(0, grp.min).map((o) => o.name)
            : [];
        }
      });
    } else {
      pendingNote = "";
      pendingQty = 1;
      pendingCustomExtras = [];

      itemModGroups.forEach((grp) => {
        if (grp.type === "single") {
          pendingSelections[grp.id] = grp.defaultOption
            ? [grp.defaultOption]
            : (grp.required && grp.options[0] ? [grp.options[0].name] : []);
        } else {
          pendingSelections[grp.id] = grp.min > 0
            ? grp.options.slice(0, grp.min).map((o) => o.name)
            : [];
        }
      });
    }

    document.getElementById("modModalTitle").textContent = `${item.name} (Base ${formatPHP(item.price)})`;
    renderModifierBody();
    document.getElementById("modifierModal").classList.add("open");
  }

  function snapshotDraftInputsFromDom() {
    const noteEl = document.getElementById("modNoteInput");
    const nameEl = document.getElementById("customExtraNameInput");
    const priceEl = document.getElementById("customExtraPriceInput");
    const saveEl = document.getElementById("saveExtraPresetChk");
    if (noteEl) pendingNote = noteEl.value;
    if (nameEl) pendingDraftName = nameEl.value;
    if (priceEl) pendingDraftPrice = priceEl.value;
    if (saveEl) pendingDraftSavePreset = saveEl.checked;
  }

  function computePendingModalPricing() {
    if (!pendingItem) return { basePrice: 0, stdExtra: 0, customExtra: 0, unitPrice: 0, lineTotal: 0 };
    const basePrice = Number(pendingItem.price) || 0;
    let stdExtra = 0;
    window.getTambayanItemModifiers(pendingItem).forEach((grp) => {
      (pendingSelections[grp.id] || []).forEach((cName) => {
        const optObj = grp.options.find((o) => o.name === cName);
        if (optObj) stdExtra += Number(optObj.price) || 0;
      });
    });

    const appliedSum = sumCustomExtras(pendingCustomExtras);
    const nameEl = document.getElementById("customExtraNameInput");
    const priceEl = document.getElementById("customExtraPriceInput");
    const liveDraftName = nameEl ? nameEl.value.trim() : pendingDraftName.trim();
    const liveDraftPrice = liveDraftName
      ? (Number(priceEl ? priceEl.value : pendingDraftPrice) || 0)
      : 0;

    const customExtra = appliedSum + liveDraftPrice;
    const unitPrice = Math.max(0, basePrice + stdExtra + customExtra);
    const lineTotal = unitPrice * pendingQty;
    return { basePrice, stdExtra, customExtra, unitPrice, lineTotal };
  }

  function updateModConfirmButtonLabel() {
    const btn = document.getElementById("confirmModBtn");
    if (!btn || !pendingItem) return;
    const { unitPrice, lineTotal } = computePendingModalPricing();
    const verb = editingCartIdx !== null ? "Save Item" : "Add to Order";
    if (pendingQty > 1) {
      btn.textContent = `${verb} (${pendingQty}x) • ${formatPHP(lineTotal)} (${formatPHP(unitPrice)} ea)`;
    } else {
      btn.textContent = `${verb} • ${formatPHP(lineTotal)}`;
    }
  }

  function commitDraftExtraIfPresent() {
    snapshotDraftInputsFromDom();
    const cleanName = sanitizeExtraName(pendingDraftName);
    if (!cleanName) return false;
    const numPrice = Number(pendingDraftPrice) || 0;
    pendingCustomExtras.push({
      kind: pendingDraftKind === "Sub" ? "Sub" : "Add",
      name: cleanName,
      price: numPrice
    });
    if (pendingDraftSavePreset) {
      const autoScope = isItemFood(pendingItem) ? "food" : "drink";
      upsertSinglePreset(pendingDraftKind, cleanName, numPrice, autoScope);
    }
    pendingDraftName = "";
    pendingDraftPrice = "";
    pendingDraftSavePreset = false;
    return true;
  }

  function formatPosModGroupRuleHint(grp) {
    if (!grp || /pick\s+\d/i.test(grp.label)) return "";
    if (grp.type === "single") return grp.required ? "" : " (Optional — tap to select)";
    if (grp.min > 0 && grp.max > 0) return ` (Pick ${grp.min} to ${grp.max})`;
    if (grp.min > 0) return ` (Pick at least ${grp.min})`;
    if (grp.max > 0) return ` (Optional — up to ${grp.max})`;
    return " (Optional)";
  }

  function renderModifierBody() {
    const body = document.getElementById("modModalBody");
    let html = "";
    const activeModGroups = window.getTambayanItemModifiers(pendingItem);

    activeModGroups.forEach((grp) => {
      const selected = pendingSelections[grp.id] || [];
      const ruleHint = formatPosModGroupRuleHint(grp);
      html += `<div>
        <div class="mod-group-title">${escapeHtml(grp.label)}${escapeHtml(ruleHint)}</div>
        <div class="mod-options">
          ${grp.options.map((opt) => {
            const isSel = selected.includes(opt.name);
            const extra = opt.price > 0 ? ` (+₱${opt.price})` : (opt.price < 0 ? ` (-₱${Math.abs(opt.price)})` : "");
            return `<button type="button" class="mod-opt-btn ${isSel ? "selected" : ""}" data-group="${escapeHtml(grp.id)}" data-opt="${escapeHtml(opt.name)}">
              <span>${escapeHtml(opt.name)}${extra}</span>
            </button>`;
          }).join("")}
        </div>
      </div>`;
    });

    // Filter saved quick-tap presets relevant to this item (drinks show drink+all, food shows food+all)
    const itemIsFood = isItemFood(pendingItem);
    const allPresets = getAddonPresets();
    const matchingPresets = allPresets.filter((p) => {
      if (!p.scope || p.scope === "all") return true;
      return itemIsFood ? p.scope === "food" : p.scope === "drink";
    });
    const presetsToShow = matchingPresets.length > 0 ? matchingPresets : allPresets;

    const presetHeader = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:5px;">
            <span style="font-size:11.5px;font-weight:700;color:var(--text-muted);">Quick-Tap Saved Add-ons / Substitutions:</span>
            <button type="button" class="btn-secondary" id="togglePresetEditBtn" style="min-height:28px;padding:2px 10px;font-size:12px;">${presetEditMode ? "✓ Done" : "✏️ Edit saved"}</button>
          </div>`;

    const presetsHtml = presetsToShow.length > 0 && presetEditMode
      ? `<div>
          ${presetHeader}
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${presetsToShow.map((p) => `
              <div data-mpresetrow="${escapeHtml(p.id)}" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;background:var(--cream);border:1.5px solid var(--border);border-radius:10px;padding:6px 8px;">
                <button type="button" class="extra-kind-badge ${p.kind === "Sub" ? "sub" : "add"}" data-mpresetkind="${p.kind === "Sub" ? "Sub" : "Add"}" title="Tap to switch between Additional and Substitution">${p.kind === "Sub" ? "🔄 Sub" : "➕ Add"}</button>
                <input type="text" class="customer-input" data-mpresetname value="${escapeHtml(p.name)}" style="flex:1;min-width:130px;padding:5px 8px;font-size:13.5px;" />
                <span style="font-size:12.5px;font-weight:800;color:var(--text-muted);">₱</span>
                <input type="number" class="customer-input" data-mpresetprice value="${Number(p.price) || 0}" step="1" style="width:74px;padding:5px 7px;font-size:13.5px;text-align:right;" />
                <button type="button" class="btn-primary" data-mpresetsave="${escapeHtml(p.id)}" style="min-height:30px;padding:0 10px;font-size:12.5px;">💾 Save</button>
                <button type="button" class="btn-secondary" data-mpresetdel="${escapeHtml(p.id)}" style="min-height:30px;width:30px;padding:0;color:var(--red);border-color:#f1c2be;font-size:13px;" title="Delete saved button">✕</button>
              </div>`).join("")}
          </div>
        </div>`
      : presetsToShow.length > 0
      ? `<div>
          ${presetHeader}
          <div class="extras-preset-list">
            ${presetsToShow.map((p) => {
              const pNum = Number(p.price) || 0;
              const priceTxt = pNum > 0 ? ` (+${formatPHP(pNum)})` : (pNum < 0 ? ` (-${formatPHP(Math.abs(pNum))})` : " (₱0)");
              const icon = p.kind === "Sub" ? "🔄 Sub:" : "➕";
              return `<button type="button" class="extra-preset-pill ${p.kind === "Sub" ? "sub-kind" : ""}" data-presetid="${escapeHtml(p.id)}">
                ${icon} ${escapeHtml(p.name)}${priceTxt}
              </button>`;
            }).join("")}
          </div>
        </div>`
      : "";

    const appliedHtml = pendingCustomExtras.length > 0
      ? `<div class="extra-applied-list">
          ${pendingCustomExtras.map((ex, idx) => `
            <div class="extra-applied-row">
              <button type="button" class="extra-kind-badge ${ex.kind === "Sub" ? "sub" : "add"}" data-togglekind="${idx}" title="Tap to switch between Additional and Substitution">
                ${ex.kind === "Sub" ? "🔄 Sub" : "➕ Add"}
              </button>
              <span style="flex:1;font-size:13.5px;font-weight:700;color:var(--text);">${escapeHtml(ex.name)}</span>
              <div style="display:flex;align-items:center;gap:4px;">
                <span style="font-size:12.5px;font-weight:800;color:var(--text-muted);">₱</span>
                <input type="number" class="customer-input" data-extraprice="${idx}" value="${Number(ex.price) || 0}" step="1" style="width:78px;padding:5px 8px;font-size:13.5px;text-align:right;" />
              </div>
              <button type="button" class="btn-secondary" data-removeextra="${idx}" style="min-height:30px;width:30px;padding:0;display:inline-flex;align-items:center;justify-content:center;color:var(--red);border-color:#f1c2be;font-size:13px;" title="Remove">✕</button>
            </div>
          `).join("")}
        </div>`
      : "";

    html += `
      <div class="extras-box">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div class="mod-group-title" style="margin:0;">➕ Additionals &amp; 🔄 Substitutions (Self-Priced)</div>
          <span style="font-size:11.5px;color:var(--text-muted);">Auto-calculates into total</span>
        </div>
        ${presetsHtml}
        ${appliedHtml}
        <div class="extra-kind-toggle">
          <button type="button" class="extra-kind-btn ${pendingDraftKind === "Add" ? "active" : ""}" data-draftkind="Add">➕ Additional</button>
          <button type="button" class="extra-kind-btn ${pendingDraftKind === "Sub" ? "active" : ""}" data-draftkind="Sub">🔄 Substitution</button>
        </div>
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
          <input type="text" id="customExtraNameInput" class="customer-input" style="flex:1;min-width:165px;padding:9px 11px;font-size:14px;" placeholder="${pendingDraftKind === "Sub" ? "e.g. Oat Milk, Soy Milk, Decaf..." : "e.g. Extra Shot, Syrup, Pearl, Egg..."}" value="${escapeHtml(pendingDraftName)}" />
          <input type="number" id="customExtraPriceInput" class="customer-input" style="flex:0 0 auto;width:96px;padding:9px 10px;font-size:14px;" placeholder="₱ Price" step="1" value="${escapeHtml(pendingDraftPrice)}" />
          <button type="button" class="btn-secondary" id="addCustomExtraBtn" style="min-height:40px;padding:8px 13px;font-size:13.5px;border-color:var(--caramel);color:var(--caramel-dark);">+ Add</button>
        </div>
        <label style="display:flex;align-items:center;gap:7px;font-size:12px;color:var(--text-muted);cursor:pointer;user-select:none;">
          <input type="checkbox" id="saveExtraPresetChk" style="width:15px;height:15px;" ${pendingDraftSavePreset ? "checked" : ""} />
          ⭐ Also save as a reusable quick-tap button with this price
        </label>
      </div>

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
        <input type="text" id="modNoteInput" class="customer-input" style="width:100%;" placeholder="e.g. Less sweet, extra hot, separate sauce..." value="${escapeHtml(pendingNote)}" />
      </div>
    `;
    body.innerHTML = html;
    updateModConfirmButtonLabel();

    body.querySelectorAll(".mod-opt-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        snapshotDraftInputsFromDom();
        const gId = btn.dataset.group;
        const optName = btn.dataset.opt;
        const grp = activeModGroups.find((g) => g.id === gId);
        if (!grp) return;

        if (grp.type === "single") {
          const cur = pendingSelections[gId] || [];
          if (!grp.required && cur.includes(optName)) {
            pendingSelections[gId] = [];
          } else {
            pendingSelections[gId] = [optName];
          }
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

    body.querySelectorAll("button[data-presetid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        snapshotDraftInputsFromDom();
        const preset = getAddonPresets().find((p) => p.id === btn.dataset.presetid);
        if (!preset) return;
        pendingCustomExtras.push({
          kind: preset.kind === "Sub" ? "Sub" : "Add",
          name: sanitizeExtraName(preset.name),
          price: Number(preset.price) || 0
        });
        renderModifierBody();
      });
    });

    const togglePresetEditBtn = document.getElementById("togglePresetEditBtn");
    if (togglePresetEditBtn) {
      togglePresetEditBtn.addEventListener("click", () => {
        if (!presetEditMode) {
          guardAdminAction("Edit Saved Add-on Shortcuts", () => {
            snapshotDraftInputsFromDom();
            presetEditMode = true;
            renderModifierBody();
          });
        } else {
          snapshotDraftInputsFromDom();
          presetEditMode = false;
          renderModifierBody();
        }
      });
    }

    body.querySelectorAll("button[data-mpresetkind]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.mpresetkind === "Sub" ? "Add" : "Sub";
        btn.dataset.mpresetkind = next;
        btn.className = `extra-kind-badge ${next === "Sub" ? "sub" : "add"}`;
        btn.textContent = next === "Sub" ? "🔄 Sub" : "➕ Add";
      });
    });

    const saveModalPresetRow = (presetId) => {
      const row = body.querySelector(`[data-mpresetrow="${CSS.escape(presetId)}"]`);
      if (!row) return;
      snapshotDraftInputsFromDom();
      const ok = updateAddonPreset(presetId, {
        kind: row.querySelector("[data-mpresetkind]").dataset.mpresetkind,
        name: row.querySelector("[data-mpresetname]").value,
        price: row.querySelector("[data-mpresetprice]").value
      });
      if (ok) renderModifierBody();
    };

    body.querySelectorAll("button[data-mpresetsave]").forEach((btn) => {
      btn.addEventListener("click", () => saveModalPresetRow(btn.dataset.mpresetsave));
    });
    body.querySelectorAll("[data-mpresetrow] input").forEach((inp) => {
      inp.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          saveModalPresetRow(inp.closest("[data-mpresetrow]").dataset.mpresetrow);
        }
      });
    });
    body.querySelectorAll("button[data-mpresetdel]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const preset = getAddonPresets().find((p) => p.id === btn.dataset.mpresetdel);
        if (!preset) return;
        guardAdminAction(`Delete Saved Shortcut "${preset.name}"`, () => {
          recordAutoSafetySnapshot(`Before deleting saved shortcut "${preset.name}"`, true);
          snapshotDraftInputsFromDom();
          saveAddonPresets(getAddonPresets().filter((p) => p.id !== btn.dataset.mpresetdel));
          renderModifierBody();
        });
      });
    });

    body.querySelectorAll("button[data-togglekind]").forEach((btn) => {
      btn.addEventListener("click", () => {
        snapshotDraftInputsFromDom();
        const idx = Number(btn.dataset.togglekind);
        if (!pendingCustomExtras[idx]) return;
        pendingCustomExtras[idx].kind = pendingCustomExtras[idx].kind === "Sub" ? "Add" : "Sub";
        renderModifierBody();
      });
    });

    body.querySelectorAll("input[data-extraprice]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const idx = Number(inp.dataset.extraprice);
        if (!pendingCustomExtras[idx]) return;
        pendingCustomExtras[idx].price = Number(inp.value) || 0;
        updateModConfirmButtonLabel();
      });
    });

    body.querySelectorAll("button[data-removeextra]").forEach((btn) => {
      btn.addEventListener("click", () => {
        snapshotDraftInputsFromDom();
        const idx = Number(btn.dataset.removeextra);
        pendingCustomExtras.splice(idx, 1);
        renderModifierBody();
      });
    });

    body.querySelectorAll("button[data-draftkind]").forEach((btn) => {
      btn.addEventListener("click", () => {
        snapshotDraftInputsFromDom();
        pendingDraftKind = btn.dataset.draftkind === "Sub" ? "Sub" : "Add";
        renderModifierBody();
      });
    });

    const draftNameInput = document.getElementById("customExtraNameInput");
    const draftPriceInput = document.getElementById("customExtraPriceInput");
    const addExtraBtn = document.getElementById("addCustomExtraBtn");

    draftNameInput.addEventListener("input", updateModConfirmButtonLabel);
    draftPriceInput.addEventListener("input", updateModConfirmButtonLabel);

    const handleAddExtraClick = () => {
      if (!draftNameInput.value.trim()) {
        draftNameInput.focus();
        return;
      }
      if (commitDraftExtraIfPresent()) {
        renderModifierBody();
      }
    };
    addExtraBtn.addEventListener("click", handleAddExtraClick);
    draftNameInput.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        handleAddExtraClick();
      }
    });
    draftPriceInput.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        handleAddExtraClick();
      }
    });

    document.getElementById("modQtyMinus").addEventListener("click", () => {
      if (pendingQty > 1) {
        snapshotDraftInputsFromDom();
        pendingQty--;
        renderModifierBody();
      }
    });
    document.getElementById("modQtyPlus").addEventListener("click", () => {
      snapshotDraftInputsFromDom();
      pendingQty++;
      renderModifierBody();
    });
  }

  function closeModModal() {
    document.getElementById("modifierModal").classList.remove("open");
    pendingItem = null;
    editingCartIdx = null;
  }

  document.getElementById("closeModModal").addEventListener("click", closeModModal);
  document.getElementById("cancelModBtn").addEventListener("click", closeModModal);
  document.getElementById("confirmModBtn").addEventListener("click", () => {
    if (!pendingItem) return;
    // Auto-commit any typed additional/substitution in the input boxes even if cashier tapped Confirm directly!
    commitDraftExtraIfPresent();

    const noteEl = document.getElementById("modNoteInput");
    const note = (noteEl ? noteEl.value : pendingNote).trim();
    const baseModLabels = [];
    let stdExtraPrice = 0;

    const activeModGroups = window.getTambayanItemModifiers(pendingItem);
    for (let i = 0; i < activeModGroups.length; i++) {
      const grp = activeModGroups[i];
      const chosen = pendingSelections[grp.id] || [];
      if (grp.required && chosen.length < Math.max(1, grp.min || 1)) {
        alert(`Please choose at least ${Math.max(1, grp.min || 1)} option(s) for "${grp.label}".`);
        return;
      }
      chosen.forEach((cName) => {
        const optObj = grp.options.find((o) => o.name === cName);
        if (optObj) {
          const priceSuffix = optObj.price > 0 ? ` (+₱${optObj.price})` : (optObj.price < 0 ? ` (-₱${Math.abs(optObj.price)})` : "");
          baseModLabels.push(`${cName}${priceSuffix}`);
          stdExtraPrice += Number(optObj.price) || 0;
        }
      });
    }

    // If editing an existing cart line whose menu item had no modifier schema (e.g. legacy/QR line), preserve any non-custom baseMods
    if (editingCartIdx !== null && cart[editingCartIdx] && activeModGroups.length === 0) {
      const priorBase = cart[editingCartIdx].baseMods;
      if (Array.isArray(priorBase) && priorBase.length > 0) {
        priorBase.forEach((m) => baseModLabels.push(m));
      }
      if (typeof cart[editingCartIdx].stdModPrice === "number") {
        stdExtraPrice = cart[editingCartIdx].stdModPrice;
      }
    }

    const cleanExtras = pendingCustomExtras.map((ex) => ({
      kind: ex.kind === "Sub" ? "Sub" : "Add",
      name: sanitizeExtraName(ex.name),
      price: Number(ex.price) || 0
    }));

    if (editingCartIdx !== null && cart[editingCartIdx]) {
      const basePrice = Number(pendingItem.price) || 0;
      const customSum = sumCustomExtras(cleanExtras);
      const unitPrice = Math.max(0, basePrice + stdExtraPrice + customSum);
      const allMods = [...baseModLabels, ...cleanExtras.map(formatCustomExtraLabel)];
      const sig = `${pendingItem.id || pendingItem.name}::${allMods.join("|")}::${note}`;

      cart[editingCartIdx] = Object.assign({}, cart[editingCartIdx], {
        sig,
        basePrice,
        stdModPrice: stdExtraPrice,
        baseMods: baseModLabels,
        customExtras: cleanExtras,
        mods: allMods,
        unitPrice,
        note,
        qty: pendingQty,
        servedQty: Math.min(pendingQty, Number(cart[editingCartIdx].servedQty) || 0)
      });
      syncDefaultTakeoutBoxes();
      renderCart();
    } else {
      addToCart(pendingItem, baseModLabels, stdExtraPrice, cleanExtras, note, pendingQty);
    }
    closeModModal();
  });

  // Cart Operations
  function addToCart(item, baseModLabels, stdExtraPrice, customExtras, note, qty) {
    const cleanBaseMods = Array.isArray(baseModLabels) ? baseModLabels : [];
    const cleanExtras = Array.isArray(customExtras) ? customExtras : [];
    const basePrice = Number(item.price) || 0;
    const stdPrice = Number(stdExtraPrice) || 0;
    const customSum = sumCustomExtras(cleanExtras);
    const unitPrice = Math.max(0, basePrice + stdPrice + customSum);
    const allMods = [...cleanBaseMods, ...cleanExtras.map(formatCustomExtraLabel)];
    const sig = `${item.id}::${allMods.join("|")}::${note}`;
    const existing = cart.find((c) => c.sig === sig);
    if (existing) {
      existing.qty += qty;
    } else {
      cart.push({
        sig,
        itemId: item.id,
        category: item.category || "",
        name: item.name,
        basePrice,
        stdModPrice: stdPrice,
        baseMods: cleanBaseMods,
        customExtras: cleanExtras,
        unitPrice,
        mods: allMods,
        note: note || "",
        qty,
        servedQty: 0
      });
    }
    syncDefaultTakeoutBoxes();
    renderCart();
  }

  function calculateTotals() {
    const subtotal = cart.reduce((sum, c) => sum + c.unitPrice * c.qty, 0);
    const count = cart.reduce((sum, c) => sum + c.qty, 0);
    const boxes = orderType === "Takeout" && cart.length > 0 ? takeoutBoxes : 0;
    const takeoutFee = boxes * BOX_UNIT_PRICE;
    const discType = document.getElementById("discountSelect").value;
    let discount = 0;
    if (discType === "sc_pwd") discount = subtotal * 0.2;
    else if (discType === "promo10") discount = subtotal * 0.1;
    else if (discType === "custom") {
      discount = Math.min(subtotal + takeoutFee, Math.max(0, Number(document.getElementById("customDiscountInput").value) || 0));
    }
    const grandTotal = Math.max(0, subtotal + takeoutFee - discount);
    return { subtotal, count, boxes, takeoutFee, discount, discType, grandTotal };
  }

  function isAlreadyPaidOrder(ord) {
    return Boolean(ord && ord.status !== "pending_verification");
  }

  function renderCart() {
    const strip = document.getElementById("editingQrStrip");
    const removeEditBtn = document.getElementById("removeEditingOrderBtn");
    if (editingQrOrder) {
      strip.style.display = "flex";
      if (isAlreadyPaidOrder(editingQrOrder)) {
        document.getElementById("editingStripTitle").textContent =
          `✏️ Editing Order #${editingQrOrder.orderNumber || "-"} (${String(editingQrOrder.status || "").toUpperCase()})`;
        document.getElementById("editingQrLabel").textContent =
          `${editingQrOrder.customerName} • Previously Paid ${formatPHP(editingQrOrder.total)} (${editingQrOrder.paymentMethod || "Cash"})`;
        if (removeEditBtn) {
          removeEditBtn.textContent = "🚫 Void Sale";
          removeEditBtn.title = "Void this paid sale (requires Staff PIN & reason)";
        }
      } else {
        document.getElementById("editingStripTitle").textContent = "📲 Reviewing QR Order";
        document.getElementById("editingQrLabel").textContent =
          `${editingQrOrder.customerName} (${editingQrOrder.paymentMethod}${editingQrOrder.paymentRef ? " • Ref " + editingQrOrder.paymentRef : ""})`;
        if (removeEditBtn) {
          removeEditBtn.textContent = "✕ Decline QR";
          removeEditBtn.title = "Decline this unpaid incoming QR order";
        }
      }
    } else {
      strip.style.display = "none";
    }

    const list = document.getElementById("cartList");
    if (cart.length === 0) {
      list.innerHTML = `<div class="cart-empty">
        <div class="cart-empty-icon">☕</div>
        <div class="cart-empty-title">No items in ticket yet</div>
        <div class="cart-empty-sub">Tap any drink or meal on the left to build an order.</div>
      </div>`;
    } else {
      list.innerHTML = cart.map((c, idx) => {
        const isPika = c.unitPrice <= 20;
        const extrasCount = Array.isArray(c.customExtras) ? c.customExtras.length : 0;
        const addonBtnLabel = extrasCount > 0 ? `✏️ Add-ons (${extrasCount})` : "+ Add-on / Sub";
        const details = [...(c.mods || []), c.note ? `Note: ${c.note}` : ""].filter(Boolean).join(" • ");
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
              <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;justify-content:flex-end;">
                <button class="addon-cart-btn ${extrasCount > 0 ? "has-addons" : ""}" data-act="customize" data-idx="${idx}" title="Add or edit custom-priced additionals & substitutions">${addonBtnLabel}</button>
                <button class="note-link" data-act="note" data-idx="${idx}">${c.note ? "Edit Note" : "+ Note"}</button>
              </div>
            </div>
          </div>
        `;
      }).join("");

      list.querySelectorAll("button[data-act]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.dataset.idx);
          const act = btn.dataset.act;
          if (!cart[idx]) return;
          if (act === "customize") {
            const c = cart[idx];
            const catalogMatch = menuItems.find((m) => m.id === c.itemId || m.name === c.name);
            const modalItem = catalogMatch
              ? Object.assign({}, catalogMatch, {
                  price: typeof c.basePrice === "number" ? c.basePrice : catalogMatch.price
                })
              : {
                  id: c.itemId || "custom",
                  name: c.name,
                  category: c.category || "",
                  price: typeof c.basePrice === "number" ? c.basePrice : c.unitPrice,
                  modifiers: []
                };
            openModifierModal(modalItem, idx);
            return;
          }
          if (act === "inc") cart[idx].qty += 1;
          else if (act === "inc5") cart[idx].qty += 5;
          else if (act === "dec") {
            cart[idx].qty -= 1;
            if (cart[idx].qty <= 0) {
              cart.splice(idx, 1);
            } else if (typeof cart[idx].servedQty === "number") {
              cart[idx].servedQty = Math.min(cart[idx].servedQty, cart[idx].qty);
            }
          } else if (act === "note") {
            const updated = prompt(`Special note for ${cart[idx].name}:`, cart[idx].note || "");
            if (updated !== null) cart[idx].note = updated.trim();
          }
          syncDefaultTakeoutBoxes();
          renderCart();
        });
      });
    }

    const { subtotal, count, boxes, takeoutFee, discount, grandTotal } = calculateTotals();
    const regBoxRow = document.getElementById("registerTakeoutBoxRow");
    if (orderType === "Takeout" && cart.length > 0) {
      regBoxRow.style.display = "flex";
      document.getElementById("regBoxCount").textContent = boxes;
    } else {
      regBoxRow.style.display = "none";
    }

    document.getElementById("cartCountLabel").textContent = count;
    const topTicketCountEl = document.getElementById("ticketTopCountBadge");
    if (topTicketCountEl) topTicketCountEl.textContent = count;
    document.getElementById("subtotalLabel").textContent = formatPHP(subtotal);
    const takeoutLine = document.getElementById("takeoutFeeLine");
    if (takeoutFee > 0) {
      takeoutLine.style.display = "flex";
      document.getElementById("takeoutBoxesSummary").textContent = `${boxes} × ₱${BOX_UNIT_PRICE}`;
      document.getElementById("takeoutFeeLabel").textContent = "+" + formatPHP(takeoutFee);
    } else {
      takeoutLine.style.display = "none";
    }
    const discLine = document.getElementById("discountLine");
    if (discount > 0) {
      discLine.style.display = "flex";
      document.getElementById("discountAmountLabel").textContent = "-" + formatPHP(discount);
    } else {
      discLine.style.display = "none";
    }
    document.getElementById("grandTotalLabel").textContent = formatPHP(grandTotal);

    disarmClearCartButton();
    const chargeBtn = document.getElementById("chargeBtn");
    if (cart.length === 0 && editingQrOrder) {
      if (isAlreadyPaidOrder(editingQrOrder)) {
        // Safety: Never turn the primary Charge button into a Void trigger on an already-paid sale!
        chargeBtn.disabled = true;
        chargeBtn.textContent = "Add Item to Save Order";
      } else {
        chargeBtn.disabled = false;
        chargeBtn.textContent = "✕ Decline Unpaid QR Order";
      }
    } else {
      chargeBtn.disabled = cart.length === 0;
      if (cart.length === 0) {
        chargeBtn.textContent = "Charge ₱0";
      } else if (editingQrOrder && isAlreadyPaidOrder(editingQrOrder)) {
        const prevPaid = Number(editingQrOrder.total) || 0;
        const diff = grandTotal - prevPaid;
        if (Math.abs(diff) < 0.005) {
          chargeBtn.textContent = `✅ Save Changes (${formatPHP(grandTotal)})`;
        } else if (diff > 0) {
          chargeBtn.textContent = `Update & Collect +${formatPHP(diff)}`;
        } else {
          chargeBtn.textContent = `Update & Refund ${formatPHP(Math.abs(diff))}`;
        }
      } else if (editingQrOrder) {
        chargeBtn.textContent = `Verify & Charge ${formatPHP(grandTotal)}`;
      } else {
        chargeBtn.textContent = `Charge ${formatPHP(grandTotal)}`;
      }
    }
  }

  document.getElementById("regBoxMinus").addEventListener("click", () => setTakeoutBoxes(takeoutBoxes - 1));
  document.getElementById("regBoxPlus").addEventListener("click", () => setTakeoutBoxes(takeoutBoxes + 1));
  document.getElementById("chkBoxMinus").addEventListener("click", () => setTakeoutBoxes(takeoutBoxes - 1));
  document.getElementById("chkBoxPlus").addEventListener("click", () => setTakeoutBoxes(takeoutBoxes + 1));

  document.getElementById("removeEditingOrderBtn").addEventListener("click", () => {
    if (editingQrOrder) {
      openCancelOrderModal(editingQrOrder.id);
    }
  });

  document.getElementById("cancelQrEditBtn").addEventListener("click", () => {
    editingQrOrder = null;
    cart = [];
    takeoutBoxes = 0;
    takeoutBoxesManual = false;
    document.getElementById("customerNameInput").value = "";
    document.getElementById("discountSelect").value = "none";
    document.getElementById("customDiscountRow").style.display = "none";
    renderCart();
  });

  document.getElementById("discountSelect").addEventListener("change", (e) => {
    document.getElementById("customDiscountRow").style.display = e.target.value === "custom" ? "block" : "none";
    renderCart();
  });
  document.getElementById("customDiscountInput").addEventListener("input", renderCart);

  let clearCartArmedTimer = null;
  function disarmClearCartButton() {
    if (clearCartArmedTimer) {
      clearTimeout(clearCartArmedTimer);
      clearCartArmedTimer = null;
    }
    const clrBtn = document.getElementById("clearCartBtn");
    if (clrBtn) {
      clrBtn.classList.remove("is-armed");
      clrBtn.textContent = "Clear";
    }
  }

  document.getElementById("clearCartBtn").addEventListener("click", () => {
    if (cart.length === 0 && !editingQrOrder) return;
    const totalUnits = cart.reduce((s, c) => s + (Number(c.qty) || 1), 0);
    const needsSecondTap = totalUnits >= 2 || Boolean(editingQrOrder) || cart.some((c) => (c.mods && c.mods.length > 0) || c.note);
    const clrBtn = document.getElementById("clearCartBtn");

    if (needsSecondTap && clrBtn && !clrBtn.classList.contains("is-armed")) {
      clrBtn.classList.add("is-armed");
      clrBtn.textContent = "⚠️ Clear?";
      if (clearCartArmedTimer) clearTimeout(clearCartArmedTimer);
      clearCartArmedTimer = setTimeout(disarmClearCartButton, 3500);
      return;
    }

    disarmClearCartButton();
    editingQrOrder = null;
    cart = [];
    takeoutBoxes = 0;
    takeoutBoxesManual = false;
    document.getElementById("customerNameInput").value = "";
    document.getElementById("discountSelect").value = "none";
    document.getElementById("customDiscountRow").style.display = "none";
    renderCart();
  });

  // Shared helper: Load ANY order (Unpaid QR, Preparing, Ready, or Completed/Served) into Register for editing
  function loadOrderIntoCart(ord) {
    editingQrOrder = ord;
    takeoutBoxesManual = false;
    cart = (ord.items || []).map((it) => {
      const unitPrice = Number(it.unitPrice) || 0;
      const customExtras = Array.isArray(it.customExtras)
        ? it.customExtras.map((ex) => ({
            kind: ex.kind === "Sub" ? "Sub" : "Add",
            name: sanitizeExtraName(ex.name),
            price: Number(ex.price) || 0
          }))
        : [];
      const customSum = sumCustomExtras(customExtras);
      const customLabelsSet = new Set(customExtras.map(formatCustomExtraLabel));
      const baseMods = Array.isArray(it.baseMods)
        ? [...it.baseMods]
        : (it.mods || []).filter((m) => !customLabelsSet.has(m));

      const catalogMatch = menuItems.find((m) => m.id === it.itemId || m.name === it.name);
      let stdModPrice = typeof it.stdModPrice === "number" ? it.stdModPrice : 0;
      if (typeof it.stdModPrice !== "number" && catalogMatch) {
        window.getTambayanItemModifiers(catalogMatch).forEach((grp) => {
          grp.options.forEach((opt) => {
            if (opt.price > 0 && baseMods.includes(`${opt.name} (+₱${opt.price})`)) {
              stdModPrice += Number(opt.price) || 0;
            }
          });
        });
      }
      const basePrice = typeof it.basePrice === "number"
        ? it.basePrice
        : Math.max(0, unitPrice - customSum - stdModPrice);
      const allMods = it.mods ? [...it.mods] : [...baseMods, ...customExtras.map(formatCustomExtraLabel)];

      const lineQty = Number(it.qty) || 1;
      const priorServed = typeof it.servedQty === "number"
        ? Math.max(0, Math.min(lineQty, Math.floor(it.servedQty)))
        : (it.served ? lineQty : 0);

      return {
        sig: `${it.itemId || it.name}::${allMods.join("|")}::${it.note || ""}`,
        itemId: it.itemId || (catalogMatch ? catalogMatch.id : ""),
        category: it.category || (catalogMatch ? catalogMatch.category : ""),
        name: it.name,
        basePrice,
        stdModPrice,
        baseMods,
        customExtras,
        unitPrice,
        mods: allMods,
        note: it.note || "",
        qty: lineQty,
        servedQty: priorServed,
        served: priorServed >= lineQty
      };
    });
    document.getElementById("customerNameInput").value = ord.customerName || "";

    if (ord.orderType === "Takeout") {
      if (isAlreadyPaidOrder(ord)) {
        const savedBoxes = typeof ord.takeoutBoxes === "number"
          ? ord.takeoutBoxes
          : (ord.takeoutFee ? Math.round(ord.takeoutFee / BOX_UNIT_PRICE) : 0);
        takeoutBoxes = savedBoxes;
        takeoutBoxesManual = true;
      } else if (typeof ord.takeoutBoxes === "number" && ord.takeoutBoxes > 0) {
        takeoutBoxes = ord.takeoutBoxes;
        takeoutBoxesManual = true;
      }
    }
    setOrderTypeUI(ord.orderType === "Takeout" ? "Takeout" : "Dine-In");

    const savedDiscType = ord.discountType || "none";
    const discSelect = document.getElementById("discountSelect");
    discSelect.value = ["none", "sc_pwd", "promo10", "custom"].includes(savedDiscType) ? savedDiscType : "none";
    if (discSelect.value === "custom") {
      document.getElementById("customDiscountRow").style.display = "block";
      document.getElementById("customDiscountInput").value = Number(ord.discount) || 0;
    } else {
      document.getElementById("customDiscountRow").style.display = "none";
      document.getElementById("customDiscountInput").value = "";
    }
    renderCart();
  }

  // Checkout Modal
  function getAmountToCollectNow() {
    const { grandTotal } = calculateTotals();
    if (editingQrOrder && isAlreadyPaidOrder(editingQrOrder)) {
      const prevPaid = Number(editingQrOrder.total) || 0;
      return grandTotal - prevPaid; // positive = collect more, 0 = even swap, negative = refund
    }
    return grandTotal;
  }

  function syncCheckoutBalanceUI() {
    const { boxes, takeoutFee, grandTotal } = calculateTotals();
    const chkRow = document.getElementById("checkoutTakeoutBoxRow");
    if (orderType === "Takeout") {
      chkRow.style.display = "flex";
      document.getElementById("chkBoxCount").textContent = boxes;
      document.getElementById("chkBoxFeePreview").textContent = "+" + formatPHP(takeoutFee);
    } else {
      chkRow.style.display = "none";
    }

    const editBox = document.getElementById("editBalanceBox");
    const stageRow = document.getElementById("editOrderStageRow");
    const dueLabel = document.getElementById("checkoutTotalDueLabel");
    const dueVal = document.getElementById("checkoutTotalDue");
    const dueBanner = document.getElementById("amountDueBanner");

    if (editingQrOrder && isAlreadyPaidOrder(editingQrOrder)) {
      const prevPaid = Number(editingQrOrder.total) || 0;
      const diff = grandTotal - prevPaid;
      editBox.style.display = "flex";
      stageRow.style.display = "block";
      document.getElementById("editPrevPaidVal").textContent = `${formatPHP(prevPaid)} (${editingQrOrder.paymentMethod || "Cash"})`;
      document.getElementById("editNewTotalVal").textContent = formatPHP(grandTotal);

      if (Math.abs(diff) < 0.005) {
        dueBanner.style.background = "var(--green-bg)";
        dueLabel.textContent = "Balance Difference";
        dueVal.style.color = "var(--green)";
        dueVal.textContent = "₱0 (No Extra Charge)";
      } else if (diff > 0) {
        dueBanner.style.background = "var(--amber-bg)";
        dueLabel.textContent = "Additional Amount to Collect";
        dueVal.style.color = "var(--espresso)";
        dueVal.textContent = "+" + formatPHP(diff);
      } else {
        dueBanner.style.background = "var(--green-bg)";
        dueLabel.textContent = "Refund / Change Back to Customer";
        dueVal.style.color = "var(--green)";
        dueVal.textContent = formatPHP(Math.abs(diff));
      }

      const toCollect = Math.max(0, diff);
      buildQuickCashButtons(toCollect);
      document.getElementById("cashTenderedInput").value = Math.ceil(toCollect);
    } else {
      editBox.style.display = "none";
      stageRow.style.display = "none";
      dueBanner.style.background = "var(--cream)";
      dueLabel.textContent = "Amount Due";
      dueVal.style.color = "var(--espresso)";
      dueVal.textContent = formatPHP(grandTotal);
      buildQuickCashButtons(grandTotal);
      document.getElementById("cashTenderedInput").value = Math.ceil(grandTotal);
    }
    selectPayMethod(selectedPayMethod);
  }

  function refreshCheckoutTotalsAfterBoxChange() {
    syncCheckoutBalanceUI();
  }

  function openCheckoutModal(preferredMethod) {
    if (cart.length === 0) return;
    syncDefaultTakeoutBoxes();
    renderCart();

    const paidEdit = editingQrOrder && isAlreadyPaidOrder(editingQrOrder);
    document.getElementById("checkoutModalHeading").textContent = paidEdit
      ? `Save Edited Order #${editingQrOrder.orderNumber || "-"}`
      : editingQrOrder
      ? "Collect Counter Payment (QR Order)"
      : "Checkout Order";
    document.getElementById("checkoutCustomerInput").value = document.getElementById("customerNameInput").value.trim();
    document.getElementById("payRefInput").value = editingQrOrder ? editingQrOrder.paymentRef || "" : "";
    updateCustomerNameRequirementUI();
    clearCustomerNameValidationError();

    if (paidEdit) {
      const oldQty = (editingQrOrder.items || []).reduce((s, i) => s + (Number(i.qty) || 0), 0);
      const newQty = cart.reduce((s, i) => s + (Number(i.qty) || 0), 0);
      const defaultStage = (editingQrOrder.status === "completed" || editingQrOrder.status === "ready") && newQty > oldQty
        ? "preparing"
        : (editingQrOrder.status || "preparing");
      document.getElementById("editOrderStageSelect").value =
        ["preparing", "ready", "completed"].includes(defaultStage) ? defaultStage : "preparing";
    }

    const validMethods = ["Cash", "GCash", "Maya", "Bank / Card"];
    const initMethod = paidEdit && validMethods.includes(editingQrOrder.paymentMethod)
      ? editingQrOrder.paymentMethod
      : (preferredMethod || "Cash");
    selectedPayMethod = initMethod;

    syncCheckoutBalanceUI();
    syncCheckoutPrintPillsUI();
    document.getElementById("checkoutModal").classList.add("open");
    const custField = document.getElementById("checkoutCustomerInput");
    if (custField && !custField.value) {
      focusEditableInput(custField, false);
    }
  }

  document.getElementById("chargeBtn").addEventListener("click", () => {
    if (cart.length === 0 && editingQrOrder) {
      if (!isAlreadyPaidOrder(editingQrOrder)) {
        openCancelOrderModal(editingQrOrder.id);
      }
      return;
    }
    openCheckoutModal("Cash");
  });

  function selectPayMethod(method) {
    selectedPayMethod = method;
    document.querySelectorAll(".pay-btn").forEach((b) => {
      b.classList.toggle("selected", b.dataset.pay === method);
    });
    const collectNow = getAmountToCollectNow();
    const needsMoneyCollection = collectNow > 0.005;
    document.getElementById("cashSection").style.display = method === "Cash" && needsMoneyCollection ? "block" : "none";
    document.getElementById("refSection").style.display = method !== "Cash" && needsMoneyCollection ? "block" : "none";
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
    const collectNow = getAmountToCollectNow();
    const completeBtn = document.getElementById("completeSaleBtn");
    const paidEdit = editingQrOrder && isAlreadyPaidOrder(editingQrOrder);

    if (paidEdit) {
      completeBtn.textContent = collectNow < -0.005
        ? `✅ Confirm Refund (${formatPHP(Math.abs(collectNow))}) & Save`
        : "✅ Save Updated Order";
    } else {
      completeBtn.textContent = "✅ Confirm & Queue Order";
    }

    if (selectedPayMethod !== "Cash" || collectNow <= 0.005) {
      completeBtn.disabled = false;
      return;
    }
    const tendered = Number(document.getElementById("cashTenderedInput").value) || 0;
    const diff = tendered - collectNow;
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

  function dismissCheckoutModal() {
    document.getElementById("checkoutModal").classList.remove("open");
    if (editingQrOrder && document.getElementById("tab-orders").classList.contains("active")) {
      editingQrOrder = null;
      cart = [];
      takeoutBoxes = 0;
      takeoutBoxesManual = false;
      document.getElementById("customerNameInput").value = "";
      renderCart();
    }
  }

  document.getElementById("customerNameInput").addEventListener("input", () => {
    clearCustomerNameValidationError();
  });
  document.getElementById("checkoutCustomerInput").addEventListener("input", (e) => {
    document.getElementById("customerNameInput").value = e.target.value;
    clearCustomerNameValidationError();
  });

  document.getElementById("cashTenderedInput").addEventListener("input", updateChangeBanner);
  document.getElementById("closeCheckoutModal").addEventListener("click", dismissCheckoutModal);
  document.getElementById("cancelCheckoutBtn").addEventListener("click", dismissCheckoutModal);

  document.getElementById("completeSaleBtn").addEventListener("click", () => {
    if (cart.length === 0) return;
    const rawName = document.getElementById("checkoutCustomerInput").value.trim();
    if (isCustomerNameRequired() && !rawName) {
      const chkInput = document.getElementById("checkoutCustomerInput");
      const errBox = document.getElementById("checkoutCustomerError");
      chkInput.classList.add("input-error");
      if (errBox) errBox.style.display = "block";
      chkInput.focus();
      return;
    }
    const seqNum = editingQrOrder && editingQrOrder.orderNumber ? editingQrOrder.orderNumber : nextOrderNumber();
    const customerName = rawName || `Walk-in #${seqNum}`;
    const { subtotal, boxes, takeoutFee, discount, discType, grandTotal } = calculateTotals();
    const collectNow = getAmountToCollectNow();
    const rawTendered = Number(document.getElementById("cashTenderedInput").value) || 0;
    const change = selectedPayMethod === "Cash" && collectNow > 0.005 ? Math.max(0, rawTendered - collectNow) : 0;
    const tendered = selectedPayMethod === "Cash" ? grandTotal + change : grandTotal;

    let confirmedOrderRef = null;
    if (editingQrOrder) {
      const paidEdit = isAlreadyPaidOrder(editingQrOrder);
      const nextStatus = paidEdit
        ? (document.getElementById("editOrderStageSelect").value || editingQrOrder.status || "preparing")
        : "preparing";

      const updated = Object.assign({}, editingQrOrder, {
        orderNumber: seqNum,
        customerName,
        orderType,
        items: JSON.parse(JSON.stringify(cart)),
        subtotal,
        takeoutBoxes: boxes,
        takeoutFee,
        discount,
        discountType: discType,
        total: grandTotal,
        paymentMethod: selectedPayMethod,
        paymentRef: document.getElementById("payRefInput").value.trim(),
        cashTendered: tendered,
        changeDue: change,
        status: nextStatus,
        verifiedAt: editingQrOrder.verifiedAt || new Date().toISOString(),
        editedByPosAt: paidEdit || editingQrOrder.source === "qr" ? new Date().toISOString() : undefined,
        updatedAt: new Date().toISOString(),
        dateStr: editingQrOrder.dateStr || localDateStr(new Date())
      });
      if (updated.editedByPosAt === undefined) delete updated.editedByPosAt;
      const idx = orders.findIndex((x) => x.id === updated.id);
      if (idx >= 0) orders[idx] = updated;
      else orders.unshift(updated);

      saveOrders();
      if (Cloud.isConfigured && staffUser) {
        upsertSingleOrderAndTrack(updated).catch(() => {});
      }
      confirmedOrderRef = updated;
      editingQrOrder = null;
    } else {
      const newOrder = {
        id: "ord_" + Date.now(),
        source: "pos",
        orderNumber: seqNum,
        customerName,
        orderType,
        customerNote: "",
        items: JSON.parse(JSON.stringify(cart)),
        subtotal,
        takeoutBoxes: boxes,
        takeoutFee,
        discount,
        discountType: discType,
        total: grandTotal,
        paymentMethod: selectedPayMethod,
        paymentRef: document.getElementById("payRefInput").value.trim(),
        cashTendered: tendered,
        changeDue: change,
        status: "preparing",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        dateStr: localDateStr(new Date())
      };

      orders.unshift(newOrder);
      saveOrders();
      if (Cloud.isConfigured && staffUser) {
        upsertSingleOrderAndTrack(newOrder).catch(() => {});
      }
      confirmedOrderRef = newOrder;
    }

    cart = [];
    takeoutBoxes = 0;
    takeoutBoxesManual = false;
    document.getElementById("customerNameInput").value = "";
    document.getElementById("discountSelect").value = "none";
    document.getElementById("customDiscountRow").style.display = "none";
    document.getElementById("checkoutModal").classList.remove("open");
    renderCart();
    if (confirmedOrderRef) {
      showPostOrderNoteToast(confirmedOrderRef);
      triggerAutoPrintAfterConfirm(confirmedOrderRef);
    }
    if (document.getElementById("tab-orders").classList.contains("active")) {
      renderOrders();
    }
  });

  // Staff Customer Note Modal & Post-Order Toast Helpers
  function hidePostOrderNoteToast() {
    const toast = document.getElementById("postOrderToast");
    if (toast) toast.style.display = "none";
    postOrderToastOrderId = null;
    if (postOrderToastTimer) {
      clearTimeout(postOrderToastTimer);
      postOrderToastTimer = null;
    }
  }

  function showPostOrderNoteToast(ord, statusOverrideText) {
    if (!ord || !ord.id) return;
    const toast = document.getElementById("postOrderToast");
    const txt = document.getElementById("postOrderToastText");
    const btn = document.getElementById("postOrderNoteBtn");
    if (!toast || !txt || !btn) return;
    postOrderToastOrderId = ord.id;
    const numLabel = ord.orderNumber ? `#${ord.orderNumber}` : "Order";
    txt.textContent = statusOverrideText || `✅ ${numLabel} (${ord.customerName}) queued`;
    btn.textContent = ord.customerNote ? "📝 Edit Note" : "📝 + Note";
    toast.style.display = "flex";
    if (postOrderToastTimer) clearTimeout(postOrderToastTimer);
    postOrderToastTimer = setTimeout(hidePostOrderNoteToast, 14000);
  }

  function findEarlierCustomerNote(ord) {
    if (!ord || !ord.customerName) return "";
    const norm = String(ord.customerName).trim().toLowerCase();
    if (norm.length < 2 || /^(walk[- ]?in.*|guest.*|customer.*|unnamed.*)$/.test(norm)) return "";
    for (let i = 0; i < orders.length; i++) {
      const other = orders[i];
      if (!other || other.id === ord.id || !other.customerNote) continue;
      if (String(other.customerName || "").trim().toLowerCase() === norm) {
        return String(other.customerNote).trim();
      }
    }
    return "";
  }

  function renderOrderCustomerNoteBlock(o) {
    const note = String((o && o.customerNote) || "").trim();
    if (note) {
      return `<button type="button" class="customer-note-box" data-custnote="${escapeHtml(o.id)}" title="Tap to edit customer note">
        <span><strong>📝 Note:</strong> ${escapeHtml(note)}</span>
        <span style="font-size:11.5px;font-weight:800;color:var(--caramel-dark);flex-shrink:0;">✏️ Edit</span>
      </button>`;
    }
    return `<button type="button" class="customer-note-add-btn" data-custnote="${escapeHtml(o.id)}" title="Add a staff note about this customer">📝 + Add customer note</button>`;
  }

  function openCustomerNoteModal(orderId) {
    const ord = orders.find((x) => x.id === orderId);
    if (!ord) return;
    hidePostOrderNoteToast();
    noteModalOrderId = ord.id;
    const numStr = ord.orderNumber ? ` (#${ord.orderNumber})` : "";
    document.getElementById("customerNoteModalTitle").textContent = `📝 Note — ${ord.customerName}${numStr}`;
    const textarea = document.getElementById("customerNoteTextarea");
    const currNote = String(ord.customerNote || "").trim();
    textarea.value = currNote;

    const clearBtn = document.getElementById("clearCustomerNoteBtn");
    clearBtn.style.display = currNote ? "inline-flex" : "none";

    const earlier = findEarlierCustomerNote(ord);
    const hintWrap = document.getElementById("pastCustomerNoteHint");
    const hintTxt = document.getElementById("pastCustomerNoteText");
    if (earlier && earlier !== currNote) {
      hintTxt.textContent = earlier;
      hintWrap.style.display = "flex";
    } else {
      hintWrap.style.display = "none";
    }

    document.getElementById("customerNoteModal").classList.add("open");
    focusEditableInput(textarea, false);
  }

  function closeCustomerNoteModal() {
    document.getElementById("customerNoteModal").classList.remove("open");
    noteModalOrderId = null;
  }

  function saveCurrentCustomerNote(nextText) {
    if (!noteModalOrderId) return;
    const ord = orders.find((x) => x.id === noteModalOrderId);
    if (!ord) {
      closeCustomerNoteModal();
      return;
    }
    ord.customerNote = String(nextText || "").trim();
    ord.updatedAt = new Date().toISOString();
    saveOrders();
    if (Cloud.isConfigured && staffUser) {
      Cloud.upsertOrder(ord).catch(() => {});
    }
    closeCustomerNoteModal();
    if (document.getElementById("tab-orders").classList.contains("active")) {
      renderOrders();
    }
    if (document.getElementById("tab-sales").classList.contains("active")) {
      renderSales();
    }
  }

  document.getElementById("postOrderNoteBtn").addEventListener("click", () => {
    if (postOrderToastOrderId) openCustomerNoteModal(postOrderToastOrderId);
  });
  document.getElementById("postOrderCloseBtn").addEventListener("click", hidePostOrderNoteToast);
  document.getElementById("closeCustomerNoteModal").addEventListener("click", closeCustomerNoteModal);
  document.getElementById("cancelCustomerNoteBtn").addEventListener("click", closeCustomerNoteModal);
  document.getElementById("saveCustomerNoteBtn").addEventListener("click", () => {
    saveCurrentCustomerNote(document.getElementById("customerNoteTextarea").value);
  });
  document.getElementById("clearCustomerNoteBtn").addEventListener("click", () => {
    saveCurrentCustomerNote("");
  });
  document.getElementById("usePastCustomerNoteBtn").addEventListener("click", () => {
    const past = document.getElementById("pastCustomerNoteText").textContent || "";
    const ta = document.getElementById("customerNoteTextarea");
    ta.value = ta.value.trim() ? `${ta.value.trim()} • ${past}` : past;
    ta.focus();
  });
  document.querySelectorAll("#customerNoteChips [data-chip]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const prefix = chip.dataset.chip || "";
      const ta = document.getElementById("customerNoteTextarea");
      const cur = ta.value;
      ta.value = cur && !/\s$/.test(cur) ? `${cur} • ${prefix}` : `${cur}${prefix}`;
      ta.focus();
    });
  });
  document.getElementById("customerNoteTextarea").addEventListener("keydown", (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
      ev.preventDefault();
      saveCurrentCustomerNote(ev.target.value);
    }
  });

  // Active Orders & Incoming QR Inbox
  function updateActiveBadgeAndBanner() {
    const incoming = orders.filter((o) => o.status === "pending_verification");
    const activePrep = orders.filter((o) => o.status === "preparing" || o.status === "ready");
    document.getElementById("activeOrderBadge").textContent = incoming.length + activePrep.length;

    const banner = document.getElementById("incomingQrBanner");
    if (incoming.length > 0) {
      banner.style.display = "flex";
      document.getElementById("incomingBannerTitle").textContent =
        incoming.length === 1
          ? `1 Incoming QR Order (${incoming[0].customerName}) — Waiting for Counter Payment!`
          : `${incoming.length} Incoming QR Orders — Waiting for Counter Payment!`;
    } else {
      banner.style.display = "none";
    }
  }

  // Per-Item Serving Checklist Helpers
  function getItemServedQty(it) {
    const qty = Math.max(1, Number(it && it.qty) || 1);
    if (it && typeof it.servedQty === "number") {
      return Math.max(0, Math.min(qty, Math.floor(it.servedQty)));
    }
    return it && it.served ? qty : 0;
  }

  function getOrderServeStats(ord) {
    const list = Array.isArray(ord && ord.items) ? ord.items : [];
    let totalUnits = 0;
    let servedUnits = 0;
    list.forEach((it) => {
      const q = Math.max(1, Number(it.qty) || 1);
      totalUnits += q;
      servedUnits += getItemServedQty(it);
    });
    return {
      totalUnits,
      servedUnits,
      missingUnits: Math.max(0, totalUnits - servedUnits),
      allServed: totalUnits > 0 && servedUnits >= totalUnits
    };
  }

  function updateOrderItemServed(orderId, itemIdx, nextServedQty) {
    const ord = orders.find((x) => x.id === orderId);
    if (!ord || !Array.isArray(ord.items) || !ord.items[itemIdx]) return;
    const it = ord.items[itemIdx];
    const qty = Math.max(1, Number(it.qty) || 1);
    const clamped = Math.max(0, Math.min(qty, Math.floor(Number(nextServedQty) || 0)));
    it.servedQty = clamped;
    it.served = clamped >= qty;
    ord.updatedAt = new Date().toISOString();
    saveOrders();
    if (Cloud.isConfigured && staffUser) Cloud.upsertOrder(ord).catch(() => {});
    renderOrders();
  }

  function setAllOrderItemsServed(orderId, markServed) {
    const ord = orders.find((x) => x.id === orderId);
    if (!ord || !Array.isArray(ord.items)) return;
    ord.items.forEach((it) => {
      const qty = Math.max(1, Number(it.qty) || 1);
      it.servedQty = markServed ? qty : 0;
      it.served = Boolean(markServed);
    });
    ord.updatedAt = new Date().toISOString();
    saveOrders();
    if (Cloud.isConfigured && staffUser) Cloud.upsertOrder(ord).catch(() => {});
    renderOrders();
  }

  document.getElementById("toggleCompletedOrdersBtn").addEventListener("click", (e) => {
    showCompletedOrders = !showCompletedOrders;
    e.target.textContent = showCompletedOrders ? "Hide Completed" : "Show Completed Today";
    renderOrders();
  });

  const completeAllActiveBtn = document.getElementById("completeAllActiveOrdersBtn");
  if (completeAllActiveBtn) {
    completeAllActiveBtn.addEventListener("click", () => {
      const activeList = orders.filter((o) => o.status === "preparing" || o.status === "ready");
      if (activeList.length === 0) return;
      const totalAmt = activeList.reduce((s, o) => s + (Number(o.total) || 0), 0);
      let unservedCount = 0;
      activeList.forEach((o) => {
        unservedCount += getOrderServeStats(o).missingUnits;
      });

      const runMarkAllServed = () => {
        const nowIso = new Date().toISOString();
        activeList.forEach((ord) => {
          if (Array.isArray(ord.items)) {
            ord.items.forEach((it) => {
              const q = Math.max(1, Number(it.qty) || 1);
              it.servedQty = q;
              it.served = true;
            });
          }
          ord.status = "completed";
          ord.updatedAt = nowIso;
        });
        saveOrders();
        renderOrders();
        if (Cloud.isConfigured && staffUser && navigator.onLine) {
          batchUpsertOrdersToCloud(activeList, true).catch(() => {});
        }
      };

      if (window.TambayanSafety) {
        window.TambayanSafety.confirmProtectedAction({
          tone: unservedCount > 0 ? "amber" : "green",
          title: `✅ Mark All ${activeList.length} Active Orders Served?`,
          summaryHtml: `
            <div>Marks <strong>${activeList.length} active orders (${formatPHP(totalAmt)})</strong> as Completed &amp; clears them from the Active Prep screen.</div>
            <div style="font-size:12px;color:var(--green);font-weight:700;margin-top:4px;">✓ Keeps 100% of sales in Daily Sales &amp; Google Sheets.</div>
          `,
          warningHtml: unservedCount > 0
            ? `<div class="void-danger-headline">⚠️ ${unservedCount} ${unservedCount === 1 ? "item is" : "items are"} still unchecked as unserved!</div>
               <div class="void-danger-copy">Make sure the kitchen &amp; counter have actually served all orders before clearing the prep queue.</div>`
            : "",
          checkboxText: unservedCount > 0
            ? `I confirm all ${activeList.length} orders have already been served to customers.`
            : "",
          cooldownSec: 2,
          confirmLabel: `✅ Mark All ${activeList.length} Served`,
          cancelLabel: "Keep in Prep Queue",
          onConfirm: runMarkAllServed
        });
      } else if (confirm(`Mark all ${activeList.length} active orders (${formatPHP(totalAmt)}) as Served?`)) {
        runMarkAllServed();
      }
    });
  }

  function renderOrders() {
    // 1. Render Incoming QR Orders Waiting for Verification
    const incoming = orders.filter((o) => o.status === "pending_verification");
    const incSec = document.getElementById("incomingQrSection");
    const incGrid = document.getElementById("incomingOrdersGrid");
    document.getElementById("incomingCountLabel").textContent = incoming.length;

    if (incoming.length > 0) {
      incSec.style.display = "block";
      incGrid.innerHTML = incoming.map((o) => {
        const time = new Date(o.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        const minsAgo = Math.max(0, Math.floor((Date.now() - new Date(o.createdAt).getTime()) / 60000));
        const payLabel = `Total Payment Needed: ${formatPHP(o.total)}`;

        const orderHasFood = (o.items || []).some((it) => window.itemNeedsTakeoutBox && window.itemNeedsTakeoutBox(it, menuItems));
        const takeoutReminder = o.orderType === "Takeout" && orderHasFood
          ? `<div style="font-size:12px;color:var(--caramel-dark);font-weight:700;">📦 Takeout Food — enter box count (₱10/box) on payment</div>`
          : "";
        const itemsHtml = (o.items || []).map((it) => {
          const mods = [...(it.mods || []), it.note ? `Note: ${it.note}` : ""].filter(Boolean).join(", ");
          return `<div><strong>${it.qty}x ${escapeHtml(it.name)}</strong>${mods ? `<div style="font-size:12px;color:var(--text-muted);">${escapeHtml(mods)}</div>` : ""}</div>`;
        }).join("") + takeoutReminder;

        return `
          <div class="order-card incoming-qr">
            <div class="order-head">
              <div>
                <div class="order-customer">📲 ${escapeHtml(o.customerName)}</div>
                <div class="order-sub">${escapeHtml(o.orderType)} • ${time} (${minsAgo}m ago)</div>
              </div>
              <span class="pill preparing">UNPAID</span>
            </div>
            ${renderOrderCustomerNoteBlock(o)}
            <div class="qr-pay-box cash-unpaid">${payLabel}</div>
            <div class="order-items-list">${itemsHtml}</div>
            <div style="display:flex;flex-direction:column;gap:6px;margin-top:auto;">
              <button class="btn-status btn-ready" style="width:100%;font-size:14.5px;" data-qrpay="${o.id}" title="Collect Cash, GCash, Maya, or Card at counter & start prep">✅ Receive Payment</button>
              <div style="display:flex;gap:6px;">
                <button class="btn-status btn-complete" style="flex:1;" data-qredit="${o.id}" title="Open in Register to edit items or apply Senior/PWD discount">✏️ Edit / Add Discount</button>
                <button class="btn-secondary" style="min-height:42px;width:42px;padding:0;display:inline-flex;align-items:center;justify-content:center;color:var(--red);border-color:var(--red);" data-qrdecline="${o.id}" title="Decline / Cancel order" aria-label="Decline"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg></button>
              </div>
            </div>
          </div>
        `;
      }).join("");

      incGrid.querySelectorAll("button[data-qrpay]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const ord = orders.find((x) => x.id === btn.dataset.qrpay);
          if (!ord) return;
          loadOrderIntoCart(ord);
          openCheckoutModal("Cash");
        });
      });

      incGrid.querySelectorAll("button[data-qredit]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const ord = orders.find((x) => x.id === btn.dataset.qredit);
          if (!ord) return;
          loadOrderIntoCart(ord);
          switchToTab("register");
        });
      });

      incGrid.querySelectorAll("button[data-qrdecline]").forEach((btn) => {
        btn.addEventListener("click", () => {
          openCancelOrderModal(btn.dataset.qrdecline);
        });
      });

      incGrid.querySelectorAll("button[data-custnote]").forEach((btn) => {
        btn.addEventListener("click", () => openCustomerNoteModal(btn.dataset.custnote));
      });
    } else {
      incSec.style.display = "none";
      incGrid.innerHTML = "";
    }

    // 2. Render Active Preparing / Ready Queue
    const grid = document.getElementById("ordersGrid");
    const today = localDateStr(new Date());
    const activePrepCount = orders.filter((o) => o.status === "preparing" || o.status === "ready").length;
    if (completeAllActiveBtn) {
      if (activePrepCount >= 2) {
        completeAllActiveBtn.style.display = "inline-flex";
        completeAllActiveBtn.textContent = `✅ Mark All ${activePrepCount} Active Served`;
      } else {
        completeAllActiveBtn.style.display = "none";
      }
    }
    const visible = orders.filter((o) => {
      if (o.status === "preparing" || o.status === "ready") return true;
      if (showCompletedOrders && o.status === "completed" && o.dateStr === today) return true;
      return false;
    });

    if (visible.length === 0) {
      grid.innerHTML = `<div style="grid-column:1/-1;padding:40px;text-align:center;color:var(--text-muted);background:#fff;border-radius:14px;border:1.5px solid var(--border);">
        No active orders in prep right now. Counter orders and verified QR phone orders appear here by Customer Name.
      </div>`;
      return;
    }

    grid.innerHTML = visible.map((o) => {
      const time = new Date(o.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const minsAgo = Math.max(0, Math.floor((Date.now() - new Date(o.createdAt).getTime()) / 60000));
      const spotText = o.spotNote ? ` • Spot: ${o.spotNote}` : "";
      const qrBadge = o.source === "qr" ? "📲 " : "";
      const boxCount = o.takeoutBoxes || (o.takeoutFee ? Math.round(o.takeoutFee / BOX_UNIT_PRICE) : 0);

      const stats = getOrderServeStats(o);
      const headerCls = stats.allServed
        ? "order-checklist-header all-served"
        : stats.servedUnits > 0
        ? "order-checklist-header partial"
        : "order-checklist-header";
      const headerText = stats.allServed
        ? `✅ All ${stats.totalUnits} ${stats.totalUnits === 1 ? "item" : "items"} served`
        : stats.servedUnits > 0
        ? `🍽️ Served ${stats.servedUnits} / ${stats.totalUnits} • ${stats.missingUnits} missing`
        : `📋 Served 0 / ${stats.totalUnits} • Tap items as served`;
      const toggleAllHtml = stats.totalUnits > 0
        ? `<button type="button" class="checklist-toggle-all-btn" data-checkall="${o.id}" data-mark="${stats.allServed ? "0" : "1"}">${stats.allServed ? "Uncheck All" : "Check All"}</button>`
        : "";
      const checklistHeaderHtml = stats.totalUnits > 0
        ? `<div class="${headerCls}"><span>${headerText}</span>${toggleAllHtml}</div>`
        : "";

      const itemsHtml = checklistHeaderHtml + (o.items || []).map((it, idx) => {
        const qty = Math.max(1, Number(it.qty) || 1);
        const servedQty = getItemServedQty(it);
        const missingQty = Math.max(0, qty - servedQty);
        const isFullyServed = servedQty >= qty;
        const isPartial = servedQty > 0 && servedQty < qty;
        const rowStateCls = isFullyServed
          ? "is-served"
          : isPartial
          ? "is-partial"
          : stats.servedUnits > 0
          ? "is-missing"
          : "";
        const boxMark = isFullyServed ? "✓" : isPartial ? "–" : "";
        const mods = [...(it.mods || []), it.note ? `Note: ${it.note}` : ""].filter(Boolean).join(", ");

        let statusTagHtml = "";
        if (isFullyServed) {
          statusTagHtml = `<span class="checklist-status-tag served">✓ Served</span>`;
        } else if (isPartial) {
          statusTagHtml = `<span class="checklist-status-tag missing">${servedQty} served • ${missingQty} missing</span>`;
        } else if (stats.servedUnits > 0) {
          statusTagHtml = `<span class="checklist-status-tag missing">⏳ ${qty > 1 ? `${qty} missing` : "Missing"}</span>`;
        }

        const stepperHtml = qty > 1
          ? `<div class="checklist-stepper">
              <button type="button" class="checklist-step-btn" data-stepoid="${o.id}" data-stepidx="${idx}" data-stepdir="-1" ${servedQty <= 0 ? "disabled" : ""} title="Mark 1 unserved">-</button>
              <span class="checklist-step-count">${servedQty}/${qty}</span>
              <button type="button" class="checklist-step-btn" data-stepoid="${o.id}" data-stepidx="${idx}" data-stepdir="1" ${servedQty >= qty ? "disabled" : ""} title="Mark 1 served">+</button>
            </div>`
          : "";

        return `
          <div class="checklist-item-row ${rowStateCls}" data-chkoid="${o.id}" data-chkidx="${idx}" role="checkbox" aria-checked="${isFullyServed ? "true" : isPartial ? "mixed" : "false"}" title="Tap to mark item served or unserved">
            <div class="checklist-left">
              <span class="checklist-box">${boxMark}</span>
              <div style="min-width:0;">
                <div class="checklist-item-title">${qty}x ${escapeHtml(it.name)}</div>
                ${mods ? `<div class="checklist-item-mods">${escapeHtml(mods)}</div>` : ""}
                ${statusTagHtml}
              </div>
            </div>
            ${stepperHtml}
          </div>
        `;
      }).join("") + (o.takeoutFee > 0 ? `<div style="font-size:12.5px;color:var(--caramel-dark);font-weight:700;padding-top:2px;">📦 Takeout Boxes (${boxCount} × ₱${BOX_UNIT_PRICE}: +${formatPHP(o.takeoutFee)})</div>` : "");

      // Safety: Never expose a 1-tap "Remove / Void" button on Active Prep Queue cards (prevents staff from voiding paid sales when clearing served orders!)
      const olderDateBadge = o.dateStr && o.dateStr !== today ? ` • 📅 ${escapeHtml(o.dateStr)}` : "";
      let actionButtons = "";
      if (o.status === "preparing") {
        actionButtons = `
          <div style="display:flex;flex-direction:column;gap:6px;width:100%;">
            <div style="display:flex;gap:6px;">
              <button class="btn-status btn-ready" data-oid="${o.id}" data-next="ready">🔔 Mark Ready</button>
              <button class="btn-status btn-complete" data-oid="${o.id}" data-next="completed" title="Marks order completed & clears from active prep queue (keeps sale)">✓ Served &amp; Done</button>
            </div>
            <div style="display:flex;gap:6px;">
              <button type="button" class="btn-secondary" style="flex:1;min-height:38px;padding:6px 10px;font-size:13px;" data-printmodal="${o.id}">🖨️ Print</button>
              <button class="btn-secondary" style="flex:1;min-height:38px;padding:6px 10px;font-size:13px;" data-editord="${o.id}">✏️ Edit Order</button>
            </div>
          </div>`;
      } else if (o.status === "ready") {
        actionButtons = `
          <div style="display:flex;flex-direction:column;gap:6px;width:100%;">
            <button class="btn-status btn-complete" style="width:100%;" data-oid="${o.id}" data-next="completed" title="Marks order completed & clears from active prep queue (keeps sale)">✅ Complete &amp; Clear Queue</button>
            <div style="display:flex;gap:6px;">
              <button type="button" class="btn-secondary" style="flex:1;min-height:38px;padding:6px 10px;font-size:13px;" data-printmodal="${o.id}">🖨️ Print</button>
              <button class="btn-secondary" style="flex:1;min-height:38px;padding:6px 10px;font-size:13px;" data-editord="${o.id}">✏️ Edit Order</button>
            </div>
          </div>`;
      } else {
        actionButtons = `
          <div style="display:flex;gap:6px;width:100%;">
            <button type="button" class="btn-secondary" style="flex:1;min-height:38px;padding:6px 10px;font-size:13px;" data-printmodal="${o.id}">🖨️ Print</button>
            <button class="btn-secondary" style="flex:1;min-height:38px;padding:6px 10px;font-size:13px;" data-oid="${o.id}" data-next="preparing">↩ Reopen</button>
            <button class="btn-secondary" style="flex:1;min-height:38px;padding:6px 10px;font-size:13px;" data-editord="${o.id}">✏️ Edit</button>
          </div>`;
      }

      return `
        <div class="order-card ${o.status}">
          <div class="order-head">
            <div>
              <div class="order-customer">${qrBadge}${escapeHtml(o.customerName)}</div>
              <div class="order-sub">#${o.orderNumber || "-"} • ${escapeHtml(o.orderType)}${escapeHtml(spotText)}${olderDateBadge} • ${time} (${minsAgo}m ago)</div>
            </div>
            <span class="pill ${o.status}">${o.status.toUpperCase()}</span>
          </div>
          ${renderOrderCustomerNoteBlock(o)}
          <div class="order-items-list">${itemsHtml}</div>
          <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;">
            <span>${escapeHtml(o.paymentMethod)}${o.paymentRef ? ` (Ref ${escapeHtml(o.paymentRef)})` : ""}</span>
            <span>${formatPHP(o.total)}</span>
          </div>
          <div class="order-actions">${actionButtons}</div>
        </div>
      `;
    }).join("");

    grid.querySelectorAll("button[data-checkall]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        setAllOrderItemsServed(btn.dataset.checkall, btn.dataset.mark === "1");
      });
    });

    grid.querySelectorAll("button[data-stepoid]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const oid = btn.dataset.stepoid;
        const idx = Number(btn.dataset.stepidx);
        const dir = Number(btn.dataset.stepdir) || 0;
        const ord = orders.find((x) => x.id === oid);
        if (!ord || !ord.items || !ord.items[idx]) return;
        const curr = getItemServedQty(ord.items[idx]);
        updateOrderItemServed(oid, idx, curr + dir);
      });
    });

    grid.querySelectorAll(".checklist-item-row[data-chkoid]").forEach((row) => {
      row.addEventListener("click", (e) => {
        if (e.target.closest(".checklist-stepper")) return;
        const oid = row.dataset.chkoid;
        const idx = Number(row.dataset.chkidx);
        const ord = orders.find((x) => x.id === oid);
        if (!ord || !ord.items || !ord.items[idx]) return;
        const qty = Math.max(1, Number(ord.items[idx].qty) || 1);
        const curr = getItemServedQty(ord.items[idx]);
        updateOrderItemServed(oid, idx, curr < qty ? qty : 0);
      });
    });

    grid.querySelectorAll("button[data-oid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ord = orders.find((x) => x.id === btn.dataset.oid);
        if (!ord) return;
        const nextSt = btn.dataset.next;
        if (nextSt === "completed") {
          const stStats = getOrderServeStats(ord);
          if (stStats.servedUnits > 0 && stStats.missingUnits > 0) {
            const ok = confirm(
              `${stStats.missingUnits} ${stStats.missingUnits === 1 ? "item is" : "items are"} still unchecked as missing for ${ord.customerName}. Mark all items served and complete this order?`
            );
            if (!ok) return;
          }
          if (Array.isArray(ord.items)) {
            ord.items.forEach((it) => {
              const q = Math.max(1, Number(it.qty) || 1);
              it.servedQty = q;
              it.served = true;
            });
          }
        }
        ord.status = nextSt;
        ord.updatedAt = new Date().toISOString();
        saveOrders();
        if (Cloud.isConfigured && staffUser) Cloud.upsertOrder(ord).catch(() => {});
        renderOrders();
      });
    });

    grid.querySelectorAll("button[data-custnote]").forEach((btn) => {
      btn.addEventListener("click", () => openCustomerNoteModal(btn.dataset.custnote));
    });

    grid.querySelectorAll("button[data-editord]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ord = orders.find((x) => x.id === btn.dataset.editord);
        if (!ord) return;
        loadOrderIntoCart(ord);
        switchToTab("register");
      });
    });

    grid.querySelectorAll("button[data-cancelord]").forEach((btn) => {
      btn.addEventListener("click", () => openCancelOrderModal(btn.dataset.cancelord));
    });

    grid.querySelectorAll("button[data-printmodal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ord = orders.find((x) => x.id === btn.dataset.printmodal);
        if (ord) openThermalPrintModal(ord);
      });
    });
  }

  // Sales & Reports View (Counts only verified/active/completed orders, never unverified pending or declined/voided)
  const salesDateInput = document.getElementById("salesDateFilter");
  salesDateInput.value = localDateStr(new Date());
  salesDateInput.addEventListener("change", renderSales);

  function isCountableSale(o) {
    return o.status !== "voided" && o.status !== "declined" && o.status !== "pending_verification";
  }

  function renderSales() {
    const targetDate = salesDateInput.value || localDateStr(new Date());
    const dayOrders = orders.filter((o) => o.dateStr === targetDate && isCountableSale(o));

    const gross = dayOrders.reduce((s, o) => s + (Number(o.total) || 0), 0);
    const byPay = { Cash: 0, GCash: 0, Maya: 0, "Bank / Card": 0 };
    const itemTally = {};

    dayOrders.forEach((o) => {
      const m = o.paymentMethod && byPay[o.paymentMethod] !== undefined ? o.paymentMethod : "GCash";
      byPay[m] = (byPay[m] || 0) + (Number(o.total) || 0);
      (o.items || []).forEach((it) => {
        if (!itemTally[it.name]) itemTally[it.name] = { qty: 0, rev: 0 };
        itemTally[it.name].qty += it.qty;
        itemTally[it.name].rev += it.qty * it.unitPrice;
      });
    });

    document.getElementById("salesStatsGrid").innerHTML = `
      <div class="stat-card featured"><div class="stat-label">Total Sales (${escapeHtml(targetDate)})</div><div class="stat-value">${formatPHP(gross)}</div></div>
      <div class="stat-card"><div class="stat-label">Verified Orders</div><div class="stat-value">${dayOrders.length}</div></div>
      <div class="stat-card"><div class="stat-label">💵 Cash</div><div class="stat-value">${formatPHP(byPay["Cash"] || 0)}</div></div>
      <div class="stat-card"><div class="stat-label">📱 GCash</div><div class="stat-value">${formatPHP(byPay["GCash"] || 0)}</div></div>
      <div class="stat-card"><div class="stat-label">💳 Maya / Bank</div><div class="stat-value">${formatPHP((byPay["Maya"] || 0) + (byPay["Bank / Card"] || 0))}</div></div>
    `;

    const topItems = Object.entries(itemTally)
      .sort((a, b) => b[1].qty - a[1].qty)
      .slice(0, 8);
    document.getElementById("topItemsBody").innerHTML = topItems.length
      ? topItems.map(([name, st]) => `<tr><td><strong>${escapeHtml(name)}</strong></td><td style="font-weight:700;font-variant-numeric:tabular-nums;">${st.qty}</td><td style="text-align:right;font-weight:800;font-variant-numeric:tabular-nums;">${formatPHP(st.rev)}</td></tr>`).join("")
      : `<tr><td colspan="3" style="text-align:center;color:var(--text-muted);padding:18px;">No sales recorded for this date yet.</td></tr>`;

    const allForDate = orders.filter((o) => o.dateStr === targetDate && o.status !== "pending_verification");
    const voidedForDate = allForDate.filter((o) => o.status === "voided");
    const recoveryBar = document.getElementById("voidedOrdersRecoveryBar");
    if (recoveryBar) {
      if (voidedForDate.length > 0) {
        const voidedSum = voidedForDate.reduce((s, o) => s + (Number(o.total) || 0), 0);
        const btnText = voidedForDate.length >= 2
          ? `↩ Unvoid All ${voidedForDate.length} Orders (PIN)`
          : `↩ Unvoid Order (PIN)`;
        recoveryBar.style.display = "flex";
        recoveryBar.innerHTML = `
          <div style="font-size:13px;color:#7f1d1d;line-height:1.4;">
            🚫 <strong>${voidedForDate.length} voided ${voidedForDate.length === 1 ? "order" : "orders"}</strong> on <strong>${escapeHtml(targetDate)}</strong>
            (<strong>${formatPHP(voidedSum)}</strong> currently excluded from Total Sales).
          </div>
          <button type="button" class="btn-secondary btn-unvoid-row" id="unvoidAllForDateBtn" style="padding:7px 14px;font-size:13px;">${escapeHtml(btnText)}</button>
        `;
        const batchBtn = document.getElementById("unvoidAllForDateBtn");
        if (batchBtn) {
          batchBtn.addEventListener("click", () => {
            openUnvoidOrderModal(voidedForDate.map((o) => o.id));
          });
        }
      } else {
        recoveryBar.style.display = "none";
        recoveryBar.innerHTML = "";
      }
    }

    document.getElementById("transactionsBody").innerHTML = allForDate.length
      ? allForDate.map((o) => {
          const t = new Date(o.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          const summary = (o.items || []).map((i) => `${i.qty}x ${i.name}`).join(", ");
          const voided = o.status === "voided" || o.status === "declined";
          const srcTag = o.source === "qr" ? "📲 " : "";
          const cNote = String(o.customerNote || "").trim();
          const cNoteHtml = cNote ? `<div class="sales-cust-note">📝 ${escapeHtml(cNote)}</div>` : "";
          const vReason = voided && o.declineReason ? `<div style="font-size:11.5px;color:var(--red);font-weight:700;margin-top:2px;">🚫 ${escapeHtml(o.declineReason)}</div>` : "";
          const noteBtnLabel = cNote ? "📝 Edit Note" : "📝 + Note";
          return `<tr style="${voided ? "background:#fff9f9;" : ""}">
            <td style="${voided ? "text-decoration:line-through;opacity:0.65;" : ""}">#${o.orderNumber || "-"} • ${t}</td>
            <td>
              <strong style="${voided ? "text-decoration:line-through;opacity:0.65;" : ""}">${srcTag}${escapeHtml(o.customerName)}</strong>
              <div style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(o.orderType)}</div>
              ${cNoteHtml}
              ${vReason}
            </td>
            <td style="${voided ? "text-decoration:line-through;opacity:0.65;" : ""}">${escapeHtml(summary)}</td>
            <td style="${voided ? "text-decoration:line-through;opacity:0.65;" : ""}">${escapeHtml(o.paymentMethod)}${o.paymentRef ? ` (${escapeHtml(o.paymentRef)})` : ""}</td>
            <td style="${voided ? "text-decoration:line-through;opacity:0.65;" : ""}"><strong>${formatPHP(o.total)}</strong></td>
            <td>
              <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <button class="btn-secondary" style="min-height:32px;padding:4px 9px;font-size:12px;" data-salesprint="${o.id}" title="Print Receipt or Kitchen Order Slip">🖨️ Print</button>
                <button class="btn-secondary" style="min-height:32px;padding:4px 9px;font-size:12px;" data-salesnote="${o.id}">${noteBtnLabel}</button>
                ${voided ? `
                <span class="pill" style="background:var(--red-bg);color:var(--red);font-size:11px;padding:3px 8px;">${escapeHtml(String(o.status || "voided").toUpperCase())}</span>
                <button class="btn-secondary btn-unvoid-row" data-unvoid="${o.id}" title="Restore this sale back to Daily Sales (Staff PIN required)">↩ Unvoid</button>` : `
                <button class="btn-secondary" style="min-height:32px;padding:4px 10px;font-size:12px;" data-salesedit="${o.id}">✏️ Edit</button>
                <button class="btn-secondary" style="min-height:32px;padding:4px 10px;font-size:12px;color:var(--red);border-color:#f2c6c2;" data-void="${o.id}" title="Void paid sale (requires Staff PIN & reason)">🚫 Void Sale</button>`}
              </div>
            </td>
          </tr>`;
        }).join("")
      : `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);">No transactions for this date.</td></tr>`;

    document.querySelectorAll("button[data-salesnote]").forEach((btn) => {
      btn.addEventListener("click", () => openCustomerNoteModal(btn.dataset.salesnote));
    });

    document.querySelectorAll("button[data-salesprint]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ord = orders.find((x) => x.id === btn.dataset.salesprint);
        if (ord) openThermalPrintModal(ord, "receipt");
      });
    });

    document.querySelectorAll("button[data-salesedit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ord = orders.find((x) => x.id === btn.dataset.salesedit);
        if (!ord) return;
        loadOrderIntoCart(ord);
        switchToTab("register");
      });
    });

    document.querySelectorAll("button[data-void]").forEach((btn) => {
      btn.addEventListener("click", () => {
        openCancelOrderModal(btn.dataset.void);
      });
    });

    document.querySelectorAll("button[data-unvoid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        openUnvoidOrderModal([btn.dataset.unvoid]);
      });
    });
  }

  // =========================================================================
  // HIGH-FRICTION VOID PAID SALE MODAL & PIN-PROTECTED UNVOID MODAL
  // =========================================================================
  let pendingCancelOrderId = "";
  let voidCooldownRemaining = 0;
  let voidCooldownTimer = null;
  let voidActionInFlight = false;

  const UNPAID_QR_DECLINE_CHIPS = [
    { label: "Cancelled at counter", reason: "Cancelled at counter" },
    { label: "Item sold out", reason: "Item currently sold out — please pick another item" },
    { label: "Customer changed order", reason: "Customer changed order" },
    { label: "Duplicate QR order", reason: "Duplicate order" }
  ];

  const PAID_SALE_VOID_CHIPS = [
    { label: "Duplicate / Wrong punch", reason: "Wrong punch / duplicate entry (no extra payment collected)" },
    { label: "Refunded to customer", reason: "Order cancelled before prep — full payment refunded to customer" },
    { label: "Payment not collected", reason: "Customer cancelled at counter — payment was not collected" }
  ];

  function countVoidedSalesOnDate(dateStr, excludeOrderId) {
    if (!dateStr) return 0;
    return orders.filter(
      (o) => o && o.dateStr === dateStr && o.status === "voided" && o.id !== excludeOrderId
    ).length;
  }

  function showVoidModalError(msg) {
    const el = document.getElementById("voidModalError");
    if (!el) return;
    if (msg) {
      el.textContent = "⚠️ " + msg;
      el.style.display = "block";
    } else {
      el.textContent = "";
      el.style.display = "none";
    }
  }

  async function requireVerifiedStaffPin(pinValue) {
    const clean = String(pinValue || "").trim();
    if (!clean) {
      throw new Error("Please re-enter your Staff PIN.");
    }
    if (Cloud && typeof Cloud.verifyStaffPin === "function") {
      return Cloud.verifyStaffPin(clean);
    }
    if (IS_MOCK && clean.length >= 4) return true;
    throw new Error("Staff PIN verification is unavailable — please reload or connect to Wi-Fi.");
  }

  function updateVoidConfirmBtnState() {
    const btn = document.getElementById("confirmCancelOrderBtn");
    const ord = orders.find((x) => x.id === pendingCancelOrderId);
    if (!btn || !ord || voidActionInFlight) return;

    if (ord.status === "pending_verification") {
      btn.disabled = false;
      btn.textContent = "✕ Decline Unpaid QR Order";
      return;
    }

    if (voidCooldownRemaining > 0) {
      btn.disabled = true;
      btn.textContent = `⏳ Safety Lock (${voidCooldownRemaining}s)...`;
      return;
    }

    const reasonVal = document.getElementById("cancelReasonInput").value.trim();
    const moneyChecked = document.getElementById("voidConfirmMoneyCheckbox").checked;
    const pinVal = document.getElementById("voidStaffPinInput").value.trim();
    const sameDayVoids = countVoidedSalesOnDate(ord.dateStr, ord.id);
    const massWordOk = sameDayVoids < 2 || document.getElementById("massVoidWordInput").value.trim() === "VOID";

    const allReady = reasonVal.length >= 4 && moneyChecked && pinVal.length > 0 && massWordOk;
    btn.disabled = !allReady;
    btn.textContent = `🚫 Permanently Void Sale (-${formatPHP(ord.total)})`;
  }

  function renderCancelReasonChips(isUnpaidPending) {
    const wrap = document.getElementById("cancelReasonChips");
    if (!wrap) return;
    const list = isUnpaidPending ? UNPAID_QR_DECLINE_CHIPS : PAID_SALE_VOID_CHIPS;
    wrap.innerHTML = list
      .map(
        (c) =>
          `<button type="button" class="cust-note-chip" data-creason="${escapeHtml(c.reason)}">${escapeHtml(c.label)}</button>`
      )
      .join("");
    wrap.querySelectorAll("button[data-creason]").forEach((chip) => {
      chip.addEventListener("click", () => {
        document.getElementById("cancelReasonInput").value = chip.dataset.creason;
        showVoidModalError("");
        updateVoidConfirmBtnState();
      });
    });
  }

  function openCancelOrderModal(orderId) {
    const ord = orders.find((x) => x.id === orderId);
    if (!ord) return;
    pendingCancelOrderId = ord.id;
    voidActionInFlight = false;
    if (voidCooldownTimer) {
      clearInterval(voidCooldownTimer);
      voidCooldownTimer = null;
    }
    showVoidModalError("");

    const isUnpaidPending = ord.status === "pending_verification";
    const numLabel = ord.orderNumber ? `#${ord.orderNumber}` : "Unpaid QR";
    const itemsPreview = (ord.items || []).map((i) => `${i.qty}x ${i.name}`).join(", ");

    const headEl = document.getElementById("cancelOrderModalHead");
    if (headEl) headEl.classList.toggle("danger-head", !isUnpaidPending);

    document.getElementById("cancelOrderModalTitle").textContent = isUnpaidPending
      ? "✕ Decline Unpaid Incoming QR Order"
      : `🚫 Void Paid Sale ${numLabel} (PIN Required)`;

    document.getElementById("cancelOrderSummaryBox").innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
        <strong>${ord.source === "qr" ? "📲 " : ""}${escapeHtml(ord.customerName)} (${escapeHtml(numLabel)}) • ${escapeHtml(ord.paymentMethod || "Cash")}</strong>
        <strong style="color:var(--red);font-size:15px;">${formatPHP(ord.total)}</strong>
      </div>
      <div style="font-size:12px;color:var(--text-muted);margin-top:4px;">${escapeHtml(itemsPreview)}</div>
    `;

    const dangerBox = document.getElementById("voidDangerCallout");
    const safeCompleteBtn = document.getElementById("markCompletedInsteadOfVoidBtn");
    const massAlertBox = document.getElementById("massVoidAlertBox");
    const massWordInp = document.getElementById("massVoidWordInput");
    const checkWrap = document.getElementById("voidConfirmCheckWrap");
    const checkInp = document.getElementById("voidConfirmMoneyCheckbox");
    const checkTxt = document.getElementById("voidConfirmCheckText");
    const pinWrap = document.getElementById("voidPinWrap");
    const pinInp = document.getElementById("voidStaffPinInput");
    const reasonLbl = document.getElementById("cancelReasonLabel");
    const reasonInp = document.getElementById("cancelReasonInput");
    const abortBtn = document.getElementById("abortCancelOrderBtn");

    renderCancelReasonChips(isUnpaidPending);

    if (isUnpaidPending) {
      dangerBox.style.display = "none";
      safeCompleteBtn.style.display = "none";
      massAlertBox.style.display = "none";
      checkWrap.style.display = "none";
      pinWrap.style.display = "none";
      reasonLbl.textContent = "Reason / Message (Shown on Customer's Phone)";
      reasonInp.placeholder = "e.g. Cancelled at counter — please check with staff";
      reasonInp.value = ord.declineReason || "Cancelled at counter";
      abortBtn.textContent = "Keep QR Order";
      voidCooldownRemaining = 0;
    } else {
      dangerBox.style.display = "flex";
      document.getElementById("voidDangerAmount").textContent = formatPHP(ord.total);
      if (ord.status === "preparing" || ord.status === "ready") {
        safeCompleteBtn.style.display = "inline-flex";
        safeCompleteBtn.textContent = `✅ Customer Paid — Mark Completed Instead (Keep ${formatPHP(ord.total)} Sale)`;
      } else {
        safeCompleteBtn.style.display = "none";
      }

      const sameDayVoids = countVoidedSalesOnDate(ord.dateStr, ord.id);
      if (sameDayVoids >= 2) {
        massAlertBox.style.display = "flex";
        document.getElementById("massVoidCountLabel").textContent = String(sameDayVoids);
        document.getElementById("massVoidDateLabel").textContent = ord.dateStr || "this date";
        massWordInp.value = "";
      } else {
        massAlertBox.style.display = "none";
        massWordInp.value = "";
      }

      checkWrap.style.display = "flex";
      checkInp.checked = false;
      checkTxt.textContent = `I confirm ${formatPHP(ord.total)} was NOT collected (or was refunded to ${ord.customerName || "the customer"}) and must be deducted from Daily Sales.`;

      pinWrap.style.display = "block";
      pinInp.value = "";

      reasonLbl.textContent = "Mandatory Void Reason * (Not pre-filled — select or type)";
      reasonInp.placeholder = "Required: why is this paid sale being voided?";
      reasonInp.value = ""; // Never pre-fill reason on a paid sale void!
      abortBtn.textContent = "Keep Sale Safe";

      // 3-second mandatory safety lock prevents accidental double-tap / muscle-memory voids
      voidCooldownRemaining = 3;
      voidCooldownTimer = setInterval(() => {
        voidCooldownRemaining = Math.max(0, voidCooldownRemaining - 1);
        if (voidCooldownRemaining <= 0 && voidCooldownTimer) {
          clearInterval(voidCooldownTimer);
          voidCooldownTimer = null;
        }
        updateVoidConfirmBtnState();
      }, 1000);
    }

    const qrHint = document.getElementById("cancelOrderQrHint");
    if (ord.source === "qr") {
      qrHint.style.display = "block";
      qrHint.innerHTML = Cloud.isConfigured && !staffUser
        ? `⚠️ <strong style="color:var(--red);">Staff PIN is currently locked!</strong> Entering your Staff PIN below will also unlock Cloud Sync and notify the customer's phone.`
        : `📲 <strong>Customer Phone Notification:</strong> Their phone screen will immediately update to show this order was cancelled with your reason below.`;
    } else {
      qrHint.style.display = "none";
    }

    updateVoidConfirmBtnState();
    document.getElementById("cancelOrderModal").classList.add("open");
  }

  function closeCancelOrderModalFn() {
    if (voidCooldownTimer) {
      clearInterval(voidCooldownTimer);
      voidCooldownTimer = null;
    }
    voidCooldownRemaining = 0;
    voidActionInFlight = false;
    document.getElementById("cancelOrderModal").classList.remove("open");
    document.getElementById("voidStaffPinInput").value = "";
    document.getElementById("massVoidWordInput").value = "";
    document.getElementById("voidConfirmMoneyCheckbox").checked = false;
    showVoidModalError("");
    pendingCancelOrderId = "";
  }

  document.getElementById("closeCancelOrderModal").addEventListener("click", closeCancelOrderModalFn);
  document.getElementById("abortCancelOrderBtn").addEventListener("click", closeCancelOrderModalFn);

  ["cancelReasonInput", "voidStaffPinInput", "massVoidWordInput"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener("input", () => {
        showVoidModalError("");
        updateVoidConfirmBtnState();
      });
    }
  });
  document.getElementById("voidConfirmMoneyCheckbox").addEventListener("change", () => {
    showVoidModalError("");
    updateVoidConfirmBtnState();
  });

  // 1-Tap Safe Escape Hatch inside Void Modal: Mark active order Completed instead of Voiding!
  document.getElementById("markCompletedInsteadOfVoidBtn").addEventListener("click", async () => {
    const ord = orders.find((x) => x.id === pendingCancelOrderId);
    if (!ord) {
      closeCancelOrderModalFn();
      return;
    }
    if (Array.isArray(ord.items)) {
      ord.items.forEach((it) => {
        const q = Math.max(1, Number(it.qty) || 1);
        it.servedQty = q;
        it.served = true;
      });
    }
    ord.status = "completed";
    ord.updatedAt = new Date().toISOString();
    if (editingQrOrder && editingQrOrder.id === ord.id) {
      editingQrOrder = null;
      cart = [];
      takeoutBoxes = 0;
      takeoutBoxesManual = false;
      document.getElementById("customerNameInput").value = "";
      document.getElementById("discountSelect").value = "none";
      document.getElementById("customDiscountRow").style.display = "none";
      renderCart();
    }
    saveOrders();
    renderOrders();
    renderSales();
    if (Cloud.isConfigured && staffUser && navigator.onLine) {
      Cloud.upsertOrder(ord).catch(() => {});
    }
    closeCancelOrderModalFn();
  });

  document.getElementById("confirmCancelOrderBtn").addEventListener("click", async () => {
    const targetOrderId = pendingCancelOrderId;
    const initialOrd = orders.find((x) => x.id === targetOrderId);
    if (!initialOrd) {
      closeCancelOrderModalFn();
      return;
    }
    if (voidActionInFlight) return;

    const btn = document.getElementById("confirmCancelOrderBtn");
    const isUnpaidPending = initialOrd.status === "pending_verification";
    const rawReason = document.getElementById("cancelReasonInput").value.trim();

    if (!isUnpaidPending) {
      if (voidCooldownRemaining > 0) return;
      if (rawReason.length < 4) {
        showVoidModalError("Please select or enter a clear reason (at least 4 characters) explaining why this paid sale is being voided.");
        document.getElementById("cancelReasonInput").focus();
        return;
      }
      if (!document.getElementById("voidConfirmMoneyCheckbox").checked) {
        showVoidModalError("Please check the confirmation box verifying the money was refunded or never collected.");
        return;
      }
      const sameDayVoids = countVoidedSalesOnDate(initialOrd.dateStr, initialOrd.id);
      if (sameDayVoids >= 2 && document.getElementById("massVoidWordInput").value.trim() !== "VOID") {
        showVoidModalError("Multiple sales were already voided on this date. Type VOID in capital letters to confirm.");
        document.getElementById("massVoidWordInput").focus();
        return;
      }
      const pinVal = document.getElementById("voidStaffPinInput").value.trim();
      if (!pinVal) {
        showVoidModalError("Please re-enter your Staff PIN to authorize voiding this sale.");
        document.getElementById("voidStaffPinInput").focus();
        return;
      }

      voidActionInFlight = true;
      btn.disabled = true;
      btn.textContent = "🔐 Verifying PIN...";
      try {
        await requireVerifiedStaffPin(pinVal);
      } catch (pinErr) {
        voidActionInFlight = false;
        document.getElementById("voidStaffPinInput").value = "";
        showVoidModalError(pinErr && pinErr.message ? pinErr.message : "Incorrect Staff PIN.");
        updateVoidConfirmBtnState();
        document.getElementById("voidStaffPinInput").focus();
        return;
      }
    }

    // Re-lookup live order object after async PIN check (safe even if PIN check also signed tablet into Cloud Sync)
    const ord = orders.find((x) => x.id === targetOrderId);
    if (!ord) {
      closeCancelOrderModalFn();
      return;
    }

    const reasonText = rawReason || "Cancelled at counter — please check with staff.";
    const nowIso = new Date().toISOString();

    if (ord.status !== "pending_verification" && ord.status !== "voided" && ord.status !== "declined") {
      ord.prevStatusBeforeVoid = ord.status;
    }
    // Unpaid incoming QR orders become "declined" (ignored in Sales ledger); paid/active orders become "voided" (tracked in Sales/Sheets)
    ord.status = isUnpaidPending ? "declined" : "voided";
    ord.declineReason = reasonText;
    ord.cancelledAt = nowIso;
    ord.updatedAt = nowIso;

    if (editingQrOrder && editingQrOrder.id === ord.id) {
      editingQrOrder = null;
      cart = [];
      takeoutBoxes = 0;
      takeoutBoxesManual = false;
      document.getElementById("customerNameInput").value = "";
      document.getElementById("discountSelect").value = "none";
      document.getElementById("customDiscountRow").style.display = "none";
      renderCart();
    }

    saveOrders();
    renderOrders();
    renderSales();

    const authedNow = Boolean(staffUser || (Cloud.auth && Cloud.auth.currentUser));
    if (Cloud.isConfigured && authedNow && navigator.onLine) {
      voidActionInFlight = true;
      btn.disabled = true;
      btn.textContent = "📡 Syncing...";
      try {
        await Cloud.upsertOrder(ord);
      } catch (e) {}
    }

    closeCancelOrderModalFn();
  });

  // PIN-Protected Unvoid / Restore Sale(s) Modal (Supports single order OR batch daily recovery)
  let pendingUnvoidOrderIds = [];
  let unvoidActionInFlight = false;

  function showUnvoidModalError(msg) {
    const el = document.getElementById("unvoidModalError");
    if (!el) return;
    if (msg) {
      el.textContent = "⚠️ " + msg;
      el.style.display = "block";
    } else {
      el.textContent = "";
      el.style.display = "none";
    }
  }

  function openUnvoidOrderModal(orderIdList) {
    const rawIds = Array.isArray(orderIdList) ? orderIdList : [orderIdList];
    const targets = rawIds
      .map((id) => orders.find((x) => x && x.id === id))
      .filter((o) => o && (o.status === "voided" || o.status === "declined"));
    if (targets.length === 0) return;

    pendingUnvoidOrderIds = targets.map((o) => o.id);
    unvoidActionInFlight = false;
    showUnvoidModalError("");

    const totalRestored = targets.reduce((s, o) => s + (Number(o.total) || 0), 0);
    const titleEl = document.getElementById("unvoidOrderModalTitle");
    const summaryEl = document.getElementById("unvoidOrderSummaryBox");
    const statusSelect = document.getElementById("unvoidTargetStatusSelect");
    const pinInp = document.getElementById("unvoidStaffPinInput");
    const confirmBtn = document.getElementById("confirmUnvoidOrderBtn");

    statusSelect.value = "completed";
    pinInp.value = "";
    confirmBtn.disabled = false;

    if (targets.length === 1) {
      const ord = targets[0];
      const numLabel = ord.orderNumber ? `#${ord.orderNumber}` : "Order";
      const itemsPreview = (ord.items || []).map((i) => `${i.qty}x ${i.name}`).join(", ");
      const reasonLine = ord.declineReason
        ? `<div style="font-size:12px;color:var(--red);margin-top:5px;">Previous void reason: <em>${escapeHtml(ord.declineReason)}</em></div>`
        : "";
      titleEl.textContent = `↩ Unvoid Order ${numLabel} (PIN Required)`;
      summaryEl.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <strong>${ord.source === "qr" ? "📲 " : ""}${escapeHtml(ord.customerName)} (${escapeHtml(numLabel)}) • ${escapeHtml(ord.paymentMethod || "Cash")}</strong>
          <strong style="color:var(--green);font-size:15.5px;">+${formatPHP(totalRestored)}</strong>
        </div>
        <div style="font-size:12px;color:var(--text-muted);margin-top:4px;">${escapeHtml(itemsPreview)}</div>
        ${reasonLine}
      `;
      confirmBtn.textContent = `🔓 Verify PIN & Unvoid (+${formatPHP(totalRestored)})`;
    } else {
      const dateLbl = targets[0].dateStr || "selected date";
      const previewRows = targets
        .map((o) => {
          const t = new Date(o.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          return `<div style="display:flex;justify-content:space-between;gap:8px;padding:3px 0;border-bottom:1px dashed #cce5d3;font-size:12.5px;">
            <span><strong>#${o.orderNumber || "-"}</strong> • ${escapeHtml(o.customerName)} <span style="color:var(--text-muted);">(${t})</span></span>
            <strong>${formatPHP(o.total)}</strong>
          </div>`;
        })
        .join("");
      titleEl.textContent = `↩ Unvoid All ${targets.length} Orders (PIN Required)`;
      summaryEl.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
          <strong>Restoring ${targets.length} voided orders (${escapeHtml(dateLbl)})</strong>
          <strong style="color:var(--green);font-size:16px;">+${formatPHP(totalRestored)}</strong>
        </div>
        <div style="max-height:140px;overflow-y:auto;padding-right:4px;">${previewRows}</div>
      `;
      confirmBtn.textContent = `🔓 Verify PIN & Unvoid All ${targets.length} (+${formatPHP(totalRestored)})`;
    }

    document.getElementById("unvoidOrderModal").classList.add("open");
    focusEditableInput(pinInp, false);
  }

  function closeUnvoidOrderModalFn() {
    unvoidActionInFlight = false;
    pendingUnvoidOrderIds = [];
    document.getElementById("unvoidOrderModal").classList.remove("open");
    document.getElementById("unvoidStaffPinInput").value = "";
    showUnvoidModalError("");
  }

  async function executeUnvoidWithPin() {
    if (unvoidActionInFlight || pendingUnvoidOrderIds.length === 0) return;
    const targetIds = pendingUnvoidOrderIds.slice();
    const pinInp = document.getElementById("unvoidStaffPinInput");
    const pinVal = pinInp.value.trim();
    const nextStatus = document.getElementById("unvoidTargetStatusSelect").value === "preparing" ? "preparing" : "completed";
    const btn = document.getElementById("confirmUnvoidOrderBtn");

    if (!pinVal) {
      showUnvoidModalError("Please re-enter your Staff PIN to unvoid.");
      pinInp.focus();
      return;
    }

    const origLabel = btn.textContent;
    unvoidActionInFlight = true;
    btn.disabled = true;
    btn.textContent = "🔐 Verifying PIN...";

    try {
      await requireVerifiedStaffPin(pinVal);
    } catch (pinErr) {
      unvoidActionInFlight = false;
      btn.disabled = false;
      btn.textContent = origLabel;
      pinInp.value = "";
      showUnvoidModalError(pinErr && pinErr.message ? pinErr.message : "Incorrect Staff PIN.");
      pinInp.focus();
      return;
    }

    // Re-lookup live order references after async PIN verification (also safe if PIN verification unlocked Cloud Sync!)
    const nowIso = new Date().toISOString();
    const restoredList = [];
    targetIds.forEach((id) => {
      const ord = orders.find((x) => x && x.id === id);
      if (!ord || (ord.status !== "voided" && ord.status !== "declined")) return;
      if (!ord.orderNumber) {
        ord.orderNumber = nextOrderNumber();
      }
      if (ord.paymentMethod === "Pay at Counter") {
        ord.paymentMethod = "Cash";
      }
      ord.status = nextStatus;
      if (nextStatus === "completed" && Array.isArray(ord.items)) {
        ord.items.forEach((it) => {
          const q = Math.max(1, Number(it.qty) || 1);
          it.servedQty = q;
          it.served = true;
        });
      }
      ord.declineReason = "";
      ord.cancelledAt = "";
      ord.unvoidedAt = nowIso;
      ord.updatedAt = nowIso;
      restoredList.push(ord);
    });

    saveOrders();
    renderSales();
    renderOrders();

    const authedNow = Boolean(staffUser || (Cloud.auth && Cloud.auth.currentUser));
    if (restoredList.length > 0 && Cloud.isConfigured && authedNow && navigator.onLine) {
      btn.textContent = `☁️ Syncing ${restoredList.length}...`;
      try {
        await batchUpsertOrdersToCloud(restoredList, true);
      } catch (e) {}
    }
    if (restoredList.length > 0 && sheetsConfig.webhookUrl && navigator.onLine) {
      syncOrdersToGoogleSheet(false).catch(() => {});
    }

    closeUnvoidOrderModalFn();
  }

  document.getElementById("closeUnvoidOrderModal").addEventListener("click", closeUnvoidOrderModalFn);
  document.getElementById("cancelUnvoidOrderBtn").addEventListener("click", closeUnvoidOrderModalFn);
  document.getElementById("confirmUnvoidOrderBtn").addEventListener("click", executeUnvoidWithPin);
  document.getElementById("unvoidStaffPinInput").addEventListener("input", () => showUnvoidModalError(""));
  document.getElementById("unvoidPinForm").addEventListener("submit", (e) => {
    e.preventDefault();
    executeUnvoidWithPin();
  });

  document.getElementById("exportCsvBtn").addEventListener("click", () => {
    const valid = orders.filter((o) => o.status !== "pending_verification");
    if (valid.length === 0) {
      alert("No sales transactions to export yet.");
      return;
    }
    const rows = [
      ["Date", "Time", "Order #", "Source", "Customer Name", "Customer Note", "Type", "Status", "Payment Method", "Ref", "Subtotal", "Takeout Boxes", "Takeout Fee", "Discount", "Total", "Items", "Order ID", "Created ISO", "Updated ISO"]
    ];
    valid.forEach((o) => {
      const t = new Date(o.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const itemsStr = (o.items || []).map((i) => {
        const lineRev = Math.round((Number(i.unitPrice) || 0) * (Number(i.qty) || 1) * 100) / 100;
        return `${i.qty}x ${i.name}${i.mods && i.mods.length ? " (" + i.mods.join("/") + ")" : ""}${lineRev > 0 ? " [₱" + lineRev + "]" : ""}`;
      }).join("; ");
      const boxCount = o.takeoutBoxes || (o.takeoutFee ? Math.round(o.takeoutFee / BOX_UNIT_PRICE) : 0);
      rows.push([
        o.dateStr, t, o.orderNumber || "", o.source || "pos", o.customerName, o.customerNote || "", o.orderType, o.status,
        o.paymentMethod, o.paymentRef || "", o.subtotal || o.total, boxCount, o.takeoutFee || 0, o.discount || 0, o.total, itemsStr,
        o.id || "", o.createdAt || "", o.updatedAt || ""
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

  function parseCsvRows(text) {
    const out = [];
    let row = [];
    let cur = "";
    let inQ = false;
    const clean = String(text || "").replace(/^\uFEFF/, "");
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (inQ) {
        if (ch === '"' && clean[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else if (ch === '"') {
          inQ = false;
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        inQ = true;
      } else if (ch === ",") {
        row.push(cur);
        cur = "";
      } else if (ch === "\n") {
        row.push(cur);
        out.push(row);
        row = [];
        cur = "";
      } else if (ch !== "\r") {
        cur += ch;
      }
    }
    if (cur.length > 0 || row.length > 0) {
      row.push(cur);
      out.push(row);
    }
    return out;
  }

  function parseCsvMoney(val) {
    return Number(String(val || "0").replace(/[^0-9.-]/g, "")) || 0;
  }

  function parseCsvOrderTimestamp(dateStr, timeStr, orderId, explicitIso) {
    if (explicitIso && !isNaN(new Date(explicitIso).getTime())) {
      return new Date(explicitIso).toISOString();
    }
    const idMatch = String(orderId || "").match(/^(?:ord|qr)_(\d{13})/);
    if (idMatch) {
      const ms = Number(idMatch[1]);
      if (ms > 1700000000000 && ms < 2100000000000) {
        return new Date(ms).toISOString();
      }
    }
    const tm = String(timeStr || "12:00 PM").trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
    let hh = 12;
    let mm = 0;
    if (tm) {
      hh = Number(tm[1]);
      mm = Number(tm[2]);
      const ap = (tm[3] || "").toUpperCase();
      if (ap === "PM" && hh < 12) hh += 12;
      if (ap === "AM" && hh === 12) hh = 0;
    }
    const pad = (n) => String(n).padStart(2, "0");
    const parsed = new Date(`${dateStr}T${pad(hh)}:${pad(mm)}:00+08:00`);
    return isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
  }

  function parseCsvItemsList(itemsStr, isSheetStyle, fallbackSubtotal) {
    const raw = String(itemsStr || "").trim();
    if (!raw) return [];
    const byName = new Map();
    menuItems.forEach((m) => byName.set(String(m.name || "").trim().toLowerCase(), m));

    const parts = raw.split(/;\s+/);
    const parsed = parts.map((part) => {
      let rest = part.trim();
      let lineRev = null;
      const revMatch = rest.match(/\s*\[₱([\d.,]+)\]\s*$/);
      if (revMatch) {
        lineRev = parseCsvMoney(revMatch[1]);
        rest = rest.slice(0, revMatch.index).trim();
      }
      const qm = rest.match(/^(\d+)x\s+(.+)$/);
      const qty = qm ? Number(qm[1]) || 1 : 1;
      const nameAndMods = qm ? qm[2].trim() : rest;

      let baseName = nameAndMods;
      let mods = [];
      if (!byName.has(nameAndMods.toLowerCase()) && nameAndMods.endsWith(")")) {
        let depth = 0;
        let openIdx = -1;
        for (let i = nameAndMods.length - 1; i >= 0; i--) {
          if (nameAndMods[i] === ")") depth += 1;
          else if (nameAndMods[i] === "(") {
            depth -= 1;
            if (depth === 0) {
              openIdx = i;
              break;
            }
          }
        }
        if (openIdx > 0) {
          const candidate = nameAndMods.slice(0, openIdx).trim();
          const inside = nameAndMods.slice(openIdx + 1, -1).trim();
          if (!/^(?:1 pc|Regular|Double Scooped|Shot)$/i.test(inside)) {
            baseName = candidate;
            mods = isSheetStyle
              ? inside.split(/,\s+/).filter(Boolean)
              : inside.split(/\//).filter(Boolean);
          }
        }
      }

      const mItem = byName.get(baseName.toLowerCase());
      let unitPrice = 0;
      if (lineRev !== null && qty > 0) {
        unitPrice = Math.round((lineRev / qty) * 100) / 100;
      } else if (mItem) {
        let extra = 0;
        mods.forEach((md) => {
          const em = md.match(/\(\+₱([\d.]+)\)/);
          if (em) extra += Number(em[1]) || 0;
        });
        unitPrice = (Number(mItem.price) || 0) + extra;
      }
      return {
        itemId: mItem ? mItem.id : `custom_${baseName.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
        category: mItem ? mItem.category || "" : "",
        name: mItem ? mItem.name : baseName,
        qty,
        unitPrice,
        mods,
        servedQty: 0
      };
    });

    const sum = parsed.reduce((acc, it) => acc + it.unitPrice * it.qty, 0);
    if (fallbackSubtotal > 0 && sum === 0 && parsed.length === 1) {
      parsed[0].unitPrice = Math.round((fallbackSubtotal / parsed[0].qty) * 100) / 100;
    }
    return parsed;
  }

  document.getElementById("importCsvBtn").addEventListener("click", () => {
    guardAdminAction("Import & Merge Sales CSV Backup", () => {
      document.getElementById("importCsvFileInput").value = "";
      document.getElementById("importCsvFileInput").click();
    });
  });

  document.getElementById("importCsvFileInput").addEventListener("change", async (ev) => {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    const importBtn = document.getElementById("importCsvBtn");
    const origText = importBtn.textContent;
    importBtn.disabled = true;
    importBtn.textContent = "⏳ Importing...";

    try {
      const text = await file.text();
      const allRows = parseCsvRows(text).filter((r) => r.some((cell) => String(cell || "").trim() !== ""));
      let headerIdx = allRows.findIndex((r) => String(r[0] || "").trim().toLowerCase() === "date" && r.length >= 15);
      if (headerIdx === -1) {
        alert("Could not find a valid Tambayan Sales CSV header row ('Date, Time, Order #...').");
        return;
      }

      const headers = allRows[headerIdx].map((h) => String(h || "").trim().toLowerCase());
      const isGoogleSheetTx = headers.includes("channel") && headers.includes("items ordered");
      const dataRows = allRows.slice(headerIdx + 1);

      const byId = new Map();
      orders.forEach((o) => {
        if (o && o.id) byId.set(o.id, o);
      });

      const importedList = [];
      dataRows.forEach((r, idx) => {
        const dateStr = String(r[0] || "").trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return;

        let ordObj = null;
        if (isGoogleSheetTx) {
          const timeStr = String(r[1] || "").trim();
          const numClean = String(r[2] || "").replace("#", "").trim();
          const source = String(r[3] || "").toLowerCase().includes("qr") ? "qr" : "pos";
          const customerName = String(r[4] || "Walk-in").trim();
          const oType = String(r[5] || "Dine-In").trim();
          const status = String(r[6] || "completed").trim().toLowerCase();
          const paymentMethod = String(r[7] || "Cash").trim();
          const refCol = String(r[8] || "").trim();
          let paymentRef = refCol;
          let customerNote = "";
          if (refCol.includes("📝")) {
            const segs = refCol.split(/\s*•\s*/);
            const nSeg = segs.find((s) => s.startsWith("📝"));
            customerNote = nSeg ? nSeg.replace(/^📝\s*/, "") : "";
            paymentRef = segs.filter((s) => !s.startsWith("📝")).join(" • ");
          }
          const subtotal = parseCsvMoney(r[10]);
          const boxes = Number(r[11]) || 0;
          const fee = parseCsvMoney(r[12]);
          const disc = parseCsvMoney(r[13]);
          const total = parseCsvMoney(r[14]);
          const oid = String(r[16] || "").trim() || `csv_${dateStr.replace(/-/g, "")}_${numClean || idx}`;
          const createdAt = parseCsvOrderTimestamp(dateStr, timeStr, oid, "");
          ordObj = {
            id: oid,
            source,
            orderNumber: numClean && numClean !== "-" ? Number(numClean) : "",
            customerName,
            customerNote,
            orderType: oType,
            status,
            paymentMethod,
            paymentRef,
            subtotal,
            takeoutBoxes: boxes,
            takeoutFee: fee,
            discount: disc,
            total,
            items: parseCsvItemsList(r[9], true, subtotal),
            createdAt,
            updatedAt: createdAt,
            dateStr
          };
        } else {
          const timeStr = String(r[1] || "").trim();
          const numClean = String(r[2] || "").replace("#", "").trim();
          const source = String(r[3] || "pos").trim().toLowerCase() === "qr" ? "qr" : "pos";
          const customerName = String(r[4] || "Walk-in").trim();
          const customerNote = String(r[5] || "").trim();
          const oType = String(r[6] || "Dine-In").trim();
          const status = String(r[7] || "completed").trim().toLowerCase();
          const paymentMethod = String(r[8] || "Cash").trim();
          const paymentRef = String(r[9] || "").trim();
          const subtotal = parseCsvMoney(r[10]);
          const boxes = Number(r[11]) || 0;
          const fee = parseCsvMoney(r[12]);
          const disc = parseCsvMoney(r[13]);
          const total = parseCsvMoney(r[14]);
          const itemsRaw = String(r[15] || "");
          let oid = String(r[16] || "").trim();
          const explicitCreated = String(r[17] || "").trim();
          const explicitUpdated = String(r[18] || "").trim();

          if (!oid) {
            const existingMatch = orders.find((eo) =>
              eo.dateStr === dateStr &&
              String(eo.orderNumber || "") === numClean &&
              String(eo.customerName || "").trim().toLowerCase() === customerName.toLowerCase() &&
              Math.round(Number(eo.total) || 0) === Math.round(total)
            );
            oid = existingMatch
              ? existingMatch.id
              : `csv_${dateStr.replace(/-/g, "")}_${numClean || timeStr.replace(/[^0-9]/g, "")}_${Math.round(total)}_${idx}`;
          }
          const createdAt = parseCsvOrderTimestamp(dateStr, timeStr, oid, explicitCreated);
          const updatedAt = explicitUpdated && !isNaN(new Date(explicitUpdated).getTime())
            ? new Date(explicitUpdated).toISOString()
            : createdAt;

          ordObj = {
            id: oid,
            source,
            orderNumber: numClean ? Number(numClean) : "",
            customerName,
            customerNote,
            orderType: oType,
            status,
            paymentMethod,
            paymentRef,
            subtotal,
            takeoutBoxes: boxes,
            takeoutFee: fee,
            discount: disc,
            total,
            items: parseCsvItemsList(itemsRaw, false, subtotal),
            createdAt,
            updatedAt,
            dateStr
          };
        }

        if (ordObj) {
          byId.set(ordObj.id, Object.assign({}, byId.get(ordObj.id) || {}, ordObj));
          importedList.push(byId.get(ordObj.id));
        }
      });

      if (importedList.length === 0) {
        alert("No valid order rows were found in the selected file.");
        return;
      }

      orders = Array.from(byId.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      saveOrders();
      renderSales();
      renderOrders();
      refreshBestSellersAndSync(false);
      renderMenuGrid();

      let cloudMsg = "";
      if (Cloud.isConfigured && staffUser && navigator.onLine) {
        importBtn.textContent = `☁️ Syncing ${importedList.length}...`;
        const pushed = await batchUpsertOrdersToCloud(importedList, true);
        cloudMsg = `\n• Cloud / iPad Sync: ${pushed} orders synced to Firebase!`;
      } else if (Cloud.isConfigured && !staffUser) {
        cloudMsg = `\n• Note: Unlock your Staff PIN so these orders sync to Firebase & your iPad automatically.`;
      }

      if (sheetsConfig.webhookUrl && navigator.onLine) {
        importBtn.textContent = "📗 Syncing Sheet...";
        await syncOrdersToGoogleSheet(true);
        cloudMsg += `\n• Google Sheets: All tabs & charts updated!`;
      }

      alert(`✅ Restored & merged ${importedList.length} orders!${cloudMsg}`);
    } catch (err) {
      alert("CSV Import error: " + (err && err.message ? err.message : String(err)));
    } finally {
      importBtn.disabled = false;
      importBtn.textContent = origText;
    }
  });

  // Live Google Sheets Auto-Sync Engine (Offline Queue -> Auto-Sync on Wi-Fi)
  function getSyncableOrders() {
    return orders.filter((o) => o && o.id && o.status !== "pending_verification" && o.status !== "declined");
  }

  function getOrderVersionStamp(o) {
    const raw = o.updatedAt || o.verifiedAt || o.createdAt;
    const ms = raw ? new Date(raw).getTime() : 0;
    return ms > 0 ? ms : 1;
  }

  function getUnsyncedOrders(forceAll) {
    const syncable = getSyncableOrders();
    if (forceAll) return syncable;
    const syncedMap = loadSheetsSyncedMap();
    return syncable.filter((o) => {
      const prevStamp = Number(syncedMap[o.id]) || 0;
      return prevStamp < getOrderVersionStamp(o);
    });
  }

  function updateSheetsSyncUI(customError) {
    const badge = document.getElementById("sheetsSyncBadge");
    if (!badge) return;
    if (!sheetsConfig.webhookUrl) {
      badge.textContent = "🟡 Connect Google Sheet";
      badge.className = "pill preparing";
      return;
    }
    if (sheetsSyncInFlight) {
      badge.textContent = "🔄 Auto-Syncing...";
      badge.className = "pill preparing";
      return;
    }
    const pending = getUnsyncedOrders(false);
    if (customError || lastSheetsSyncFailed) {
      badge.textContent = pending.length > 0
        ? `🟡 Waiting for stable signal (${pending.length})`
        : "🟡 Waiting for stable signal";
      badge.className = "pill preparing";
      return;
    }
    if (pending.length > 0 && !navigator.onLine) {
      badge.textContent = `🟡 ${pending.length} queued (Offline)`;
      badge.className = "pill preparing";
      return;
    }
    if (pending.length > 0) {
      badge.textContent = `🟡 ${pending.length} queued for sync`;
      badge.className = "pill preparing";
      return;
    }
    const meta = loadSheetsSyncMeta();
    if (meta.lastSyncAt) {
      const tStr = new Date(meta.lastSyncAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      badge.textContent = `🟢 Auto-Synced • ${tStr}`;
    } else {
      badge.textContent = "🟢 Auto-Synced to Sheets";
    }
    badge.className = "pill ready";
  }

  function scheduleSheetsSync(forceAll) {
    updateSheetsSyncUI();
    if (!sheetsConfig.webhookUrl || !navigator.onLine) return;
    if (sheetsSyncTimer) clearTimeout(sheetsSyncTimer);
    const runFull = Boolean(forceAll);
    sheetsSyncTimer = setTimeout(() => {
      syncOrdersToGoogleSheet(runFull);
    }, 650);
  }

  function mergeRemoteOrdersIntoLocal(remoteOrders, preferLocalWhenEqual) {
    if (!Array.isArray(remoteOrders) || remoteOrders.length === 0) return { added: 0, updated: 0, addedOrders: [] };
    const byId = new Map();
    orders.forEach((o) => {
      if (o && o.id) byId.set(o.id, o);
    });

    let added = 0;
    let updated = 0;
    const addedOrders = [];

    remoteOrders.forEach((rOrd) => {
      if (!rOrd || !rOrd.id) return;
      if (!rOrd.dateStr && rOrd.createdAt) {
        rOrd.dateStr = localDateStr(new Date(rOrd.createdAt));
      }
      const prev = byId.get(rOrd.id);
      if (!prev) {
        byId.set(rOrd.id, rOrd);
        added += 1;
        addedOrders.push(rOrd);
        return;
      }
      const prevStamp = getOrderVersionStamp(prev);
      const nextStamp = getOrderVersionStamp(rOrd);
      if (nextStamp > prevStamp || (!preferLocalWhenEqual && nextStamp === prevStamp && prev.status !== rOrd.status)) {
        byId.set(rOrd.id, Object.assign({}, prev, rOrd));
        updated += 1;
      }
    });

    if (added > 0 || updated > 0) {
      orders = Array.from(byId.values()).sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );
      localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(orders));
      updateActiveBadgeAndBanner();
      refreshBestSellersAndSync(true);
      if (document.getElementById("itemsGrid")) renderMenuGrid();
      if (document.getElementById("tab-orders").classList.contains("active")) renderOrders();
      if (document.getElementById("tab-sales").classList.contains("active")) renderSales();
    }
    return { added, updated, addedOrders };
  }

  function parseSheetLastSyncedTimestamp(lastSyncedRaw, fallbackIso) {
    const s = String(lastSyncedRaw || "").trim();
    const m = s.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
    if (!m) return fallbackIso;
    let hh = Number(m[2]);
    const mm = Number(m[3]);
    const ap = (m[4] || "").toUpperCase();
    if (ap === "PM" && hh < 12) hh += 12;
    if (ap === "AM" && hh === 12) hh = 0;
    const pad = (n) => String(n).padStart(2, "0");
    const parsed = new Date(`${m[1]}T${pad(hh)}:${pad(mm)}:00+08:00`);
    if (isNaN(parsed.getTime())) return fallbackIso;
    const fbMs = new Date(fallbackIso || 0).getTime() || 0;
    return parsed.getTime() > fbMs ? parsed.toISOString() : fallbackIso;
  }

  function convertSheetTxRowsToOrders(txRows) {
    if (!Array.isArray(txRows)) return [];
    const converted = [];
    txRows.forEach((r, idx) => {
      if (!Array.isArray(r) || r.length < 15) return;
      const dateStr = String(r[0] || "").trim().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return;
      const timeStr = String(r[1] || "").trim();
      const numClean = String(r[2] || "").replace("#", "").trim();
      const source = String(r[3] || "").toLowerCase().includes("qr") ? "qr" : "pos";
      const customerName = String(r[4] || "Walk-in").trim();
      const oType = String(r[5] || "Dine-In").trim();
      const status = String(r[6] || "completed").trim().toLowerCase();
      const paymentMethod = String(r[7] || "Cash").trim();
      const refCol = String(r[8] || "").trim();
      let paymentRef = refCol;
      let customerNote = "";
      if (refCol.includes("📝")) {
        const segs = refCol.split(/\s*•\s*/);
        const nSeg = segs.find((s) => s.startsWith("📝"));
        customerNote = nSeg ? nSeg.replace(/^📝\s*/, "") : "";
        paymentRef = segs.filter((s) => !s.startsWith("📝")).join(" • ");
      }
      const subtotal = parseCsvMoney(r[10]);
      const boxes = Number(r[11]) || 0;
      const fee = parseCsvMoney(r[12]);
      const disc = parseCsvMoney(r[13]);
      const total = parseCsvMoney(r[14]);
      const oid = String(r[16] || "").trim() || `csv_${dateStr.replace(/-/g, "")}_${numClean || idx}`;
      const createdAt = parseCsvOrderTimestamp(dateStr, timeStr, oid, "");
      const updatedAt = parseSheetLastSyncedTimestamp(r[15], createdAt);
      converted.push({
        id: oid,
        source,
        orderNumber: numClean && numClean !== "-" ? Number(numClean) : "",
        customerName,
        customerNote,
        orderType: oType,
        status,
        paymentMethod,
        paymentRef,
        subtotal,
        takeoutBoxes: boxes,
        takeoutFee: fee,
        discount: disc,
        total,
        items: parseCsvItemsList(r[9], true, subtotal),
        createdAt,
        updatedAt,
        dateStr
      });
    });
    return converted;
  }

  async function pullBestSellersFromGoogleSheet(alsoPullAllTransactions, recentDaysWindow) {
    if (IS_MOCK || !sheetsConfig.webhookUrl || !navigator.onLine) return { pulledOrders: 0 };
    try {
      const sep = sheetsConfig.webhookUrl.includes("?") ? "&" : "?";
      let url = sheetsConfig.webhookUrl;
      if (alsoPullAllTransactions) {
        url = `${sheetsConfig.webhookUrl}${sep}includeOrders=1`;
      } else if (Number(recentDaysWindow) > 0) {
        url = `${sheetsConfig.webhookUrl}${sep}recentDays=${Number(recentDaysWindow)}`;
      }
      const res = await fetch(url, { method: "GET", mode: "cors", redirect: "follow" });
      if (!res.ok) return { pulledOrders: 0 };
      const data = await res.json();
      let pulledOrders = 0;
      if (data && data.ok) {
        if (Array.isArray(data.transactions) && data.transactions.length > 0) {
          const parsed = convertSheetTxRowsToOrders(data.transactions);
          const merged = mergeRemoteOrdersIntoLocal(parsed, true);
          pulledOrders = merged.added + merged.updated;
          if (merged.addedOrders.length > 0) {
            const syncedMap = loadSheetsSyncedMap();
            merged.addedOrders.forEach((ao) => {
              syncedMap[ao.id] = getOrderVersionStamp(ao);
            });
            saveSheetsSyncedMap(syncedMap);
            if (Cloud.isConfigured && staffUser) {
              batchUpsertOrdersToCloud(merged.addedOrders, false, true).catch(() => {});
            }
          }
        }
        if (Array.isArray(data.bestSellers)) {
          saveSheetsBestSellers(data.bestSellers);
          refreshBestSellersAndSync(true);
          renderMenuGrid();
        }
      }
      return { pulledOrders };
    } catch (e) {
      return { pulledOrders: 0 };
    }
  }

  async function syncOrdersToGoogleSheet(forceAll, requestTransactionsBack) {
    updateSheetsSyncUI();
    if (!sheetsConfig.webhookUrl) return { ok: false, error: "No Web App Sync URL configured." };
    if (!navigator.onLine) return { ok: false, error: "Tablet is offline — orders are queued and will sync automatically when Wi-Fi or data returns." };
    if (sheetsSyncInFlight) return { ok: false, error: "Sync already in progress." };

    const isFullSweep = Boolean(forceAll);
    const toSync = getUnsyncedOrders(isFullSweep);
    if (toSync.length === 0 && !requestTransactionsBack) {
      if (isFullSweep) {
        sessionInitialFullSyncDone = true;
        saveSheetsSyncMeta({ lastFullSyncAt: Date.now() });
        pullBestSellersFromGoogleSheet(true);
      }
      lastSheetsSyncFailed = false;
      updateSheetsSyncUI();
      return { ok: true, synced: 0, pulledFromSheets: 0 };
    }

    sheetsSyncInFlight = true;
    updateSheetsSyncUI();
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null;
    try {
      const ordersPayload = toSync.map((o) => {
        const refClean = String(o.paymentRef || "").trim();
        const cNoteClean = String(o.customerNote || "").trim();
        const combinedRef = [refClean, cNoteClean ? `📝 ${cNoteClean}` : ""].filter(Boolean).join(" • ");
        return Object.assign({}, o, {
          customerNote: cNoteClean,
          paymentRef: combinedRef
        });
      });
      const fetchOpts = {
        method: "POST",
        mode: "cors",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          syncSecret: sheetsConfig.syncSecret || "",
          includeOrders: Boolean(requestTransactionsBack),
          orders: ordersPayload
        })
      };
      if (controller) fetchOpts.signal = controller.signal;

      const res = await fetch(sheetsConfig.webhookUrl, fetchOpts);
      if (timeoutId) clearTimeout(timeoutId);
      const data = await res.json();
      if (!res.ok || !data || !data.ok) {
        throw new Error((data && data.error) || `HTTP ${res.status}`);
      }
      const syncedMap = loadSheetsSyncedMap();
      toSync.forEach((o) => {
        syncedMap[o.id] = getOrderVersionStamp(o);
      });

      let pulledFromSheets = 0;
      if (Array.isArray(data.transactions) && data.transactions.length > 0) {
        const parsed = convertSheetTxRowsToOrders(data.transactions);
        const merged = mergeRemoteOrdersIntoLocal(parsed, true);
        pulledFromSheets = merged.added;
        merged.addedOrders.forEach((ao) => {
          syncedMap[ao.id] = getOrderVersionStamp(ao);
        });
        if (merged.addedOrders.length > 0 && Cloud.isConfigured && staffUser) {
          batchUpsertOrdersToCloud(merged.addedOrders, true).catch(() => {});
        }
      }
      saveSheetsSyncedMap(syncedMap);

      if (Array.isArray(data.bestSellers)) {
        saveSheetsBestSellers(data.bestSellers);
      }
      refreshBestSellersAndSync(true);
      renderMenuGrid();

      const metaPatch = { lastSyncAt: new Date().toISOString() };
      if (isFullSweep) {
        sessionInitialFullSyncDone = true;
        metaPatch.lastFullSyncAt = Date.now();
      }
      saveSheetsSyncMeta(metaPatch);

      lastSheetsSyncFailed = false;
      sheetsSyncInFlight = false;
      updateSheetsSyncUI();
      return Object.assign({}, data, { pulledFromSheets });
    } catch (err) {
      if (timeoutId) clearTimeout(timeoutId);
      lastSheetsSyncFailed = true;
      sheetsSyncInFlight = false;
      updateSheetsSyncUI(true);
      return { ok: false, error: err && err.name === "AbortError" ? "Connection timed out — will auto-retry on stable signal." : (err && err.message ? err.message : String(err)) };
    }
  }

  // Full 2-Way Central Data (Firebase Cloud) + Google Sheets Pull & Push Reconciliation
  async function syncCentralDataAndSheets() {
    if (!navigator.onLine) {
      return { ok: false, error: "Tablet is currently offline. Turn on Wi-Fi or hotspot and press Sync again." };
    }

    let pulledCloud = 0;
    let pulledSheets = 0;

    // 1. Recover Google Sheets config from Central Cloud if tablet storage was reset
    if (!sheetsConfig.webhookUrl && Cloud.isConfigured && staffUser && Cloud.fetchSheetsConfigFromServer) {
      try {
        const remoteCfg = await Cloud.fetchSheetsConfigFromServer();
        if (remoteCfg && (remoteCfg.webhookUrl || remoteCfg.sheetUrl)) {
          sheetsConfig = Object.assign({}, sheetsConfig, {
            sheetUrl: remoteCfg.sheetUrl || sheetsConfig.sheetUrl || "",
            webhookUrl: remoteCfg.webhookUrl || sheetsConfig.webhookUrl || "",
            syncSecret: remoteCfg.syncSecret || sheetsConfig.syncSecret || ""
          });
          saveLocalSheetsConfig();
          updateSheetsSyncUI();
        }
      } catch (e) {}
    }

    // 2. Pull ALL historical & recent orders from Firebase Central Data onto this tablet
    if (Cloud.isConfigured && staffUser && Cloud.fetchAllOrdersFromServer) {
      try {
        const centralOrders = await Cloud.fetchAllOrdersFromServer();
        if (Array.isArray(centralOrders) && centralOrders.length > 0) {
          markOrdersCloudSynced(centralOrders);
          const merged = mergeRemoteOrdersIntoLocal(centralOrders, false);
          pulledCloud = merged.added + merged.updated;
        }
      } catch (e) {}
    }

    // 3. Push ONLY unsynced / locally-modified orders to Firebase Central Data (never wastes writes on unchanged history!)
    if (Cloud.isConfigured && staffUser) {
      const dirtyCloud = getUnsyncedCloudOrders();
      if (dirtyCloud.length > 0) {
        try {
          await batchUpsertOrdersToCloud(dirtyCloud, true, true);
        } catch (e) {}
      }
    }

    // 4. Reconcile 2-way with Google Sheets (pushes only unsynced orders & pulls all Transactions rows back)
    let sheetsRes = { ok: true, synced: 0 };
    if (sheetsConfig.webhookUrl) {
      sheetsRes = await syncOrdersToGoogleSheet(false, true);
      pulledSheets = Number(sheetsRes.pulledFromSheets) || 0;
    } else if (!Cloud.isConfigured || !staffUser) {
      return {
        ok: false,
        needsSetup: true,
        error: "Unlock your Staff PIN first (or connect Google Sheets) to pull Central Data."
      };
    }

    renderSales();
    renderOrders();
    renderMenuGrid();

    return {
      ok: sheetsRes.ok !== false,
      error: sheetsRes.error || "",
      pulledCloud,
      pulledSheets,
      totalOrders: orders.filter((o) => o && o.status !== "pending_verification").length
    };
  }

  function openSheetsSetupModal() {
    guardAdminAction("Configure Google Sheets Sync URLs", () => {
      document.getElementById("sheetsDocUrlInput").value = sheetsConfig.sheetUrl || "";
      document.getElementById("sheetsWebhookUrlInput").value = sheetsConfig.webhookUrl || "";
      document.getElementById("sheetsSecretInput").value = sheetsConfig.syncSecret || "";
      const st = document.getElementById("sheetsModalStatus");
      st.style.display = "none";
      st.textContent = "";
      document.getElementById("sheetsSetupModal").classList.add("open");
    });
  }

  function closeSheetsSetupModal() {
    document.getElementById("sheetsSetupModal").classList.remove("open");
  }

  document.getElementById("openGoogleSheetBtn").addEventListener("click", () => {
    if (sheetsConfig.sheetUrl) {
      runRoutineAutoSyncTick(true);
      window.open(sheetsConfig.sheetUrl, "_blank", "noopener");
    } else {
      openSheetsSetupModal();
    }
  });

  document.getElementById("syncSheetsNowBtn").addEventListener("click", async () => {
    const btn = document.getElementById("syncSheetsNowBtn");
    btn.disabled = true;
    btn.textContent = "🔄 Syncing Central Data...";
    const res = await syncCentralDataAndSheets();
    btn.disabled = false;
    if (res.needsSetup && !sheetsConfig.webhookUrl) {
      btn.textContent = "🔄 Sync";
      openSheetsSetupModal();
      return;
    }
    if (!res.ok) {
      btn.textContent = "🔄 Sync";
      alert("Sync note: " + res.error);
      return;
    }
    btn.textContent = `✓ Synced (${res.totalOrders || orders.length})`;
    setTimeout(() => {
      btn.textContent = "🔄 Sync";
    }, 2600);
  });

  document.getElementById("openSheetsSetupBtn").addEventListener("click", openSheetsSetupModal);
  document.getElementById("closeSheetsSetupModal").addEventListener("click", closeSheetsSetupModal);
  document.getElementById("cancelSheetsSetupBtn").addEventListener("click", closeSheetsSetupModal);

  document.getElementById("saveSheetsConfigBtn").addEventListener("click", async () => {
    const sheetUrl = document.getElementById("sheetsDocUrlInput").value.trim();
    const webhookUrl = document.getElementById("sheetsWebhookUrlInput").value.trim();
    const syncSecret = document.getElementById("sheetsSecretInput").value.trim();
    const st = document.getElementById("sheetsModalStatus");

    if (sheetUrl && !sheetUrl.startsWith("https://docs.google.com/spreadsheets/")) {
      st.style.display = "block";
      st.style.background = "#fdecea";
      st.style.color = "var(--red)";
      st.textContent = "Please paste a valid Google Sheets link starting with https://docs.google.com/spreadsheets/";
      return;
    }
    if (webhookUrl && !webhookUrl.startsWith("https://script.google.com/")) {
      st.style.display = "block";
      st.style.background = "#fdecea";
      st.style.color = "var(--red)";
      st.textContent = "Please paste the Apps Script Web App URL starting with https://script.google.com/macros/s/.../exec";
      return;
    }

    recordAutoSafetySnapshot("Before updating Google Sheets Sync links", true);
    sheetsConfig = { sheetUrl, webhookUrl, syncSecret };
    saveLocalSheetsConfig();
    saveSheetsSyncedMap({}); // Force full initial push of all orders
    updateSheetsSyncUI();

    const saveBtn = document.getElementById("saveSheetsConfigBtn");
    saveBtn.disabled = true;
    saveBtn.textContent = "Syncing...";
    try {
      if (Cloud.isConfigured && staffUser && Cloud.saveSheetsConfig) {
        await Cloud.saveSheetsConfig(sheetsConfig);
      }
      if (webhookUrl && navigator.onLine) {
        const res = await syncOrdersToGoogleSheet(true);
        if (res.ok) {
          st.style.display = "block";
          st.style.background = "#e7f6ec";
          st.style.color = "var(--green)";
          st.textContent = `✓ Connected & synced ${res.synced || 0} orders to Google Sheets!`;
          setTimeout(closeSheetsSetupModal, 900);
        } else {
          st.style.display = "block";
          st.style.background = "#fdecea";
          st.style.color = "var(--red)";
          st.textContent = "Saved links, but test sync failed: " + res.error;
        }
      } else {
        closeSheetsSetupModal();
      }
    } catch (err) {
      st.style.display = "block";
      st.style.background = "#fdecea";
      st.style.color = "var(--red)";
      st.textContent = "Error saving settings: " + err.message;
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = "💾 Save & Sync All Orders";
    }
  });

  // Phase 2: Standee PIN & Mandatory Customer Name Settings
  function populateQrSettingsForm() {
    document.getElementById("requirePinCheckbox").checked = Boolean(storeConfig.requirePin);
    updateCustomerNameRequirementUI();
    syncViewportAndScreenLift();
  }

  document.querySelectorAll(".screen-lift-preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      setScreenLiftSetting(btn.dataset.lift);
    });
  });

  document.getElementById("cycleScreenLiftBtn").addEventListener("click", () => {
    const order = ["auto", "32", "64", "92", "120", "0"];
    const idx = order.indexOf(screenLiftSetting);
    const next = order[(idx + 1) % order.length];
    setScreenLiftSetting(next);
  });

  document.getElementById("toggleRequireCustNameBtn").addEventListener("click", () => {
    const nextRequired = !isCustomerNameRequired();
    guardAdminAction(nextRequired ? "Enable Mandatory Customer Name" : "Turn Off Mandatory Customer Name", async () => {
      recordAutoSafetySnapshot(nextRequired ? "Before turning ON Mandatory Customer Name" : "Before turning OFF Mandatory Customer Name", true);
      storeConfig.requireCustomerName = nextRequired;
      saveLocalStoreConfig();
      updateCustomerNameRequirementUI();
      if (Cloud.isConfigured && staffUser) {
        try {
          await Cloud.updateStoreConfig({ requireCustomerName: nextRequired });
        } catch (err) {}
      }
    });
  });

  document.getElementById("saveQrSettingsBtn").addEventListener("click", () => {
    guardAdminAction("Save Phone Self-Ordering Protection Settings", async () => {
      const patch = {
        requirePin: document.getElementById("requirePinCheckbox").checked
      };
      const pinCode = document.getElementById("standeePinInput").value.trim();
      if (patch.requirePin && !pinCode) {
        alert("Please enter a Standee Code (e.g. 25) when Anti-Prank PIN is enabled.");
        return;
      }

      recordAutoSafetySnapshot("Before updating QR Standee Protection settings", true);
      storeConfig = Object.assign({}, storeConfig, patch);
      saveLocalStoreConfig();

      const btn = document.getElementById("saveQrSettingsBtn");
      btn.disabled = true;
      btn.textContent = "Saving...";
      try {
        if (Cloud.isConfigured && staffUser) {
          await Cloud.updateStoreConfig(patch);
          if (pinCode) await Cloud.setStandeePin(pinCode);
          alert("Saved & synced live to Customer QR Menu!");
        } else {
          alert("Saved locally! Once Firebase is connected, these QR settings will sync live to customers' phones.");
        }
      } catch (err) {
        alert("Saved locally, but cloud sync failed: " + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "💾 Save QR Settings";
      }
    });
  });

  // Saved Additionals & Substitutions Quick-Button Preset Manager (Menu & QR Tab)
  var editingPresetId = null;
  function renderSavedPresetsManager() {
    const container = document.getElementById("savedPresetsContainer");
    if (!container) return;
    const list = getAddonPresets();
    if (list.length === 0) {
      container.innerHTML = `<div style="font-size:13px;color:var(--text-muted);background:var(--cream);border:1px dashed var(--border);border-radius:10px;padding:10px 14px;width:100%;">
        No saved quick buttons yet — add your standard drink/food additionals &amp; substitutions above (or check <strong>"Also save as a reusable quick-tap button"</strong> when punching any order).
      </div>`;
      return;
    }

    const scopeLabel = { drink: "☕ Drinks", food: "🍳 Food", all: "🍽️ All" };
    const smallBtn = "min-height:28px;padding:0 8px;display:inline-flex;align-items:center;justify-content:center;font-size:12px;";
    container.innerHTML = list.map((p) => {
      const pid = escapeHtml(p.id);
      if (p.id === editingPresetId) {
        return `
      <div data-editrow="${pid}" style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;background:#fff;border:2px solid var(--accent, #c8873a);border-radius:10px;padding:8px 10px;width:100%;">
        <select class="customer-input" data-editfield="kind" style="width:130px;padding:5px 7px;font-size:13px;">
          <option value="Add" ${p.kind !== "Sub" ? "selected" : ""}>➕ Additional</option>
          <option value="Sub" ${p.kind === "Sub" ? "selected" : ""}>🔄 Substitution</option>
        </select>
        <input type="text" class="customer-input" data-editfield="name" value="${escapeHtml(p.name)}" placeholder="Name" style="flex:1;min-width:160px;padding:5px 9px;font-size:13.5px;" />
        <span style="font-size:12.5px;font-weight:700;color:var(--text-muted);">₱</span>
        <input type="number" class="customer-input" data-editfield="price" value="${Number(p.price) || 0}" step="1" style="width:80px;padding:5px 7px;font-size:13px;text-align:right;" />
        <select class="customer-input" data-editfield="scope" style="width:125px;padding:5px 7px;font-size:13px;">
          <option value="drink" ${p.scope === "drink" ? "selected" : ""}>☕ Drinks</option>
          <option value="all" ${p.scope !== "drink" && p.scope !== "food" ? "selected" : ""}>🍽️ All Items</option>
          <option value="food" ${p.scope === "food" ? "selected" : ""}>🍳 Food Only</option>
        </select>
        <button type="button" class="btn-primary" data-saveedit="${pid}" style="${smallBtn}min-height:32px;padding:0 12px;">💾 Save</button>
        <button type="button" class="btn-secondary" data-canceledit="${pid}" style="${smallBtn}min-height:32px;padding:0 12px;">Cancel</button>
      </div>`;
      }
      return `
      <div style="display:inline-flex;align-items:center;gap:6px;background:var(--cream);border:1.5px solid var(--border);border-radius:10px;padding:6px 10px;">
        <span class="extra-kind-badge ${p.kind === "Sub" ? "sub" : "add"}" style="cursor:default;">${p.kind === "Sub" ? "🔄 Sub" : "➕ Add"}</span>
        <strong style="font-size:13.5px;">${escapeHtml(p.name)}</strong>
        <span style="font-size:11.5px;color:var(--text-muted);">(${scopeLabel[p.scope] || "🍽️ All"})</span>
        <span style="font-size:13px;font-weight:700;margin-left:4px;">₱${Number(p.price) || 0}</span>
        <button type="button" class="btn-secondary" data-editpreset="${pid}" style="${smallBtn}" title="Edit name, price, type or scope">✏️ Edit</button>
        <button type="button" class="btn-secondary" data-delpreset="${pid}" style="${smallBtn}width:28px;padding:0;color:var(--red);border-color:#f1c2be;" title="Delete quick button">✕</button>
      </div>`;
    }).join("");

    container.querySelectorAll("button[data-editpreset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        guardAdminAction("Edit Saved Add-on / Substitution Shortcut", () => {
          editingPresetId = btn.dataset.editpreset;
          renderSavedPresetsManager();
          const nameInp = container.querySelector('[data-editrow] input[data-editfield="name"]');
          if (nameInp) { focusEditableInput(nameInp, true); }
        });
      });
    });

    container.querySelectorAll("button[data-canceledit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        editingPresetId = null;
        renderSavedPresetsManager();
      });
    });

    const commitEdit = (presetId) => {
      const row = container.querySelector(`[data-editrow="${CSS.escape(presetId)}"]`);
      if (!row) return;
      const field = (f) => row.querySelector(`[data-editfield="${f}"]`);
      const cleanName = sanitizeExtraName(field("name").value);
      if (!cleanName) {
        alert("Please enter a name for the additional or substitution.");
        field("name").focus();
        return;
      }
      const kind = field("kind").value === "Sub" ? "Sub" : "Add";
      const dup = getAddonPresets().some(
        (p) => p.id !== presetId && p.kind === kind && String(p.name || "").toLowerCase() === cleanName.toLowerCase()
      );
      if (dup) {
        alert(`A saved ${kind === "Sub" ? "substitution" : "additional"} named "${cleanName}" already exists.`);
        field("name").focus();
        return;
      }
      const next = getAddonPresets().map((p) =>
        p.id === presetId
          ? Object.assign({}, p, {
              kind,
              name: cleanName,
              price: Number(field("price").value) || 0,
              scope: field("scope").value || "all"
            })
          : p
      );
      editingPresetId = null;
      recordAutoSafetySnapshot(`Before updating saved shortcut "${cleanName}"`, false);
      saveAddonPresets(next);
    };

    container.querySelectorAll("button[data-saveedit]").forEach((btn) => {
      btn.addEventListener("click", () => commitEdit(btn.dataset.saveedit));
    });

    container.querySelectorAll("[data-editrow] input").forEach((inp) => {
      inp.addEventListener("keydown", (e) => {
        const row = inp.closest("[data-editrow]");
        if (e.key === "Enter") { e.preventDefault(); commitEdit(row.dataset.editrow); }
        else if (e.key === "Escape") { editingPresetId = null; renderSavedPresetsManager(); }
      });
    });

    container.querySelectorAll("button[data-delpreset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const preset = getAddonPresets().find((p) => p.id === btn.dataset.delpreset);
        if (!preset) return;
        if (window.TambayanSafety) {
          window.TambayanSafety.confirmProtectedAction({
            tone: "danger",
            title: `🗑 Delete Saved Shortcut "${preset.name}"?`,
            summaryHtml: `Removes <strong>${escapeHtml(preset.name)}</strong> (${formatPHP(preset.price)}) from your 1-tap quick add-on buttons.`,
            willAutoSnapshot: true,
            cooldownSec: 2,
            requirePin: !isAdminUnlockedNow(),
            verifyPinFn: requireVerifiedStaffPin,
            confirmLabel: `🗑 Delete "${preset.name}"`,
            onConfirm: () => {
              recordAutoSafetySnapshot(`Before deleting saved shortcut "${preset.name}"`, true);
              const next = getAddonPresets().filter((p) => p.id !== btn.dataset.delpreset);
              saveAddonPresets(next);
            }
          });
        }
      });
    });
  }

  document.getElementById("addPresetBtn").addEventListener("click", () => {
    const kind = document.getElementById("newPresetKind").value === "Sub" ? "Sub" : "Add";
    const nameEl = document.getElementById("newPresetName");
    const priceEl = document.getElementById("newPresetPrice");
    const scope = document.getElementById("newPresetScope").value || "drink";
    const cleanName = sanitizeExtraName(nameEl.value);

    if (!cleanName) {
      alert("Please enter a name for the additional or substitution (e.g. Extra Espresso Shot or Oat Milk).");
      focusEditableInput(nameEl, false);
      return;
    }
    guardAdminAction(`Save Quick Shortcut "${cleanName}"`, () => {
      const price = Number(priceEl.value) || 0;
      recordAutoSafetySnapshot(`Before adding shortcut "${cleanName}"`, false);
      upsertSinglePreset(kind, cleanName, price, scope);
      nameEl.value = "";
      priceEl.value = "";
    });
  });

  // Menu Manager & QR Standee Generator (URL locked against stray edits by default)
  const qrUrlInput = document.getElementById("qrUrlInput");
  const unlockQrUrlBtn = document.getElementById("unlockQrUrlEditBtn");
  const savedQrUrl = localStorage.getItem(STORAGE_KEYS.QR_URL);
  const defaultQrUrl = location.protocol.startsWith("http")
    ? new URL("menu.html", location.href).href
    : "https://fanning-fan.github.io/tambayan-cafe-pos/menu.html";
  const effectiveQrUrl = savedQrUrl && !savedQrUrl.includes("tambayan-cafe.netlify.app")
    ? savedQrUrl
    : defaultQrUrl;
  qrUrlInput.value = effectiveQrUrl;
  qrUrlInput.readOnly = true;

  if (unlockQrUrlBtn) {
    unlockQrUrlBtn.addEventListener("click", () => {
      if (qrUrlInput.readOnly) {
        guardAdminAction("Edit Customer QR Standee URL", () => {
          recordAutoSafetySnapshot("Before editing QR Standee URL", false);
          qrUrlInput.readOnly = false;
          unlockQrUrlBtn.textContent = "✓ Lock Link";
          focusEditableInput(qrUrlInput, true);
        });
      } else {
        qrUrlInput.readOnly = true;
        unlockQrUrlBtn.textContent = "🔒 Edit Link";
        renderQrPreview();
      }
    });
  }

  function renderQrPreview() {
    const url = qrUrlInput.value.trim() || defaultQrUrl;
    localStorage.setItem(STORAGE_KEYS.QR_URL, url);
    document.getElementById("qrCodeContainer").innerHTML = window.generateTambayanQRSVG(url, 175);
  }
  qrUrlInput.addEventListener("input", renderQrPreview);

  document.getElementById("printQrCardBtn").addEventListener("click", () => {
    const url = qrUrlInput.value.trim() || defaultQrUrl;
    const svg = window.generateTambayanQRSVG(url, 300);
    const pinCode = document.getElementById("standeePinInput").value.trim();
    const showPinLine = storeConfig.requirePin && pinCode
      ? `<div style="margin-top:12px;display:inline-block;background:#faf6f0;border:1.5px solid #2C1A12;border-radius:10px;padding:6px 16px;font-family:sans-serif;font-size:15px;">Order Code: <strong>${escapeHtml(pinCode)}</strong></div>`
      : "";
    const area = document.getElementById("printableArea");
    area.innerHTML = `
      <div style="border:4px solid #2C1A12;border-radius:24px;padding:36px 44px;text-align:center;max-width:440px;font-family:Georgia,serif;">
        <div style="font-size:15px;letter-spacing:3px;color:#975324;font-weight:bold;">WELCOME TO</div>
        <div style="font-size:34px;font-weight:bold;color:#2C1A12;margin:6px 0 4px;">TAMBAYAN CAFE</div>
        <div style="font-size:14px;color:#6f5b4e;margin-bottom:20px;font-family:sans-serif;">Coffee • Matcha • Wings • Silogs • Bites</div>
        <div style="display:inline-block;padding:12px;border:2px solid #e2d5c4;border-radius:16px;">${svg}</div>
        <div style="font-size:20px;font-weight:bold;color:#2C1A12;margin-top:18px;font-family:sans-serif;">SCAN TO VIEW MENU &amp; ORDER</div>
        ${showPinLine}
        <div style="font-size:12px;color:#6f5b4e;margin-top:8px;font-family:sans-serif;word-break:break-all;">${escapeHtml(url)}</div>
      </div>
    `;
    window.print();
  });

  function populateMenuMgrCatFilter() {
    const sel = document.getElementById("menuMgrCatFilter");
    if (!sel) return;
    const prev = sel.value || "all";
    sel.innerHTML = `<option value="all">All Categories (${menuItems.length})</option>` +
      window.TAMBAYAN_CATEGORIES
        .filter((c) => c.id !== "all")
        .map((c) => {
          const cnt = menuItems.filter((m) => m.category === c.id).length;
          return `<option value="${escapeHtml(c.id)}">${c.icon ? c.icon + " " : ""}${escapeHtml(c.name)} (${cnt})</option>`;
        })
        .join("");
    if (Array.from(sel.options).some((o) => o.value === prev)) sel.value = prev;
  }

  function summarizeItemModifiersHtml(item) {
    const groups = window.getTambayanItemModifiers(item);
    if (groups.length === 0) {
      return `<span style="font-size:12px;color:var(--text-muted);">⚡ 1-Tap Add</span>`;
    }
    return groups
      .map((g) => `<span class="mgr-mod-pill" title="${escapeHtml(g.options.map((o) => o.name + (o.price > 0 ? " +₱" + o.price : "")).join(", "))}">${escapeHtml(g.label)} (${g.options.length})</span>`)
      .join("");
  }

  function renderMenuManager() {
    document.getElementById("menuTotalCount").textContent = menuItems.length;
    populateMenuMgrCatFilter();
    const filterQ = document.getElementById("menuMgrSearch").value.trim().toLowerCase();
    const filterCat = (document.getElementById("menuMgrCatFilter") && document.getElementById("menuMgrCatFilter").value) || "all";
    const catMap = {};
    window.TAMBAYAN_CATEGORIES.forEach((c) => { catMap[c.id] = c.name; });

    const list = menuItems.filter((m) => {
      if (filterCat !== "all" && m.category !== filterCat) return false;
      if (!filterQ) return true;
      const inName = m.name.toLowerCase().includes(filterQ);
      const inCat = (catMap[m.category] || "").toLowerCase().includes(filterQ);
      const inMods = window.getTambayanItemModifiers(m).some((g) =>
        g.label.toLowerCase().includes(filterQ) || g.options.some((o) => o.name.toLowerCase().includes(filterQ))
      );
      return inName || inCat || inMods;
    });
    const tbody = document.getElementById("menuManagerBody");
    tbody.innerHTML = list.map((m) => {
      const badgeTag = m.badge && !window.isLegacyBestSellerBadge(m.badge)
        ? `<span class="mgr-mod-pill" style="background:#fff8e6;border-color:#ebd08e;color:#8f4b00;margin-left:6px;">★ ${escapeHtml(m.badge)}</span>`
        : "";
      return `
      <tr>
        <td>
          <strong>${escapeHtml(m.name)}</strong>${badgeTag}
          ${m.desc ? `<div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">${escapeHtml(m.desc)}</div>` : ""}
        </td>
        <td>${escapeHtml(catMap[m.category] || m.category)}</td>
        <td><strong>${formatPHP(m.price)}</strong></td>
        <td>${summarizeItemModifiersHtml(m)}</td>
        <td>
          <button class="pill ${m.available ? "ready" : "preparing"}" style="border:none;cursor:pointer;padding:6px 12px;" data-toggle="${escapeHtml(m.id)}">
            ${m.available ? "✓ Available" : "✕ Sold Out"}
          </button>
        </td>
        <td>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn-secondary" style="min-height:34px;padding:5px 11px;font-size:12.5px;" data-edit="${escapeHtml(m.id)}">✏️ Edit</button>
            <button class="btn-secondary" style="min-height:34px;padding:5px 10px;font-size:12.5px;" data-dup="${escapeHtml(m.id)}" title="Duplicate item with all its options">📋</button>
          </div>
        </td>
      </tr>
    `;
    }).join("");

    tbody.querySelectorAll("button[data-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = menuItems.find((x) => x.id === btn.dataset.toggle);
        if (!item) return;
        item.available = !item.available;
        saveMenu(true);
        renderMenuManager();
        renderMenuGrid();
      });
    });

    tbody.querySelectorAll("button[data-edit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = menuItems.find((x) => x.id === btn.dataset.edit);
        if (!item) return;
        guardAdminAction(`Edit Menu Item "${item.name}"`, () => openEditItemModal(item, false));
      });
    });

    tbody.querySelectorAll("button[data-dup]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = menuItems.find((x) => x.id === btn.dataset.dup);
        if (!item) return;
        guardAdminAction(`Duplicate Menu Item "${item.name}"`, () => openEditItemModal(item, true));
      });
    });
  }

  document.getElementById("menuMgrSearch").addEventListener("input", renderMenuManager);
  document.getElementById("menuMgrCatFilter").addEventListener("change", renderMenuManager);

  // Full-Authority Edit / Add Item & Modifier Studio
  const NEW_CATEGORY_VALUE = "__new_category__";
  let lastRealCategory = "classic-coffee";
  let catEditorMode = "closed"; // "closed" | "create" | "edit"
  let editItemAvailable = true;
  let draftModGroups = [];

  function cloneModGroupForDraft(grp) {
    const norm = window.normalizeTambayanModGroup(grp, Date.now());
    if (!norm) {
      return {
        id: "cgrp_" + Date.now() + "_" + Math.floor(Math.random() * 999),
        label: "Choose Flavor",
        rule: "single_req",
        max: 3,
        defaultOption: "",
        options: [
          { name: "", price: 0 },
          { name: "", price: 0 }
        ]
      };
    }
    let rule = "single_req";
    if (norm.type === "single") {
      rule = norm.required ? "single_req" : "single_opt";
    } else {
      rule = norm.required || norm.min > 0 ? "multi_req" : "multi_opt";
    }
    return {
      id: norm.id,
      label: norm.label,
      rule,
      max: norm.type === "multi" ? (norm.max || 0) : 1,
      defaultOption: norm.defaultOption || "",
      options: norm.options.map((o) => ({ name: o.name, price: Number(o.price) || 0 }))
    };
  }

  function draftGroupToNormalized(dg, idx) {
    const cleanOpts = (dg.options || [])
      .map((o) => ({ name: String(o.name || "").trim(), price: Number(o.price) || 0 }))
      .filter((o) => o.name !== "");
    if (cleanOpts.length === 0) return null;

    const isMulti = dg.rule === "multi_opt" || dg.rule === "multi_req";
    const isReq = dg.rule === "single_req" || dg.rule === "multi_req";
    const maxNum = Number(dg.max) || 0;
    let defOpt = "";
    if (!isMulti) {
      const hasStarred = dg.defaultOption && cleanOpts.some((o) => o.name === dg.defaultOption);
      defOpt = hasStarred ? dg.defaultOption : (isReq ? cleanOpts[0].name : "");
    }
    return {
      id: String(dg.id || ("cgrp_" + Date.now() + "_" + idx)),
      label: String(dg.label || "Choose Option").trim() || "Choose Option",
      type: isMulti ? "multi" : "single",
      required: isReq,
      min: isReq ? 1 : 0,
      max: isMulti ? (maxNum > 0 ? maxNum : 0) : 1,
      defaultOption: defOpt,
      options: cleanOpts
    };
  }

  function getSavedModTemplates() {
    return Array.isArray(storeConfig.savedModTemplates) ? storeConfig.savedModTemplates : [];
  }

  function saveModTemplates(nextList) {
    storeConfig.savedModTemplates = nextList;
    saveLocalStoreConfig();
    if (Cloud.isConfigured && staffUser && Cloud.updateStoreConfig) {
      Cloud.updateStoreConfig({ savedModTemplates: nextList }).catch(() => {});
    }
    renderModTemplateBar();
  }

  const BUILTIN_STARTER_TEMPLATES = [
    {
      key: "blank",
      chip: "➕ Blank Option Group",
      primary: true,
      groups: [
        {
          label: "",
          rule: "single_req",
          max: 1,
          defaultOption: "",
          options: [{ name: "", price: 0 }, { name: "", price: 0 }]
        }
      ]
    },
    {
      key: "flavors",
      chip: "🍹 Drink / Pitcher Flavors",
      groups: [
        {
          label: "Choose Flavor",
          rule: "single_req",
          max: 1,
          defaultOption: "Blue Lemonade",
          options: [
            { name: "Blue Lemonade", price: 0 },
            { name: "Cucumber", price: 0 },
            { name: "Iced Lemon Tea", price: 0 }
          ]
        }
      ]
    },
    {
      key: "temp",
      chip: "🌡️ Hot / Iced",
      groups: [
        {
          id: "temp",
          label: "Temperature",
          rule: "single_req",
          max: 1,
          defaultOption: "Iced",
          options: [
            { name: "Iced", price: 0 },
            { name: "Hot", price: 0 }
          ]
        }
      ]
    },
    {
      key: "sizes",
      chip: "📏 Sizes",
      groups: [
        {
          label: "Choose Size",
          rule: "single_req",
          max: 1,
          defaultOption: "Regular",
          options: [
            { name: "Regular", price: 0 },
            { name: "Large", price: 25 }
          ]
        }
      ]
    },
    {
      key: "sweetness",
      chip: "🍬 Sweetness",
      groups: [
        {
          label: "Sugar Level",
          rule: "single_req",
          max: 1,
          defaultOption: "100% Normal",
          options: [
            { name: "100% Normal", price: 0 },
            { name: "75% Less Sweet", price: 0 },
            { name: "50% Half Sweet", price: 0 },
            { name: "0% No Sugar", price: 0 }
          ]
        }
      ]
    },
    {
      key: "addons",
      chip: "➕ Add-Ons (Multi)",
      groups: [
        {
          label: "Optional Add-Ons",
          rule: "multi_opt",
          max: 0,
          defaultOption: "",
          options: [
            { name: "Extra Shot", price: 30 },
            { name: "Oat Milk", price: 40 }
          ]
        }
      ]
    },
    {
      key: "fries",
      chip: "🍟 Fries Flavors",
      groups: [cloneModGroupForDraft(window.TAMBAYAN_MODIFIER_GROUPS.friesFlavor)]
    },
    {
      key: "wingCombo",
      chip: "🍗 Wings Combo",
      groups: [
        cloneModGroupForDraft(window.TAMBAYAN_MODIFIER_GROUPS.wingFlavorSingle),
        cloneModGroupForDraft(window.TAMBAYAN_MODIFIER_GROUPS.comboDrink),
        cloneModGroupForDraft(window.TAMBAYAN_MODIFIER_GROUPS.wingAddons)
      ]
    },
    {
      key: "wingPlatter",
      chip: "🍗 Wings Platter",
      groups: [
        cloneModGroupForDraft(window.TAMBAYAN_MODIFIER_GROUPS.wingFlavorMulti),
        cloneModGroupForDraft(window.TAMBAYAN_MODIFIER_GROUPS.wingAddons)
      ]
    }
  ];

  function renderModTemplateBar() {
    const bar = document.getElementById("modTemplateBar");
    if (!bar) return;
    const saved = getSavedModTemplates();
    const builtinHtml = BUILTIN_STARTER_TEMPLATES.map((t) => `
      <button type="button" class="mod-template-chip ${t.primary ? "primary-add" : ""}" data-startertpl="${escapeHtml(t.key)}">${escapeHtml(t.chip)}</button>
    `).join("");
    const savedHtml = saved.map((st) => `
      <button type="button" class="mod-template-chip saved-tpl" data-savedtpl="${escapeHtml(st.id)}" title="Saved custom template">
        <span>⭐ ${escapeHtml(st.name)}</span>
        <span class="mod-template-del" data-delsavedtpl="${escapeHtml(st.id)}" title="Remove saved template">×</span>
      </button>
    `).join("");
    bar.innerHTML = builtinHtml + savedHtml;

    bar.querySelectorAll("button[data-startertpl]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tpl = BUILTIN_STARTER_TEMPLATES.find((t) => t.key === btn.dataset.startertpl);
        if (!tpl) return;
        tpl.groups.forEach((g) => {
          draftModGroups.push({
            id: g.id && g.id === "temp" && !draftModGroups.some((x) => x.id === "temp")
              ? "temp"
              : ("cgrp_" + Date.now() + "_" + Math.floor(Math.random() * 1000)),
            label: g.label,
            rule: g.rule || "single_req",
            max: g.max !== undefined ? g.max : 1,
            defaultOption: g.defaultOption || "",
            options: g.options.map((o) => ({ name: o.name, price: Number(o.price) || 0 }))
          });
        });
        renderModGroupsBuilder(draftModGroups.length - 1, tpl.key === "blank" ? "label" : null);
      });
    });

    bar.querySelectorAll("[data-delsavedtpl]").forEach((delEl) => {
      delEl.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const tid = delEl.dataset.delsavedtpl;
        const found = getSavedModTemplates().find((s) => s.id === tid);
        if (found && confirm(`Delete saved template "${found.name}"? (Items already using it won't be affected.)`)) {
          saveModTemplates(getSavedModTemplates().filter((s) => s.id !== tid));
        }
      });
    });

    bar.querySelectorAll("button[data-savedtpl]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const found = getSavedModTemplates().find((s) => s.id === btn.dataset.savedtpl);
        if (!found || !found.group) return;
        const cloned = cloneModGroupForDraft(found.group);
        cloned.id = "cgrp_" + Date.now() + "_" + Math.floor(Math.random() * 1000);
        draftModGroups.push(cloned);
        renderModGroupsBuilder(draftModGroups.length - 1, null);
      });
    });
  }

  function renderModGroupsBuilder(focusGroupIdx, focusTarget) {
    const container = document.getElementById("modGroupsBuilderList");
    const clearBtn = document.getElementById("clearAllModGroupsBtn");
    if (!container) return;
    if (clearBtn) clearBtn.style.display = draftModGroups.length > 0 ? "inline-flex" : "none";

    if (draftModGroups.length === 0) {
      container.innerHTML = `
        <div class="mod-empty-banner">
          ⚡ <strong>1-Tap Instant Add</strong> — Tapping this item in the Register adds it immediately with no popup.<br/>
          <span style="font-size:12px;">Tap <strong>➕ Blank Option Group</strong> or any quick starter above to add flavors, sizes, or choices!</span>
        </div>
      `;
      return;
    }

    container.innerHTML = draftModGroups.map((dg, gIdx) => {
      const isMulti = dg.rule === "multi_opt" || dg.rule === "multi_req";
      const showStar = !isMulti;
      return `
        <div class="mod-group-card" data-mgidx="${gIdx}">
          <div class="mod-group-card-head">
            <input type="text" class="customer-input" data-mglbl="${gIdx}" value="${escapeHtml(dg.label)}" placeholder="Group Title (e.g. Pitcher Flavor, Size, Milk)" style="flex:1;min-width:170px;padding:7px 10px;font-size:14px;" />
            <select class="customer-input" data-mgrule="${gIdx}" style="width:auto;min-width:175px;padding:7px 9px;font-size:13px;">
              <option value="single_req" ${dg.rule === "single_req" ? "selected" : ""}>Pick 1 (Required)</option>
              <option value="single_opt" ${dg.rule === "single_opt" ? "selected" : ""}>Pick 1 (Optional)</option>
              <option value="multi_opt" ${dg.rule === "multi_opt" ? "selected" : ""}>Pick Multiple (Optional)</option>
              <option value="multi_req" ${dg.rule === "multi_req" ? "selected" : ""}>Pick Multiple (Required)</option>
            </select>
            ${isMulti ? `
              <div style="display:flex;align-items:center;gap:4px;" title="Maximum choices allowed (0 = unlimited)">
                <span style="font-size:12px;font-weight:700;color:var(--text-muted);">Max:</span>
                <input type="number" class="customer-input" data-mgmax="${gIdx}" value="${Number(dg.max) || 0}" min="0" max="20" style="width:58px;padding:6px 7px;font-size:13px;text-align:center;" />
              </div>
            ` : ""}
            <div style="display:flex;gap:4px;margin-left:auto;">
              ${draftModGroups.length > 1 ? `
                <button type="button" class="mod-icon-btn" data-mgmove="${gIdx}:-1" title="Move group up" ${gIdx === 0 ? "disabled" : ""}>↑</button>
                <button type="button" class="mod-icon-btn" data-mgmove="${gIdx}:1" title="Move group down" ${gIdx === draftModGroups.length - 1 ? "disabled" : ""}>↓</button>
              ` : ""}
              <button type="button" class="mod-icon-btn" data-mgsavetpl="${gIdx}" title="Save this group as a reusable Quick-Add button">⭐ Save</button>
              <button type="button" class="mod-icon-btn danger" data-mgdel="${gIdx}" title="Remove this option group">🗑</button>
            </div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;color:var(--text-muted);padding:0 2px;">
            <span>${showStar ? "Tap ★ to set the default pre-selected choice • Press Enter to add next flavor" : "Choices &amp; extra prices (₱0 = free / included) • Press Enter to add next"}</span>
            <span style="font-weight:700;">Extra ₱</span>
          </div>

          <div class="mod-choices-list">
            ${dg.options.map((opt, oIdx) => {
              const isDef = showStar && ((dg.defaultOption && dg.defaultOption === opt.name && opt.name !== "") || (!dg.defaultOption && dg.rule === "single_req" && oIdx === 0));
              return `
                <div class="mod-choice-row">
                  ${showStar ? `
                    <button type="button" class="mod-default-star ${isDef ? "is-default" : ""}" data-mcstar="${gIdx}:${oIdx}" title="${isDef ? "Default pre-selected option" : "Make default pre-selected option"}">★</button>
                  ` : ""}
                  <input type="text" class="customer-input" data-mcname="${gIdx}:${oIdx}" value="${escapeHtml(opt.name)}" placeholder="Flavor / choice name (e.g. Cucumber, Large)" style="flex:1;min-width:120px;padding:7px 10px;font-size:13.5px;" />
                  <div style="display:flex;align-items:center;gap:3px;">
                    <span style="font-size:12.5px;font-weight:800;color:var(--text-muted);">+₱</span>
                    <input type="number" class="customer-input" data-mcprice="${gIdx}:${oIdx}" value="${Number(opt.price) || 0}" step="1" style="width:74px;padding:7px 8px;font-size:13.5px;text-align:right;" />
                  </div>
                  ${dg.options.length > 1 ? `
                    <button type="button" class="mod-icon-btn" data-mcmove="${gIdx}:${oIdx}:-1" title="Move up" ${oIdx === 0 ? "disabled" : ""}>↑</button>
                    <button type="button" class="mod-icon-btn" data-mcmove="${gIdx}:${oIdx}:1" title="Move down" ${oIdx === dg.options.length - 1 ? "disabled" : ""}>↓</button>
                  ` : ""}
                  <button type="button" class="mod-icon-btn danger" data-mcdel="${gIdx}:${oIdx}" title="Remove choice">✕</button>
                </div>
              `;
            }).join("")}
          </div>

          <div style="display:flex;justify-content:flex-start;">
            <button type="button" class="btn-secondary" data-mcadd="${gIdx}" style="min-height:32px;padding:4px 12px;font-size:12.5px;border-color:var(--caramel);color:var(--caramel-dark);">+ Add Flavor / Choice</button>
          </div>
        </div>
      `;
    }).join("");

    // Live in-memory input bindings (no re-render while typing -> keeps iPad keyboard smooth!)
    container.querySelectorAll("input[data-mglbl]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const gi = Number(inp.dataset.mglbl);
        if (draftModGroups[gi]) draftModGroups[gi].label = inp.value;
      });
    });

    container.querySelectorAll("select[data-mgrule]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const gi = Number(sel.dataset.mgrule);
        if (!draftModGroups[gi]) return;
        draftModGroups[gi].rule = sel.value;
        if (sel.value === "single_opt") draftModGroups[gi].defaultOption = "";
        if (sel.value === "multi_req" && !draftModGroups[gi].max) draftModGroups[gi].max = 3;
        renderModGroupsBuilder();
      });
    });

    container.querySelectorAll("input[data-mgmax]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const gi = Number(inp.dataset.mgmax);
        if (draftModGroups[gi]) draftModGroups[gi].max = Math.max(0, Number(inp.value) || 0);
      });
    });

    container.querySelectorAll("input[data-mcname]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const [gi, oi] = inp.dataset.mcname.split(":").map(Number);
        const grp = draftModGroups[gi];
        if (!grp || !grp.options[oi]) return;
        const prevName = grp.options[oi].name;
        grp.options[oi].name = inp.value;
        if (grp.defaultOption && grp.defaultOption === prevName) {
          grp.defaultOption = inp.value.trim();
        }
      });
      inp.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          const [gi, oi] = inp.dataset.mcname.split(":").map(Number);
          const grp = draftModGroups[gi];
          if (!grp) return;
          if (oi === grp.options.length - 1) {
            grp.options.push({ name: "", price: 0 });
            renderModGroupsBuilder(gi, `opt:${grp.options.length - 1}`);
          } else {
            const nextInp = container.querySelector(`input[data-mcname="${gi}:${oi + 1}"]`);
            if (nextInp) nextInp.focus();
          }
        }
      });
    });

    container.querySelectorAll("input[data-mcprice]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const [gi, oi] = inp.dataset.mcprice.split(":").map(Number);
        if (draftModGroups[gi] && draftModGroups[gi].options[oi]) {
          draftModGroups[gi].options[oi].price = Number(inp.value) || 0;
        }
      });
      inp.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          const [gi] = inp.dataset.mcprice.split(":").map(Number);
          if (!draftModGroups[gi]) return;
          draftModGroups[gi].options.push({ name: "", price: 0 });
          renderModGroupsBuilder(gi, `opt:${draftModGroups[gi].options.length - 1}`);
        }
      });
    });

    container.querySelectorAll("button[data-mcstar]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [gi, oi] = btn.dataset.mcstar.split(":").map(Number);
        const grp = draftModGroups[gi];
        if (!grp || !grp.options[oi]) return;
        const optName = grp.options[oi].name.trim();
        if (!optName) {
          alert("Type the choice/flavor name first before marking it as default.");
          return;
        }
        if (grp.rule === "single_opt" && grp.defaultOption === optName) {
          grp.defaultOption = "";
        } else {
          grp.defaultOption = optName;
        }
        renderModGroupsBuilder();
      });
    });

    container.querySelectorAll("button[data-mcadd]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const gi = Number(btn.dataset.mcadd);
        if (!draftModGroups[gi]) return;
        draftModGroups[gi].options.push({ name: "", price: 0 });
        renderModGroupsBuilder(gi, `opt:${draftModGroups[gi].options.length - 1}`);
      });
    });

    container.querySelectorAll("button[data-mcdel]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [gi, oi] = btn.dataset.mcdel.split(":").map(Number);
        const grp = draftModGroups[gi];
        if (!grp) return;
        grp.options.splice(oi, 1);
        if (grp.options.length === 0) grp.options.push({ name: "", price: 0 });
        renderModGroupsBuilder();
      });
    });

    container.querySelectorAll("button[data-mcmove]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [gi, oi, dir] = btn.dataset.mcmove.split(":").map(Number);
        const grp = draftModGroups[gi];
        if (!grp) return;
        const target = oi + dir;
        if (target < 0 || target >= grp.options.length) return;
        const tmp = grp.options[oi];
        grp.options[oi] = grp.options[target];
        grp.options[target] = tmp;
        renderModGroupsBuilder();
      });
    });

    container.querySelectorAll("button[data-mgmove]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [gi, dir] = btn.dataset.mgmove.split(":").map(Number);
        const target = gi + dir;
        if (target < 0 || target >= draftModGroups.length) return;
        const tmp = draftModGroups[gi];
        draftModGroups[gi] = draftModGroups[target];
        draftModGroups[target] = tmp;
        renderModGroupsBuilder();
      });
    });

    container.querySelectorAll("button[data-mgdel]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const gi = Number(btn.dataset.mgdel);
        draftModGroups.splice(gi, 1);
        renderModGroupsBuilder();
      });
    });

    container.querySelectorAll("button[data-mgsavetpl]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const gi = Number(btn.dataset.mgsavetpl);
        const norm = draftGroupToNormalized(draftModGroups[gi], gi + 1);
        if (!norm) {
          alert("Add at least one choice/flavor name before saving as a template.");
          return;
        }
        const tplName = prompt("Name for this reusable Quick-Add template button:", norm.label);
        if (!tplName || !tplName.trim()) return;
        const cleanTplName = tplName.trim().slice(0, 32);
        const list = getSavedModTemplates().filter((t) => t.name.toLowerCase() !== cleanTplName.toLowerCase());
        list.push({
          id: "stpl_" + Date.now(),
          name: cleanTplName,
          group: norm
        });
        saveModTemplates(list);
      });
    });

    if (typeof focusGroupIdx === "number") {
      if (focusTarget === "label") {
        const el = container.querySelector(`input[data-mglbl="${focusGroupIdx}"]`);
        if (el) el.focus();
      } else if (focusTarget && focusTarget.startsWith("opt:")) {
        const oi = Number(focusTarget.split(":")[1]);
        const el = container.querySelector(`input[data-mcname="${focusGroupIdx}:${oi}"]`);
        if (el) el.focus();
      }
    }
  }

  document.getElementById("clearAllModGroupsBtn").addEventListener("click", () => {
    if (draftModGroups.length === 0) return;
    draftModGroups = [];
    renderModGroupsBuilder();
  });

  function setEditAvailUI(isAvail) {
    editItemAvailable = Boolean(isAvail);
    document.querySelectorAll("#editItemAvailGroup .avail-toggle-btn").forEach((b) => {
      const bVal = b.dataset.availval === "true";
      b.classList.toggle("active-avail", bVal && editItemAvailable);
      b.classList.toggle("active-soldout", !bVal && !editItemAvailable);
    });
  }

  document.querySelectorAll("#editItemAvailGroup .avail-toggle-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      setEditAvailUI(btn.dataset.availval === "true");
    });
  });

  function populateEditCategories() {
    const sel = document.getElementById("editItemCat");
    const prev = sel.value;
    sel.innerHTML = window.TAMBAYAN_CATEGORIES
      .filter((c) => c.id !== "all")
      .map((c) => `<option value="${escapeHtml(c.id)}">${c.icon ? c.icon + " " : ""}${escapeHtml(c.name)}${c.isFood ? " (Food)" : ""}</option>`)
      .join("") + `<option value="${NEW_CATEGORY_VALUE}">➕ Create new category…</option>`;
    if (prev && Array.from(sel.options).some((o) => o.value === prev)) sel.value = prev;
    updateCategoryControls();
  }

  function getCustomCategories() {
    return Array.isArray(storeConfig.customCategories) ? storeConfig.customCategories : [];
  }

  function refreshCategoriesEverywhere() {
    if (window.applyTambayanCustomCategories) window.applyTambayanCustomCategories(getCustomCategories());
    renderCategories();
    renderMenuGrid();
    populateEditCategories();
    populateMenuMgrCatFilter();
    if (document.getElementById("tab-menu-qr").classList.contains("active")) renderMenuManager();
  }

  function saveCustomCategories(nextList) {
    storeConfig.customCategories = nextList;
    saveLocalStoreConfig();
    if (Cloud.isConfigured && staffUser && Cloud.updateStoreConfig) {
      Cloud.updateStoreConfig({ customCategories: nextList }).catch(() => {});
    }
    refreshCategoriesEverywhere();
  }

  function slugifyCategory(name) {
    const base = String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "category";
    let id = "cat-" + base;
    let n = 2;
    while (window.TAMBAYAN_CATEGORIES.some((c) => c.id === id)) id = "cat-" + base + "-" + n++;
    return id;
  }

  function updateApplyModsCategoryLabel() {
    const sel = document.getElementById("editItemCat");
    const cat = window.TAMBAYAN_CATEGORIES.find((c) => c.id === sel.value);
    const lbl = document.getElementById("applyModsCatLabel");
    if (lbl) {
      const cnt = cat ? menuItems.filter((m) => m.category === cat.id).length : 0;
      lbl.textContent = cat ? `${cat.name} (${cnt} items)` : "this category";
    }
  }

  function updateCategoryControls() {
    const sel = document.getElementById("editItemCat");
    const isNew = sel.value === NEW_CATEGORY_VALUE;
    if (isNew) {
      catEditorMode = "create";
      document.getElementById("catEditorHeading").textContent = "➕ Create a New Category";
      document.getElementById("createCategoryBtn").textContent = "Create Category";
      document.getElementById("newCategoryRow").style.display = "block";
    } else if (catEditorMode !== "edit") {
      document.getElementById("newCategoryRow").style.display = "none";
    }
    const cat = window.TAMBAYAN_CATEGORIES.find((c) => c.id === sel.value);
    document.getElementById("editCurrentCategoryBtn").style.display = cat && !isNew ? "inline-flex" : "none";
    document.getElementById("deleteCategoryBtn").style.display = cat && !isNew && window.TAMBAYAN_CATEGORIES.filter((c) => c.id !== "all").length > 1 ? "inline-flex" : "none";
    if (!isNew && sel.value) lastRealCategory = sel.value;
    updateApplyModsCategoryLabel();
  }

  document.getElementById("editItemCat").addEventListener("change", () => {
    const sel = document.getElementById("editItemCat");
    if (sel.value === NEW_CATEGORY_VALUE) {
      resetNewCategoryForm();
      catEditorMode = "create";
      updateCategoryControls();
      document.getElementById("newCategoryName").focus();
    } else {
      catEditorMode = "closed";
      updateCategoryControls();
    }
  });

  document.getElementById("editCurrentCategoryBtn").addEventListener("click", () => {
    const sel = document.getElementById("editItemCat");
    const cat = window.TAMBAYAN_CATEGORIES.find((c) => c.id === sel.value);
    if (!cat || cat.id === "all") return;
    catEditorMode = "edit";
    document.getElementById("catEditorHeading").textContent = `✏️ Edit Category "${cat.name}"`;
    document.getElementById("createCategoryBtn").textContent = "Save Category";
    document.getElementById("newCategoryIcon").value = cat.icon || "🍽️";
    document.getElementById("newCategoryName").value = cat.name || "";
    document.getElementById("newCategoryType").value = cat.isFood ? "food" : "drink";
    document.getElementById("newCategoryRow").style.display = "block";
    document.getElementById("newCategoryName").focus();
  });

  function resetNewCategoryForm() {
    document.getElementById("newCategoryName").value = "";
    document.getElementById("newCategoryIcon").value = "";
    document.getElementById("newCategoryType").value = "drink";
  }

  document.getElementById("cancelNewCategoryBtn").addEventListener("click", () => {
    catEditorMode = "closed";
    resetNewCategoryForm();
    if (document.getElementById("editItemCat").value === NEW_CATEGORY_VALUE) {
      document.getElementById("editItemCat").value = lastRealCategory;
    }
    updateCategoryControls();
  });

  function saveOrCreateCategoryFromForm() {
    const nameEl = document.getElementById("newCategoryName");
    const name = nameEl.value.replace(/\s+/g, " ").trim().slice(0, 40);
    if (!name) {
      alert("Please enter a name for the category.");
      nameEl.focus();
      return;
    }
    const icon = document.getElementById("newCategoryIcon").value.trim() || "🍽️";
    const isFood = document.getElementById("newCategoryType").value === "food";

    if (catEditorMode === "edit") {
      const targetId = document.getElementById("editItemCat").value;
      const dup = window.TAMBAYAN_CATEGORIES.find((c) => c.id !== "all" && c.id !== targetId && c.name.toLowerCase() === name.toLowerCase());
      if (dup) {
        alert(`Another category is already named "${dup.name}".`);
        return;
      }
      const nextList = getCustomCategories().filter((c) => c.id !== targetId);
      nextList.push({ id: targetId, name, icon, isFood });
      catEditorMode = "closed";
      saveCustomCategories(nextList);
      document.getElementById("editItemCat").value = targetId;
      resetNewCategoryForm();
      updateCategoryControls();
      return;
    }

    const existing = window.TAMBAYAN_CATEGORIES.find((c) => c.id !== "all" && c.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      alert(`A category named "${existing.name}" already exists — it has been selected for you.`);
      catEditorMode = "closed";
      document.getElementById("editItemCat").value = existing.id;
      resetNewCategoryForm();
      updateCategoryControls();
      return;
    }
    const entry = {
      id: slugifyCategory(name),
      name,
      icon,
      isFood
    };
    catEditorMode = "closed";
    saveCustomCategories(getCustomCategories().concat([entry]));
    document.getElementById("editItemCat").value = entry.id;
    resetNewCategoryForm();
    updateCategoryControls();
  }

  document.getElementById("createCategoryBtn").addEventListener("click", saveOrCreateCategoryFromForm);
  ["newCategoryName", "newCategoryIcon"].forEach((id) => {
    document.getElementById(id).addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        saveOrCreateCategoryFromForm();
      }
    });
  });

  document.getElementById("deleteCategoryBtn").addEventListener("click", () => {
    const sel = document.getElementById("editItemCat");
    const cat = window.TAMBAYAN_CATEGORIES.find((c) => c.id === sel.value);
    if (!cat || cat.id === "all") return;
    const editingId = document.getElementById("editItemId").value;
    const usedBy = menuItems.filter((m) => m.category === cat.id && m.id !== editingId);
    if (usedBy.length > 0) {
      alert(`Can't delete "${cat.name}" — ${usedBy.length} menu item(s) still use it (e.g. ${usedBy[0].name}). Move or delete those items first.`);
      return;
    }

    const performDeleteCat = () => {
      recordAutoSafetySnapshot(`Before deleting category "${cat.name}"`, true);
      const isBuiltin = window.TAMBAYAN_BUILTIN_CATEGORIES.some((b) => b.id === cat.id);
      let nextList = getCustomCategories().filter((c) => c.id !== cat.id);
      if (isBuiltin) {
        nextList.push({ id: cat.id, name: cat.name, deleted: true });
      }
      catEditorMode = "closed";
      saveCustomCategories(nextList);
      const fallbackCat = window.TAMBAYAN_CATEGORIES.find((c) => c.id !== "all");
      if (fallbackCat) sel.value = fallbackCat.id;
      updateCategoryControls();
    };

    if (window.TambayanSafety) {
      window.TambayanSafety.confirmProtectedAction({
        tone: "danger",
        title: `🗑 Delete Category "${cat.name}"?`,
        summaryHtml: `Removes the category <strong>${escapeHtml(cat.name)}</strong> from the Register and Customer QR Menu.`,
        willAutoSnapshot: true,
        checkboxText: `Delete category "${cat.name}".`,
        cooldownSec: 3,
        requirePin: !isAdminUnlockedNow(),
        verifyPinFn: requireVerifiedStaffPin,
        confirmLabel: `🗑 Delete "${cat.name}"`,
        onConfirm: performDeleteCat
      });
    } else if (confirm(`Delete the category "${cat.name}"?`)) {
      performDeleteCat();
    }
  });

  populateEditCategories();

  function isExactStandardTempGroup(groups) {
    if (!Array.isArray(groups) || groups.length !== 1) return false;
    const g = groups[0];
    return (
      g.type === "single" &&
      g.required === true &&
      g.label === "Temperature" &&
      g.defaultOption === "Iced" &&
      g.options.length === 2 &&
      g.options[0].name === "Iced" && Number(g.options[0].price) === 0 &&
      g.options[1].name === "Hot" && Number(g.options[1].price) === 0
    );
  }

  function applyNormalizedGroupsToItem(targetItem, normalizedGroups) {
    if (!normalizedGroups || normalizedGroups.length === 0) {
      targetItem.modifiers = [];
      delete targetItem.customModifiers;
    } else if (isExactStandardTempGroup(normalizedGroups)) {
      targetItem.modifiers = ["temp"];
      delete targetItem.customModifiers;
    } else {
      const cloned = JSON.parse(JSON.stringify(normalizedGroups));
      targetItem.customModifiers = cloned;
      targetItem.modifiers = cloned.map((g) => g.id);
    }
  }

  function openEditItemModal(item, asDuplicate) {
    const isNewOrDup = !item || Boolean(asDuplicate);
    document.getElementById("editItemModalTitle").textContent = !item
      ? "Add New Menu Item"
      : (asDuplicate ? `Duplicate "${item.name}"` : "Edit Menu Item");
    document.getElementById("editItemId").value = isNewOrDup ? "" : item.id;
    document.getElementById("editItemName").value = item
      ? (asDuplicate ? `${item.name} (Copy)` : item.name)
      : "";

    catEditorMode = "closed";
    populateEditCategories();
    resetNewCategoryForm();
    const defaultCat = (window.TAMBAYAN_CATEGORIES.find((c) => c.id !== "all") || { id: "classic-coffee" }).id;
    document.getElementById("editItemCat").value = item && window.TAMBAYAN_CATEGORIES.some((c) => c.id === item.category)
      ? item.category
      : defaultCat;
    updateCategoryControls();

    document.getElementById("editItemPrice").value = item ? item.price : "";
    document.getElementById("editItemBadge").value = item && item.badge && !window.isLegacyBestSellerBadge(item.badge) ? item.badge : "";
    document.getElementById("editItemDesc").value = item ? item.desc || "" : "";
    setEditAvailUI(item ? item.available !== false : true);
    document.getElementById("applyModsToCategoryChk").checked = false;

    const existingGroups = item ? window.getTambayanItemModifiers(item) : [];
    draftModGroups = existingGroups.map((g) => cloneModGroupForDraft(g));
    renderModTemplateBar();
    renderModGroupsBuilder();

    document.getElementById("deleteItemBtn").style.display = !isNewOrDup ? "inline-flex" : "none";
    document.getElementById("duplicateItemBtn").style.display = !isNewOrDup ? "inline-flex" : "none";
    document.getElementById("editItemModal").classList.add("open");
  }

  function closeEditItemModalFn() {
    document.getElementById("editItemModal").classList.remove("open");
  }

  document.getElementById("addNewItemBtn").addEventListener("click", () => {
    guardAdminAction("Add New Menu Item", () => openEditItemModal(null, false));
  });
  const jumpBackupsBtn = document.getElementById("jumpToBackupsFromMenuBtn");
  if (jumpBackupsBtn) {
    jumpBackupsBtn.addEventListener("click", () => openSettingsSection("backups"));
  }
  document.getElementById("closeEditItemModal").addEventListener("click", closeEditItemModalFn);
  document.getElementById("cancelEditItemBtn").addEventListener("click", closeEditItemModalFn);

  document.getElementById("duplicateItemBtn").addEventListener("click", () => {
    const id = document.getElementById("editItemId").value;
    const existing = menuItems.find((m) => m.id === id);
    if (!existing) return;
    // Preserve any unsaved option edits currently on screen when duplicating!
    const liveCopy = Object.assign({}, existing, {
      name: document.getElementById("editItemName").value.trim() || existing.name,
      category: document.getElementById("editItemCat").value !== NEW_CATEGORY_VALUE ? document.getElementById("editItemCat").value : existing.category,
      price: Number(document.getElementById("editItemPrice").value) || existing.price,
      badge: document.getElementById("editItemBadge").value.trim(),
      desc: document.getElementById("editItemDesc").value.trim(),
      available: editItemAvailable,
      customModifiers: draftModGroups.map((dg, idx) => draftGroupToNormalized(dg, idx + 1)).filter(Boolean)
    });
    openEditItemModal(liveCopy, true);
    document.getElementById("editItemName").focus();
    document.getElementById("editItemName").select();
  });

  document.getElementById("saveItemBtn").addEventListener("click", () => {
    const id = document.getElementById("editItemId").value;
    const name = document.getElementById("editItemName").value.trim();
    const category = document.getElementById("editItemCat").value;
    const priceRaw = document.getElementById("editItemPrice").value;
    const price = priceRaw === "" ? NaN : Number(priceRaw);
    if (category === NEW_CATEGORY_VALUE || !category || catEditorMode === "create") {
      alert("Please tap \"Create Category\" to save your new category first, or pick an existing category.");
      return;
    }
    const badge = document.getElementById("editItemBadge").value.trim();
    const desc = document.getElementById("editItemDesc").value.trim();

    if (!name || isNaN(price) || price < 0) {
      alert("Please enter a valid item name and base price (₱0 or higher).");
      return;
    }

    // Validate option groups: make sure no added group was left with 0 named choices
    const normalizedGroups = [];
    for (let i = 0; i < draftModGroups.length; i++) {
      const dg = draftModGroups[i];
      const norm = draftGroupToNormalized(dg, i + 1);
      if (!norm) {
        alert(`Option group #${i + 1} ("${dg.label || "Untitled"}") doesn't have any choices/flavors yet. Add at least 1 choice or tap 🗑 to remove that group.`);
        return;
      }
      normalizedGroups.push(norm);
    }

    const applyToCat = document.getElementById("applyModsToCategoryChk").checked;
    const catObj = window.TAMBAYAN_CATEGORIES.find((c) => c.id === category);
    const othersCount = applyToCat ? menuItems.filter((m) => m.category === category && m.id !== id).length : 0;

    const commitItemSave = () => {
      const existingBefore = id ? menuItems.find((m) => m.id === id) : null;
      const snapLabel = applyToCat && othersCount > 0
        ? `Before applying options across "${catObj ? catObj.name : category}" (${othersCount + 1} items)`
        : existingBefore
        ? `Before editing item "${existingBefore.name}"`
        : `Before adding new item "${name}"`;
      recordAutoSafetySnapshot(snapLabel, applyToCat && othersCount > 0);

      if (id) {
        const existing = menuItems.find((m) => m.id === id);
        if (existing) {
          existing.name = name;
          existing.category = category;
          existing.price = price;
          existing.desc = desc;
          existing.available = editItemAvailable;
          if (badge) {
            existing.badge = badge;
            existing.customBadge = true;
          } else {
            delete existing.badge;
            delete existing.customBadge;
          }
          applyNormalizedGroupsToItem(existing, normalizedGroups);
        }
      } else {
        const newItem = {
          id: "custom_" + Date.now(),
          category,
          name,
          price,
          modifiers: [],
          desc,
          available: editItemAvailable
        };
        if (badge) {
          newItem.badge = badge;
          newItem.customBadge = true;
        }
        applyNormalizedGroupsToItem(newItem, normalizedGroups);
        menuItems.unshift(newItem);
      }

      if (applyToCat) {
        menuItems.forEach((m) => {
          if (m.category === category) {
            applyNormalizedGroupsToItem(m, normalizedGroups);
          }
        });
      }

      saveMenu(true);
      closeEditItemModalFn();
      renderMenuManager();
      renderMenuGrid();
    };

    if (applyToCat && othersCount > 0 && window.TambayanSafety) {
      window.TambayanSafety.confirmProtectedAction({
        tone: "amber",
        title: `⚡ Overwrite Options on ${othersCount} Other Items?`,
        summaryHtml: `Applies these <strong>${normalizedGroups.length} option group(s)</strong> to all <strong>${othersCount} other item(s)</strong> inside <strong>${escapeHtml(catObj ? catObj.name : category)}</strong>.`,
        willAutoSnapshot: true,
        checkboxText: `Overwrite option groups across all items in "${catObj ? catObj.name : category}".`,
        cooldownSec: 3,
        requirePin: !isAdminUnlockedNow(),
        verifyPinFn: requireVerifiedStaffPin,
        confirmLabel: `⚡ Apply to All ${othersCount + 1} Items`,
        onConfirm: commitItemSave
      });
      return;
    }

    commitItemSave();
  });

  document.getElementById("deleteItemBtn").addEventListener("click", () => {
    const id = document.getElementById("editItemId").value;
    const existing = menuItems.find((m) => m.id === id);
    if (!existing) return;

    const performDeleteItem = () => {
      recordAutoSafetySnapshot(`Before deleting menu item "${existing.name}"`, true);
      menuItems = menuItems.filter((m) => m.id !== id);
      saveMenu(true);
      document.getElementById("editItemModal").classList.remove("open");
      renderMenuManager();
      renderMenuGrid();
    };

    if (window.TambayanSafety) {
      window.TambayanSafety.confirmProtectedAction({
        tone: "danger",
        title: `🗑 Delete "${existing.name}" from Menu?`,
        summaryHtml: `Removes <strong>${escapeHtml(existing.name)}</strong> (${formatPHP(existing.price)}) from your live POS Register and Customer QR Menu.`,
        willAutoSnapshot: true,
        checkboxText: `I confirm I want to delete "${existing.name}" from the menu.`,
        cooldownSec: 3,
        requirePin: !isAdminUnlockedNow(),
        verifyPinFn: requireVerifiedStaffPin,
        confirmLabel: `🗑 Delete "${existing.name}"`,
        onConfirm: performDeleteItem
      });
    } else if (confirm(`Delete "${existing.name}" from the menu?`)) {
      performDeleteItem();
    }
  });

  document.getElementById("resetMenuBtn").addEventListener("click", () => {
    const defaultCount = Array.isArray(window.TAMBAYAN_DEFAULT_MENU) ? window.TAMBAYAN_DEFAULT_MENU.length : 0;
    const currentCount = menuItems.length;

    const performFactoryMenuReset = () => {
      recordAutoSafetySnapshot(`Before Factory Reset Menu (${currentCount} items)`, true);
      menuItems = JSON.parse(JSON.stringify(window.TAMBAYAN_DEFAULT_MENU));
      saveMenu(true);
      renderMenuManager();
      renderMenuGrid();
      renderSnapshotsTimeline();
    };

    if (window.TambayanSafety) {
      window.TambayanSafety.confirmProtectedAction({
        tone: "danger",
        title: "⚠️ Factory Reset Entire Menu to Defaults?",
        summaryHtml: `
          <div>Currently active menu: <strong>${currentCount} items</strong> &rarr; Factory default menu: <strong>${defaultCount} items</strong>.</div>
        `,
        warningHtml: `
          <div class="void-danger-headline">🚨 HIGH-IMPACT ACTION — OVERWRITES ALL MENU CUSTOMIZATIONS</div>
          <div class="void-danger-copy">
            This resets <strong>every custom item, price change, and custom flavor/modifier group</strong> back to the original printed baseline menu (and syncs live to customer QR phones).
          </div>
        `,
        willAutoSnapshot: true,
        requireWord: "RESET MENU",
        checkboxText: "I understand this resets the entire live menu back to factory defaults (a rollback snapshot will be saved automatically first).",
        cooldownSec: 5,
        requirePin: true, // Always require fresh Staff PIN re-entry even if Admin Mode was unlocked!
        verifyPinFn: requireVerifiedStaffPin,
        confirmLabel: "⚠️ Permanently Reset Menu to Default",
        cancelLabel: "Keep Current Menu Safe",
        onConfirm: performFactoryMenuReset
      });
    }
  });

  // Initialize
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
    const shell = document.querySelector(".pos-shell");
    const topbar = document.querySelector(".topbar");
    if (shell && topbar) {
      const mockBar = document.createElement("div");
      mockBar.className = "mock-preview-bar";
      mockBar.innerHTML = `
        <span>🧪 <strong>MOCK PREVIEW</strong> — Sample Google Sheets Best Sellers loaded • Safe sandbox (live cafe data untouched)</span>
        <div class="mock-preview-actions">
          <a href="menu.html?mock=1" target="_blank" class="mock-preview-btn">📱 Open Mock Customer QR Menu ↗</a>
          <button type="button" class="mock-preview-btn" id="resetMockDataBtn">↺ Reset Mock Data</button>
        </div>
      `;
      shell.insertBefore(mockBar, topbar);
      document.getElementById("resetMockDataBtn").addEventListener("click", () => {
        Object.keys(STORAGE_KEYS).forEach((k) => {
          if (k !== "SCREEN_LIFT") localStorage.removeItem(STORAGE_KEYS[k]);
        });
        window.location.reload();
      });
    }
  }
  // =========================================================================
  // 58MM THERMAL RECEIPT & KITCHEN ORDER SLIP UI CONTROLLER (ATP RP21)
  // =========================================================================
  const Printer = window.TambayanPrinter || null;
  let activePrintOrder = null;
  let activePrintMode = "both"; // "both" | "kitchen" | "receipt"

  function modeDisplayLabel(mode) {
    if (mode === "kitchen") return "Kitchen Order Slip";
    if (mode === "receipt") return "Customer Receipt";
    return "Receipt + Kitchen Slip";
  }

  function buildCurrentCartDraftOrder() {
    const { subtotal, boxes, takeoutFee, discount, discType, grandTotal } = calculateTotals();
    const rawName = document.getElementById("customerNameInput").value.trim();
    return {
      id: editingQrOrder ? editingQrOrder.id : "draft_" + Date.now(),
      isDraft: !editingQrOrder || !editingQrOrder.orderNumber,
      source: editingQrOrder ? editingQrOrder.source || "pos" : "pos",
      orderNumber: editingQrOrder && editingQrOrder.orderNumber ? editingQrOrder.orderNumber : "",
      customerName: rawName || (editingQrOrder && editingQrOrder.customerName) || "Walk-in (Pre-Bill)",
      orderType,
      customerNote: editingQrOrder ? editingQrOrder.customerNote || "" : "",
      spotNote: editingQrOrder ? editingQrOrder.spotNote || "" : "",
      items: JSON.parse(JSON.stringify(cart)),
      subtotal,
      takeoutBoxes: boxes,
      takeoutFee,
      discount,
      discountType: discType,
      total: grandTotal,
      paymentMethod: editingQrOrder && editingQrOrder.paymentMethod ? editingQrOrder.paymentMethod : "Pending Payment",
      paymentRef: editingQrOrder ? editingQrOrder.paymentRef || "" : "",
      createdAt: (editingQrOrder && editingQrOrder.createdAt) || new Date().toISOString()
    };
  }

  function syncCheckoutPrintPillsUI() {
    if (!Printer) return;
    const cfg = Printer.getConfig();
    const mode = cfg.autoPrintMode || "off";
    document.querySelectorAll("#checkoutPrintPills .chk-print-pill").forEach((pill) => {
      pill.classList.toggle("active", pill.dataset.apmode === mode);
    });
  }

  function populatePrinterSettingsForm() {
    if (!Printer) return;
    const cfg = Printer.getConfig();
    const autoSel = document.getElementById("printerAutoPrintSelect");
    const widthSel = document.getElementById("printerPaperWidthSelect");
    const feedSel = document.getElementById("printerFeedLinesSelect");
    const subInp = document.getElementById("printerSubtitleInput");
    const headInp = document.getElementById("printerHeaderNoteInput");
    const footInp = document.getElementById("printerFooterInput");
    const largeChk = document.getElementById("printerKitchenLargeChk");

    if (autoSel) autoSel.value = cfg.autoPrintMode || "off";
    if (widthSel) widthSel.value = cfg.paperWidth === "80" ? "80" : "58";
    if (feedSel) feedSel.value = String(cfg.feedLines || 4);
    if (subInp) subInp.value = cfg.storeSubtitle || "";
    if (headInp) headInp.value = cfg.storeHeaderNote || "";
    if (footInp) footInp.value = cfg.receiptFooter || "";
    if (largeChk) largeChk.checked = cfg.kitchenLargeItems !== false;
    syncCheckoutPrintPillsUI();
  }

  function updatePrinterConnectionUI() {
    if (!Printer) return;
    const st = Printer.getStatus();

    // 1. Topbar Printer Button
    const topBtn = document.getElementById("topPrinterBtn");
    const topLbl = document.getElementById("topPrinterLabel");
    if (topBtn && topLbl) {
      topBtn.classList.toggle("is-connected", st.connected);
      topLbl.textContent = st.connected ? (st.deviceName.slice(0, 10) || "RP21") : "Printer";
    }

    // 2. Menu & QR Settings Card Badge & Connect Buttons
    const badge = document.getElementById("printerConnBadge");
    const btBtn = document.getElementById("connectBtPrinterBtn");
    const usbBtn = document.getElementById("connectUsbPrinterBtn");
    const discBtn = document.getElementById("disconnectPrinterBtn");
    if (badge) {
      if (st.connected) {
        badge.className = "pill ready";
        badge.textContent = `🟢 Connected: ${st.deviceName} (${st.transport === "usb" ? "USB" : "Bluetooth"})`;
      } else if (st.isIOS && !st.hasWebBluetooth) {
        badge.className = "pill preparing";
        badge.textContent = "🍎 iPad Mode (Share Sheet or Bluefy BLE)";
      } else {
        badge.className = "pill completed";
        badge.textContent = "⚪ Not Connected";
      }
    }
    if (btBtn) {
      btBtn.style.display = st.hasWebBluetooth ? "inline-flex" : "none";
      btBtn.textContent = st.connected && st.transport === "bluetooth" ? "🔵 Switch Bluetooth" : "🔵 Connect Bluetooth (RP21)";
    }
    if (usbBtn) {
      usbBtn.style.display = st.hasWebUSB ? "inline-flex" : "none";
    }
    if (discBtn) {
      discBtn.style.display = st.connected ? "inline-flex" : "none";
    }

    // 3. Device-Specific Setup Guide inside Settings Card
    const guideBox = document.getElementById("printerDeviceGuideBox");
    if (guideBox) {
      if (st.isIOS && !st.hasWebBluetooth) {
        guideBox.innerHTML = `
          <strong style="color:var(--espresso);">🍎 Printing from iPad to your ATP RP21 58mm Bluetooth Printer (2 Free Ways):</strong>
          <div style="margin-top:4px;">
            1️⃣ <strong>From this Home Screen App:</strong> Install the free <strong>Thermer</strong> (or <strong>Express Thermal Print</strong>) app from the App Store &amp; pair your RP21 inside it once. Then tap <strong>📤 Send to iPad Bluetooth Printer App</strong> on any order to print crisp 58mm receipts &amp; kitchen slips via the iPad Share Sheet!<br/>
            2️⃣ <strong>1-Tap Instant Direct Bluetooth (No Share Sheet):</strong> Open this POS link inside the free <strong>Bluefy – Web BLE Browser</strong> app on iPad, tap <strong>🔵 Connect Bluetooth (RP21)</strong> once, and every Kitchen Slip &amp; Receipt prints silently in 1 tap!
          </div>`;
      } else {
        guideBox.innerHTML = `
          <strong style="color:var(--espresso);">⚡ Ready for 1-Tap Direct Printing (ATP RP21 58mm USB + Bluetooth):</strong>
          <div style="margin-top:3px;">
            Turn on your RP21 printer, tap <strong>🔵 Connect Bluetooth (RP21)</strong>${st.hasWebUSB ? " or <strong>🔌 USB</strong>" : ""} above (do not pair PIN in system settings first if using BLE — pick RP21 right from the popup), then tap <strong>🧪 Test Print (58mm)</strong>!
          </div>`;
      }
    }

    // 4. Refresh Print Modal buttons if currently open
    if (document.getElementById("thermalPrintModal").classList.contains("open")) {
      refreshThermalModalControls();
    }
  }

  function refreshThermalModalControls() {
    if (!Printer || !activePrintOrder) return;
    const st = Printer.getStatus();
    const shortActionLabel = activePrintMode === "kitchen"
      ? "Kitchen Order"
      : activePrintMode === "receipt"
      ? "Receipt"
      : "Both Slips";

    document.querySelectorAll("#thermalModeTabs .tp-choice-card").forEach((b) => {
      b.classList.toggle("active", b.dataset.tpmode === activePrintMode);
    });

    const wrap = document.getElementById("thermalPreviewPaperWrap");
    if (wrap) {
      wrap.innerHTML = Printer.renderPreviewHtml(activePrintOrder, activePrintMode, false);
    }

    const connStrip = document.getElementById("thermalModalConnStatus");
    const directBtn = document.getElementById("tpDirectPrintBtn");
    const iosShareBtn = document.getElementById("tpIosSharePrintBtn");
    const rawBtBtn = document.getElementById("tpRawBtPrintBtn");

    if (st.connected) {
      connStrip.className = "tp-conn-strip connected";
      connStrip.textContent = `🟢 Connected to ${st.deviceName} (${st.transport === "usb" ? "USB" : "Bluetooth"})`;
      directBtn.style.display = "inline-flex";
      directBtn.textContent = `🖨️ Print ${shortActionLabel}`;
      iosShareBtn.style.display = "none";
    } else if (st.hasWebBluetooth) {
      connStrip.className = "tp-conn-strip";
      connStrip.textContent = st.hasRememberedBtDevice
        ? "🔵 RP21 paused — tap Print to auto-reconnect & print."
        : "🔵 Tap Connect & Print to pair your 58mm Bluetooth printer.";
      directBtn.style.display = "inline-flex";
      directBtn.textContent = st.hasRememberedBtDevice
        ? `🔵 Print ${shortActionLabel}`
        : `🔵 Connect & Print`;
      iosShareBtn.style.display = "none";
    } else if (st.isIOS) {
      connStrip.className = "tp-conn-strip";
      connStrip.innerHTML = `🍎 Sends a crisp 58mm slip to your iPad Bluetooth printer app (<em>Thermer</em> or <em>Express Thermal Print</em>).`;
      directBtn.style.display = "none";
      iosShareBtn.style.display = "inline-flex";
      iosShareBtn.style.background = "var(--caramel)";
      iosShareBtn.textContent = `📤 Print ${shortActionLabel}`;
    } else {
      connStrip.className = "tp-conn-strip";
      connStrip.textContent = "🖨️ Use Browser Print below (or open in Chrome/Edge for direct Bluetooth).";
      directBtn.style.display = "none";
      iosShareBtn.style.display = st.canShareFiles ? "inline-flex" : "none";
    }

    if (rawBtBtn) {
      rawBtBtn.style.display = st.isAndroid && !st.connected ? "inline-flex" : "none";
    }
  }

  function openThermalPrintModal(order, initialMode) {
    if (!Printer || !order) return;
    activePrintOrder = order;
    const savedLast = Printer.getConfig().lastModalMode;
    activePrintMode = ["both", "kitchen", "receipt"].includes(initialMode)
      ? initialMode
      : (["both", "kitchen", "receipt"].includes(savedLast) ? savedLast : "both");
    const numTxt = order.orderNumber ? `#${order.orderNumber}` : (order.isDraft ? "Draft" : "Order");
    document.getElementById("thermalPrintModalTitle").textContent = `🖨️ Print ${numTxt} — ${order.customerName || "Walk-in"}`;
    refreshThermalModalControls();
    document.getElementById("thermalPrintModal").classList.add("open");
  }

  function closeThermalPrintModalFn() {
    document.getElementById("thermalPrintModal").classList.remove("open");
  }

  async function handleOrderPrintAction(order, mode, fromAutoConfirm) {
    if (!Printer || !order) return;
    const st = Printer.getStatus();
    if (st.connected || st.hasRememberedBtDevice) {
      try {
        await Printer.printDirectEscPos(order, mode);
        const numLabel = order.orderNumber ? `#${order.orderNumber}` : "Slip";
        if (document.getElementById("tab-register").classList.contains("active")) {
          showPostOrderNoteToast(order, `🖨️ Sent ${modeDisplayLabel(mode)} (${numLabel}) to printer!`);
        }
        return;
      } catch (err) {
        // Fall through to preview modal so staff never lose the print job
      }
    }
    openThermalPrintModal(order, mode);
  }

  function triggerAutoPrintAfterConfirm(order) {
    if (!Printer || !order) return;
    const cfg = Printer.getConfig();
    if (!cfg.autoPrintMode || cfg.autoPrintMode === "off") return;
    handleOrderPrintAction(order, cfg.autoPrintMode, true);
  }

  function initThermalPrinterUI() {
    if (!Printer) return;
    Printer.onStatusChange(updatePrinterConnectionUI);
    populatePrinterSettingsForm();
    updatePrinterConnectionUI();

    // Topbar Printer Button -> jump straight to Settings -> Thermal Printer pane
    const topBtn = document.getElementById("topPrinterBtn");
    if (topBtn) {
      topBtn.addEventListener("click", () => {
        openSettingsSection("printer");
      });
    }

    // Settings -> QR & Sync Google Sheets shortcut buttons
    const bindShortcutClick = (shortcutId, targetId) => {
      const sBtn = document.getElementById(shortcutId);
      const tBtn = document.getElementById(targetId);
      if (sBtn && tBtn) sBtn.addEventListener("click", () => tBtn.click());
    };
    bindShortcutClick("settingsSyncNowShortcutBtn", "syncSheetsNowBtn");
    bindShortcutClick("settingsConfigureSheetsShortcutBtn", "openSheetsSetupBtn");
    bindShortcutClick("settingsOpenSheetShortcutBtn", "openGoogleSheetBtn");

    // Checkout Modal quick "Print on Confirm" pills (saves preference immediately!)
    document.querySelectorAll("#checkoutPrintPills .chk-print-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        const nextMode = pill.dataset.apmode || "off";
        Printer.saveConfig({ autoPrintMode: nextMode });
        populatePrinterSettingsForm();
      });
    });

    // Post-order toast single clean Print button -> opens clean Print Choice Modal
    const toastPrintBtn = document.getElementById("postOrderPrintBtn");
    if (toastPrintBtn) {
      toastPrintBtn.addEventListener("click", () => {
        const ord = orders.find((x) => x.id === postOrderToastOrderId);
        if (ord) openThermalPrintModal(ord);
      });
    }

    // Menu & QR Printer Settings Card buttons
    const btBtn = document.getElementById("connectBtPrinterBtn");
    if (btBtn) {
      btBtn.addEventListener("click", async () => {
        const orig = btBtn.textContent;
        btBtn.disabled = true;
        btBtn.textContent = "🔵 Scanning...";
        try {
          await Printer.connectBluetooth();
        } catch (err) {
          if (!err || err.name !== "NotFoundError") {
            alert(err && err.message ? err.message : String(err));
          }
        } finally {
          btBtn.disabled = false;
          btBtn.textContent = orig;
          updatePrinterConnectionUI();
        }
      });
    }

    const usbBtn = document.getElementById("connectUsbPrinterBtn");
    if (usbBtn) {
      usbBtn.addEventListener("click", async () => {
        try {
          await Printer.connectUSB();
        } catch (err) {
          if (!err || err.name !== "NotFoundError") {
            alert(err && err.message ? err.message : String(err));
          }
        } finally {
          updatePrinterConnectionUI();
        }
      });
    }

    const discBtn = document.getElementById("disconnectPrinterBtn");
    if (discBtn) {
      discBtn.addEventListener("click", async () => {
        await Printer.disconnect();
        updatePrinterConnectionUI();
      });
    }

    const savePrinterCfgFromDom = () => {
      Printer.saveConfig({
        autoPrintMode: document.getElementById("printerAutoPrintSelect").value || "off",
        paperWidth: document.getElementById("printerPaperWidthSelect").value === "80" ? "80" : "58",
        feedLines: Number(document.getElementById("printerFeedLinesSelect").value) || 4,
        storeSubtitle: document.getElementById("printerSubtitleInput").value.trim(),
        storeHeaderNote: document.getElementById("printerHeaderNoteInput").value.trim(),
        receiptFooter: document.getElementById("printerFooterInput").value.trim(),
        kitchenLargeItems: document.getElementById("printerKitchenLargeChk").checked
      });
      syncCheckoutPrintPillsUI();
    };

    const autoSelEl = document.getElementById("printerAutoPrintSelect");
    if (autoSelEl) {
      autoSelEl.addEventListener("change", () => {
        Printer.saveConfig({ autoPrintMode: autoSelEl.value || "off" });
        syncCheckoutPrintPillsUI();
      });
    }

    ["printerPaperWidthSelect", "printerFeedLinesSelect", "printerKitchenLargeChk"].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("change", () => {
        if (isAdminUnlockedNow()) {
          savePrinterCfgFromDom();
          return;
        }
        const nextWidth = document.getElementById("printerPaperWidthSelect").value === "80" ? "80" : "58";
        const nextFeed = Number(document.getElementById("printerFeedLinesSelect").value) || 4;
        const nextLarge = document.getElementById("printerKitchenLargeChk").checked;
        populatePrinterSettingsForm(); // Revert UI until PIN is verified
        guardAdminAction("Change Thermal Printer Paper & Feed Layout", () => {
          recordAutoSafetySnapshot("Before changing printer paper/feed layout", false);
          Printer.saveConfig({
            paperWidth: nextWidth,
            feedLines: nextFeed,
            kitchenLargeItems: nextLarge
          });
          populatePrinterSettingsForm();
        });
      });
    });

    const saveCfgBtn = document.getElementById("savePrinterSettingsBtn");
    if (saveCfgBtn) {
      saveCfgBtn.addEventListener("click", () => {
        guardAdminAction("Save Receipt Header & Footer Settings", () => {
          recordAutoSafetySnapshot("Before updating Thermal Printer receipt settings", false);
          savePrinterCfgFromDom();
          saveCfgBtn.textContent = "✓ Printer Settings Saved!";
          setTimeout(() => {
            saveCfgBtn.textContent = "💾 Save Printer Settings";
          }, 1800);
        });
      });
    }

    const testBtn = document.getElementById("testThermalPrintBtn");
    if (testBtn) {
      testBtn.addEventListener("click", () => {
        if (isAdminUnlockedNow()) savePrinterCfgFromDom();
        const sampleOrd = Printer.buildSampleTestOrder();
        openThermalPrintModal(sampleOrd, "both");
      });
    }

    // Thermal Print Preview Modal controls
    document.getElementById("closeThermalPrintModal").addEventListener("click", closeThermalPrintModalFn);
    document.getElementById("cancelThermalPrintBtn").addEventListener("click", closeThermalPrintModalFn);

    document.querySelectorAll("#thermalModeTabs .tp-choice-card").forEach((tab) => {
      tab.addEventListener("click", () => {
        activePrintMode = tab.dataset.tpmode || "both";
        Printer.saveConfig({ lastModalMode: activePrintMode });
        refreshThermalModalControls();
      });
    });

    document.getElementById("tpDirectPrintBtn").addEventListener("click", async () => {
      if (!activePrintOrder) return;
      const btn = document.getElementById("tpDirectPrintBtn");
      const orig = btn.textContent;
      btn.disabled = true;
      btn.textContent = "🖨️ Printing...";
      try {
        const st = Printer.getStatus();
        if (!st.connected && !st.hasRememberedBtDevice) {
          await Printer.connectBluetooth();
        }
        await Printer.printDirectEscPos(activePrintOrder, activePrintMode);
        closeThermalPrintModalFn();
      } catch (err) {
        if (!err || err.name !== "NotFoundError") {
          alert("Bluetooth/USB print message: " + (err && err.message ? err.message : String(err)));
        }
      } finally {
        btn.disabled = false;
        btn.textContent = orig;
        updatePrinterConnectionUI();
      }
    });

    document.getElementById("tpIosSharePrintBtn").addEventListener("click", async () => {
      if (!activePrintOrder) return;
      try {
        await Printer.shareThermalImage(activePrintOrder, activePrintMode);
      } catch (err) {
        if (!err || err.name !== "AbortError") {
          alert("Share to printer error: " + (err && err.message ? err.message : String(err)));
        }
      }
    });

    document.getElementById("tpRawBtPrintBtn").addEventListener("click", () => {
      if (!activePrintOrder) return;
      Printer.sendViaAndroidRawBT(activePrintOrder, activePrintMode);
    });

    document.getElementById("tpSystemPrintBtn").addEventListener("click", () => {
      if (!activePrintOrder) return;
      Printer.printViaSystem58mm(activePrintOrder, activePrintMode);
    });

    document.getElementById("tpOpenSettingsLinkBtn").addEventListener("click", () => {
      closeThermalPrintModalFn();
      openSettingsSection("printer");
    });
  }

  // =========================================================================
  // STUPID-PROOF ADMIN GUARD & SAVED STATE SNAPSHOTS / ROLLBACK CONTROLLER
  // =========================================================================
  const Safety = window.TambayanSafety || null;

  function isAdminUnlockedNow() {
    return Boolean(Safety && Safety.isAdminUnlocked());
  }

  function guardAdminAction(actionLabel, callback) {
    if (!Safety) {
      if (typeof callback === "function") callback();
      return;
    }
    Safety.requireAdminUnlock(requireVerifiedStaffPin, actionLabel, callback);
  }

  function captureFullPosState() {
    return {
      menuItems: JSON.parse(JSON.stringify(menuItems)),
      storeConfig: JSON.parse(JSON.stringify(storeConfig)),
      qrUrl: (document.getElementById("qrUrlInput") && document.getElementById("qrUrlInput").value.trim()) || localStorage.getItem(STORAGE_KEYS.QR_URL) || "",
      printerConfig: Printer ? Printer.getConfig() : {},
      sheetsConfig: JSON.parse(JSON.stringify(sheetsConfig))
    };
  }

  function recordAutoSafetySnapshot(label, showUndoBanner) {
    if (!Safety) return null;
    const snap = Safety.createSnapshot({
      kind: "auto",
      pinned: false,
      label,
      state: captureFullPosState()
    });
    if (showUndoBanner && snap) {
      const bar = document.getElementById("recentSafetySnapshotBar");
      const titleEl = document.getElementById("recentSnapshotBarTitle");
      if (bar && titleEl) {
        titleEl.textContent = `🛡️ Safety state auto-saved (${label})`;
        bar.style.display = "flex";
      }
    }
    if (activeSettingsSection === "backups" && document.getElementById("tab-menu-qr").classList.contains("active")) {
      renderSnapshotsTimeline();
    }
    return snap;
  }

  async function applyRestoredPosState(targetState) {
    if (!targetState || !Array.isArray(targetState.menuItems)) return;

    // 1. Restore Menu Items
    menuItems = JSON.parse(JSON.stringify(targetState.menuItems));
    saveMenu(true);

    // 2. Restore Store Config (custom categories, saved add-ons, saved templates, QR open, mandatory customer name, PIN flag)
    if (targetState.storeConfig && typeof targetState.storeConfig === "object") {
      storeConfig = Object.assign({}, loadLocalStoreConfig(), JSON.parse(JSON.stringify(targetState.storeConfig)));
      saveLocalStoreConfig();
      if (Cloud.isConfigured && staffUser && Cloud.updateStoreConfig) {
        const cloudPatch = Object.assign({}, storeConfig);
        delete cloudPatch.bestSellers;
        Cloud.updateStoreConfig(cloudPatch).catch(() => {});
      }
    }

    // 3. Restore QR Standee URL
    if (targetState.qrUrl) {
      const qInp = document.getElementById("qrUrlInput");
      if (qInp) {
        qInp.value = targetState.qrUrl;
        qInp.readOnly = true;
      }
      const qBtn = document.getElementById("unlockQrUrlEditBtn");
      if (qBtn) qBtn.textContent = "🔒 Edit Link";
      localStorage.setItem(STORAGE_KEYS.QR_URL, targetState.qrUrl);
    }

    // 4. Restore Printer Config
    if (Printer && targetState.printerConfig && typeof targetState.printerConfig === "object") {
      Printer.saveConfig(targetState.printerConfig);
      populatePrinterSettingsForm();
    }

    // 5. Restore Google Sheets Config (only if snapshot had non-empty URLs so an early empty snapshot never wipes a working webhook unless explicitly empty)
    if (targetState.sheetsConfig && (targetState.sheetsConfig.webhookUrl || targetState.sheetsConfig.sheetUrl)) {
      sheetsConfig = Object.assign({}, sheetsConfig, targetState.sheetsConfig);
      saveLocalSheetsConfig();
      updateSheetsSyncUI();
    }

    // 6. Refresh every UI surface
    refreshCategoriesEverywhere();
    refreshBestSellersAndSync(true);
    renderMenuGrid();
    renderMenuManager();
    renderSavedPresetsManager();
    renderQrTogglePill();
    renderQrPreview();
    populateQrSettingsForm();
    renderSnapshotsTimeline();
  }

  function formatAdminCountdown(remSec) {
    const m = Math.floor(remSec / 60);
    const s = String(remSec % 60).padStart(2, "0");
    return `${m}:${s}`;
  }

  function updateAdminGuardBannerUI() {
    const banner = document.getElementById("adminGuardBanner");
    const icon = document.getElementById("adminGuardIcon");
    const title = document.getElementById("adminGuardTitle");
    const sub = document.getElementById("adminGuardSub");
    const btn = document.getElementById("toggleAdminGuardBtn");
    if (!banner || !Safety) return;

    const unlocked = Safety.isAdminUnlocked();
    const remSec = Safety.getAdminRemainingSeconds();
    banner.classList.toggle("is-unlocked", unlocked);

    if (unlocked) {
      icon.textContent = "🔓";
      title.textContent = `Admin Edit Mode Unlocked • Auto-locks in ${formatAdminCountdown(remSec)}`;
      sub.textContent = "Structural menu, category, QR & sync edits are enabled. Every major change still auto-saves a rollback state.";
      btn.textContent = "🔒 Lock Admin Now";
    } else {
      icon.textContent = "🛡️";
      title.textContent = "Safe Shift Mode Active — Core Settings Protected";
      sub.textContent = "Sold-Out toggles & Printer Connect work normally. Menu prices, deletions, QR & sync settings require Admin PIN.";
      btn.textContent = "🔑 Unlock Admin Edits";
    }

    // If Admin Mode expired while QR URL input was unlocked, re-lock it automatically
    if (!unlocked && qrUrlInput && !qrUrlInput.readOnly) {
      qrUrlInput.readOnly = true;
      if (unlockQrUrlBtn) unlockQrUrlBtn.textContent = "🔒 Edit Link";
    }
  }

  function renderSnapshotsTimeline() {
    const container = document.getElementById("snapshotsTimelineList");
    if (!container || !Safety) return;

    const list = Safety.listSnapshots();
    if (list.length === 0) {
      container.innerHTML = `<div style="text-align:center;padding:24px;color:var(--text-muted);background:var(--cream-elevated);border:1.5px dashed var(--border);border-radius:12px;font-size:13.5px;">
        No saved state checkpoints yet — tap <strong>📸 Save Current State</strong> above to create your first restore point.
      </div>`;
      return;
    }

    const currentState = captureFullPosState();
    container.innerHTML = list.map((snap) => {
      const dt = new Date(snap.createdAt);
      const timeStr = isNaN(dt.getTime())
        ? ""
        : dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) +
          " • " +
          dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const sum = snap.summary || Safety.summarizeState(snap.state);
      const diffInfo = Safety.computeDiffAgainstCurrent(snap.state, currentState);

      const kindPill = snap.kind === "manual"
        ? `<span class="snapshot-kind-pill manual">${snap.pinned ? "📌 Pinned Checkpoint" : "📸 Manual State"}</span>`
        : `<span class="snapshot-kind-pill auto">${snap.pinned ? "📌 Pinned Auto-Save" : "🛡️ Auto-Saved"}</span>`;

      const diffBadge = diffInfo.identical
        ? `<span class="snapshot-diff-tag matches">✓ Matches current active state</span>`
        : `<span class="snapshot-diff-tag differs">⚡ ${escapeHtml(diffInfo.diffs.join(" • "))}</span>`;

      return `
        <div class="snapshot-card ${snap.pinned ? "is-pinned" : ""}">
          <div class="snapshot-card-main">
            <div class="snapshot-title-row">
              ${kindPill}
              <strong style="font-size:14.5px;color:var(--espresso);">${escapeHtml(snap.label)}</strong>
            </div>
            <div class="snapshot-meta-pills">
              <span>🕒 ${escapeHtml(timeStr)}</span>
              <span>•</span>
              <span><strong>${sum.itemCount}</strong> items (${sum.availableCount} avail${sum.soldOutCount > 0 ? `, ${sum.soldOutCount} sold out` : ""})</span>
              <span>•</span>
              <span><strong>${sum.presetCount}</strong> quick add-ons</span>
              ${sum.customCategoryCount > 0 ? `<span>• <strong>+${sum.customCategoryCount}</strong> custom cat</span>` : ""}
            </div>
            <div>${diffBadge}</div>
          </div>
          <div class="snapshot-actions">
            <button type="button" class="btn-secondary" style="min-height:36px;padding:6px 10px;font-size:12px;" data-pinsnap="${escapeHtml(snap.id)}" title="${snap.pinned ? "Unpin checkpoint" : "Pin checkpoint so it never auto-rotates out"}">
              ${snap.pinned ? "📌 Pinned" : "📍 Pin"}
            </button>
            <button type="button" class="btn-primary" style="flex:0 0 auto;min-height:36px;padding:6px 13px;font-size:12.5px;" data-restoresnap="${escapeHtml(snap.id)}" ${diffInfo.identical ? "disabled title=\"Already matches current state\"" : ""}>
              ↩ Roll Back
            </button>
            ${!snap.pinned ? `<button type="button" class="btn-secondary" style="min-height:36px;width:36px;padding:0;color:var(--red);border-color:#f2c6c2;font-size:13px;" data-delsnap="${escapeHtml(snap.id)}" title="Delete snapshot">🗑</button>` : ""}
          </div>
        </div>
      `;
    }).join("");

    container.querySelectorAll("button[data-pinsnap]").forEach((btn) => {
      btn.addEventListener("click", () => {
        Safety.togglePinSnapshot(btn.dataset.pinsnap);
        renderSnapshotsTimeline();
      });
    });

    container.querySelectorAll("button[data-delsnap]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const snap = Safety.getSnapshotById(btn.dataset.delsnap);
        if (!snap) return;
        guardAdminAction(`Delete Saved State "${snap.label}"`, () => {
          Safety.deleteSnapshot(snap.id);
          renderSnapshotsTimeline();
        });
      });
    });

    container.querySelectorAll("button[data-restoresnap]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const snap = Safety.getSnapshotById(btn.dataset.restoresnap);
        if (!snap || !snap.state) return;
        const diff = Safety.computeDiffAgainstCurrent(snap.state, captureFullPosState());
        const dtStr = new Date(snap.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

        Safety.confirmProtectedAction({
          tone: "amber",
          title: `↩ Roll Back POS State?`,
          summaryHtml: `
            <div>Restoring checkpoint: <strong>${escapeHtml(snap.label)}</strong> <span style="color:var(--text-muted);">(${escapeHtml(dtStr)})</span></div>
            <div style="font-size:12.5px;color:#92400e;margin-top:5px;">Changes to apply: <strong>${escapeHtml(diff.diffs.join(" • ") || "Full state restore")}</strong></div>
            <div style="font-size:12px;color:var(--green);font-weight:700;margin-top:5px;">✓ Sales transactions &amp; daily revenue history are NEVER erased by a state rollback.</div>
          `,
          willAutoSnapshot: true,
          checkboxText: `Roll back menu & settings to "${snap.label}" (current state will be auto-saved first).`,
          cooldownSec: 3,
          requirePin: true, // Always require Staff PIN for state rollbacks
          verifyPinFn: requireVerifiedStaffPin,
          confirmLabel: "↩ Confirm Rollback",
          onConfirm: async () => {
            Safety.createSnapshot({
              kind: "auto",
              pinned: false,
              label: `Before rolling back to "${snap.label}"`,
              state: captureFullPosState()
            });
            await applyRestoredPosState(snap.state);
          }
        });
      });
    });
  }

  function createManualCheckpointFromInput(customDefaultLabel) {
    if (!Safety) return;
    const inp = document.getElementById("newSnapshotLabelInput");
    const pinChk = document.getElementById("newSnapshotPinChk");
    const typed = inp ? inp.value.trim() : "";
    const timeBadge = new Date().toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    const label = typed || customDefaultLabel || `Manual Checkpoint (${timeBadge})`;
    const pinned = pinChk ? pinChk.checked : true;

    Safety.createSnapshot({
      kind: "manual",
      pinned,
      label,
      state: captureFullPosState()
    });
    if (inp) inp.value = "";
    renderSnapshotsTimeline();
  }

  function initSafetyAndSnapshotsUI() {
    if (!Safety) return;
    Safety.ensureBaselineSnapshot(captureFullPosState());
    Safety.onAdminStateChange(() => updateAdminGuardBannerUI());
    updateAdminGuardBannerUI();
    renderSnapshotsTimeline();

    const toggleGuardBtn = document.getElementById("toggleAdminGuardBtn");
    if (toggleGuardBtn) {
      toggleGuardBtn.addEventListener("click", () => {
        if (Safety.isAdminUnlocked()) {
          Safety.lockAdminSession();
        } else {
          Safety.requireAdminUnlock(requireVerifiedStaffPin, "Admin Edit Mode (10 Minutes)", () => {
            updateAdminGuardBannerUI();
          });
        }
      });
    }

    const topQuickSnapBtn = document.getElementById("quickSaveStateTopBtn");
    if (topQuickSnapBtn) {
      topQuickSnapBtn.addEventListener("click", () => {
        createManualCheckpointFromInput("");
        const orig = topQuickSnapBtn.textContent;
        topQuickSnapBtn.textContent = "✓ State Saved!";
        setTimeout(() => {
          topQuickSnapBtn.textContent = orig;
        }, 1800);
        if (activeSettingsSection !== "backups") {
          openSettingsSection("backups");
        }
      });
    }

    const createSnapBtn = document.getElementById("createManualSnapshotBtn");
    if (createSnapBtn) {
      createSnapBtn.addEventListener("click", () => {
        createManualCheckpointFromInput("");
        const orig = createSnapBtn.textContent;
        createSnapBtn.textContent = "✓ Checkpoint Saved!";
        setTimeout(() => {
          createSnapBtn.textContent = orig;
        }, 1800);
      });
    }

    const snapInp = document.getElementById("newSnapshotLabelInput");
    if (snapInp) {
      snapInp.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          if (createSnapBtn) createSnapBtn.click();
        }
      });
    }

    const viewRecentBtn = document.getElementById("viewRecentSnapshotsBtn");
    if (viewRecentBtn) {
      viewRecentBtn.addEventListener("click", () => {
        document.getElementById("recentSafetySnapshotBar").style.display = "none";
        openSettingsSection("backups");
      });
    }
    const dismissRecentBtn = document.getElementById("dismissRecentSnapshotBarBtn");
    if (dismissRecentBtn) {
      dismissRecentBtn.addEventListener("click", () => {
        document.getElementById("recentSafetySnapshotBar").style.display = "none";
      });
    }

    const exportBackupBtn = document.getElementById("exportStateBackupBtn");
    if (exportBackupBtn) {
      exportBackupBtn.addEventListener("click", () => {
        Safety.exportFullBackupJson(captureFullPosState());
      });
    }

    const importBackupBtn = document.getElementById("importStateBackupBtn");
    const importBackupFileInp = document.getElementById("importStateBackupFileInput");
    if (importBackupBtn && importBackupFileInp) {
      importBackupBtn.addEventListener("click", () => {
        guardAdminAction("Restore Full Backup File (.json)", () => {
          importBackupFileInp.value = "";
          importBackupFileInp.click();
        });
      });

      importBackupFileInp.addEventListener("change", async (ev) => {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        try {
          const raw = await file.text();
          const parsed = Safety.parseFullBackupJson(raw);
          const diff = Safety.computeDiffAgainstCurrent(parsed.state, captureFullPosState());

          Safety.confirmProtectedAction({
            tone: "danger",
            title: "📥 Restore POS State from Backup File?",
            summaryHtml: `
              <div>Backup file: <strong>${escapeHtml(file.name)}</strong> (${parsed.summary.itemCount} items, ${parsed.summary.presetCount} quick add-ons)</div>
              <div style="font-size:12.5px;color:#92400e;margin-top:5px;">Differences: <strong>${escapeHtml(diff.diffs.join(" • ") || "Matches current state")}</strong></div>
            `,
            willAutoSnapshot: true,
            checkboxText: `Restore menu & settings from "${file.name}" (current state will be auto-saved first).`,
            cooldownSec: 4,
            requirePin: true,
            verifyPinFn: requireVerifiedStaffPin,
            confirmLabel: "📥 Restore Backup State",
            onConfirm: async () => {
              Safety.createSnapshot({
                kind: "auto",
                pinned: false,
                label: `Before restoring file "${file.name}"`,
                state: captureFullPosState()
              });
              await applyRestoredPosState(parsed.state);
            }
          });
        } catch (err) {
          alert("Backup file error: " + (err && err.message ? err.message : String(err)));
        }
      });
    }
  }

  syncViewportAndScreenLift();
  refreshBestSellersAndSync(false);
  renderCategories();
  renderMenuGrid();
  renderCart();
  updateCustomerNameRequirementUI();
  updateActiveBadgeAndBanner();
  renderQrTogglePill();
  renderSavedPresetsManager();
  updateSheetsSyncUI();
  initThermalPrinterUI();
  initSafetyAndSnapshotsUI();
  initCloudIntegration();
  scheduleSheetsSync(false);
  if (sheetsConfig.webhookUrl && navigator.onLine) {
    pullBestSellersFromGoogleSheet();
  }
})();
