// Tambayan Cafe - Stupid-Proof Admin Guard, High-Friction Safeguards & Saved State Rollback Engine
// Protects core menu, QR, sync & system settings from accidental taps or unauthorized edits,
// and captures automatic + manual State Snapshots so any major decision can be rolled back cleanly.

(function () {
  const IS_MOCK = Boolean(window.TAMBAYAN_IS_MOCK) || (function () {
    try {
      return new URLSearchParams(window.location.search).get("mock") === "1";
    } catch (e) {
      return false;
    }
  })();
  const KEY_PREFIX = IS_MOCK ? "tambayan_mock_" : "tambayan_";
  const SNAPSHOTS_KEY = KEY_PREFIX + "state_snapshots_v1";
  const MAX_UNPINNED_SNAPSHOTS = 22;
  const ADMIN_UNLOCK_DURATION_MS = 10 * 60 * 1000; // Auto-relocks after 10 minutes

  let snapshots = loadSnapshotsFromStorage();
  let adminUnlockedUntil = 0;
  let adminTickInterval = null;
  const adminListeners = [];

  // Modal active state
  let activeDangerOpts = null;
  let dangerCooldownLeft = 0;
  let dangerCooldownTimer = null;
  let dangerInFlight = false;

  let activeAdminUnlockCb = null;
  let activeAdminVerifyFn = null;
  let adminUnlockInFlight = false;

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function loadSnapshotsFromStorage() {
    try {
      const raw = localStorage.getItem(SNAPSHOTS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    return [];
  }

  function persistSnapshots() {
    // Keep all pinned checkpoints + most recent MAX_UNPINNED_SNAPSHOTS unpinned ones
    const pinnedList = snapshots.filter((s) => s && s.pinned);
    const unpinnedList = snapshots.filter((s) => s && !s.pinned).slice(0, MAX_UNPINNED_SNAPSHOTS);
    const combined = [...pinnedList, ...unpinnedList].sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
    snapshots = combined;

    try {
      localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(snapshots));
    } catch (quotaErr) {
      // If localStorage is tight, trim oldest unpinned auto snapshots gracefully
      if (unpinnedList.length > 6) {
        const trimmed = [...pinnedList, ...unpinnedList.slice(0, 8)].sort(
          (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );
        snapshots = trimmed;
        try {
          localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(snapshots));
        } catch (e) {}
      }
    }
  }

  function summarizeState(stateObj) {
    const items = Array.isArray(stateObj && stateObj.menuItems) ? stateObj.menuItems : [];
    const availCount = items.filter((m) => m && m.available !== false).length;
    const storeCfg = (stateObj && stateObj.storeConfig) || {};
    const customCats = Array.isArray(storeCfg.customCategories)
      ? storeCfg.customCategories.filter((c) => c && !c.deleted).length
      : 0;
    const presets = Array.isArray(storeCfg.addonPresets) ? storeCfg.addonPresets.length : 0;
    return {
      itemCount: items.length,
      availableCount: availCount,
      soldOutCount: Math.max(0, items.length - availCount),
      customCategoryCount: customCats,
      presetCount: presets,
      qrOrderingOpen: storeCfg.qrOrderingOpen !== false,
      requireCustomerName: storeCfg.requireCustomerName !== false
    };
  }

  function computeStateFingerprint(stateObj) {
    if (!stateObj) return "";
    return JSON.stringify({
      m: stateObj.menuItems || [],
      s: Object.assign({}, stateObj.storeConfig || {}, { bestSellers: undefined }),
      q: stateObj.qrUrl || "",
      p: stateObj.printerConfig || {},
      g: stateObj.sheetsConfig || {}
    });
  }

  function createSnapshot(opts) {
    if (!opts || !opts.state) return null;
    const cleanState = deepClone(opts.state);
    if (cleanState.storeConfig) {
      // Exclude transient computed bestSellers cache so diffs stay crisp
      delete cleanState.storeConfig.bestSellers;
    }

    const fp = computeStateFingerprint(cleanState);
    // Avoid duplicate consecutive auto-snapshots if literally nothing changed since the latest snapshot
    if (opts.kind === "auto" && snapshots.length > 0) {
      const latest = snapshots[0];
      if (latest && computeStateFingerprint(latest.state) === fp) {
        return latest;
      }
    }

    const entry = {
      id: "snap_" + Date.now() + "_" + Math.floor(Math.random() * 10000),
      createdAt: new Date().toISOString(),
      kind: opts.kind === "manual" ? "manual" : "auto",
      pinned: Boolean(opts.pinned),
      label: String(opts.label || (opts.kind === "manual" ? "Manual Checkpoint" : "Auto-Saved Safety State")).trim().slice(0, 90),
      summary: summarizeState(cleanState),
      state: cleanState
    };

    snapshots.unshift(entry);
    persistSnapshots();
    return entry;
  }

  function ensureBaselineSnapshot(currentState) {
    if (snapshots.length === 0 && currentState) {
      return createSnapshot({
        kind: "manual",
        pinned: true,
        label: "Initial Baseline State (Auto-Created)",
        state: currentState
      });
    }
    return snapshots[0] || null;
  }

  function listSnapshots() {
    return snapshots.slice();
  }

  function getSnapshotById(id) {
    return snapshots.find((s) => s && s.id === id) || null;
  }

  function togglePinSnapshot(id) {
    const target = getSnapshotById(id);
    if (!target) return null;
    target.pinned = !target.pinned;
    persistSnapshots();
    return target;
  }

  function deleteSnapshot(id) {
    snapshots = snapshots.filter((s) => s && s.id !== id);
    persistSnapshots();
  }

  function computeDiffAgainstCurrent(snapState, currentState) {
    if (!snapState || !currentState) {
      return { identical: false, badges: ["State snapshot"] };
    }
    const snapItems = Array.isArray(snapState.menuItems) ? snapState.menuItems : [];
    const currItems = Array.isArray(currentState.menuItems) ? currentState.menuItems : [];

    const snapById = new Map();
    snapItems.forEach((m) => { if (m && m.id) snapById.set(m.id, m); });
    const currById = new Map();
    currItems.forEach((m) => { if (m && m.id) currById.set(m.id, m); });

    let addedInSnap = 0;
    let removedInSnap = 0;
    let priceOrOptionDiffs = 0;
    let availDiffs = 0;

    snapById.forEach((sItem, id) => {
      const cItem = currById.get(id);
      if (!cItem) {
        addedInSnap += 1;
        return;
      }
      if (Boolean(sItem.available !== false) !== Boolean(cItem.available !== false)) {
        availDiffs += 1;
      }
      const sComparable = JSON.stringify({ n: sItem.name, p: sItem.price, c: sItem.category, m: sItem.modifiers, cm: sItem.customModifiers, b: sItem.badge, d: sItem.desc });
      const cComparable = JSON.stringify({ n: cItem.name, p: cItem.price, c: cItem.category, m: cItem.modifiers, cm: cItem.customModifiers, b: cItem.badge, d: cItem.desc });
      if (sComparable !== cComparable) {
        priceOrOptionDiffs += 1;
      }
    });

    currById.forEach((_, id) => {
      if (!snapById.has(id)) removedInSnap += 1;
    });

    const diffs = [];
    if (addedInSnap > 0) diffs.push(`Restores ${addedInSnap} deleted ${addedInSnap === 1 ? "item" : "items"}`);
    if (removedInSnap > 0) diffs.push(`Removes ${removedInSnap} newer ${removedInSnap === 1 ? "item" : "items"}`);
    if (priceOrOptionDiffs > 0) diffs.push(`${priceOrOptionDiffs} item price/option ${priceOrOptionDiffs === 1 ? "change" : "changes"}`);
    if (availDiffs > 0) diffs.push(`${availDiffs} Sold-Out status ${availDiffs === 1 ? "difference" : "differences"}`);

    const sPresets = ((snapState.storeConfig && snapState.storeConfig.addonPresets) || []).length;
    const cPresets = ((currentState.storeConfig && currentState.storeConfig.addonPresets) || []).length;
    if (sPresets !== cPresets) {
      diffs.push(`Quick add-ons: ${sPresets} (currently ${cPresets})`);
    }

    const sCats = JSON.stringify((snapState.storeConfig && snapState.storeConfig.customCategories) || []);
    const cCats = JSON.stringify((currentState.storeConfig && currentState.storeConfig.customCategories) || []);
    if (sCats !== cCats) {
      diffs.push("Custom categories differ");
    }

    const sCfgClean = Object.assign({}, snapState.storeConfig || {}, { bestSellers: undefined, addonPresets: undefined, customCategories: undefined });
    const cCfgClean = Object.assign({}, currentState.storeConfig || {}, { bestSellers: undefined, addonPresets: undefined, customCategories: undefined });
    if (
      JSON.stringify(sCfgClean) !== JSON.stringify(cCfgClean) ||
      JSON.stringify(snapState.printerConfig || {}) !== JSON.stringify(currentState.printerConfig || {}) ||
      String(snapState.qrUrl || "") !== String(currentState.qrUrl || "")
    ) {
      diffs.push("POS / Printer / QR settings differ");
    }

    return {
      identical: diffs.length === 0,
      diffs
    };
  }

  function exportFullBackupJson(currentState) {
    const payload = {
      schema: "tambayan_pos_state_backup_v1",
      exportedAt: new Date().toISOString(),
      appVersion: window.TAMBAYAN_APP_VERSION || "v1.41",
      currentState: deepClone(currentState),
      savedSnapshots: deepClone(snapshots.slice(0, 12))
    };
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: "application/json;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const yr = new Date().getFullYear();
    const mo = String(new Date().getMonth() + 1).padStart(2, "0");
    const da = String(new Date().getDate()).padStart(2, "0");
    const a = document.createElement("a");
    a.href = url;
    a.download = `tambayan-pos-state-backup-${yr}-${mo}-${da}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function parseFullBackupJson(rawText) {
    let parsed;
    try {
      parsed = JSON.parse(String(rawText || ""));
    } catch (e) {
      throw new Error("Selected file is not a valid JSON backup.");
    }
    const st = parsed && parsed.currentState ? parsed.currentState : parsed;
    if (!st || !Array.isArray(st.menuItems) || st.menuItems.length === 0) {
      throw new Error("Backup file does not contain a valid Tambayan POS menu & settings state.");
    }
    return {
      exportedAt: (parsed && parsed.exportedAt) || "",
      state: st,
      summary: summarizeState(st)
    };
  }

  // =========================================================================
  // 10-MINUTE AUTO-LOCKING ADMIN SESSION GUARD
  // =========================================================================
  function isAdminUnlocked() {
    return Date.now() < adminUnlockedUntil;
  }

  function getAdminRemainingSeconds() {
    if (!isAdminUnlocked()) return 0;
    return Math.max(0, Math.ceil((adminUnlockedUntil - Date.now()) / 1000));
  }

  function notifyAdminListeners() {
    const unlocked = isAdminUnlocked();
    const remSec = getAdminRemainingSeconds();
    adminListeners.forEach((fn) => {
      try { fn(unlocked, remSec); } catch (e) {}
    });
  }

  function unlockAdminSession(durationMs) {
    adminUnlockedUntil = Date.now() + (Number(durationMs) || ADMIN_UNLOCK_DURATION_MS);
    if (adminTickInterval) clearInterval(adminTickInterval);
    adminTickInterval = setInterval(() => {
      if (!isAdminUnlocked()) {
        adminUnlockedUntil = 0;
        clearInterval(adminTickInterval);
        adminTickInterval = null;
      }
      notifyAdminListeners();
    }, 1000);
    notifyAdminListeners();
  }

  function touchAdminActivity() {
    if (isAdminUnlocked()) {
      adminUnlockedUntil = Date.now() + ADMIN_UNLOCK_DURATION_MS;
    }
  }

  function lockAdminSession() {
    adminUnlockedUntil = 0;
    if (adminTickInterval) {
      clearInterval(adminTickInterval);
      adminTickInterval = null;
    }
    notifyAdminListeners();
  }

  function onAdminStateChange(fn) {
    if (typeof fn === "function") adminListeners.push(fn);
  }

  // Synchronously focus input inside user tap gesture (preserves iPadOS Home Screen keyboard fix!)
  function syncFocusInput(el) {
    if (!el) return;
    void el.offsetHeight;
    try {
      el.focus({ preventScroll: true });
    } catch (e) {
      el.focus();
    }
  }

  // =========================================================================
  // ADMIN UNLOCK MODAL & HIGH-FRICTION PROTECTED ACTION MODAL
  // =========================================================================
  function showAdminUnlockError(msg) {
    const errEl = document.getElementById("adminUnlockError");
    if (!errEl) return;
    if (msg) {
      errEl.textContent = "⚠️ " + msg;
      errEl.style.display = "block";
    } else {
      errEl.textContent = "";
      errEl.style.display = "none";
    }
  }

  function closeAdminUnlockModal() {
    adminUnlockInFlight = false;
    activeAdminUnlockCb = null;
    activeAdminVerifyFn = null;
    const modal = document.getElementById("adminUnlockModal");
    const inp = document.getElementById("adminUnlockPinInput");
    if (modal) modal.classList.remove("open");
    if (inp) {
      inp.value = "";
      inp.type = "password";
    }
    showAdminUnlockError("");
  }

  function requireAdminUnlock(verifyPinFn, actionLabel, onUnlocked) {
    if (isAdminUnlocked()) {
      touchAdminActivity();
      if (typeof onUnlocked === "function") onUnlocked();
      return;
    }
    const modal = document.getElementById("adminUnlockModal");
    const descEl = document.getElementById("adminUnlockActionDesc");
    const hintEl = document.getElementById("adminUnlockMockHint");
    const inp = document.getElementById("adminUnlockPinInput");
    const btn = document.getElementById("confirmAdminUnlockBtn");
    if (!modal || !inp || !btn) return;

    activeAdminVerifyFn = verifyPinFn;
    activeAdminUnlockCb = onUnlocked || null;
    adminUnlockInFlight = false;
    showAdminUnlockError("");

    if (descEl) {
      descEl.innerHTML = actionLabel
        ? `Enter your Staff / Owner PIN to authorize <strong>${escapeHtml(actionLabel)}</strong>. Admin edits auto-lock again after 10 minutes.`
        : `Enter your Staff / Owner PIN to unlock core menu &amp; system settings for 10 minutes.`;
    }
    if (hintEl) {
      hintEl.style.display = IS_MOCK ? "block" : "none";
    }

    inp.value = "";
    inp.type = "password";
    btn.disabled = false;
    btn.textContent = "🔓 Verify PIN & Unlock";

    modal.classList.add("open");
    syncFocusInput(inp);
  }

  async function submitAdminUnlockForm() {
    if (adminUnlockInFlight) return;
    const inp = document.getElementById("adminUnlockPinInput");
    const btn = document.getElementById("confirmAdminUnlockBtn");
    const pinVal = inp ? inp.value.trim() : "";
    if (!pinVal) {
      showAdminUnlockError("Please enter your Staff PIN.");
      syncFocusInput(inp);
      return;
    }

    adminUnlockInFlight = true;
    btn.disabled = true;
    btn.textContent = "🔐 Verifying...";
    try {
      if (typeof activeAdminVerifyFn === "function") {
        await activeAdminVerifyFn(pinVal);
      }
      const nextCb = activeAdminUnlockCb;
      closeAdminUnlockModal();
      unlockAdminSession(ADMIN_UNLOCK_DURATION_MS);
      if (typeof nextCb === "function") {
        nextCb();
      }
    } catch (err) {
      adminUnlockInFlight = false;
      btn.disabled = false;
      btn.textContent = "🔓 Verify PIN & Unlock";
      if (inp) inp.value = "";
      showAdminUnlockError(err && err.message ? err.message : "Incorrect Staff PIN.");
      syncFocusInput(inp);
    }
  }

  // High-Friction Protected Action Modal
  function showDangerModalError(msg) {
    const el = document.getElementById("dangerActionError");
    if (!el) return;
    if (msg) {
      el.textContent = "⚠️ " + msg;
      el.style.display = "block";
    } else {
      el.textContent = "";
      el.style.display = "none";
    }
  }

  function closeDangerModal() {
    if (dangerCooldownTimer) {
      clearInterval(dangerCooldownTimer);
      dangerCooldownTimer = null;
    }
    dangerCooldownLeft = 0;
    dangerInFlight = false;
    activeDangerOpts = null;

    const modal = document.getElementById("dangerActionModal");
    const wordInp = document.getElementById("dangerTypeWordInput");
    const chkInp = document.getElementById("dangerConfirmCheckbox");
    const pinInp = document.getElementById("dangerStaffPinInput");
    if (modal) modal.classList.remove("open");
    if (wordInp) wordInp.value = "";
    if (chkInp) chkInp.checked = false;
    if (pinInp) {
      pinInp.value = "";
      pinInp.type = "password";
    }
    showDangerModalError("");
  }

  function updateDangerConfirmButtonState() {
    const btn = document.getElementById("confirmDangerActionBtn");
    if (!btn || !activeDangerOpts || dangerInFlight) return;

    if (dangerCooldownLeft > 0) {
      btn.disabled = true;
      btn.textContent = `⏳ Safety Lock (${dangerCooldownLeft}s)...`;
      return;
    }

    const reqWord = activeDangerOpts.requireWord ? String(activeDangerOpts.requireWord).trim() : "";
    const typedWord = (document.getElementById("dangerTypeWordInput").value || "").trim();
    const wordOk = !reqWord || typedWord === reqWord;

    const needChk = Boolean(activeDangerOpts.checkboxText);
    const chkOk = !needChk || document.getElementById("dangerConfirmCheckbox").checked;

    const needPin = Boolean(activeDangerOpts.requirePin);
    const pinVal = (document.getElementById("dangerStaffPinInput").value || "").trim();
    const pinOk = !needPin || pinVal.length > 0;

    btn.disabled = !(wordOk && chkOk && pinOk);
    btn.textContent = activeDangerOpts.confirmLabel || "Confirm Action";
  }

  function confirmProtectedAction(opts) {
    if (!opts) return;
    closeDangerModal();
    activeDangerOpts = opts;

    const modal = document.getElementById("dangerActionModal");
    const head = document.getElementById("dangerActionModalHead");
    const titleEl = document.getElementById("dangerActionModalTitle");
    const summaryEl = document.getElementById("dangerActionSummaryBox");
    const calloutEl = document.getElementById("dangerActionCallout");
    const autoSnapNote = document.getElementById("dangerAutoSnapshotBadge");
    const wordWrap = document.getElementById("dangerTypeWordWrap");
    const wordPrompt = document.getElementById("dangerTypeWordPrompt");
    const wordInp = document.getElementById("dangerTypeWordInput");
    const chkWrap = document.getElementById("dangerConfirmCheckWrap");
    const chkInp = document.getElementById("dangerConfirmCheckbox");
    const chkTxt = document.getElementById("dangerConfirmCheckText");
    const pinWrap = document.getElementById("dangerPinWrap");
    const pinInp = document.getElementById("dangerStaffPinInput");
    const mockHint = document.getElementById("dangerPinMockHint");
    const cancelBtn = document.getElementById("cancelDangerActionBtn");
    const confirmBtn = document.getElementById("confirmDangerActionBtn");

    const tone = opts.tone || "danger"; // "danger" | "amber" | "green"
    head.classList.toggle("danger-head", tone === "danger");
    head.style.background = tone === "amber"
      ? "linear-gradient(135deg, #92400e 0%, #c26a0c 100%)"
      : tone === "green"
      ? "linear-gradient(135deg, #166534 0%, #1f7a46 100%)"
      : "";

    confirmBtn.style.background = tone === "danger" ? "var(--red)" : tone === "green" ? "var(--green)" : "";
    confirmBtn.style.borderColor = tone === "danger" ? "var(--red)" : tone === "green" ? "var(--green)" : "";

    titleEl.textContent = opts.title || "⚠️ Confirm Protected Action";
    summaryEl.innerHTML = opts.summaryHtml || "";
    summaryEl.style.display = opts.summaryHtml ? "block" : "none";

    if (opts.warningHtml) {
      calloutEl.innerHTML = opts.warningHtml;
      calloutEl.style.display = "flex";
    } else {
      calloutEl.style.display = "none";
    }

    if (autoSnapNote) {
      autoSnapNote.style.display = opts.willAutoSnapshot ? "flex" : "none";
    }

    if (opts.requireWord) {
      wordWrap.style.display = "block";
      wordPrompt.innerHTML = `To prevent accidental taps, type <strong>${escapeHtml(opts.requireWord)}</strong> in ALL CAPS below:`;
      wordInp.placeholder = `Type ${opts.requireWord}`;
      wordInp.value = "";
    } else {
      wordWrap.style.display = "none";
      wordInp.value = "";
    }

    if (opts.checkboxText) {
      chkWrap.style.display = "flex";
      chkInp.checked = false;
      chkTxt.textContent = opts.checkboxText;
    } else {
      chkWrap.style.display = "none";
      chkInp.checked = false;
    }

    if (opts.requirePin) {
      pinWrap.style.display = "block";
      pinInp.value = "";
      if (mockHint) mockHint.style.display = IS_MOCK ? "block" : "none";
    } else {
      pinWrap.style.display = "none";
      pinInp.value = "";
    }

    cancelBtn.textContent = opts.cancelLabel || "Cancel — Keep Safe";

    const cooldown = Math.max(0, Number(opts.cooldownSec) || 0);
    dangerCooldownLeft = cooldown;
    if (cooldown > 0) {
      dangerCooldownTimer = setInterval(() => {
        dangerCooldownLeft = Math.max(0, dangerCooldownLeft - 1);
        if (dangerCooldownLeft <= 0 && dangerCooldownTimer) {
          clearInterval(dangerCooldownTimer);
          dangerCooldownTimer = null;
        }
        updateDangerConfirmButtonState();
      }, 1000);
    }

    updateDangerConfirmButtonState();
    modal.classList.add("open");
  }

  async function executeDangerModalConfirm() {
    if (!activeDangerOpts || dangerInFlight || dangerCooldownLeft > 0) return;
    const opts = activeDangerOpts;
    const confirmBtn = document.getElementById("confirmDangerActionBtn");
    const wordInp = document.getElementById("dangerTypeWordInput");
    const chkInp = document.getElementById("dangerConfirmCheckbox");
    const pinInp = document.getElementById("dangerStaffPinInput");

    if (opts.requireWord && wordInp.value.trim() !== opts.requireWord) {
      showDangerModalError(`Please type "${opts.requireWord}" in capital letters to confirm.`);
      syncFocusInput(wordInp);
      return;
    }
    if (opts.checkboxText && !chkInp.checked) {
      showDangerModalError("Please check the confirmation box first.");
      return;
    }

    if (opts.requirePin) {
      const pinVal = pinInp.value.trim();
      if (!pinVal) {
        showDangerModalError("Please enter your Staff PIN to authorize this action.");
        syncFocusInput(pinInp);
        return;
      }
      dangerInFlight = true;
      confirmBtn.disabled = true;
      confirmBtn.textContent = "🔐 Verifying PIN...";
      try {
        if (typeof opts.verifyPinFn === "function") {
          await opts.verifyPinFn(pinVal);
        }
        unlockAdminSession(ADMIN_UNLOCK_DURATION_MS);
      } catch (pinErr) {
        dangerInFlight = false;
        pinInp.value = "";
        showDangerModalError(pinErr && pinErr.message ? pinErr.message : "Incorrect Staff PIN.");
        updateDangerConfirmButtonState();
        syncFocusInput(pinInp);
        return;
      }
    }

    dangerInFlight = true;
    confirmBtn.disabled = true;
    confirmBtn.textContent = "⏳ Applying...";
    try {
      await opts.onConfirm();
      closeDangerModal();
    } catch (err) {
      dangerInFlight = false;
      showDangerModalError(err && err.message ? err.message : String(err));
      updateDangerConfirmButtonState();
    }
  }

  function bindModalDomEvents() {
    const closeUnlock = document.getElementById("closeAdminUnlockModal");
    const cancelUnlock = document.getElementById("cancelAdminUnlockBtn");
    const unlockForm = document.getElementById("adminUnlockForm");
    const unlockInp = document.getElementById("adminUnlockPinInput");

    if (closeUnlock) closeUnlock.addEventListener("click", closeAdminUnlockModal);
    if (cancelUnlock) cancelUnlock.addEventListener("click", closeAdminUnlockModal);
    if (unlockInp) unlockInp.addEventListener("input", () => showAdminUnlockError(""));
    if (unlockForm) {
      unlockForm.addEventListener("submit", (ev) => {
        ev.preventDefault();
        submitAdminUnlockForm();
      });
    }

    const closeDanger = document.getElementById("closeDangerActionModal");
    const cancelDanger = document.getElementById("cancelDangerActionBtn");
    const confirmDanger = document.getElementById("confirmDangerActionBtn");
    if (closeDanger) closeDanger.addEventListener("click", closeDangerModal);
    if (cancelDanger) cancelDanger.addEventListener("click", closeDangerModal);
    if (confirmDanger) confirmDanger.addEventListener("click", executeDangerModalConfirm);

    ["dangerTypeWordInput", "dangerStaffPinInput"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener("input", () => {
          showDangerModalError("");
          updateDangerConfirmButtonState();
        });
        el.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") {
            ev.preventDefault();
            executeDangerModalConfirm();
          }
        });
      }
    });
    const chk = document.getElementById("dangerConfirmCheckbox");
    if (chk) {
      chk.addEventListener("change", () => {
        showDangerModalError("");
        updateDangerConfirmButtonState();
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindModalDomEvents);
  } else {
    bindModalDomEvents();
  }

  window.TambayanSafety = {
    IS_MOCK,
    ensureBaselineSnapshot,
    createSnapshot,
    listSnapshots,
    getSnapshotById,
    togglePinSnapshot,
    deleteSnapshot,
    summarizeState,
    computeDiffAgainstCurrent,
    exportFullBackupJson,
    parseFullBackupJson,
    isAdminUnlocked,
    getAdminRemainingSeconds,
    unlockAdminSession,
    lockAdminSession,
    touchAdminActivity,
    onAdminStateChange,
    requireAdminUnlock,
    confirmProtectedAction
  };
})();
