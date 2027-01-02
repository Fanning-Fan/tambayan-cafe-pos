// Tambayan Cafe - 58mm Thermal Receipt & Kitchen Order Slip Engine
// Optimized for ATP RP21 58mm USB + Bluetooth Thermal Receipt Printer (57x30mm / 57x50mm rolls, 48mm print width, 32 cols)
// Works across iPad (Home Screen Share-to-Printer + Bluefy BLE + AirPrint), Android (Direct Web Bluetooth + RawBT), & Windows (Bluetooth + WebUSB + 58mm System Driver)

(function () {
  const IS_MOCK = Boolean(window.TAMBAYAN_IS_MOCK);
  const STORAGE_KEY = (IS_MOCK ? "tambayan_mock_" : "tambayan_") + "printer_cfg_v1";
  const BOX_UNIT_PRICE = window.TAMBAYAN_TAKEOUT_BOX_FEE || 10;

  // Common BLE UART / ESC-POS GATT Service UUIDs used by ATP RP21, PT-210, ISSC, Rongta, Xprinter, GOOJPRT, JieLi & Nordic chips
  const BLE_PRINTER_SERVICES = [
    "000018f0-0000-1000-8000-00805f9b34fb", // Standard BLE POS Printer Service
    "49535343-fe7d-4ae5-8fa9-9fafd205e455", // Microchip / ISSC Transparent UART (most common in RP21 / PT-210)
    "e7810a71-73ae-499d-8c15-faa9aef0c3f2", // Xprinter / Rongta / GOOJPRT BLE Printer
    "0000ff00-0000-1000-8000-00805f9b34fb", // JieLi / Generic 58mm BLE Printer
    "0000ffe0-0000-1000-8000-00805f9b34fb", // TI / HM-10 BLE Serial
    "0000ae30-0000-1000-8000-00805f9b34fb", // Portable Mini Thermal BLE
    "6e400001-b5a3-f393-e0a9-e50e24dcca9e", // Nordic UART Service (NUS)
    "0000fee7-0000-1000-8000-00805f9b34fb"  // Mini Printer BLE
  ];

  const DEFAULT_CONFIG = {
    paperWidth: "58",            // "58" (ATP RP21: 32 chars, 384 dots) | "80" (48 chars, 576 dots)
    autoPrintMode: "off",        // "off" | "kitchen" | "receipt" | "both"
    lastModalMode: "both",       // Remembers staff's last picked choice in the Print Modal
    feedLines: 4,                // Extra blank feed lines so RP21 manual tear teeth never cut text
    storeTitle: "TAMBAYAN CAFE",
    storeSubtitle: "Coffee • Matcha • Wings • Meals",
    storeHeaderNote: "",
    receiptFooter: "Thank you for visiting Tambayan!",
    kitchenLargeItems: true,
    lastBtDeviceName: ""
  };

  let config = loadConfig();
  let btDevice = null;
  let btCharacteristic = null;
  let usbDevice = null;
  let usbInterfaceNumber = null;
  let usbEndpointNumber = null;
  let printInFlight = false;
  const statusListeners = [];

  function loadConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return Object.assign({}, DEFAULT_CONFIG, JSON.parse(raw));
    } catch (e) {}
    return Object.assign({}, DEFAULT_CONFIG);
  }

  function saveConfig(patch) {
    config = Object.assign({}, config, patch || {});
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch (e) {}
    notifyStatus();
    return Object.assign({}, config);
  }

  function getConfig() {
    return Object.assign({}, config);
  }

  function isIOSDevice() {
    const ua = navigator.userAgent || "";
    if (/iPad|iPhone|iPod/i.test(ua)) return true;
    if (navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1) return true;
    return false;
  }

  function isAndroidDevice() {
    return /Android/i.test(navigator.userAgent || "");
  }

  function isStandaloneMode() {
    try {
      if (window.navigator.standalone === true) return true;
      if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) return true;
    } catch (e) {}
    return false;
  }

  function canShareImageFiles() {
    try {
      if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function" || typeof File !== "function") {
        return false;
      }
      const testFile = new File([new Uint8Array([137, 80, 78, 71])], "test.png", { type: "image/png" });
      return navigator.canShare({ files: [testFile] });
    } catch (e) {
      return false;
    }
  }

  function getStatus() {
    const btConnected = Boolean(btDevice && btDevice.gatt && btDevice.gatt.connected && btCharacteristic);
    const usbConnected = Boolean(usbDevice && usbDevice.opened && usbEndpointNumber !== null);
    let transport = null;
    let deviceName = "";
    if (btConnected) {
      transport = "bluetooth";
      deviceName = btDevice.name || config.lastBtDeviceName || "RP21 Bluetooth";
    } else if (usbConnected) {
      transport = "usb";
      deviceName = usbDevice.productName || "RP21 USB Printer";
    }
    return {
      connected: btConnected || usbConnected,
      transport,
      deviceName,
      hasRememberedBtDevice: Boolean(btDevice),
      hasWebBluetooth: Boolean(navigator.bluetooth && typeof navigator.bluetooth.requestDevice === "function"),
      hasWebUSB: Boolean(navigator.usb && typeof navigator.usb.requestDevice === "function"),
      isIOS: isIOSDevice(),
      isAndroid: isAndroidDevice(),
      isStandalone: isStandaloneMode(),
      canShareFiles: canShareImageFiles()
    };
  }

  function onStatusChange(fn) {
    if (typeof fn === "function") statusListeners.push(fn);
  }

  function notifyStatus() {
    const st = getStatus();
    statusListeners.forEach((fn) => {
      try { fn(st); } catch (e) {}
    });
  }

  // =========================================================================
  // BLE & WebUSB HARDWARE TRANSPORT FOR ATP RP21 58MM PRINTER
  // =========================================================================
  async function discoverWritableBleCharacteristic(server) {
    for (let i = 0; i < BLE_PRINTER_SERVICES.length; i++) {
      try {
        const svc = await server.getPrimaryService(BLE_PRINTER_SERVICES[i]);
        const chars = await svc.getCharacteristics();
        const writable = chars.find((c) => c.properties && (c.properties.writeWithoutResponse || c.properties.write));
        if (writable) return writable;
      } catch (e) {}
    }
    if (typeof server.getPrimaryServices === "function") {
      const allSvcs = await server.getPrimaryServices();
      for (let i = 0; i < allSvcs.length; i++) {
        try {
          const chars = await allSvcs[i].getCharacteristics();
          const writable = chars.find((c) => c.properties && (c.properties.writeWithoutResponse || c.properties.write));
          if (writable) return writable;
        } catch (e) {}
      }
    }
    return null;
  }

  async function connectExistingBtDevice() {
    if (!btDevice || !btDevice.gatt) return false;
    try {
      const server = btDevice.gatt.connected ? btDevice.gatt : await btDevice.gatt.connect();
      const ch = await discoverWritableBleCharacteristic(server);
      if (!ch) return false;
      btCharacteristic = ch;
      notifyStatus();
      return true;
    } catch (e) {
      btCharacteristic = null;
      notifyStatus();
      return false;
    }
  }

  async function connectBluetooth() {
    if (!navigator.bluetooth || typeof navigator.bluetooth.requestDevice !== "function") {
      throw new Error(
        isIOSDevice()
          ? "Apple disables direct Web Bluetooth in iPad Safari / Home Screen apps. Tap 'Print via Printer App' (with free Thermer or Express Thermal Print app), OR open this POS inside the free 'Bluefy' browser app for 1-tap direct Bluetooth!"
          : "Web Bluetooth is not supported in this browser. Please use Google Chrome or Microsoft Edge."
      );
    }

    const device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: BLE_PRINTER_SERVICES
    });

    if (!device || !device.gatt) {
      throw new Error("Selected Bluetooth device does not support BLE GATT printing.");
    }

    device.addEventListener("gattserverdisconnected", () => {
      btCharacteristic = null;
      notifyStatus();
    });

    const server = await device.gatt.connect();
    const writable = await discoverWritableBleCharacteristic(server);
    if (!writable) {
      try { device.gatt.disconnect(); } catch (e) {}
      throw new Error("Connected to Bluetooth device, but no ESC/POS print channel was found. Make sure you selected the RP21 / Thermal Printer.");
    }

    btDevice = device;
    btCharacteristic = writable;
    if (device.name) {
      saveConfig({ lastBtDeviceName: device.name });
    } else {
      notifyStatus();
    }
    return getStatus();
  }

  async function connectUSB() {
    if (!navigator.usb || typeof navigator.usb.requestDevice !== "function") {
      throw new Error("Direct WebUSB is only available in Chrome / Edge on Windows, Mac, or Android OTG. You can also use 'Browser / USB Print' instead.");
    }

    const device = await navigator.usb.requestDevice({ filters: [] });
    await device.open();
    if (device.configuration === null) {
      await device.selectConfiguration(1);
    }

    let foundIface = null;
    let foundEp = null;
    const interfaces = (device.configuration && device.configuration.interfaces) || [];
    for (let i = 0; i < interfaces.length; i++) {
      const iface = interfaces[i];
      const alts = iface.alternates || [];
      for (let j = 0; j < alts.length; j++) {
        const alt = alts[j];
        const outEp = (alt.endpoints || []).find((ep) => ep.direction === "out" && ep.type === "bulk");
        if (outEp) {
          foundIface = iface.interfaceNumber;
          foundEp = outEp.endpointNumber;
          if (alt.interfaceClass === 7) break;
        }
      }
      if (foundIface !== null) break;
    }

    if (foundIface === null || foundEp === null) {
      try { await device.close(); } catch (e) {}
      throw new Error("No USB bulk print endpoint found on selected device.");
    }

    await device.claimInterface(foundIface);
    usbDevice = device;
    usbInterfaceNumber = foundIface;
    usbEndpointNumber = foundEp;
    notifyStatus();
    return getStatus();
  }

  async function disconnect() {
    if (btDevice && btDevice.gatt && btDevice.gatt.connected) {
      try { btDevice.gatt.disconnect(); } catch (e) {}
    }
    btCharacteristic = null;
    if (usbDevice && usbDevice.opened) {
      try {
        if (usbInterfaceNumber !== null) await usbDevice.releaseInterface(usbInterfaceNumber);
        await usbDevice.close();
      } catch (e) {}
    }
    usbDevice = null;
    usbInterfaceNumber = null;
    usbEndpointNumber = null;
    notifyStatus();
  }

  function sleepMs(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function writeRawEscPosBytes(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length === 0) return;

    if (btDevice && (!btCharacteristic || !(btDevice.gatt && btDevice.gatt.connected))) {
      await connectExistingBtDevice();
    }
    if (btDevice && btDevice.gatt && btDevice.gatt.connected && btCharacteristic) {
      const CHUNK_SIZE = 96;
      const canNoResp = Boolean(btCharacteristic.properties && btCharacteristic.properties.writeWithoutResponse && typeof btCharacteristic.writeValueWithoutResponse === "function");
      const canWithResp = Boolean(btCharacteristic.properties && btCharacteristic.properties.write);

      for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
        const slice = bytes.slice(offset, offset + CHUNK_SIZE);
        if (canWithResp && typeof btCharacteristic.writeValueWithResponse === "function") {
          await btCharacteristic.writeValueWithResponse(slice);
        } else if (canNoResp) {
          await btCharacteristic.writeValueWithoutResponse(slice);
          await sleepMs(18);
        } else {
          await btCharacteristic.writeValue(slice);
          await sleepMs(14);
        }
      }
      return "bluetooth";
    }

    if (usbDevice && usbDevice.opened && usbEndpointNumber !== null) {
      const CHUNK_SIZE = 512;
      for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
        const slice = bytes.slice(offset, offset + CHUNK_SIZE);
        await usbDevice.transferOut(usbEndpointNumber, slice);
      }
      return "usb";
    }

    throw new Error("No direct Bluetooth or USB thermal printer is connected yet.");
  }

  // =========================================================================
  // SEMANTIC TICKET DOCUMENT BUILDER (ZERO BORDER BLEED ACROSS HTML/PNG/ESCPOS)
  // =========================================================================
  function getCols() {
    return config.paperWidth === "80" ? 48 : 32;
  }

  function toAsciiSafe(str) {
    let s = String(str || "")
      .replace(/₱/g, "P")
      .replace(/[•·]/g, "-")
      .replace(/×/g, "x")
      .replace(/[—–]/g, "-")
      .replace(/[“”]/g, '"')
      .replace(/[‘’]/g, "'")
      .replace(/…/g, "...");
    if (typeof s.normalize === "function") {
      s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    }
    return s.replace(/[^\x20-\x7E]/g, "");
  }

  function fmtAsciiMoney(n) {
    const num = Number(n) || 0;
    const fixed = num % 1 === 0 ? String(Math.round(num)) : num.toFixed(2);
    return "P" + fixed.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  function fmtVisualMoney(n) {
    const num = Number(n) || 0;
    const fixed = num % 1 === 0 ? String(Math.round(num)) : num.toFixed(2);
    return "₱" + fixed.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  function stripPriceTagFromMod(modStr) {
    return String(modStr || "")
      .replace(/\s*\([+-]?(?:₱|P|PHP\s*)?\d+(?:\.\d+)?\)\s*$/i, "")
      .trim();
  }

  function formatOrderDateTime(iso) {
    const d = iso ? new Date(iso) : new Date();
    const valid = !isNaN(d.getTime()) ? d : new Date();
    const datePart = valid.toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric" });
    const timePart = valid.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
    return { datePart, timePart, full: `${datePart} ${timePart}` };
  }

  function discountLabelForOrder(ord) {
    const dt = ord && ord.discountType;
    if (dt === "sc_pwd") return "Discount (SC/PWD 20%)";
    if (dt === "promo10") return "Discount (Promo 10%)";
    return "Discount";
  }

  function wrapFixedCols(text, maxWidth, indentStr) {
    const clean = String(text || "").trim();
    if (!clean) return [];
    const indent = indentStr || "";
    const words = clean.split(/\s+/);
    const lines = [];
    let current = "";

    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      const prefix = lines.length === 0 ? "" : indent;
      const limit = maxWidth;
      const candidate = current ? `${current} ${word}` : `${prefix}${word}`;
      if (candidate.length <= limit) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        const nextPrefix = lines.length === 0 ? "" : indent;
        if ((nextPrefix + word).length > limit) {
          let rem = word;
          while (rem.length > 0) {
            const pfx = lines.length === 0 ? "" : indent;
            const take = Math.max(4, limit - pfx.length);
            lines.push(pfx + rem.slice(0, take));
            rem = rem.slice(take);
          }
          current = "";
        } else {
          current = nextPrefix + word;
        }
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  function twoColumnFixedCols(leftText, rightText, cols) {
    const right = String(rightText || "").trim();
    const left = String(leftText || "").trim();
    if (!right) return wrapFixedCols(left, cols, "");
    const minGap = 1;
    if (left.length + minGap + right.length <= cols) {
      return [left + " ".repeat(cols - left.length - right.length) + right];
    }
    const wrapped = wrapFixedCols(left, cols, "  ");
    if (wrapped.length === 0) return [right.padStart(cols, " ")];
    const last = wrapped[wrapped.length - 1];
    if (last.length + minGap + right.length <= cols) {
      wrapped[wrapped.length - 1] = last + " ".repeat(cols - last.length - right.length) + right;
    } else {
      wrapped.push(" ".repeat(Math.max(0, cols - right.length)) + right);
    }
    return wrapped;
  }

  // Semantic node types:
  // - { kind: "text", text, align: "left"|"center", bold, size: "normal"|"tall"|"big"|"small", invert, indent: 0|1|2 }
  // - { kind: "row", left, right, bold, size: "normal"|"tall" }
  // - { kind: "hr", char: "-"|"=" }
  function buildKitchenNodes(order) {
    const nodes = [];
    const ordNum = order && order.orderNumber ? `#${order.orderNumber}` : (order && order.isDraft ? "DRAFT" : "#NEW");
    const oType = String((order && order.orderType) || "Dine-In").toUpperCase();
    const cust = String((order && order.customerName) || "Walk-in").trim();
    const dt = formatOrderDateTime(order && order.createdAt);
    const channel = order && order.source === "qr" ? "QR Phone" : "Counter";
    const boxCount = (order && order.takeoutBoxes) || (order && order.takeoutFee ? Math.round(order.takeoutFee / BOX_UNIT_PRICE) : 0);

    nodes.push({ kind: "text", text: "KITCHEN ORDER SLIP", align: "center", bold: true, size: "normal" });
    nodes.push({ kind: "text", text: `${ordNum} • ${oType}`, align: "center", bold: true, size: "big", invert: oType === "TAKEOUT" });
    nodes.push({ kind: "hr", char: "=" });
    nodes.push({ kind: "text", text: `Customer: ${cust}`, align: "left", bold: true, size: "tall" });
    nodes.push({ kind: "row", left: `${dt.timePart} (${dt.datePart})`, right: channel, bold: false, size: "small" });

    if (oType === "TAKEOUT" && boxCount > 0) {
      nodes.push({ kind: "text", text: `PACK IN: ${boxCount}x TAKEOUT BOX`, align: "left", bold: true, size: "normal" });
    }
    if (order && order.spotNote) {
      nodes.push({ kind: "text", text: `SPOT: ${order.spotNote}`, align: "left", bold: true, size: "normal" });
    }
    if (order && order.customerNote) {
      nodes.push({ kind: "text", text: `NOTE: ${order.customerNote}`, align: "left", bold: true, size: "normal" });
    }

    nodes.push({ kind: "hr", char: "=" });

    const items = Array.isArray(order && order.items) ? order.items : [];
    let totalUnits = 0;
    items.forEach((it, idx) => {
      const qty = Math.max(1, Number(it.qty) || 1);
      totalUnits += qty;
      const itemSize = config.kitchenLargeItems !== false ? "tall" : "normal";
      nodes.push({ kind: "text", text: `${qty}x ${it.name}`, align: "left", bold: true, size: itemSize, indent: 0 });

      const mods = Array.isArray(it.mods) ? it.mods : [];
      mods.forEach((m) => {
        const cleanMod = stripPriceTagFromMod(m);
        if (!cleanMod) return;
        nodes.push({ kind: "text", text: `• ${cleanMod}`, align: "left", bold: false, size: "normal", indent: 1 });
      });

      if (it.note && String(it.note).trim()) {
        nodes.push({ kind: "text", text: `>> Note: ${String(it.note).trim()}`, align: "left", bold: true, size: "normal", indent: 1 });
      }

      if (idx < items.length - 1) {
        nodes.push({ kind: "hr", char: "-" });
      }
    });

    nodes.push({ kind: "hr", char: "=" });
    nodes.push({ kind: "row", left: "TOTAL ITEMS TO PREP", right: String(totalUnits), bold: true, size: "normal" });
    return nodes;
  }

  function buildReceiptNodes(order, useVisualCurrency) {
    const money = useVisualCurrency ? fmtVisualMoney : fmtAsciiMoney;
    const nodes = [];
    const title = String(config.storeTitle || "TAMBAYAN CAFE").trim();
    const sub = String(config.storeSubtitle || "").trim();
    const headNote = String(config.storeHeaderNote || "").trim();
    const footer = String(config.receiptFooter || "Thank you for visiting Tambayan!").trim();

    const ordNum = order && order.orderNumber ? `#${order.orderNumber}` : (order && order.isDraft ? "DRAFT" : "#NEW");
    const oType = String((order && order.orderType) || "Dine-In");
    const cust = String((order && order.customerName) || "Walk-in").trim();
    const dt = formatOrderDateTime(order && order.createdAt);

    nodes.push({ kind: "text", text: title, align: "center", bold: true, size: "big" });
    if (sub) {
      nodes.push({ kind: "text", text: sub, align: "center", bold: false, size: "small" });
    }
    if (headNote) {
      nodes.push({ kind: "text", text: headNote, align: "center", bold: false, size: "small" });
    }

    nodes.push({ kind: "hr", char: "-" });
    nodes.push({ kind: "row", left: `Order ${ordNum}`, right: oType, bold: true, size: "normal" });
    nodes.push({ kind: "text", text: `Customer: ${cust}`, align: "left", bold: false, size: "normal" });
    nodes.push({ kind: "text", text: `Date: ${dt.full}`, align: "left", bold: false, size: "small" });
    nodes.push({ kind: "hr", char: "-" });

    const items = Array.isArray(order && order.items) ? order.items : [];
    let itemCount = 0;
    let calcSubtotal = 0;

    items.forEach((it) => {
      const qty = Math.max(1, Number(it.qty) || 1);
      const unit = Number(it.unitPrice) || 0;
      const lineTotal = qty * unit;
      itemCount += qty;
      calcSubtotal += lineTotal;

      nodes.push({ kind: "row", left: `${qty}x ${it.name}`, right: money(lineTotal), bold: true, size: "normal" });
      if (qty > 1) {
        nodes.push({ kind: "text", text: `${qty} @ ${money(unit)} each`, align: "left", bold: false, size: "small", indent: 1 });
      }
      (it.mods || []).forEach((m) => {
        const modText = useVisualCurrency ? String(m) : toAsciiSafe(m);
        nodes.push({ kind: "text", text: `- ${modText}`, align: "left", bold: false, size: "small", indent: 1 });
      });
      if (it.note && String(it.note).trim()) {
        nodes.push({ kind: "text", text: `* Note: ${String(it.note).trim()}`, align: "left", bold: false, size: "small", indent: 1 });
      }
    });

    nodes.push({ kind: "hr", char: "-" });

    const subtotal = typeof (order && order.subtotal) === "number" ? order.subtotal : calcSubtotal;
    const takeoutFee = Number(order && order.takeoutFee) || 0;
    const boxCount = (order && order.takeoutBoxes) || (takeoutFee ? Math.round(takeoutFee / BOX_UNIT_PRICE) : 0);
    const discount = Number(order && order.discount) || 0;
    const total = typeof (order && order.total) === "number" ? order.total : Math.max(0, subtotal + takeoutFee - discount);

    nodes.push({ kind: "row", left: `Subtotal (${itemCount} ${itemCount === 1 ? "item" : "items"})`, right: money(subtotal), bold: false, size: "normal" });
    if (takeoutFee > 0) {
      nodes.push({ kind: "row", left: `Takeout Box (${boxCount}x${money(BOX_UNIT_PRICE)})`, right: `+${money(takeoutFee)}`, bold: false, size: "normal" });
    }
    if (discount > 0) {
      nodes.push({ kind: "row", left: discountLabelForOrder(order), right: `-${money(discount)}`, bold: false, size: "normal" });
    }

    nodes.push({ kind: "hr", char: "=" });
    nodes.push({ kind: "row", left: "TOTAL", right: money(total), bold: true, size: "tall" });
    nodes.push({ kind: "hr", char: "-" });

    const payMethod = String((order && order.paymentMethod) || "Cash");
    const payRef = String((order && order.paymentRef) || "").trim();
    nodes.push({ kind: "row", left: "Payment", right: payRef ? `${payMethod} (${payRef})` : payMethod, bold: false, size: "normal" });

    if (payMethod === "Cash" && Number(order && order.cashTendered) > 0) {
      nodes.push({ kind: "row", left: "Cash Tendered", right: money(order.cashTendered), bold: false, size: "normal" });
      nodes.push({ kind: "row", left: "Change", right: money(order.changeDue || 0), bold: true, size: "normal" });
    }

    if (order && (order.status === "voided" || order.status === "declined")) {
      nodes.push({ kind: "hr", char: "=" });
      nodes.push({ kind: "text", text: "*** VOIDED ORDER ***", align: "center", bold: true, size: "tall" });
    }

    nodes.push({ kind: "hr", char: "-" });
    if (footer) {
      nodes.push({ kind: "text", text: footer, align: "center", bold: false, size: "small" });
    }
    nodes.push({ kind: "text", text: "Customer Receipt Copy", align: "center", bold: false, size: "small" });

    return nodes;
  }

  function buildStructuredDocument(order, mode, useVisualCurrency) {
    const cleanMode = mode === "kitchen" || mode === "receipt" || mode === "both" ? mode : "both";
    if (cleanMode === "kitchen") {
      return { sections: [{ type: "kitchen", badge: "🍳 Kitchen Order Slip", nodes: buildKitchenNodes(order) }] };
    }
    if (cleanMode === "receipt") {
      return { sections: [{ type: "receipt", badge: "🧾 Customer Receipt", nodes: buildReceiptNodes(order, useVisualCurrency) }] };
    }
    return {
      sections: [
        { type: "receipt", badge: "🧾 Customer Receipt", nodes: buildReceiptNodes(order, useVisualCurrency) },
        { type: "kitchen", badge: "🍳 Kitchen Order Slip", nodes: buildKitchenNodes(order) }
      ]
    };
  }

  // =========================================================================
  // 1. ESC/POS BINARY ENCODER (FOR ATP RP21 BLUETOOTH / USB / RAWBT)
  // =========================================================================
  function buildEscPosBytes(order, mode) {
    const cols = getCols();
    const halfCols = Math.floor(cols / 2);
    const doc = buildStructuredDocument(order, mode, false);
    const out = [];
    const encoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;

    const pushBytes = (...arr) => {
      for (let i = 0; i < arr.length; i++) out.push(arr[i] & 0xff);
    };
    const pushAsciiLine = (str) => {
      const clean = toAsciiSafe(str);
      if (encoder) {
        const enc = encoder.encode(clean + "\n");
        for (let i = 0; i < enc.length; i++) out.push(enc[i]);
      } else {
        for (let i = 0; i < clean.length; i++) out.push(clean.charCodeAt(i) & 0x7f);
        out.push(0x0a);
      }
    };

    pushBytes(0x1b, 0x40); // ESC @ Init
    pushBytes(0x1b, 0x32); // ESC 2 Default line spacing

    doc.sections.forEach((sec, secIdx) => {
      sec.nodes.forEach((nd) => {
        if (nd.kind === "hr") {
          pushBytes(0x1b, 0x61, 0x00, 0x1b, 0x45, 0x00, 0x1d, 0x21, 0x00, 0x1d, 0x42, 0x00);
          pushAsciiLine((nd.char || "-").repeat(cols));
          return;
        }
        if (nd.kind === "row") {
          pushBytes(0x1b, 0x61, 0x00);
          pushBytes(0x1b, 0x45, nd.bold ? 0x01 : 0x00);
          pushBytes(0x1d, 0x21, nd.size === "tall" ? 0x01 : 0x00);
          twoColumnFixedCols(toAsciiSafe(nd.left), toAsciiSafe(nd.right), cols).forEach((ln) => pushAsciiLine(ln));
          return;
        }
        if (nd.kind === "text") {
          const alignByte = nd.align === "center" ? 0x01 : nd.align === "right" ? 0x02 : 0x00;
          pushBytes(0x1b, 0x61, alignByte);
          pushBytes(0x1b, 0x45, nd.bold ? 0x01 : 0x00);

          const indentPrefix = nd.indent === 2 ? "    " : nd.indent === 1 ? "  " : "";
          const rawAscii = indentPrefix + toAsciiSafe(nd.text);
          const padReserve = nd.invert ? 2 : 0;

          let useDoubleWidth = false;
          if (nd.size === "big" && rawAscii.length + padReserve <= halfCols) {
            useDoubleWidth = true;
            pushBytes(0x1d, 0x21, 0x11); // 2x width + 2x height
          } else if (nd.size === "big" || nd.size === "tall") {
            pushBytes(0x1d, 0x21, 0x01); // 2x height (full 32-col width)
          } else {
            pushBytes(0x1d, 0x21, 0x00); // Normal Font A (32-col width)
          }

          const maxCols = (useDoubleWidth ? halfCols : cols) - padReserve;
          const wrapped = wrapFixedCols(rawAscii, Math.max(8, maxCols), indentPrefix + (nd.align === "center" ? "" : "  "));
          wrapped.forEach((ln) => {
            if (nd.invert) {
              pushBytes(0x1d, 0x42, 0x01);
              pushAsciiLine(` ${ln} `);
              pushBytes(0x1d, 0x42, 0x00);
            } else {
              pushAsciiLine(ln);
            }
          });
        }
      });

      pushBytes(0x1d, 0x21, 0x00, 0x1b, 0x45, 0x00, 0x1d, 0x42, 0x00, 0x1b, 0x61, 0x01);

      if (secIdx < doc.sections.length - 1) {
        pushAsciiLine("");
        pushAsciiLine("");
        pushAsciiLine("- - - TEAR FOR KITCHEN - - -");
        pushAsciiLine("");
        pushAsciiLine("");
      }
    });

    const feedCount = Math.max(1, Math.min(8, Number(config.feedLines) || 4));
    for (let f = 0; f < feedCount; f++) {
      out.push(0x0a);
    }
    pushBytes(0x1d, 0x56, 0x42, 0x00);

    return new Uint8Array(out);
  }

  // =========================================================================
  // 2. 384PX PIXEL-MEASURED THERMAL CANVAS PNG (ZERO BORDER BLEED ON iPAD SHARE)
  // =========================================================================
  function wrapCanvasTextPx(ctx, text, maxPx) {
    const clean = String(text || "").trim();
    if (!clean) return [];
    const words = clean.split(/\s+/);
    const lines = [];
    let current = "";

    for (let i = 0; i < words.length; i++) {
      let word = words[i];
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxPx) {
        current = candidate;
      } else {
        if (current) {
          lines.push(current);
          current = "";
        }
        if (ctx.measureText(word).width <= maxPx) {
          current = word;
        } else {
          // Break ultra-long unbroken word cleanly by measured pixels
          let chunk = "";
          for (let c = 0; c < word.length; c++) {
            const nextChunk = chunk + word[c];
            if (ctx.measureText(nextChunk).width > maxPx && chunk) {
              lines.push(chunk);
              chunk = word[c];
            } else {
              chunk = nextChunk;
            }
          }
          current = chunk;
        }
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  function renderThermalCanvas(order, mode) {
    const dotWidth = config.paperWidth === "80" ? 576 : 384;
    const padX = 14;
    const innerW = dotWidth - padX * 2;
    const doc = buildStructuredDocument(order, mode, true);
    const fontStack = 'ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace';
    const basePx = config.paperWidth === "80" ? 20 : 18;

    const measureCanvas = document.createElement("canvas");
    const mCtx = measureCanvas.getContext("2d");

    const fontFor = (size, bold) => {
      const px = size === "big" ? Math.round(basePx * 1.32) : size === "tall" ? Math.round(basePx * 1.14) : size === "small" ? Math.round(basePx * 0.88) : basePx;
      const weight = bold || size === "big" || size === "tall" ? "800" : "600";
      return { px, lineH: Math.round(px * 1.34), css: `${weight} ${px}px ${fontStack}` };
    };

    const drawOps = [];
    let y = 18;

    doc.sections.forEach((sec, secIdx) => {
      sec.nodes.forEach((nd) => {
        if (nd.kind === "hr") {
          const isDouble = nd.char === "=";
          drawOps.push({ type: "hr", y: y + 6, double: isDouble });
          y += isDouble ? 15 : 13;
          return;
        }
        if (nd.kind === "row") {
          const f = fontFor(nd.size || "normal", nd.bold);
          mCtx.font = f.css;
          const rightTxt = String(nd.right || "").trim();
          const rightW = rightTxt ? Math.ceil(mCtx.measureText(rightTxt).width) + 12 : 0;
          const leftMaxW = Math.max(80, innerW - rightW);
          const leftLines = wrapCanvasTextPx(mCtx, nd.left || "", leftMaxW);
          if (leftLines.length === 0 && rightTxt) leftLines.push("");

          leftLines.forEach((ln, idx) => {
            drawOps.push({
              type: "rowLine",
              fontCss: f.css,
              left: ln,
              right: idx === 0 ? rightTxt : "",
              y
            });
            y += f.lineH;
          });
          return;
        }
        if (nd.kind === "text") {
          const f = fontFor(nd.size || "normal", nd.bold);
          mCtx.font = f.css;
          const indentPx = nd.indent === 2 ? 24 : nd.indent === 1 ? 14 : 0;
          const availW = Math.max(80, innerW - indentPx - (nd.invert ? 16 : 0));
          const wrapped = wrapCanvasTextPx(mCtx, nd.text || "", availW);
          wrapped.forEach((ln) => {
            drawOps.push({
              type: "textLine",
              fontCss: f.css,
              text: ln,
              align: nd.align || "left",
              invert: Boolean(nd.invert),
              indentPx,
              lineH: f.lineH,
              y
            });
            y += f.lineH + (nd.invert ? 4 : 0);
          });
        }
      });

      if (secIdx < doc.sections.length - 1) {
        y += 16;
        drawOps.push({ type: "tear", y });
        y += 34;
      }
    });

    const feedCount = Math.max(1, Math.min(8, Number(config.feedLines) || 4));
    y += 12 + feedCount * 12;

    const canvas = document.createElement("canvas");
    canvas.width = dotWidth;
    canvas.height = Math.max(120, Math.ceil(y));
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.textBaseline = "top";

    drawOps.forEach((op) => {
      if (op.type === "hr") {
        ctx.strokeStyle = "#000000";
        ctx.lineWidth = op.double ? 2.2 : 1.3;
        if (!op.double) ctx.setLineDash([5, 4]);
        else ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(padX, op.y);
        ctx.lineTo(dotWidth - padX, op.y);
        ctx.stroke();
        ctx.setLineDash([]);
        return;
      }
      if (op.type === "tear") {
        ctx.strokeStyle = "#000000";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.moveTo(0, op.y + 8);
        ctx.lineTo(dotWidth, op.y + 8);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(dotWidth / 2 - 78, op.y - 2, 156, 20);
        ctx.fillStyle = "#000000";
        ctx.font = `800 13px ${fontStack}`;
        ctx.textAlign = "center";
        ctx.fillText("✂ TEAR FOR KITCHEN ✂", dotWidth / 2, op.y + 1);
        return;
      }
      if (op.type === "rowLine") {
        ctx.font = op.fontCss;
        ctx.fillStyle = "#000000";
        if (op.left) {
          ctx.textAlign = "left";
          ctx.fillText(op.left, padX, op.y + 1);
        }
        if (op.right) {
          ctx.textAlign = "right";
          ctx.fillText(op.right, dotWidth - padX, op.y + 1);
        }
        return;
      }
      if (op.type === "textLine") {
        ctx.font = op.fontCss;
        if (op.invert) {
          ctx.fillStyle = "#000000";
          ctx.fillRect(padX, op.y, innerW, op.lineH + 2);
          ctx.fillStyle = "#ffffff";
        } else {
          ctx.fillStyle = "#000000";
        }
        if (op.align === "center") {
          ctx.textAlign = "center";
          ctx.fillText(op.text, dotWidth / 2, op.y + 2);
        } else if (op.align === "right") {
          ctx.textAlign = "right";
          ctx.fillText(op.text, dotWidth - padX, op.y + 1);
        } else {
          ctx.textAlign = "left";
          ctx.fillText(op.text, padX + (op.indentPx || 0), op.y + 1);
        }
      }
    });

    return canvas;
  }

  function canvasToPngFileSync(canvas, filename) {
    const dataUrl = canvas.toDataURL("image/png");
    const parts = dataUrl.split(",");
    const binStr = atob(parts[1] || "");
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    return new File([bytes], filename, { type: "image/png" });
  }

  async function shareThermalImage(order, mode) {
    const canvas = renderThermalCanvas(order, mode);
    const numTag = order && order.orderNumber ? `order-${order.orderNumber}` : "slip";
    const filename = `tambayan-${mode || "ticket"}-${numTag}.png`;

    if (canShareImageFiles()) {
      const pngFile = canvasToPngFileSync(canvas, filename);
      await navigator.share({
        title: `Tambayan ${mode === "kitchen" ? "Kitchen Slip" : mode === "receipt" ? "Receipt" : "Order Slips"}`,
        files: [pngFile]
      });
      return "shared";
    }

    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = filename;
    link.click();
    return "downloaded";
  }

  function sendViaAndroidRawBT(order, mode) {
    const bytes = buildEscPosBytes(order, mode);
    let binary = "";
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const b64 = btoa(binary);
    window.location.href = `rawbt:base64,${b64}`;
  }

  // =========================================================================
  // 3. FLEXBOX-BOUNDED 58MM HTML PREVIEW & BROWSER PRINT (ZERO BORDER BLEED)
  // =========================================================================
  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderPreviewHtml(order, mode, forSystemPrint) {
    const doc = buildStructuredDocument(order, mode, true);
    const widthCls = config.paperWidth === "80" ? "paper-80mm" : "paper-58mm";
    const showBadges = !forSystemPrint && doc.sections.length > 1;

    const sectionsHtml = doc.sections.map((sec, secIdx) => {
      const badgeHtml = showBadges
        ? `<div class="tp-section-tag">${escapeHtml(sec.badge)}</div>`
        : "";
      const inner = sec.nodes.map((nd) => {
        if (nd.kind === "hr") {
          return `<div class="tp-hr ${nd.char === "=" ? "tp-hr-double" : ""}"></div>`;
        }
        if (nd.kind === "row") {
          const rowCls = [
            "tp-row",
            nd.bold ? "tp-bold" : "",
            nd.size ? `tp-size-${nd.size}` : ""
          ].filter(Boolean).join(" ");
          return `<div class="${rowCls}">
            <span class="tp-row-left">${escapeHtml(nd.left)}</span>
            <span class="tp-row-right">${escapeHtml(nd.right)}</span>
          </div>`;
        }
        const cls = [
          "tp-line",
          `tp-align-${nd.align || "left"}`,
          nd.bold ? "tp-bold" : "",
          nd.size ? `tp-size-${nd.size}` : "",
          nd.invert ? "tp-invert" : "",
          nd.indent ? `tp-indent-${nd.indent}` : ""
        ].filter(Boolean).join(" ");
        return `<div class="${cls}">${escapeHtml(nd.text)}</div>`;
      }).join("");

      const tearDivider = secIdx < doc.sections.length - 1
        ? (forSystemPrint
            ? `<div class="tp-system-pagebreak">✂ - - - TEAR FOR KITCHEN - - - ✂</div>`
            : `<div class="tp-tear-divider"><span>✂ TEAR HERE FOR KITCHEN</span></div>`)
        : "";

      return `<div class="tp-slip-section">${badgeHtml}${inner}</div>${tearDivider}`;
    }).join("");

    return `<div class="tp-paper ${widthCls}">${sectionsHtml}</div>`;
  }

  function printViaSystem58mm(order, mode) {
    const area = document.getElementById("printableArea");
    if (!area) return;
    document.body.classList.add("printing-thermal-slip");
    area.classList.add("thermal-print-active");
    area.classList.toggle("thermal-80mm", config.paperWidth === "80");
    area.innerHTML = renderPreviewHtml(order, mode, true);

    const cleanup = () => {
      document.body.classList.remove("printing-thermal-slip");
      area.classList.remove("thermal-print-active", "thermal-80mm");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    window.print();
    setTimeout(cleanup, 4000);
  }

  function buildSampleTestOrder() {
    return {
      id: "test_rp21",
      source: "pos",
      orderNumber: 88,
      customerName: "Sample Order (RP21)",
      orderType: "Takeout",
      customerNote: "58mm thermal slip preview",
      takeoutBoxes: 1,
      takeoutFee: 10,
      subtotal: 308,
      discount: 0,
      discountType: "none",
      total: 318,
      paymentMethod: "Cash",
      cashTendered: 500,
      changeDue: 182,
      status: "preparing",
      createdAt: new Date().toISOString(),
      items: [
        {
          name: "Spanish Latte",
          qty: 1,
          unitPrice: 159,
          mods: ["Iced"],
          note: "Less sweet"
        },
        {
          name: "Wings Combo Meal",
          qty: 1,
          unitPrice: 149,
          mods: ["Garlic Parmesan Cheese", "Iced Lemon Tea"],
          note: ""
        }
      ]
    };
  }

  async function printDirectEscPos(order, mode) {
    if (printInFlight) return false;
    printInFlight = true;
    try {
      const bytes = buildEscPosBytes(order, mode);
      const usedTransport = await writeRawEscPosBytes(bytes);
      return usedTransport;
    } finally {
      printInFlight = false;
    }
  }

  window.TambayanPrinter = {
    getConfig,
    saveConfig,
    getStatus,
    onStatusChange,
    connectBluetooth,
    connectUSB,
    disconnect,
    buildEscPosBytes,
    renderPreviewHtml,
    renderThermalCanvas,
    shareThermalImage,
    sendViaAndroidRawBT,
    printViaSystem58mm,
    printDirectEscPos,
    buildSampleTestOrder
  };
})();
