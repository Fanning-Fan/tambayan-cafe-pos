// Tambayan Cafe - Phase 2 Real-Time Cloud Sync, Audio Chime & Image Helper
// Uses Firebase Compat SDK (Auth + Cloud Firestore) when configured, with seamless offline fallback.

(function () {
  const isMockPreview = (function () {
    try {
      return new URLSearchParams(window.location.search).get("mock") === "1";
    } catch (e) {
      return false;
    }
  })();
  const cfg = window.TAMBAYAN_FIREBASE_CONFIG || {};
  const isConfigured = Boolean(!isMockPreview && cfg.apiKey && cfg.projectId && window.firebase);

  let app = null;
  let auth = null;
  let db = null;
  let authListenerAttached = false;
  const authSubscribers = [];
  const isCustomerMenuPage = /\/menu\.html$/i.test(window.location.pathname || "");

  function notifyAuthSubscribers(userObj) {
    authSubscribers.slice().forEach((cb) => {
      try {
        cb(userObj || null);
      } catch (e) {}
    });
  }

  function attachNativeAuthListener() {
    if (!auth || authListenerAttached) return;
    authListenerAttached = true;
    auth.onAuthStateChanged((user) => {
      notifyAuthSubscribers(user || null);
    });
  }

  if (isConfigured) {
    try {
      app = window.firebase.apps.length ? window.firebase.app() : window.firebase.initializeApp(cfg);
      auth = typeof window.firebase.auth === "function" ? window.firebase.auth() : null;
      if (auth) attachNativeAuthListener();
      db = window.firebase.firestore();
      // Auto-detect long polling so Philippine mobile data carriers (Smart/GOMO/Globe NATs) never hang WebChannel
      try {
        db.settings({ experimentalAutoDetectLongPolling: true, merge: true });
      } catch (sErr) {}
      // Enable IndexedDB offline persistence ONLY on the Staff POS tablet (never on customer QR phones,
      // where IndexedDB locks cause startup lag and can trap orders in local phone cache without reaching server!)
      if (!isCustomerMenuPage && auth) {
        db.enablePersistence({ synchronizeTabs: true }).catch(() => {});
      }
    } catch (err) {
      console.warn("Firebase init warning:", err);
    }
  }

  // Dynamically recover firebase-auth-compat.js if slow Wi-Fi or a Service Worker update missed it on initial boot
  function ensureAuthSdkReady() {
    if (auth) return Promise.resolve(auth);
    if (!isConfigured || !window.firebase) return Promise.resolve(null);
    if (typeof window.firebase.auth === "function") {
      try {
        if (!app) {
          app = window.firebase.apps.length ? window.firebase.app() : window.firebase.initializeApp(cfg);
        }
        auth = window.firebase.auth();
        if (window.TambayanCloud) window.TambayanCloud.auth = auth;
        attachNativeAuthListener();
        return Promise.resolve(auth);
      } catch (e) {}
    }
    return new Promise((resolve) => {
      const s = document.createElement("script");
      s.src = "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth-compat.js";
      const done = () => {
        try {
          if (window.firebase && typeof window.firebase.auth === "function") {
            if (!app) {
              app = window.firebase.apps.length ? window.firebase.app() : window.firebase.initializeApp(cfg);
            }
            auth = window.firebase.auth();
            if (window.TambayanCloud) window.TambayanCloud.auth = auth;
            attachNativeAuthListener();
          }
        } catch (e) {}
        resolve(auth);
      };
      s.onload = done;
      s.onerror = () => resolve(null);
      setTimeout(() => resolve(auth), 6000);
      document.head.appendChild(s);
    });
  }

  function classifyAuthError(err, charCount) {
    const code = String((err && err.code) || "");
    const msg = String((err && err.message) || "");
    if (
      code === "auth/wrong-password" ||
      code === "auth/invalid-credential" ||
      code === "auth/invalid-login-credentials" ||
      /INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND/i.test(msg)
    ) {
      const lenHint = typeof charCount === "number" ? ` (${charCount} chars entered — tap 👁 to check)` : "";
      const e = new Error(`Incorrect Staff PIN${lenHint}.`);
      e.code = code || "auth/invalid-credential";
      e.isWrongPin = true;
      return e;
    }
    if (code === "auth/too-many-requests" || /TOO_MANY_ATTEMPTS_TRY_LATER/i.test(msg)) {
      const e = new Error("Too many attempts — Firebase temporarily paused sign-in. Wait 1–2 minutes and try again.");
      e.code = "auth/too-many-requests";
      e.isRateLimit = true;
      return e;
    }
    if (
      code === "auth/network-request-failed" ||
      (typeof navigator !== "undefined" && navigator.onLine === false) ||
      /network|Failed to fetch|Load failed|NetworkError/i.test(msg)
    ) {
      const e = new Error("Tablet cannot reach Firebase Auth right now (check tablet Wi-Fi / internet connection).");
      e.code = "auth/network-request-failed";
      e.isNetwork = true;
      return e;
    }
    const e = new Error(`Sign-in error (${code || msg || "unknown"}). Try reloading the page.`);
    e.code = code || "auth/unknown";
    return e;
  }

  // Sign in with automatic fallback from IndexedDB (LOCAL) -> SESSION -> NONE when iPad/Android PWA IndexedDB is locked
  async function signInWithPersistenceFallback(authInst, email, cleanPin) {
    try {
      return await authInst.signInWithEmailAndPassword(email, cleanPin);
    } catch (firstErr) {
      const classified = classifyAuthError(firstErr, cleanPin.length);
      if (classified.isWrongPin || classified.isRateLimit || classified.isNetwork) {
        throw classified;
      }
      // Likely IndexedDB (firebaseLocalStorageDb) corruption/lock on iPad Safari or Android PWA — fallback to SESSION / NONE
      const Persistence =
        window.firebase &&
        window.firebase.auth &&
        window.firebase.auth.Auth &&
        window.firebase.auth.Auth.Persistence;
      if (Persistence) {
        for (const mode of [Persistence.SESSION, Persistence.NONE]) {
          if (!mode) continue;
          try {
            await authInst.setPersistence(mode);
            const res = await authInst.signInWithEmailAndPassword(email, cleanPin);
            if (res && res.user) notifyAuthSubscribers(res.user);
            return res;
          } catch (retryErr) {
            const retryClass = classifyAuthError(retryErr, cleanPin.length);
            if (retryClass.isWrongPin || retryClass.isRateLimit || retryClass.isNetwork) {
              throw retryClass;
            }
          }
        }
      }
      throw classified;
    }
  }

  // Direct REST verification fallback if Firebase Auth JS SDK script was blocked by ISP/cache
  async function verifyPinViaIdentityToolkitRest(email, cleanPin) {
    if (!cfg || !cfg.apiKey || typeof fetch !== "function") {
      throw new Error("Firebase Auth SDK did not load — check Wi-Fi and tap the version badge to reload.");
    }
    let res;
    try {
      res = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(cfg.apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password: cleanPin, returnSecureToken: true })
        }
      );
    } catch (netErr) {
      throw classifyAuthError({ code: "auth/network-request-failed", message: String(netErr) }, cleanPin.length);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg = (data && data.error && data.error.message) || `HTTP_${res.status}`;
      throw classifyAuthError({ code: "", message: errMsg }, cleanPin.length);
    }
    return {
      uid: data.localId || "staff_rest",
      email: data.email || email,
      _restVerified: true
    };
  }

  // Pleasant two-tone cafe bell chime using Web Audio API (no external audio files needed)
  let audioCtx = null;
  function unlockAudio() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
  }
  document.addEventListener("touchstart", unlockAudio, { once: true, passive: true });
  document.addEventListener("click", unlockAudio, { once: true, passive: true });

  function playChime(type) {
    try {
      unlockAudio();
      if (!audioCtx) return;
      const now = audioCtx.currentTime;
      const notes = type === "ready"
        ? [587.33, 880]
        : type === "cancelled"
        ? [523.25, 349.23]
        : [659.25, 880, 1046.5];
      notes.forEach((freq, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + idx * 0.13);
        gain.gain.setValueAtTime(0.001, now + idx * 0.13);
        gain.gain.exponentialRampToValueAtTime(0.22, now + idx * 0.13 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.13 + 0.45);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + idx * 0.13);
        osc.stop(now + idx * 0.13 + 0.48);
      });
    } catch (e) {}
  }

  // Compress uploaded GCash / QR Ph image to a crisp <60KB dataURL so slow Wi-Fi loads it instantly
  function compressImageFile(file, maxDim, quality) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read image file."));
      reader.onload = (ev) => {
        const img = new Image();
        img.onerror = () => reject(new Error("Invalid image format."));
        img.onload = () => {
          const limit = maxDim || 560;
          let w = img.width;
          let h = img.height;
          if (w > limit || h > limit) {
            if (w > h) {
              h = Math.round((h * limit) / w);
              w = limit;
            } else {
              w = Math.round((w * limit) / h);
              h = limit;
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL("image/jpeg", quality || 0.78));
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // Local salted hash cache so Staff PIN re-verification (Void / Unvoid) keeps working during brief Wi-Fi drops
  const PIN_HASH_KEY = "tambayan_staff_pin_hash_v1";

  async function computeSaltedPinHash(cleanPin) {
    const payload = "tambayan_staff_pin_v1::" + cleanPin;
    if (window.crypto && window.crypto.subtle && typeof TextEncoder !== "undefined") {
      try {
        const buf = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
        return "sha256:" + Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
      } catch (e) {}
    }
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < payload.length; i++) {
      const c = payload.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= c + i;
      h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    }
    return "fnv:" + h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
  }

  async function cacheVerifiedPinHash(cleanPin) {
    try {
      const digest = await computeSaltedPinHash(cleanPin);
      localStorage.setItem(PIN_HASH_KEY, digest);
    } catch (e) {}
  }

  async function verifyAgainstCachedPinHash(cleanPin) {
    let saved = "";
    try {
      saved = localStorage.getItem(PIN_HASH_KEY) || "";
    } catch (e) {}
    if (!saved) return null;
    const candidate = await computeSaltedPinHash(cleanPin);
    return candidate === saved;
  }

  // Generate unguessable order ID so public customers can read their own ticket without listing others
  function generateSecureOrderId() {
    const arr = new Uint8Array(8);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(arr);
    } else {
      for (let i = 0; i < 8; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    const hex = Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
    return `qr_${Date.now()}_${hex}`;
  }

  window.TambayanCloud = {
    isConfigured: Boolean(db),
    auth,
    db,
    playChime,
    compressImageFile,
    generateSecureOrderId,

    // Staff authentication via PIN (mapped to staff@tambayan.cafe)
    onStaffAuthChanged(cb) {
      if (typeof cb !== "function") return () => {};
      authSubscribers.push(cb);
      if (auth) {
        attachNativeAuthListener();
        if (auth.currentUser) {
          setTimeout(() => cb(auth.currentUser), 0);
        }
      } else {
        // Recover firebase-auth-compat.js in background if missing, while showing lock overlay initially
        cb(null);
        if (!isCustomerMenuPage && isConfigured) {
          ensureAuthSdkReady();
        }
      }
      return () => {
        const idx = authSubscribers.indexOf(cb);
        if (idx >= 0) authSubscribers.splice(idx, 1);
      };
    },

    async signInStaffWithPin(pin) {
      const cleanPin = String(pin || "").replace(/[\s\u200B-\u200D\uFEFF]+/g, "");
      if (!cleanPin) throw new Error("Please enter your Staff PIN.");
      const email = window.TAMBAYAN_STAFF_EMAIL || "staff@tambayan.cafe";

      const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
      const authInst = isOnline ? await ensureAuthSdkReady() : auth;

      if (authInst && isOnline) {
        try {
          const res = await signInWithPersistenceFallback(authInst, email, cleanPin);
          await cacheVerifiedPinHash(cleanPin);
          return res;
        } catch (sdkErr) {
          if (sdkErr && (sdkErr.isWrongPin || sdkErr.isRateLimit)) {
            throw sdkErr;
          }
          // If SDK failed due to browser storage/WebChannel quirk while internet works, try direct REST verification
          try {
            const restUser = await verifyPinViaIdentityToolkitRest(email, cleanPin);
            await cacheVerifiedPinHash(cleanPin);
            notifyAuthSubscribers(restUser);
            return { user: restUser };
          } catch (restErr) {
            if (restErr && (restErr.isWrongPin || restErr.isRateLimit)) {
              throw restErr;
            }
            // Fall through to offline cached hash check below if network is unreachable
          }
        }
      } else if (isOnline) {
        try {
          const restUser = await verifyPinViaIdentityToolkitRest(email, cleanPin);
          await cacheVerifiedPinHash(cleanPin);
          notifyAuthSubscribers(restUser);
          return { user: restUser };
        } catch (restErr) {
          if (restErr && (restErr.isWrongPin || restErr.isRateLimit)) {
            throw restErr;
          }
        }
      }

      // Offline fallback: allow unlocking local register if PIN matches previously verified hash on this tablet
      const offlineMatch = await verifyAgainstCachedPinHash(cleanPin);
      if (offlineMatch === true) {
        const offlineUser = { uid: "staff_offline", email, _offlineUnlocked: true };
        notifyAuthSubscribers(offlineUser);
        return { user: offlineUser };
      }
      if (offlineMatch === false) {
        throw classifyAuthError({ code: "auth/wrong-password" }, cleanPin.length);
      }
      throw new Error("Tablet has no internet connection right now (cannot reach Firebase Auth). Check tablet Wi-Fi / hotspot and try again.");
    },

    // Always re-verifies the Staff PIN fresh (even if tablet is already unlocked) for high-risk Void / Unvoid actions
    async verifyStaffPin(pin) {
      const cleanPin = String(pin || "").replace(/[\s\u200B-\u200D\uFEFF]+/g, "");
      if (!cleanPin) {
        throw new Error("Please enter your Staff PIN.");
      }

      if (isMockPreview) {
        const cachedMatch = await verifyAgainstCachedPinHash(cleanPin);
        if (cachedMatch === false) throw new Error("Incorrect Staff PIN.");
        if (cleanPin.length < 4) throw new Error("Incorrect Staff PIN.");
        return true;
      }

      const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
      const email = window.TAMBAYAN_STAFF_EMAIL || "staff@tambayan.cafe";

      if (isOnline) {
        const authInst = await ensureAuthSdkReady();
        if (authInst) {
          try {
            if (
              authInst.currentUser &&
              !authInst.currentUser._restVerified &&
              !authInst.currentUser._offlineUnlocked &&
              window.firebase &&
              window.firebase.auth &&
              window.firebase.auth.EmailAuthProvider
            ) {
              const cred = window.firebase.auth.EmailAuthProvider.credential(email, cleanPin);
              await authInst.currentUser.reauthenticateWithCredential(cred);
            } else {
              await signInWithPersistenceFallback(authInst, email, cleanPin);
            }
            await cacheVerifiedPinHash(cleanPin);
            return true;
          } catch (err) {
            const classified = err && (err.isWrongPin || err.isRateLimit || err.isNetwork)
              ? err
              : classifyAuthError(err, cleanPin.length);
            if (classified.isWrongPin || classified.isRateLimit) {
              throw classified;
            }
            // Non-credential SDK failure -> try direct IdentityToolkit REST check
          }
        }

        try {
          await verifyPinViaIdentityToolkitRest(email, cleanPin);
          await cacheVerifiedPinHash(cleanPin);
          return true;
        } catch (restErr) {
          if (restErr && (restErr.isWrongPin || restErr.isRateLimit)) {
            throw restErr;
          }
          // Fall through to cached offline hash verification if Wi-Fi has no internet
        }
      }

      const offlineMatch = await verifyAgainstCachedPinHash(cleanPin);
      if (offlineMatch === true) return true;
      if (offlineMatch === false) throw classifyAuthError({ code: "auth/wrong-password" }, cleanPin.length);
      throw new Error("Tablet has no internet connection right now — connect to Wi-Fi once to verify your Staff PIN.");
    },

    async signOutStaff() {
      if (auth) {
        await auth.signOut();
      } else {
        notifyAuthSubscribers(null);
      }
    },

    // Ensure initial Firestore config documents exist once Staff logs in
    async ensureInitialDocs(defaultMenu) {
      if (!db) return;
      const storeRef = db.collection("config").doc("store");
      const menuRef = db.collection("config").doc("menu");
      const pinRef = db.collection("config").doc("pin");

      const [storeSnap, menuSnap, pinSnap] = await Promise.all([
        storeRef.get(),
        menuRef.get(),
        pinRef.get()
      ]);

      const writes = [];
      if (!storeSnap.exists) {
        writes.push(
          storeRef.set({
            qrOrderingOpen: true,
            requirePin: false,
            requireCustomerName: true,
            ewalletLabel: "GCash / QR Ph",
            ewalletAccountName: "Tambayan Cafe",
            ewalletNumber: "",
            ewalletQrDataUrl: "",
            updatedAt: new Date().toISOString()
          })
        );
      }
      if (!menuSnap.exists && Array.isArray(defaultMenu)) {
        writes.push(
          menuRef.set({
            items: defaultMenu,
            updatedAt: new Date().toISOString()
          })
        );
      }
      if (!pinSnap.exists) {
        writes.push(pinRef.set({ code: "25" }));
      }
      if (writes.length) await Promise.all(writes);
    },

    listenStoreConfig(cb) {
      if (!db) return () => {};
      return db.collection("config").doc("store").onSnapshot(
        (snap) => cb(snap.exists ? snap.data() : null),
        () => {}
      );
    },

    async updateStoreConfig(patch) {
      if (!db) return;
      await db.collection("config").doc("store").set(
        Object.assign({}, patch, { updatedAt: new Date().toISOString() }),
        { merge: true }
      );
    },

    async getStandeePin() {
      if (!db) return "";
      const snap = await db.collection("config").doc("pin").get();
      return snap.exists ? snap.data().code || "" : "";
    },

    async setStandeePin(code) {
      if (!db) return;
      await db.collection("config").doc("pin").set({ code: String(code || "").trim() });
    },

    // Staff-only Google Sheets sync config (stored privately in Firestore config/sheets)
    listenSheetsConfig(cb) {
      if (!db) return () => {};
      return db.collection("config").doc("sheets").onSnapshot(
        (snap) => cb(snap.exists ? snap.data() : null),
        () => {}
      );
    },

    async saveSheetsConfig(cfgObj) {
      if (!db) return;
      await db.collection("config").doc("sheets").set(
        Object.assign({}, cfgObj, { updatedAt: new Date().toISOString() }),
        { merge: true }
      );
    },

    listenMenu(cb) {
      if (!db) return () => {};
      return db.collection("config").doc("menu").onSnapshot(
        (snap) => {
          if (snap.exists && Array.isArray(snap.data().items)) {
            cb(snap.data().items);
          }
        },
        () => {}
      );
    },

    async pushMenu(items) {
      if (!db) return;
      await db.collection("config").doc("menu").set({
        items,
        updatedAt: new Date().toISOString()
      });
    },

    // Staff: listen to orders across history (1500 covers multi-month history smoothly on iPad 2GB RAM)
    listenStaffOrders(cb) {
      if (!db) return () => {};
      return db
        .collection("orders")
        .orderBy("createdAt", "desc")
        .limit(1500)
        .onSnapshot(
          (snap) => {
            const list = [];
            snap.forEach((doc) => list.push(Object.assign({ id: doc.id }, doc.data())));
            cb(list);
          },
          (err) => console.warn("Orders listener error:", err)
        );
    },

    // Staff: dedicated ultra-fast listener exclusively for incoming QR orders (immune to phone clock skew or history size)
    listenIncomingQrOrders(cb) {
      if (!db) return () => {};
      return db
        .collection("orders")
        .where("status", "==", "pending_verification")
        .onSnapshot(
          (snap) => {
            const list = [];
            snap.forEach((doc) => list.push(Object.assign({ id: doc.id }, doc.data())));
            cb(list);
          },
          (err) => console.warn("Incoming QR listener error:", err)
        );
    },

    // Staff: explicit server pull for pending QR orders on iPad wake / periodic watchdog
    async fetchPendingQrOrdersFromServer() {
      if (!db) return [];
      const snap = await db
        .collection("orders")
        .where("status", "==", "pending_verification")
        .get({ source: "server" });
      const list = [];
      snap.forEach((doc) => list.push(Object.assign({ id: doc.id }, doc.data())));
      return list;
    },

    // Staff POS: write immediate receipt confirmation timestamp so customer's phone knows the counter iPad got it
    async ackIncomingOrder(orderId) {
      if (!db || !orderId) return;
      await db.collection("orders").doc(orderId).update({
        posReceivedAt: new Date().toISOString()
      });
    },

    async upsertOrder(order) {
      if (!db || !order || !order.id) return;
      const copy = Object.assign({}, order, { updatedAt: new Date().toISOString() });
      await db.collection("orders").doc(order.id).set(copy, { merge: true });
    },

    // Customer: submit new pending_verification QR order & strictly verify server commit before returning
    async submitCustomerOrder(orderPayload) {
      if (!db) throw new Error("Online ordering is currently unavailable.");
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error("Your phone is offline. Please turn on Mobile Data or Wi-Fi and try again.");
      }
      const id = orderPayload.id || generateSecureOrderId();
      const nowIso = new Date().toISOString();
      const docData = Object.assign({}, orderPayload, {
        id,
        source: "qr",
        status: "pending_verification",
        createdAt: nowIso
      });
      if (window.firebase && window.firebase.firestore && window.firebase.firestore.FieldValue) {
        docData.serverCreatedAt = window.firebase.firestore.FieldValue.serverTimestamp();
      }
      const docRef = db.collection("orders").doc(id);

      let timeoutId = null;
      const timeoutPromise = new Promise((_, reject) => {
        timeoutId = setTimeout(() => {
          reject(new Error("Connection timed out — weak mobile signal. Your cart is still saved; please tap Submit again or show your screen at the counter."));
        }, 12000);
      });

      try {
        await Promise.race([
          (async () => {
            await docRef.set(docData);
            // Force a direct read from Google's Firestore server to guarantee it isn't just sitting in a local buffer
            const serverSnap = await docRef.get({ source: "server" });
            if (!serverSnap.exists || serverSnap.metadata.fromCache || serverSnap.metadata.hasPendingWrites) {
              throw new Error("Server did not confirm receipt yet — please retry with stable signal.");
            }
          })(),
          timeoutPromise
        ]);
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }

      return Object.assign({}, docData, { createdAt: nowIso, id });
    },

    listenSingleOrder(orderId, cb) {
      if (!db || !orderId) return () => {};
      return db.collection("orders").doc(orderId).onSnapshot(
        { includeMetadataChanges: true },
        (snap) => {
          if (!snap.exists) {
            cb(null);
            return;
          }
          cb(
            Object.assign({ id: snap.id }, snap.data(), {
              _fromServer: !snap.metadata.fromCache && !snap.metadata.hasPendingWrites
            })
          );
        },
        () => {}
      );
    }
  };
})();
