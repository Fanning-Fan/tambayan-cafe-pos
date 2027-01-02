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
    "49535343-fe7d-4ae5-8fa9-9fafd205e455", // Microchip / ISSC Transparent UART (most common in RP21 / PT-210!)
    "e7810a71-73ae-499d-8c15-faa9aef0c3f2", // Xprinter / Rongta / GOOJPRT BLE Printer
    "0000ff00-0000-1000-8000-00805f9b34fb", // JieLi / Generic 58mm BLE Printer
    "0000ffe0-0000-1000-8000-00805f9b34fb", // TI / HM-10 BLE Serial
    "0000ae30-0000-1000-8000-00805f9b34fb", // Portable Mini Thermal BLE
    "6e400001-b5a3-f393-e0a9-e50e24dcca9e", // Nordic UART Service (NUS)
    "0000fee7-0000-1000-8000-00805f9b34fb"  // WeChat / Mini Printer BLE
  ];

  const DEFAULT_CONFIG = {
    paperWidth: "58",            // "58" (ATP RP21: 32 chars, 384 dots) | "80" (48 chars, 576 dots)
    autoPrintMode: "off",        // "off" | "kitchen" | "receipt" | "both"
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
    // 1. Try known printer services first
    for (let i = 0; i < BLE_PRINTER_SERVICES.length; i++) {
      try {
        const svc = await server.getPrimaryService(BLE_PRINTER_SERVICES[i]);
        const chars = await svc.getCharacteristics();
        const writable = chars.find((c) => c.properties && (c.properties.writeWithoutResponse || c.properties.write));
        if (writable) return writable;
      } catch (e) {}
    }
    // 2. Fallback: inspect all primary services exposed by the printer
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
          ? "Apple disables direct Web Bluetooth in iPad Safari / Home Screen apps. Use 'Send to iPad Printer App' (with free Thermer or Express Thermal Print app), OR open this POS inside the free 'Bluefy' browser app for 1-tap direct Bluetooth!"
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
      throw new Error("Direct WebUSB is only available in Chrome / Edge on Windows, Mac, or Android OTG. You can also use '58mm System / USB Driver Print' below.");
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
          if (alt.interfaceClass === 7) break; // USB Printer class 7 preferred
        }
      }
      if (foundIface !== null) break;
    }

    if (foundIface === null || foundEp === null) {
      try { await device.close(); } catch (e) {}
      throw new Error("No USB bulk print endpoint found on selected device. Note: On Windows, if a printer driver claims USB, use '58mm System / USB Driver Print' or Zadig WinUSB.");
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

    // 1. Try active or reconnectable Bluetooth printer first
    if (btDevice && (!btCharacteristic || !(btDevice.gatt && btDevice.gatt.connected))) {
      await connectExistingBtDevice();
    }
    if (btDevice && btDevice.gatt && btDevice.gatt.connected && btCharacteristic) {
      // Chunk into 96-byte BLE packets with 18ms pacing so ATP RP21's BLE receive buffer never drops lines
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

    // 2. Try active WebUSB printer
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
  // 58MM / 80MM TEXT FORMATTING & STRUCTURED TICKET BUILDER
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

  function wrapTextLines(text, maxWidth, indentStr) {
    const clean = String(text || "").trim();
    if (!clean) return [];
    const indent = indentStr || "";
    const words = clean.split(/\s+/);
    const lines = [];
    let current = indent;
    const availFirst = maxWidth;
    const availNext = Math.max(8, maxWidth - indent.length);

    words.forEach((word, idx) => {
      const limit = lines.length === 0 ? availFirst : indent.length + availNext;
      const sep = current === indent ? "" : " ";
      if ((current + sep + word).length <= limit) {
        current = current + sep + word;
      } else {
        if (current.trim()) lines.push(current);
        if ((indent + word).length > maxWidth) {
          let rem = word;
          while (rem.length > 0) {
            const sliceLen = Math.max(4, maxWidth - indent.length);
            lines.push(indent + rem.slice(0, sliceLen));
            rem = rem.slice(sliceLen);
          }
          current = indent;
        } else {
          current = indent + word;
        }
      }
      if (idx === words.length - 1 && current.trim()) {
        lines.push(current);
      }
    });
    return lines;
  }

  function twoColumnLines(leftText, rightText, cols) {
    const right = String(rightText || "").trim();
    const left = String(leftText || "").trim();
    if (!right) return wrapTextLines(left, cols, "");
    const minGap = 1;
    const maxLeftFirst = cols - right.length - minGap;
    if (left.length <= maxLeftFirst) {
      const spaces = " ".repeat(Math.max(1, cols - left.length - right.length));
      return [left + spaces + right];
    }
    const wrapped = wrapTextLines(left, cols, "  ");
    if (wrapped.length === 0) return [right.padStart(cols, " ")];
    const last = wrapped[wrapped.length - 1];
    if (last.length + minGap + right.length <= cols) {
      wrapped[wrapped.length - 1] = last + " ".repeat(cols - last.length - right.length) + right;
    } else {
      wrapped.push(" ".repeat(Math.max(0, cols - right.length)) + right);
    }
    return wrapped;
  }

  // Structured line schema used identically across ESC/POS, 384px Canvas PNG, and 58mm HTML Print:
  // { kind: "text"|"hr"|"feed"|"cutgap", text, align: "left"|"center", bold, size: "normal"|"tall"|"big"|"small", invert }
  function buildKitchenLines(order, useVisualCurrency) {
    const cols = getCols();
    const lines = [];
    const ordNum = order && order.orderNumber ? `#${order.orderNumber}` : (order && order.isDraft ? "DRAFT" : "#NEW");
    const oType = String((order && order.orderType) || "Dine-In").toUpperCase();
    const cust = String((order && order.customerName) || "Walk-in").trim();
    const dt = formatOrderDateTime(order && order.createdAt);
    const channel = order && order.source === "qr" ? "QR Phone Order" : "Counter POS";
    const boxCount = (order && order.takeoutBoxes) || (order && order.takeoutFee ? Math.round(order.takeoutFee / BOX_UNIT_PRICE) : 0);

    lines.push({ kind: "text", text: "*** KITCHEN ORDER ***", align: "center", bold: true, size: "normal" });
    lines.push({ kind: "text", text: `${ordNum} - ${oType}`, align: "center", bold: true, size: "big", invert: oType === "TAKEOUT" });
    lines.push({ kind: "hr", char: "=" });
    lines.push({ kind: "text", text: `CUST: ${cust}`, align: "left", bold: true, size: "tall" });
    lines.push({ kind: "text", text: `${dt.timePart} | ${dt.datePart} (${channel})`, align: "left", bold: false, size: "normal" });

    if (oType === "TAKEOUT" && boxCount > 0) {
      lines.push({ kind: "text", text: `PACK: ${boxCount}x TAKEOUT BOX`, align: "left", bold: true, size: "normal" });
    }
    if (order && order.spotNote) {
      wrapTextLines(`SPOT: ${order.spotNote}`, cols, "  ").forEach((ln) =>
        lines.push({ kind: "text", text: ln, align: "left", bold: true, size: "normal" })
      );
    }
    if (order && order.customerNote) {
      wrapTextLines(`NOTE: ${order.customerNote}`, cols, "  ").forEach((ln) =>
        lines.push({ kind: "text", text: ln, align: "left", bold: true, size: "normal" })
      );
    }

    lines.push({ kind: "hr", char: "=" });

    const items = Array.isArray(order && order.items) ? order.items : [];
    let totalUnits = 0;
    items.forEach((it, idx) => {
      const qty = Math.max(1, Number(it.qty) || 1);
      totalUnits += qty;
      const itemSize = config.kitchenLargeItems !== false ? "tall" : "normal";
      wrapTextLines(`${qty}x ${it.name}`, cols, "   ").forEach((ln) => {
        lines.push({ kind: "text", text: ln, align: "left", bold: true, size: itemSize });
      });

      const mods = Array.isArray(it.mods) ? it.mods : [];
      mods.forEach((m) => {
        const cleanMod = stripPriceTagFromMod(m);
        if (!cleanMod) return;
        wrapTextLines(`  - ${cleanMod}`, cols, "    ").forEach((ln) => {
          lines.push({ kind: "text", text: ln, align: "left", bold: false, size: "normal" });
        });
      });

      if (it.note && String(it.note).trim()) {
        wrapTextLines(`  >> NOTE: ${String(it.note).trim()}`, cols, "     ").forEach((ln) => {
          lines.push({ kind: "text", text: ln, align: "left", bold: true, size: "normal" });
        });
      }

      if (idx < items.length - 1) {
        lines.push({ kind: "hr", char: "-" });
      }
    });

    lines.push({ kind: "hr", char: "=" });
    lines.push({ kind: "text", text: `TOTAL ITEMS TO PREP: ${totalUnits}`, align: "center", bold: true, size: "normal" });
    return lines;
  }

  function buildReceiptLines(order, useVisualCurrency) {
    const cols = getCols();
    const money = useVisualCurrency ? fmtVisualMoney : fmtAsciiMoney;
    const lines = [];
    const title = String(config.storeTitle || "TAMBAYAN CAFE").trim();
    const sub = String(config.storeSubtitle || "").trim();
    const headNote = String(config.storeHeaderNote || "").trim();
    const footer = String(config.receiptFooter || "Thank you for visiting Tambayan!").trim();

    const ordNum = order && order.orderNumber ? `#${order.orderNumber}` : (order && order.isDraft ? "DRAFT" : "#NEW");
    const oType = String((order && order.orderType) || "Dine-In");
    const cust = String((order && order.customerName) || "Walk-in").trim();
    const dt = formatOrderDateTime(order && order.createdAt);

    lines.push({ kind: "text", text: title, align: "center", bold: true, size: title.length <= Math.floor(cols / 2) ? "big" : "tall" });
    if (sub) {
      wrapTextLines(sub, cols, "").forEach((ln) =>
        lines.push({ kind: "text", text: ln, align: "center", bold: false, size: "normal" })
      );
    }
    if (headNote) {
      wrapTextLines(headNote, cols, "").forEach((ln) =>
        lines.push({ kind: "text", text: ln, align: "center", bold: false, size: "normal" })
      );
    }

    lines.push({ kind: "hr", char: "-" });
    twoColumnLines(`Order ${ordNum}`, `[${oType}]`, cols).forEach((ln) =>
      lines.push({ kind: "text", text: ln, align: "left", bold: true, size: "normal" })
    );
    wrapTextLines(`Customer: ${cust}`, cols, "  ").forEach((ln) =>
      lines.push({ kind: "text", text: ln, align: "left", bold: false, size: "normal" })
    );
    lines.push({ kind: "text", text: `Date: ${dt.full}`, align: "left", bold: false, size: "normal" });
    lines.push({ kind: "hr", char: "-" });

    const items = Array.isArray(order && order.items) ? order.items : [];
    let itemCount = 0;
    let calcSubtotal = 0;

    items.forEach((it) => {
      const qty = Math.max(1, Number(it.qty) || 1);
      const unit = Number(it.unitPrice) || 0;
      const lineTotal = qty * unit;
      itemCount += qty;
      calcSubtotal += lineTotal;

      twoColumnLines(`${qty}x ${it.name}`, money(lineTotal), cols).forEach((ln) => {
        lines.push({ kind: "text", text: ln, align: "left", bold: true, size: "normal" });
      });
      if (qty > 1) {
        lines.push({ kind: "text", text: `   ${qty} @ ${money(unit)}`, align: "left", bold: false, size: "normal" });
      }
      (it.mods || []).forEach((m) => {
        const modText = useVisualCurrency ? String(m) : toAsciiSafe(m);
        wrapTextLines(`   - ${modText}`, cols, "     ").forEach((ln) => {
          lines.push({ kind: "text", text: ln, align: "left", bold: false, size: "normal" });
        });
      });
      if (it.note && String(it.note).trim()) {
        wrapTextLines(`   * Note: ${String(it.note).trim()}`, cols, "     ").forEach((ln) => {
          lines.push({ kind: "text", text: ln, align: "left", bold: false, size: "normal" });
        });
      }
    });

    lines.push({ kind: "hr", char: "-" });

    const subtotal = typeof (order && order.subtotal) === "number" ? order.subtotal : calcSubtotal;
    const takeoutFee = Number(order && order.takeoutFee) || 0;
    const boxCount = (order && order.takeoutBoxes) || (takeoutFee ? Math.round(takeoutFee / BOX_UNIT_PRICE) : 0);
    const discount = Number(order && order.discount) || 0;
    const total = typeof (order && order.total) === "number" ? order.total : Math.max(0, subtotal + takeoutFee - discount);

    twoColumnLines(`Subtotal (${itemCount} ${itemCount === 1 ? "item" : "items"})`, money(subtotal), cols).forEach((ln) =>
      lines.push({ kind: "text", text: ln, align: "left", bold: false, size: "normal" })
    );
    if (takeoutFee > 0) {
      twoColumnLines(`Takeout Box (${boxCount}x${money(BOX_UNIT_PRICE)})`, `+${money(takeoutFee)}`, cols).forEach((ln) =>
        lines.push({ kind: "text", text: ln, align: "left", bold: false, size: "normal" })
      );
    }
    if (discount > 0) {
      twoColumnLines(discountLabelForOrder(order), `-${money(discount)}`, cols).forEach((ln) =>
        lines.push({ kind: "text", text: ln, align: "left", bold: false, size: "normal" })
      );
    }

    lines.push({ kind: "hr", char: "=" });
    twoColumnLines("TOTAL", money(total), cols).forEach((ln) =>
      lines.push({ kind: "text", text: ln, align: "left", bold: true, size: "tall" })
    );
    lines.push({ kind: "hr", char: "-" });

    const payMethod = String((order && order.paymentMethod) || "Cash");
    const payRef = String((order && order.paymentRef) || "").trim();
    twoColumnLines("Payment", payRef ? `${payMethod} (${payRef})` : payMethod, cols).forEach((ln) =>
      lines.push({ kind: "text", text: ln, align: "left", bold: false, size: "normal" })
    );

    if (payMethod === "Cash" && Number(order && order.cashTendered) > 0) {
      twoColumnLines("Cash Tendered", money(order.cashTendered), cols).forEach((ln) =>
        lines.push({ kind: "text", text: ln, align: "left", bold: false, size: "normal" })
      );
      twoColumnLines("Change", money(order.changeDue || 0), cols).forEach((ln) =>
        lines.push({ kind: "text", text: ln, align: "left", bold: true, size: "normal" })
      );
    }

    if (order && (order.status === "voided" || order.status === "declined")) {
      lines.push({ kind: "hr", char: "=" });
      lines.push({ kind: "text", text: "*** VOIDED ORDER ***", align: "center", bold: true, size: "tall" });
    }

    lines.push({ kind: "hr", char: "-" });
    if (footer) {
      wrapTextLines(footer, cols, "").forEach((ln) =>
        lines.push({ kind: "text", text: ln, align: "center", bold: false, size: "normal" })
      );
    }
    lines.push({ kind: "text", text: "Order Slip / Customer Copy", align: "center", bold: false, size: "small" });

    return lines;
  }

  function buildStructuredDocument(order, mode, useVisualCurrency) {
    const cleanMode = mode === "kitchen" || mode === "receipt" || mode === "both" ? mode : "both";
    if (cleanMode === "kitchen") {
      return { sections: [{ type: "kitchen", lines: buildKitchenLines(order, useVisualCurrency) }] };
    }
    if (cleanMode === "receipt") {
      return { sections: [{ type: "receipt", lines: buildReceiptLines(order, useVisualCurrency) }] };
    }
    return {
      sections: [
        { type: "receipt", lines: buildReceiptLines(order, useVisualCurrency) },
        { type: "kitchen", lines: buildKitchenLines(order, useVisualCurrency) }
      ]
    };
  }

  // =========================================================================
  // 1. ESC/POS BINARY ENCODER (FOR ATP RP21 BLUETOOTH / USB / RAWBT)
  // =========================================================================
  function buildEscPosBytes(order, mode) {
    const cols = getCols();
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

    // ESC @ (Initialize printer) + ESC 2 (Default line spacing)
    pushBytes(0x1b, 0x40);
    pushBytes(0x1b, 0x32);

    doc.sections.forEach((sec, secIdx) => {
      sec.lines.forEach((ln) => {
        if (ln.kind === "hr") {
          pushBytes(0x1b, 0x61, 0x00); // Left
          pushBytes(0x1b, 0x45, 0x00); // Bold off
          pushBytes(0x1d, 0x21, 0x00); // Normal size
          pushBytes(0x1d, 0x42, 0x00); // Invert off
          pushAsciiLine((ln.char || "-").repeat(cols));
          return;
        }
        if (ln.kind === "text") {
          const alignByte = ln.align === "center" ? 0x01 : ln.align === "right" ? 0x02 : 0x00;
          pushBytes(0x1b, 0x61, alignByte);
          pushBytes(0x1b, 0x45, ln.bold ? 0x01 : 0x00);

          let textToPrint = toAsciiSafe(ln.text);
          if (ln.size === "big") {
            const halfCols = Math.floor(cols / 2);
            if (textToPrint.length <= halfCols) {
              pushBytes(0x1d, 0x21, 0x11); // Double width + double height
            } else {
              pushBytes(0x1d, 0x21, 0x01); // Double height (fits full 32 chars!)
            }
          } else if (ln.size === "tall") {
            pushBytes(0x1d, 0x21, 0x01);   // Double height, standard 32-col width
          } else {
            pushBytes(0x1d, 0x21, 0x00);   // Standard Font A (12x24, 32 cols on 58mm)
          }

          if (ln.invert) {
            pushBytes(0x1d, 0x42, 0x01);
            pushAsciiLine(` ${textToPrint} `);
            pushBytes(0x1d, 0x42, 0x00);
          } else {
            pushAsciiLine(textToPrint);
          }
        }
      });

      // Reset styles after section
      pushBytes(0x1d, 0x21, 0x00, 0x1b, 0x45, 0x00, 0x1d, 0x42, 0x00, 0x1b, 0x61, 0x01);

      if (secIdx < doc.sections.length - 1) {
        // Feed tear gap between Customer Receipt and Kitchen Order Slip!
        pushAsciiLine("");
        pushAsciiLine("");
        pushAsciiLine("- - - TEAR FOR KITCHEN - - -");
        pushAsciiLine("");
        pushAsciiLine("");
      }
    });

    // Feed blank lines so ATP RP21 manual tear bar clears the bottom text cleanly
    const feedCount = Math.max(1, Math.min(8, Number(config.feedLines) || 4));
    for (let f = 0; f < feedCount; f++) {
      out.push(0x0a);
    }
    // Partial cut command (harmless no-op on manual-tear RP21, auto-cuts if ever plugged into an 80mm cutter printer)
    pushBytes(0x1d, 0x56, 0x42, 0x00);

    return new Uint8Array(out);
  }

  // =========================================================================
  // 2. 384PX MONOCHROME THERMAL CANVAS PNG (FOR iPAD SHARE SHEET -> THERMER)
  // =========================================================================
  function renderThermalCanvas(order, mode) {
    const dotWidth = config.paperWidth === "80" ? 576 : 384; // Exact 203 DPI thermal head dot width!
    const cols = getCols();
    const doc = buildStructuredDocument(order, mode, true);
    const padX = 10;
    const monoStack = '"SFMono-Regular", Consolas, "Liberation Mono", Menlo, Courier, monospace';
    const baseFontPx = Math.floor((dotWidth - padX * 2) / (cols * 0.61)); // ~19px on 384px 58mm roll

    const drawOps = [];
    let y = 16;

    doc.sections.forEach((sec, secIdx) => {
      sec.lines.forEach((ln) => {
        if (ln.kind === "hr") {
          const isDouble = ln.char === "=";
          drawOps.push({ type: "hr", y: y + 6, double: isDouble });
          y += isDouble ? 15 : 12;
          return;
        }
        if (ln.kind === "text") {
          const isBig = ln.size === "big";
          const isTall = ln.size === "tall";
          const isSmall = ln.size === "small";
          const fontPx = isBig ? Math.round(baseFontPx * 1.45) : isTall ? Math.round(baseFontPx * 1.18) : isSmall ? Math.round(baseFontPx * 0.85) : baseFontPx;
          const lineH = Math.round(fontPx * (isBig || isTall ? 1.38 : 1.3));
          drawOps.push({
            type: "text",
            text: ln.text,
            align: ln.align || "left",
            bold: Boolean(ln.bold || isBig || isTall),
            invert: Boolean(ln.invert),
            fontPx,
            y,
            lineH
          });
          y += lineH;
        }
      });

      if (secIdx < doc.sections.length - 1) {
        y += 18;
        drawOps.push({ type: "tear", y });
        y += 34;
      }
    });

    // Bottom tear feed margin
    const feedCount = Math.max(1, Math.min(8, Number(config.feedLines) || 4));
    y += 12 + feedCount * 14;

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
        ctx.lineWidth = op.double ? 2.2 : 1.4;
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
        ctx.fillRect(dotWidth / 2 - 74, op.y - 2, 148, 20);
        ctx.fillStyle = "#000000";
        ctx.font = `bold 13px ${monoStack}`;
        ctx.textAlign = "center";
        ctx.fillText("✂ TEAR FOR KITCHEN ✂", dotWidth / 2, op.y + 1);
        return;
      }
      if (op.type === "text") {
        const weight = op.bold ? "900" : "600";
        ctx.font = `${weight} ${op.fontPx}px ${monoStack}`;
        if (op.invert) {
          ctx.fillStyle = "#000000";
          ctx.fillRect(padX, op.y - 1, dotWidth - padX * 2, op.lineH);
          ctx.fillStyle = "#ffffff";
        } else {
          ctx.fillStyle = "#000000";
        }

        if (op.align === "center") {
          ctx.textAlign = "center";
          ctx.fillText(op.text, dotWidth / 2, op.y + 1, dotWidth - padX * 2);
        } else if (op.align === "right") {
          ctx.textAlign = "right";
          ctx.fillText(op.text, dotWidth - padX, op.y + 1, dotWidth - padX * 2);
        } else {
          ctx.textAlign = "left";
          ctx.fillText(op.text, padX, op.y + 1, dotWidth - padX * 2);
        }
      }
    });

    return canvas;
  }

  // Synchronous File builder from canvas so iPadOS 16.7 navigator.share() never loses user-gesture activation!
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

    // Fallback: download PNG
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
  // 3. 58MM HTML PREVIEW & BROWSER / USB SYSTEM PRINT RENDERER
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

    const sectionsHtml = doc.sections.map((sec, secIdx) => {
      const inner = sec.lines.map((ln) => {
        if (ln.kind === "hr") {
          return `<div class="tp-hr ${ln.char === "=" ? "tp-hr-double" : ""}"></div>`;
        }
        const cls = [
          "tp-line",
          `tp-align-${ln.align || "left"}`,
          ln.bold ? "tp-bold" : "",
          ln.size ? `tp-size-${ln.size}` : "",
          ln.invert ? "tp-invert" : ""
        ].filter(Boolean).join(" ");
        return `<div class="${cls}">${escapeHtml(ln.text)}</div>`;
      }).join("");

      const tearDivider = secIdx < doc.sections.length - 1
        ? (forSystemPrint
            ? `<div class="tp-system-pagebreak">✂ - - - TEAR FOR KITCHEN - - - ✂</div>`
            : `<div class="tp-tear-divider"><span>✂ TEAR FOR KITCHEN ✂</span></div>`)
        : "";

      return `<div class="tp-slip-section">${inner}</div>${tearDivider}`;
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
      customerName: "Test Print (RP21)",
      orderType: "Takeout",
      customerNote: "58mm ATP RP21 alignment check",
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
