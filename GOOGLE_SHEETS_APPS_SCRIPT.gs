/**
 * Tambayan Cafe POS — Live Google Sheets Auto-Sync Web App
 * Organizes & updates 3 formatted tabs automatically whenever the POS has Wi-Fi:
 *   1. Daily Summary
 *   2. Transactions (in-place updates by Order ID — edits & voids never duplicate rows!)
 *   3. Best Sellers
 */

const TAB_SUMMARY = "Daily Summary";
const TAB_TX = "Transactions";
const TAB_TOP = "Best Sellers";

const HEADER_BG = "#2C1A12";
const HEADER_FG = "#FAF6F0";
const PESO_FMT = "₱#,##0.00";

function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureTab_(ss, TAB_SUMMARY, [
    "Date",
    "Verified Orders",
    "Voided Orders",
    "Cash Sales (₱)",
    "GCash Sales (₱)",
    "Maya Sales (₱)",
    "Bank / Card (₱)",
    "Takeout Boxes",
    "Takeout Fees (₱)",
    "Discounts (₱)",
    "Total Net Revenue (₱)"
  ], [115, 120, 110, 130, 130, 125, 130, 115, 130, 120, 165]);

  ensureTab_(ss, TAB_TX, [
    "Date",
    "Time",
    "Order #",
    "Channel",
    "Customer Name",
    "Order Type",
    "Status",
    "Payment Method",
    "Payment Ref",
    "Items Ordered",
    "Items Subtotal (₱)",
    "Takeout Boxes",
    "Takeout Fee (₱)",
    "Discount (₱)",
    "Total Paid (₱)",
    "Last Synced",
    "Order ID"
  ], [105, 95, 80, 110, 150, 100, 110, 130, 115, 340, 135, 110, 125, 115, 135, 155, 190]);

  ensureTab_(ss, TAB_TOP, [
    "Rank",
    "Item Name",
    "Total Qty Sold",
    "Gross Item Sales (₱)"
  ], [70, 260, 130, 165]);

  const defaultSheet = ss.getSheetByName("Sheet1");
  if (defaultSheet && ss.getSheets().length > 1) {
    try { ss.deleteSheet(defaultSheet); } catch (err) {}
  }
}

function ensureTab_(ss, name, headers, widths) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  const hRange = sh.getRange(1, 1, 1, headers.length);
  hRange.setValues([headers]);
  hRange
    .setBackground(HEADER_BG)
    .setFontColor(HEADER_FG)
    .setFontWeight("bold")
    .setFontFamily("Arial")
    .setFontSize(10)
    .setVerticalAlignment("middle");
  sh.setRowHeight(1, 34);
  sh.setFrozenRows(1);
  if (widths && widths.length === headers.length) {
    for (let i = 0; i < widths.length; i++) {
      sh.setColumnWidth(i + 1, widths[i]);
    }
  }
  return sh;
}

function doGet() {
  setupSheets();
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true, service: "Tambayan Cafe Google Sheets Sync Ready" }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    setupSheets();
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    const requiredSecret = PropertiesService.getScriptProperties().getProperty("SYNC_SECRET") || "";
    if (requiredSecret && body.syncSecret !== requiredSecret) {
      return jsonOut_({ ok: false, error: "Invalid sync secret" });
    }

    const incomingOrders = Array.isArray(body.orders) ? body.orders : [];
    if (incomingOrders.length === 0) {
      return jsonOut_({ ok: true, synced: 0 });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const txSheet = ss.getSheetByName(TAB_TX);
    const lastRow = txSheet.getLastRow();

    // Load existing Transactions rows keyed by Order ID (Col 17)
    let existingValues = [];
    const idToRowIdx = {};
    if (lastRow >= 2) {
      existingValues = txSheet.getRange(2, 1, lastRow - 1, 17).getValues();
      for (let i = 0; i < existingValues.length; i++) {
        const oid = String(existingValues[i][16] || "").trim();
        if (oid) idToRowIdx[oid] = i;
      }
    }

    const nowStamp = Utilities.formatDate(new Date(), "Asia/Manila", "yyyy-MM-dd hh:mm a");

    incomingOrders.forEach(function (o) {
      if (!o || !o.id) return;
      if (o.status === "pending_verification" || o.status === "declined") return;

      const created = o.createdAt ? new Date(o.createdAt) : new Date();
      const dateStr = o.dateStr || Utilities.formatDate(created, "Asia/Manila", "yyyy-MM-dd");
      const timeStr = Utilities.formatDate(created, "Asia/Manila", "hh:mm a");
      const channel = o.source === "qr" ? "Phone QR" : "Counter POS";
      const statusUp = String(o.status || "preparing").toUpperCase();
      const itemsText = Array.isArray(o.items)
        ? o.items.map(function (it) {
            const qty = Number(it.qty) || 1;
            const lineRev = Math.round(qty * (Number(it.unitPrice) || 0) * 100) / 100;
            const mods = []
              .concat(it.mods || [])
              .concat(it.note ? ["Note: " + it.note] : [])
              .join(", ");
            return qty + "x " + (it.name || "Item") + (mods ? " (" + mods + ")" : "") + (lineRev > 0 ? " [₱" + lineRev + "]" : "");
          }).join("; ")
        : "";

      const boxes = Number(o.takeoutBoxes) || (o.takeoutFee ? Math.round(Number(o.takeoutFee) / 10) : 0);
      const rowArr = [
        dateStr,
        timeStr,
        o.orderNumber ? "#" + o.orderNumber : "-",
        channel,
        o.customerName || "Walk-in",
        o.orderType || "Dine-In",
        statusUp,
        o.paymentMethod || "Cash",
        o.paymentRef || "",
        itemsText,
        Number(o.subtotal) || 0,
        boxes,
        Number(o.takeoutFee) || 0,
        Number(o.discount) || 0,
        Number(o.total) || 0,
        nowStamp,
        String(o.id)
      ];

      if (idToRowIdx[o.id] !== undefined) {
        existingValues[idToRowIdx[o.id]] = rowArr;
      } else {
        idToRowIdx[o.id] = existingValues.length;
        existingValues.push(rowArr);
      }
    });

    // Sort Transactions newest first (Date desc, then Order ID / Time desc)
    existingValues.sort(function (a, b) {
      const da = String(a[0]);
      const db = String(b[0]);
      if (da !== db) return db.localeCompare(da);
      return String(b[16]).localeCompare(String(a[16]));
    });

    // Write Transactions back cleanly
    if (existingValues.length > 0) {
      const txRange = txSheet.getRange(2, 1, existingValues.length, 17);
      txRange.setValues(existingValues);
      txRange.setVerticalAlignment("middle").setFontFamily("Arial").setFontSize(10);
      txSheet.getRange(2, 11, existingValues.length, 1).setNumberFormat(PESO_FMT);
      txSheet.getRange(2, 13, existingValues.length, 3).setNumberFormat(PESO_FMT);
      txSheet.getRange(2, 15, existingValues.length, 1).setFontWeight("bold");

      // Subtle status row tinting
      const bgs = existingValues.map(function (r, idx) {
        const st = String(r[6]);
        let color = idx % 2 === 0 ? "#FFFFFF" : "#FAF6F0";
        if (st === "VOIDED") color = "#FDECEA";
        return new Array(17).fill(color);
      });
      txRange.setBackgrounds(bgs);
    }

    // Rebuild Daily Summary & Best Sellers from all non-voided transactions
    rebuildSummaries_(ss, existingValues);

    return jsonOut_({ ok: true, synced: incomingOrders.length, totalRows: existingValues.length });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}

function rebuildSummaries_(ss, txRows) {
  const sumSheet = ss.getSheetByName(TAB_SUMMARY);
  const topSheet = ss.getSheetByName(TAB_TOP);

  const byDate = {};
  const itemStats = {};

  txRows.forEach(function (r) {
    const d = r[0] instanceof Date
      ? Utilities.formatDate(r[0], "Asia/Manila", "yyyy-MM-dd")
      : String(r[0] || "");
    if (!d) return;
    if (!byDate[d]) {
      byDate[d] = { okCount: 0, voidCount: 0, cash: 0, gcash: 0, maya: 0, bank: 0, boxes: 0, boxFee: 0, disc: 0, net: 0 };
    }
    const st = String(r[6] || "");
    if (st === "VOIDED") {
      byDate[d].voidCount += 1;
      return;
    }

    const pay = String(r[7] || "Cash");
    const boxes = Number(r[11]) || 0;
    const boxFee = Number(r[12]) || 0;
    const disc = Number(r[13]) || 0;
    const total = Number(r[14]) || 0;

    byDate[d].okCount += 1;
    if (pay === "Cash") byDate[d].cash += total;
    else if (pay === "GCash") byDate[d].gcash += total;
    else if (pay === "Maya") byDate[d].maya += total;
    else byDate[d].bank += total;

    byDate[d].boxes += boxes;
    byDate[d].boxFee += boxFee;
    byDate[d].disc += disc;
    byDate[d].net += total;

    // Parse "2x Spanish Latte (Iced) [₱318]; 1x Pork Tapsilog [₱135]" for Best Sellers tally
    const itemsCell = String(r[9] || "");
    if (itemsCell) {
      itemsCell.split("; ").forEach(function (part) {
        const m = part.match(/^(\d+)x\s+([^\(\[]+)/);
        if (m) {
          const qty = Number(m[1]) || 1;
          const baseName = m[2].trim();
          const revMatch = part.match(/\[₱([\d\.]+)\]/);
          const rev = revMatch ? (Number(revMatch[1]) || 0) : 0;
          if (!itemStats[baseName]) itemStats[baseName] = { qty: 0, rev: 0 };
          itemStats[baseName].qty += qty;
          itemStats[baseName].rev += rev;
        }
      });
    }
  });

  // Write Daily Summary
  if (sumSheet.getLastRow() >= 2) {
    sumSheet.getRange(2, 1, sumSheet.getLastRow() - 1, 11).clearContent().clearFormat();
  }
  const sumDates = Object.keys(byDate).sort(function (a, b) { return b.localeCompare(a); });
  if (sumDates.length > 0) {
    const sumValues = sumDates.map(function (d) {
      const s = byDate[d];
      return [d, s.okCount, s.voidCount, s.cash, s.gcash, s.maya, s.bank, s.boxes, s.boxFee, s.disc, s.net];
    });
    const sRange = sumSheet.getRange(2, 1, sumValues.length, 11);
    sRange.setValues(sumValues).setFontFamily("Arial").setFontSize(10).setVerticalAlignment("middle");
    sumSheet.getRange(2, 4, sumValues.length, 4).setNumberFormat(PESO_FMT);
    sumSheet.getRange(2, 9, sumValues.length, 3).setNumberFormat(PESO_FMT);
    sumSheet.getRange(2, 11, sumValues.length, 1).setFontWeight("bold").setBackground("#E7F6EC");
  }

  // Write Best Sellers
  if (topSheet.getLastRow() >= 2) {
    topSheet.getRange(2, 1, topSheet.getLastRow() - 1, 4).clearContent().clearFormat();
  }
  const sortedItems = Object.keys(itemStats)
    .map(function (name) { return { name: name, qty: itemStats[name].qty, rev: itemStats[name].rev }; })
    .sort(function (a, b) { return b.qty - a.qty || b.rev - a.rev; });

  if (sortedItems.length > 0) {
    const topValues = sortedItems.map(function (it, idx) {
      return [idx + 1, it.name, it.qty, it.rev];
    });
    topSheet.getRange(2, 1, topValues.length, 4)
      .setValues(topValues)
      .setFontFamily("Arial")
      .setFontSize(10)
      .setVerticalAlignment("middle");
    topSheet.getRange(2, 4, topValues.length, 1).setNumberFormat(PESO_FMT);
  }
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
