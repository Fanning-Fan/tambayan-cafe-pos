/**
 * Tambayan Cafe POS — Live Google Sheets Dashboard, Visual Analytics & Auto-Sync Web App
 *
 * Automatically creates & updates 5 color-coded, easy-on-the-eyes tabs whenever the POS has Wi-Fi:
 *   1. Sales Overview   — At-a-glance period dashboard with clickable From/To calendar date pickers,
 *                         color-coded KPI cards, period comparisons, and live period-filtered charts.
 *   2. Visual Analytics — Clean 8-chart Bento analytics dashboard + 8 smart insight cards (Peak Hour,
 *                         Record Day, #1 Menu Category, Dine-In vs. Takeout split, #1 Most Repeat
 *                         Customer, #1 VIP Customer by Spend, Repeat Regulars, and Repeat Revenue)
 *                         plus a live Top 12 Repeat Regulars Leaderboard.
 *   3. Daily Summary    — Day-by-day sales, order channels (Counter vs QR), payment split, takeout boxes & discounts.
 *   4. Transactions     — Full order-by-order ledger (edits & voids update existing rows in place by Order ID).
 *   5. Best Sellers     — Ranked item performance with side-by-side Revenue vs. Unit Volume top-10 charts.
 */

const TAB_OVERVIEW = "Sales Overview";
const TAB_VISUALS = "Visual Analytics";
const TAB_SUMMARY = "Daily Summary";
const TAB_TX = "Transactions";
const TAB_TOP = "Best Sellers";
const TAB_CHART_DATA = "_ChartData";

const PALETTE = {
  espresso: "#2C1A12",
  roast: "#4A2E20",
  caramel: "#C87D4B",
  creamBg: "#FAF6F0",
  latteHeader: "#EFE6DA",
  white: "#FFFFFF",
  border: "#E2D6C8",
  textDark: "#2C1A12",
  textMuted: "#6E5646",

  sageBg: "#E8F5E9",
  sageBorder: "#B7DFC2",
  sageText: "#1B5E20",

  mintBg: "#EDF7ED",
  mintText: "#1E5631",

  blueBg: "#E3F2FD",
  blueBorder: "#BBDEFB",
  blueText: "#0D47A1",

  lavenderBg: "#EDE7F6",
  lavenderBorder: "#D1C4E9",
  lavenderText: "#4527A0",

  tealBg: "#E0F2F1",
  tealText: "#00695C",

  amberBg: "#FFF8E1",
  amberBorder: "#FFE082",
  amberText: "#8D4E00",

  caramelTint: "#FDF3E7",
  caramelBorder: "#E6C9A8",

  peachBg: "#FFF3E0",
  peachBorder: "#FFE0B2",
  peachText: "#9A4300",

  sandBg: "#F4ECE3",
  sandBorder: "#D7C6B4",

  roseBg: "#FDECEA",
  roseText: "#B71C1C",

  goldRow: "#FFF8DC",
  silverRow: "#F5F5F4",
  bronzeRow: "#FBE9E7"
};

const PESO_FMT = "₱#,##0.00";
const INT_FMT = "#,##0";
const PCT_FMT = "0.0%";
const DATE_FMT = "yyyy-mm-dd";

function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  try {
    ss.setSpreadsheetTimeZone("Asia/Manila");
  } catch (e) {}

  ensureOverviewTab_(ss);
  ensureDailySummaryTab_(ss);
  ensureTransactionsTab_(ss);
  ensureBestSellersTab_(ss);
  ensureVisualAnalyticsAndCharts_(ss);

  // Remove default blank Sheet1 once our formatted tabs exist
  const defaultSheet = ss.getSheetByName("Sheet1");
  if (defaultSheet && ss.getSheets().length > 1) {
    try {
      ss.deleteSheet(defaultSheet);
    } catch (err) {}
  }

  // Keep tabs in clean reading order
  try {
    ss.setActiveSheet(ss.getSheetByName(TAB_OVERVIEW));
    ss.moveActiveSheet(1);
    if (ss.getSheetByName(TAB_VISUALS)) {
      ss.setActiveSheet(ss.getSheetByName(TAB_VISUALS));
      ss.moveActiveSheet(2);
      ss.setActiveSheet(ss.getSheetByName(TAB_SUMMARY));
      ss.moveActiveSheet(3);
      ss.setActiveSheet(ss.getSheetByName(TAB_TX));
      ss.moveActiveSheet(4);
      ss.setActiveSheet(ss.getSheetByName(TAB_TOP));
      ss.moveActiveSheet(5);
    } else {
      ss.setActiveSheet(ss.getSheetByName(TAB_SUMMARY));
      ss.moveActiveSheet(2);
      ss.setActiveSheet(ss.getSheetByName(TAB_TX));
      ss.moveActiveSheet(3);
      ss.setActiveSheet(ss.getSheetByName(TAB_TOP));
      ss.moveActiveSheet(4);
    }
    ss.setActiveSheet(ss.getSheetByName(TAB_OVERVIEW));
  } catch (e) {}
}

function doGet(e) {
  setupSheets();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const txSheet = ss.getSheetByName(TAB_TX);
  const existing = readExistingTransactions_(txSheet);
  if (existing.rows.length > 1) {
    const beforeOrder = existing.rows.map(function (r) { return String(r[16]); }).join("|");
    sortTransactionsChronologically_(existing.rows);
    const afterOrder = existing.rows.map(function (r) { return String(r[16]); }).join("|");
    if (beforeOrder !== afterOrder) {
      writeTransactionsStyled_(txSheet, existing.rows);
    }
  }
  const bestSellers = rebuildSummaries_(ss, existing.rows);
  const includeOrders = Boolean(e && e.parameter && String(e.parameter.includeOrders || "") === "1");
  const recentDays = e && e.parameter && Number(e.parameter.recentDays) > 0 ? Number(e.parameter.recentDays) : 0;
  const payload = {
    ok: true,
    service: "Tambayan Cafe Google Sheets Live Dashboard Ready",
    tabs: [TAB_OVERVIEW, TAB_VISUALS, TAB_SUMMARY, TAB_TX, TAB_TOP],
    totalRows: existing.rows.length,
    bestSellers: bestSellers
  };
  if (includeOrders) {
    payload.transactions = existing.rows;
  } else if (recentDays > 0) {
    const cutoffMs = Date.now() - recentDays * 86400000;
    const cutoffStr = Utilities.formatDate(new Date(cutoffMs), "Asia/Manila", "yyyy-MM-dd");
    payload.transactions = existing.rows.filter(function (r) {
      return String(r[0] || "") >= cutoffStr;
    });
  }
  return jsonOut_(payload);
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    setupSheets();
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    const requiredSecret = PropertiesService.getScriptProperties().getProperty("SYNC_SECRET") || "";
    if (requiredSecret && body.syncSecret !== requiredSecret) {
      return jsonOut_({ ok: false, error: "Invalid sync secret" });
    }

    const incomingOrders = Array.isArray(body.orders) ? body.orders : [];
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const txSheet = ss.getSheetByName(TAB_TX);

    const existing = readExistingTransactions_(txSheet);
    const existingValues = existing.rows;
    const idToRowIdx = existing.idMap;

    const nowStamp = Utilities.formatDate(new Date(), "Asia/Manila", "yyyy-MM-dd hh:mm a");

    incomingOrders.forEach(function (o) {
      if (!o || !o.id) return;
      if (o.status === "pending_verification" || o.status === "declined") return;

      const created = o.createdAt ? new Date(o.createdAt) : new Date();
      const dateStr = cleanDateStr_(o.dateStr || Utilities.formatDate(created, "Asia/Manila", "yyyy-MM-dd"));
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
      const rawRef = String(o.paymentRef || "").trim();
      const rawCustNote = String(o.customerNote || "").trim();
      const refAndNote = rawCustNote && rawRef.indexOf(rawCustNote) === -1
        ? [rawRef, "📝 " + rawCustNote].filter(Boolean).join(" • ")
        : rawRef;
      const rowArr = [
        dateStr,
        timeStr,
        o.orderNumber ? "#" + o.orderNumber : "-",
        channel,
        o.customerName || "Walk-in",
        o.orderType || "Dine-In",
        statusUp,
        o.paymentMethod || "Cash",
        refAndNote,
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

    // Sort Transactions strictly chronologically newest first (Date desc -> Time desc -> numeric epoch ms desc -> Order # desc)
    sortTransactionsChronologically_(existingValues);

    writeTransactionsStyled_(txSheet, existingValues);
    const bestSellers = rebuildSummaries_(ss, existingValues);

    const out = {
      ok: true,
      synced: incomingOrders.length,
      totalRows: existingValues.length,
      bestSellers: bestSellers
    };
    if (body.includeOrders) {
      out.transactions = existingValues;
    }
    return jsonOut_(out);
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}

/* ==========================================================================
 * TAB SETUP & COLORFUL FORMATTING HELPERS
 * ========================================================================== */

function ensureOverviewTab_(ss) {
  let sh = ss.getSheetByName(TAB_OVERVIEW);
  const isNew = !sh;
  if (!sh) sh = ss.insertSheet(TAB_OVERVIEW);
  sh.setTabColor(PALETTE.caramel);
  sh.setHiddenGridlines(true);

  const widths = [22, 185, 130, 130, 130, 130, 130, 135, 150, 22];
  for (let i = 0; i < widths.length; i++) {
    sh.setColumnWidth(i + 1, widths[i]);
  }

  if (isNew) {
    paintOverviewDashboard_(ss, [], 0, 0);
  }
  return sh;
}

function ensureDailySummaryTab_(ss) {
  let sh = ss.getSheetByName(TAB_SUMMARY);
  if (!sh) sh = ss.insertSheet(TAB_SUMMARY);
  sh.setTabColor(PALETTE.sageText);

  const headers = [
    "Date",
    "Day",
    "Verified Orders",
    "Counter POS",
    "Phone QR",
    "Voided",
    "Cash (₱)",
    "GCash (₱)",
    "Maya (₱)",
    "Bank / Card (₱)",
    "Takeout Boxes",
    "Takeout Fees (₱)",
    "Discounts (₱)",
    "Avg Order (₱)",
    "Total Net Sales (₱)"
  ];
  const widths = [110, 68, 120, 105, 98, 78, 125, 125, 118, 125, 112, 128, 118, 125, 160];

  // Row 1: Top Banner
  const banner = sh.getRange(1, 1, 1, headers.length);
  banner.merge();
  banner
    .setValue("📅  TAMBAYAN CAFE — DAILY SALES BREAKDOWN")
    .setBackground(PALETTE.espresso)
    .setFontColor(PALETTE.creamBg)
    .setFontFamily("Arial")
    .setFontSize(12)
    .setFontWeight("bold")
    .setVerticalAlignment("middle");
  sh.setRowHeight(1, 38);

  // Row 2: Live All-Time Totals Strip
  const totalsRow = [
    "ALL-TIME TOTALS",
    "=IF(COUNTA(A4:A)=0, \"0 days\", COUNTA(A4:A) & \" days\")",
    "=SUM(C4:C)",
    "=SUM(D4:D)",
    "=SUM(E4:E)",
    "=SUM(F4:F)",
    "=SUM(G4:G)",
    "=SUM(H4:H)",
    "=SUM(I4:I)",
    "=SUM(J4:J)",
    "=SUM(K4:K)",
    "=SUM(L4:L)",
    "=SUM(M4:M)",
    "=IFERROR(O2/C2, 0)",
    "=SUM(O4:O)"
  ];
  const tRange = sh.getRange(2, 1, 1, headers.length);
  tRange
    .setValues([totalsRow])
    .setBackground(PALETTE.sageBg)
    .setFontColor(PALETTE.sageText)
    .setFontFamily("Arial")
    .setFontSize(10)
    .setFontWeight("bold")
    .setVerticalAlignment("middle")
    .setBorder(true, true, true, true, false, false, PALETTE.sageBorder, SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange(2, 3, 1, 4).setNumberFormat(INT_FMT).setHorizontalAlignment("center");
  sh.getRange(2, 7, 1, 4).setNumberFormat(PESO_FMT);
  sh.getRange(2, 11, 1, 1).setNumberFormat(INT_FMT).setHorizontalAlignment("center");
  sh.getRange(2, 12, 1, 4).setNumberFormat(PESO_FMT);
  sh.setRowHeight(2, 30);

  // Row 3: Column Headers (Frozen)
  const hRange = sh.getRange(3, 1, 1, headers.length);
  hRange
    .setValues([headers])
    .setBackground(PALETTE.roast)
    .setFontColor(PALETTE.creamBg)
    .setFontFamily("Arial")
    .setFontSize(10)
    .setFontWeight("bold")
    .setVerticalAlignment("middle");
  sh.getRange(3, 1, 1, 6).setHorizontalAlignment("center");
  sh.getRange(3, 7, 1, 4).setHorizontalAlignment("right");
  sh.getRange(3, 11, 1, 1).setHorizontalAlignment("center");
  sh.getRange(3, 12, 1, 4).setHorizontalAlignment("right");
  sh.setRowHeight(3, 34);
  sh.setFrozenRows(3);

  for (let i = 0; i < widths.length; i++) {
    sh.setColumnWidth(i + 1, widths[i]);
  }
  return sh;
}

function ensureTransactionsTab_(ss) {
  let sh = ss.getSheetByName(TAB_TX);
  if (!sh) sh = ss.insertSheet(TAB_TX);
  sh.setTabColor(PALETTE.roast);

  const headers = [
    "Date",
    "Time",
    "Order #",
    "Channel",
    "Customer Name",
    "Order Type",
    "Status",
    "Payment Method",
    "Ref / Customer Note",
    "Items Ordered",
    "Items Subtotal (₱)",
    "Takeout Boxes",
    "Takeout Fee (₱)",
    "Discount (₱)",
    "Total Paid (₱)",
    "Last Synced",
    "Order ID"
  ];
  const widths = [105, 90, 82, 112, 155, 98, 112, 128, 195, 355, 132, 108, 122, 112, 138, 152, 195];

  const banner = sh.getRange(1, 1, 1, headers.length);
  banner.merge();
  banner
    .setValue("🧾  TAMBAYAN CAFE — COMPLETE ORDER TRANSACTIONS LOG (EDITS & VOIDS UPDATE IN PLACE)")
    .setBackground(PALETTE.espresso)
    .setFontColor(PALETTE.creamBg)
    .setFontFamily("Arial")
    .setFontSize(12)
    .setFontWeight("bold")
    .setVerticalAlignment("middle");
  sh.setRowHeight(1, 38);

  const hRange = sh.getRange(2, 1, 1, headers.length);
  hRange
    .setValues([headers])
    .setBackground(PALETTE.roast)
    .setFontColor(PALETTE.creamBg)
    .setFontFamily("Arial")
    .setFontSize(10)
    .setFontWeight("bold")
    .setVerticalAlignment("middle");
  sh.setRowHeight(2, 34);
  sh.setFrozenRows(2);

  for (let i = 0; i < widths.length; i++) {
    sh.setColumnWidth(i + 1, widths[i]);
  }
  return sh;
}

function ensureBestSellersTab_(ss) {
  let sh = ss.getSheetByName(TAB_TOP);
  if (!sh) sh = ss.insertSheet(TAB_TOP);
  sh.setTabColor("#D97706");

  const headers = [
    "Rank",
    "Item Name",
    "Units Sold",
    "Share of Units",
    "Gross Item Sales (₱)",
    "Share of Revenue"
  ];
  const widths = [78, 280, 120, 125, 165, 135];

  const banner = sh.getRange(1, 1, 1, headers.length);
  banner.merge();
  banner
    .setValue("🏆  TAMBAYAN CAFE — BEST-SELLING ITEMS & MENU PERFORMANCE")
    .setBackground(PALETTE.espresso)
    .setFontColor(PALETTE.creamBg)
    .setFontFamily("Arial")
    .setFontSize(12)
    .setFontWeight("bold")
    .setVerticalAlignment("middle");
  sh.setRowHeight(1, 38);

  const hRange = sh.getRange(2, 1, 1, headers.length);
  hRange
    .setValues([headers])
    .setBackground(PALETTE.roast)
    .setFontColor(PALETTE.creamBg)
    .setFontFamily("Arial")
    .setFontSize(10)
    .setFontWeight("bold")
    .setVerticalAlignment("middle");
  sh.getRange(2, 1, 1, 1).setHorizontalAlignment("center");
  sh.getRange(2, 3, 1, 4).setHorizontalAlignment("right");
  sh.setRowHeight(2, 34);
  sh.setFrozenRows(2);

  for (let i = 0; i < widths.length; i++) {
    sh.setColumnWidth(i + 1, widths[i]);
  }
  return sh;
}

/* ==========================================================================
 * TRANSACTIONS READ / WRITE WITH COLOR-CODED PILLS & ZEBRA STRIPING
 * ========================================================================== */

function readExistingTransactions_(txSheet) {
  const lastRow = txSheet.getLastRow();
  let rows = [];
  const idMap = {};

  // Handle upgrade cleanly if an older 1-header sheet existed, otherwise start at Row 3
  const headerProbe = String(txSheet.getRange(2, 1).getValue() || "");
  const startRow = headerProbe === "Date" ? 3 : 2;

  if (lastRow >= startRow) {
    const numRows = lastRow - startRow + 1;
    const rawValues = txSheet.getRange(startRow, 1, numRows, 17).getValues();
    const dispTimes = txSheet.getRange(startRow, 2, numRows, 1).getDisplayValues();
    for (let rIdx = 0; rIdx < rawValues.length; rIdx++) {
      if (dispTimes[rIdx] && dispTimes[rIdx][0]) {
        rawValues[rIdx][1] = String(dispTimes[rIdx][0]).trim();
      }
    }
    rows = rawValues.filter(function (r) {
      return String(r[16] || "").trim() !== "";
    });
    for (let i = 0; i < rows.length; i++) {
      rows[i][0] = cleanDateStr_(rows[i][0]);
      const oid = String(rows[i][16] || "").trim();
      if (oid) idMap[oid] = i;
    }
  }
  return { rows: rows, idMap: idMap };
}

function writeTransactionsStyled_(txSheet, existingValues) {
  const lastRow = txSheet.getLastRow();
  if (lastRow >= 3) {
    txSheet.getRange(3, 1, lastRow - 2, 17).clearContent().clearFormat();
  }
  if (existingValues.length === 0) return;

  const n = existingValues.length;
  const txRange = txSheet.getRange(3, 1, n, 17);
  txRange
    .setValues(existingValues)
    .setVerticalAlignment("middle")
    .setFontFamily("Arial")
    .setFontSize(10)
    .setBorder(true, true, true, true, true, true, PALETTE.border, SpreadsheetApp.BorderStyle.SOLID);

  txSheet.setRowHeights(3, n, 28);
  txSheet.getRange(3, 1, n, 4).setHorizontalAlignment("center");
  txSheet.getRange(3, 6, n, 3).setHorizontalAlignment("center");
  txSheet.getRange(3, 9, n, 2).setWrap(true);
  txSheet.getRange(3, 11, n, 1).setNumberFormat(PESO_FMT);
  txSheet.getRange(3, 12, n, 1).setNumberFormat(INT_FMT).setHorizontalAlignment("center");
  txSheet.getRange(3, 13, n, 3).setNumberFormat(PESO_FMT);

  const bgs = [];
  const fgs = [];
  const weights = [];

  for (let idx = 0; idx < n; idx++) {
    const r = existingValues[idx];
    const channel = String(r[3] || "");
    const st = String(r[6] || "");
    const pay = String(r[7] || "");
    const baseBg = idx % 2 === 0 ? PALETTE.white : PALETTE.creamBg;

    const rowBg = new Array(17).fill(baseBg);
    const rowFg = new Array(17).fill(PALETTE.textDark);
    const rowWt = new Array(17).fill("normal");

    rowWt[2] = "bold"; // Order #
    rowWt[4] = "bold"; // Customer Name
    rowWt[6] = "bold"; // Status
    rowWt[7] = "bold"; // Payment Method
    rowWt[14] = "bold"; // Total Paid

    if (st === "VOIDED") {
      for (let c = 0; c < 17; c++) {
        rowBg[c] = PALETTE.roseBg;
        rowFg[c] = PALETTE.roseText;
      }
    } else {
      if (channel === "Phone QR") {
        rowBg[3] = PALETTE.peachBg;
        rowFg[3] = PALETTE.peachText;
      }
      if (st === "COMPLETED") {
        rowBg[6] = PALETTE.sageBg;
        rowFg[6] = PALETTE.sageText;
      } else {
        rowBg[6] = PALETTE.amberBg;
        rowFg[6] = PALETTE.amberText;
      }

      if (pay === "Cash") {
        rowBg[7] = PALETTE.mintBg;
        rowFg[7] = PALETTE.mintText;
      } else if (pay === "GCash") {
        rowBg[7] = PALETTE.blueBg;
        rowFg[7] = PALETTE.blueText;
      } else if (pay === "Maya") {
        rowBg[7] = PALETTE.tealBg;
        rowFg[7] = PALETTE.tealText;
      } else {
        rowBg[7] = PALETTE.lavenderBg;
        rowFg[7] = PALETTE.lavenderText;
      }

      rowBg[14] = PALETTE.sageBg;
      rowFg[14] = PALETTE.sageText;
    }

    rowFg[15] = PALETTE.textMuted;
    rowFg[16] = PALETTE.textMuted;

    bgs.push(rowBg);
    fgs.push(rowFg);
    weights.push(rowWt);
  }

  txRange.setBackgrounds(bgs);
  txRange.setFontColors(fgs);
  txRange.setFontWeights(weights);
}

/* ==========================================================================
 * REBUILD DAILY SUMMARY, BEST SELLERS & AT-A-GLANCE OVERVIEW DASHBOARD
 * ========================================================================== */

function rebuildSummaries_(ss, txRows) {
  const sumSheet = ss.getSheetByName(TAB_SUMMARY);
  const topSheet = ss.getSheetByName(TAB_TOP);

  const byDate = {};
  const itemStats = {};
  let totalUnitsAll = 0;
  let totalItemRevAll = 0;

  txRows.forEach(function (r) {
    const d = cleanDateStr_(r[0]);
    if (!d) return;
    if (!byDate[d]) {
      byDate[d] = {
        okCount: 0,
        posCount: 0,
        qrCount: 0,
        voidCount: 0,
        cash: 0,
        gcash: 0,
        maya: 0,
        bank: 0,
        boxes: 0,
        boxFee: 0,
        disc: 0,
        net: 0
      };
    }

    const st = String(r[6] || "");
    if (st === "VOIDED") {
      byDate[d].voidCount += 1;
      return;
    }

    const channel = String(r[3] || "");
    const pay = String(r[7] || "Cash");
    const boxes = Number(r[11]) || 0;
    const boxFee = Number(r[12]) || 0;
    const disc = Number(r[13]) || 0;
    const total = Number(r[14]) || 0;

    byDate[d].okCount += 1;
    if (channel === "Phone QR") byDate[d].qrCount += 1;
    else byDate[d].posCount += 1;

    if (pay === "Cash") byDate[d].cash += total;
    else if (pay === "GCash") byDate[d].gcash += total;
    else if (pay === "Maya") byDate[d].maya += total;
    else byDate[d].bank += total;

    byDate[d].boxes += boxes;
    byDate[d].boxFee += boxFee;
    byDate[d].disc += disc;
    byDate[d].net += total;

    const itemsCell = String(r[9] || "");
    if (itemsCell) {
      itemsCell.split("; ").forEach(function (part) {
        const m = part.match(/^(\d+)x\s+(.+?)(?:\s+\((?!1 pc\)|Shot\)|Regular\)|Double Scooped\)).*)?(?:\s+\[₱[\d\.]+\])?$/);
        if (m) {
          const qty = Number(m[1]) || 1;
          const baseName = m[2].trim();
          const revMatch = part.match(/\[₱([\d\.]+)\]/);
          const rev = revMatch ? (Number(revMatch[1]) || 0) : 0;
          if (!itemStats[baseName]) itemStats[baseName] = { qty: 0, rev: 0 };
          itemStats[baseName].qty += qty;
          itemStats[baseName].rev += rev;
          totalUnitsAll += qty;
          totalItemRevAll += rev;
        }
      });
    }
  });

  // 1. Write Daily Summary (starting Row 4)
  if (sumSheet.getLastRow() >= 4) {
    sumSheet.getRange(4, 1, sumSheet.getLastRow() - 3, 15).clearContent().clearFormat();
  }
  const sumDates = Object.keys(byDate).sort(function (a, b) { return b.localeCompare(a); });
  if (sumDates.length > 0) {
    const sumValues = sumDates.map(function (d) {
      const s = byDate[d];
      const parts = d.split("-");
      const yr = Number(parts[0]);
      const mo = Number(parts[1]);
      const dy = Number(parts[2]);
      const dateFormula = yr && mo && dy ? "=DATE(" + yr + "," + mo + "," + dy + ")" : d;
      const dayLabel = dayOfWeekShort_(yr, mo, dy);
      const avgOrder = s.okCount > 0 ? s.net / s.okCount : 0;
      return [
        dateFormula,
        dayLabel,
        s.okCount,
        s.posCount,
        s.qrCount,
        s.voidCount,
        s.cash,
        s.gcash,
        s.maya,
        s.bank,
        s.boxes,
        s.boxFee,
        s.disc,
        avgOrder,
        s.net
      ];
    });

    const n = sumValues.length;
    const sRange = sumSheet.getRange(4, 1, n, 15);
    sRange
      .setValues(sumValues)
      .setFontFamily("Arial")
      .setFontSize(10)
      .setVerticalAlignment("middle")
      .setBorder(true, true, true, true, true, true, PALETTE.border, SpreadsheetApp.BorderStyle.SOLID);

    sumSheet.setRowHeights(4, n, 28);
    sumSheet.getRange(4, 1, n, 1).setNumberFormat(DATE_FMT).setHorizontalAlignment("center").setFontWeight("bold");
    sumSheet.getRange(4, 2, n, 1).setHorizontalAlignment("center").setFontColor(PALETTE.textMuted);
    sumSheet.getRange(4, 3, n, 4).setNumberFormat(INT_FMT).setHorizontalAlignment("center");
    sumSheet.getRange(4, 7, n, 4).setNumberFormat(PESO_FMT);
    sumSheet.getRange(4, 11, n, 1).setNumberFormat(INT_FMT).setHorizontalAlignment("center");
    sumSheet.getRange(4, 12, n, 4).setNumberFormat(PESO_FMT);

    const sumBgs = sumValues.map(function (r, idx) {
      const base = idx % 2 === 0 ? PALETTE.white : PALETTE.creamBg;
      const row = new Array(15).fill(base);
      row[6] = PALETTE.mintBg;
      row[7] = PALETTE.blueBg;
      row[14] = PALETTE.sageBg;
      if (Number(r[5]) > 0) row[5] = PALETTE.roseBg;
      return row;
    });
    sRange.setBackgrounds(sumBgs);
    sumSheet.getRange(4, 15, n, 1).setFontWeight("bold").setFontColor(PALETTE.sageText);
  }

  // 2. Write Best Sellers (starting Row 3)
  if (topSheet.getLastRow() >= 3) {
    topSheet.getRange(3, 1, topSheet.getLastRow() - 2, 6).clearContent().clearFormat();
  }
  const sortedItems = Object.keys(itemStats)
    .map(function (name) {
      return { name: name, qty: itemStats[name].qty, rev: itemStats[name].rev };
    })
    .sort(function (a, b) {
      return b.qty - a.qty || b.rev - a.rev;
    });

  if (sortedItems.length > 0) {
    const topValues = sortedItems.map(function (it, idx) {
      const unitShare = totalUnitsAll > 0 ? it.qty / totalUnitsAll : 0;
      const revShare = totalItemRevAll > 0 ? it.rev / totalItemRevAll : 0;
      const medal = idx === 0 ? "🥇 1" : idx === 1 ? "🥈 2" : idx === 2 ? "🥉 3" : String(idx + 1);
      return [medal, it.name, it.qty, unitShare, it.rev, revShare];
    });
    const tn = topValues.length;
    const tRange = topSheet.getRange(3, 1, tn, 6);
    tRange
      .setValues(topValues)
      .setFontFamily("Arial")
      .setFontSize(10)
      .setVerticalAlignment("middle")
      .setBorder(true, true, true, true, true, true, PALETTE.border, SpreadsheetApp.BorderStyle.SOLID);

    topSheet.setRowHeights(3, tn, 28);
    topSheet.getRange(3, 1, tn, 1).setHorizontalAlignment("center").setFontWeight("bold");
    topSheet.getRange(3, 2, tn, 1).setFontWeight("bold");
    topSheet.getRange(3, 3, tn, 1).setNumberFormat(INT_FMT);
    topSheet.getRange(3, 4, tn, 1).setNumberFormat(PCT_FMT);
    topSheet.getRange(3, 5, tn, 1).setNumberFormat(PESO_FMT).setFontWeight("bold");
    topSheet.getRange(3, 6, tn, 1).setNumberFormat(PCT_FMT);

    const topBgs = topValues.map(function (_, idx) {
      if (idx === 0) return new Array(6).fill(PALETTE.goldRow);
      if (idx === 1) return new Array(6).fill(PALETTE.silverRow);
      if (idx === 2) return new Array(6).fill(PALETTE.bronzeRow);
      return new Array(6).fill(idx % 2 === 0 ? PALETTE.white : PALETTE.creamBg);
    });
    tRange.setBackgrounds(topBgs);
  }

  // 3. Refresh Sales Overview Dashboard (preserving user's chosen From/To filter dates!)
  paintOverviewDashboard_(ss, sortedItems, totalUnitsAll, totalItemRevAll);
  return sortedItems;
}

/* ==========================================================================
 * EXECUTIVE OVERVIEW DASHBOARD (TAB 1) WITH PERIOD CALENDAR FILTER
 * ========================================================================== */

function paintOverviewDashboard_(ss, sortedItems, totalUnitsAll, totalItemRevAll) {
  const sh = ss.getSheetByName(TAB_OVERVIEW);
  if (!sh) return;

  // Preserve custom From / To dates if already selected by user
  const prevFromFormula = sh.getRange("D5").getFormula();
  const prevFromVal = sh.getRange("D5").getValue();
  const prevToFormula = sh.getRange("F5").getFormula();
  const prevToVal = sh.getRange("F5").getValue();

  const fullCanvas = sh.getRange(1, 1, 32, 10);
  fullCanvas.breakApart();
  fullCanvas.clearContent().clearFormat().clearDataValidations();
  fullCanvas.setBackground(PALETTE.creamBg).setFontFamily("Arial");

  sh.setRowHeight(1, 14);
  sh.setRowHeight(2, 42);
  sh.setRowHeight(3, 26);
  sh.setRowHeight(4, 12);
  sh.setRowHeight(5, 38);
  sh.setRowHeight(6, 12);
  sh.setRowHeight(7, 24);
  sh.setRowHeight(8, 42);
  sh.setRowHeight(9, 10);
  sh.setRowHeight(10, 24);
  sh.setRowHeight(11, 38);
  sh.setRowHeight(12, 16);
  sh.setRowHeight(13, 32);
  sh.setRowHeight(14, 30);
  for (let r = 15; r <= 21; r++) sh.setRowHeight(r, 29);
  sh.setRowHeight(22, 16);
  sh.setRowHeight(23, 32);
  sh.setRowHeight(24, 28);
  for (let r = 25; r <= 29; r++) sh.setRowHeight(r, 27);
  sh.setRowHeight(30, 18);

  const nowStamp = Utilities.formatDate(new Date(), "Asia/Manila", "MMM dd, yyyy • hh:mm a");

  // Header Banner (Rows 2-3)
  sh.getRange("B2:I2")
    .merge()
    .setValue("☕  TAMBAYAN CAFE — LIVE SALES & REVENUE OVERVIEW")
    .setBackground(PALETTE.espresso)
    .setFontColor(PALETTE.creamBg)
    .setFontSize(14)
    .setFontWeight("bold")
    .setVerticalAlignment("middle");

  sh.getRange("B3:I3")
    .merge()
    .setValue("Last Synced: " + nowStamp + " (PH Time)   •   Tip: Double-click the From Date or To Date box below to pick any period on a calendar!")
    .setBackground(PALETTE.roast)
    .setFontColor("#EADBC8")
    .setFontSize(9.5)
    .setVerticalAlignment("middle");

  // Interactive Period Filter Bar (Row 5)
  sh.getRange("B5:I5")
    .setBackground(PALETTE.latteHeader)
    .setVerticalAlignment("middle")
    .setBorder(true, true, true, true, false, false, PALETTE.border, SpreadsheetApp.BorderStyle.SOLID);

  sh.getRange("B5")
    .setValue("📅  SALES PERIOD FILTER")
    .setFontColor(PALETTE.espresso)
    .setFontWeight("bold")
    .setFontSize(10);

  sh.getRange("C5")
    .setValue("From Date →")
    .setHorizontalAlignment("right")
    .setFontColor(PALETTE.textMuted)
    .setFontWeight("bold")
    .setFontSize(10);

  sh.getRange("E5")
    .setValue("To Date →")
    .setHorizontalAlignment("right")
    .setFontColor(PALETTE.textMuted)
    .setFontWeight("bold")
    .setFontSize(10);

  const dateRule = SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(false).build();
  const fromCell = sh.getRange("D5");
  const toCell = sh.getRange("F5");

  if (prevFromFormula) fromCell.setFormula(prevFromFormula);
  else if (prevFromVal instanceof Date) fromCell.setValue(prevFromVal);
  else fromCell.setFormula("=DATE(YEAR(TODAY()), MONTH(TODAY()), 1)");

  if (prevToFormula) toCell.setFormula(prevToFormula);
  else if (prevToVal instanceof Date) toCell.setValue(prevToVal);
  else toCell.setFormula("=TODAY()");

  [fromCell, toCell].forEach(function (cell) {
    cell
      .setDataValidation(dateRule)
      .setNumberFormat(DATE_FMT)
      .setBackground(PALETTE.white)
      .setFontColor(PALETTE.espresso)
      .setFontWeight("bold")
      .setFontSize(11)
      .setHorizontalAlignment("center")
      .setBorder(true, true, true, true, false, false, PALETTE.caramel, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
  });

  sh.getRange("G5:I5")
    .merge()
    .setFormula("=\"Selected Span: \" & TEXT($D$5, \"mmm d, yyyy\") & \"  →  \" & TEXT($F$5, \"mmm d, yyyy\") & \"  (\" & MAX(0, $F$5 - $D$5 + 1) & \" days)\"")
    .setFontColor(PALETTE.textMuted)
    .setFontSize(9.5)
    .setFontStyle("italic")
    .setHorizontalAlignment("center");

  // Helper to paint 2-column KPI Card
  function styleCard(labelRangeA1, valRangeA1, title, formula, fmt, bg, borderCol, titleCol, valCol, valSize) {
    const lRange = sh.getRange(labelRangeA1).merge();
    const vRange = sh.getRange(valRangeA1).merge();
    lRange
      .setValue(title)
      .setBackground(bg)
      .setFontColor(titleCol)
      .setFontSize(9)
      .setFontWeight("bold")
      .setVerticalAlignment("bottom")
      .setHorizontalAlignment("center");
    vRange
      .setFormula(formula)
      .setBackground(bg)
      .setFontColor(valCol)
      .setFontSize(valSize || 15)
      .setFontWeight("bold")
      .setVerticalAlignment("middle")
      .setHorizontalAlignment("center");
    if (fmt) vRange.setNumberFormat(fmt);

    const cardBox = sh.getRange(lRange.getRow(), lRange.getColumn(), 2, 2);
    cardBox.setBorder(true, true, true, true, false, false, borderCol, SpreadsheetApp.BorderStyle.SOLID);
  }

  const cond = "'Daily Summary'!$A$4:$A, \">=\"&$D$5, 'Daily Summary'!$A$4:$A, \"<=\"&$F$5";

  // Row Group 1 Cards (Rows 7-8)
  styleCard(
    "B7:C7", "B8:C8",
    "💰 TOTAL NET SALES (PERIOD)",
    "=SUMIFS('Daily Summary'!$O$4:$O, " + cond + ")",
    PESO_FMT, PALETTE.sageBg, PALETTE.sageBorder, PALETTE.sageText, PALETTE.sageText, 16
  );
  styleCard(
    "D7:E7", "D8:E8",
    "🧾 VERIFIED ORDERS",
    "=SUMIFS('Daily Summary'!$C$4:$C, " + cond + ")",
    INT_FMT, PALETTE.caramelTint, PALETTE.caramelBorder, "#7C4318", PALETTE.espresso, 16
  );
  styleCard(
    "F7:G7", "F8:G8",
    "📈 AVG SPEND PER ORDER",
    "=IFERROR(B8/D8, 0)",
    PESO_FMT, PALETTE.amberBg, PALETTE.amberBorder, PALETTE.amberText, PALETTE.amberText, 15
  );
  styleCard(
    "H7:I7", "H8:I8",
    "🏪 COUNTER POS  vs  📲 PHONE QR",
    "=\"Counter: \" & SUMIFS('Daily Summary'!$D$4:$D, " + cond + ") & \"   |   QR: \" & SUMIFS('Daily Summary'!$E$4:$E, " + cond + ")",
    null, PALETTE.sandBg, PALETTE.sandBorder, PALETTE.roast, PALETTE.espresso, 11.5
  );

  // Row Group 2 Cards (Rows 10-11)
  styleCard(
    "B10:C10", "B11:C11",
    "💵 CASH COLLECTED",
    "=SUMIFS('Daily Summary'!$G$4:$G, " + cond + ")",
    PESO_FMT, PALETTE.mintBg, PALETTE.sageBorder, PALETTE.mintText, PALETTE.mintText, 14
  );
  styleCard(
    "D10:E10", "D11:E11",
    "📱 GCASH COLLECTED",
    "=SUMIFS('Daily Summary'!$H$4:$H, " + cond + ")",
    PESO_FMT, PALETTE.blueBg, PALETTE.blueBorder, PALETTE.blueText, PALETTE.blueText, 14
  );
  styleCard(
    "F10:G10", "F11:G11",
    "💳 MAYA & BANK / CARD",
    "=SUMIFS('Daily Summary'!$I$4:$I, " + cond + ") + SUMIFS('Daily Summary'!$J$4:$J, " + cond + ")",
    PESO_FMT, PALETTE.lavenderBg, PALETTE.lavenderBorder, PALETTE.lavenderText, PALETTE.lavenderText, 14
  );
  styleCard(
    "H10:I10", "H11:I11",
    "📦 TAKEOUT BOXES  •  🏷️ DISCOUNTS  •  🚫 VOIDS",
    "=SUMIFS('Daily Summary'!$K$4:$K, " + cond + ") & \" box (₱\" & TEXT(SUMIFS('Daily Summary'!$L$4:$L, " + cond + "), \"#,##0\") & \")  |  -₱\" & TEXT(SUMIFS('Daily Summary'!$M$4:$M, " + cond + "), \"#,##0\") & \"  |  \" & SUMIFS('Daily Summary'!$F$4:$F, " + cond + ") & \" void\"",
    null, PALETTE.peachBg, PALETTE.peachBorder, PALETTE.peachText, PALETTE.peachText, 9.5
  );

  // Quick Time-Period Comparison Table (Rows 13-21)
  sh.getRange("B13:I13")
    .merge()
    .setValue("📊  AT-A-GLANCE SALES BY TIME PERIOD (AUTO-CALCULATED)")
    .setBackground(PALETTE.espresso)
    .setFontColor(PALETTE.creamBg)
    .setFontSize(11)
    .setFontWeight("bold")
    .setVerticalAlignment("middle");

  const compHeaders = [
    "Time Period",
    "Date Window",
    "Orders",
    "Cash (₱)",
    "GCash (₱)",
    "Maya / Card (₱)",
    "Avg Order (₱)",
    "Total Net Sales (₱)"
  ];
  sh.getRange("B14:I14")
    .setValues([compHeaders])
    .setBackground(PALETTE.latteHeader)
    .setFontColor(PALETTE.espresso)
    .setFontWeight("bold")
    .setFontSize(9.5)
    .setVerticalAlignment("middle");
  sh.getRange("B14:C14").setHorizontalAlignment("left");
  sh.getRange("D14").setHorizontalAlignment("center");
  sh.getRange("E14:I14").setHorizontalAlignment("right");

  function periodRowFormulas(label, startExpr, endExpr, rowNum) {
    const c = "'Daily Summary'!$A$4:$A, \">=\"&(" + startExpr + "), 'Daily Summary'!$A$4:$A, \"<=\"&(" + endExpr + ")";
    const rangeTxt = startExpr === endExpr
      ? "=TEXT(" + startExpr + ", \"mmm d, yyyy\")"
      : "=TEXT(" + startExpr + ", \"mmm d\") & \" – \" & TEXT(" + endExpr + ", \"mmm d, yyyy\")";
    return [
      label,
      rangeTxt,
      "=SUMIFS('Daily Summary'!$C$4:$C, " + c + ")",
      "=SUMIFS('Daily Summary'!$G$4:$G, " + c + ")",
      "=SUMIFS('Daily Summary'!$H$4:$H, " + c + ")",
      "=SUMIFS('Daily Summary'!$I$4:$I, " + c + ") + SUMIFS('Daily Summary'!$J$4:$J, " + c + ")",
      "=IFERROR(I" + rowNum + "/D" + rowNum + ", 0)",
      "=SUMIFS('Daily Summary'!$O$4:$O, " + c + ")"
    ];
  }

  const periodRows = [
    periodRowFormulas("Today", "TODAY()", "TODAY()", 15),
    periodRowFormulas("Yesterday", "TODAY()-1", "TODAY()-1", 16),
    periodRowFormulas("Last 7 Days", "TODAY()-6", "TODAY()", 17),
    periodRowFormulas("This Month (MTD)", "DATE(YEAR(TODAY()), MONTH(TODAY()), 1)", "TODAY()", 18),
    periodRowFormulas("Last Month", "DATE(YEAR(TODAY()), MONTH(TODAY())-1, 1)", "EOMONTH(TODAY(), -1)", 19),
    periodRowFormulas("🎯 Custom Filter Above", "$D$5", "$F$5", 20),
    [
      "🏆 All-Time Overall",
      "=IF(COUNTA('Daily Summary'!$A$4:$A)=0, \"No sales yet\", TEXT(MIN('Daily Summary'!$A$4:$A), \"mmm d, yyyy\") & \" – \" & TEXT(MAX('Daily Summary'!$A$4:$A), \"mmm d, yyyy\"))",
      "=SUM('Daily Summary'!$C$4:$C)",
      "=SUM('Daily Summary'!$G$4:$G)",
      "=SUM('Daily Summary'!$H$4:$H)",
      "=SUM('Daily Summary'!$I$4:$I) + SUM('Daily Summary'!$J$4:$J)",
      "=IFERROR(I21/D21, 0)",
      "=SUM('Daily Summary'!$O$4:$O)"
    ]
  ];

  const pRange = sh.getRange("B15:I21");
  pRange
    .setValues(periodRows)
    .setFontSize(10)
    .setVerticalAlignment("middle")
    .setBorder(true, true, true, true, true, true, PALETTE.border, SpreadsheetApp.BorderStyle.SOLID);

  sh.getRange("B15:B21").setFontWeight("bold");
  sh.getRange("C15:C21").setFontColor(PALETTE.textMuted).setFontSize(9.5);
  sh.getRange("D15:D21").setNumberFormat(INT_FMT).setHorizontalAlignment("center");
  sh.getRange("E15:I21").setNumberFormat(PESO_FMT);
  sh.getRange("I15:I21").setFontWeight("bold").setFontColor(PALETTE.sageText);

  for (let r = 15; r <= 19; r++) {
    sh.getRange(r, 2, 1, 8).setBackground(r % 2 === 1 ? PALETTE.white : PALETTE.creamBg);
    sh.getRange(r, 9, 1, 1).setBackground(PALETTE.sageBg);
  }
  sh.getRange("B20:I20").setBackground(PALETTE.caramelTint).setFontWeight("bold");
  sh.getRange("B21:I21").setBackground(PALETTE.sageBg).setFontColor(PALETTE.sageText).setFontWeight("bold");

  // Top 5 Best Sellers Snapshot (Rows 23-29)
  sh.getRange("B23:I23")
    .merge()
    .setValue("🏆  TOP 5 BEST-SELLING MENU ITEMS (ALL VERIFIED SALES)")
    .setBackground(PALETTE.espresso)
    .setFontColor(PALETTE.creamBg)
    .setFontSize(11)
    .setFontWeight("bold")
    .setVerticalAlignment("middle");

  sh.getRange("B24:I24")
    .setValues([["Rank", "Menu Item", "", "", "Units Sold", "Unit Share", "Gross Sales (₱)", "Revenue Share"]])
    .setBackground(PALETTE.latteHeader)
    .setFontColor(PALETTE.espresso)
    .setFontWeight("bold")
    .setFontSize(9.5)
    .setVerticalAlignment("middle");
  sh.getRange("C24:E24").merge();
  sh.getRange("B24").setHorizontalAlignment("center");
  sh.getRange("F24:I24").setHorizontalAlignment("right");

  const top5 = (sortedItems || []).slice(0, 5);
  for (let i = 0; i < 5; i++) {
    const rowIdx = 25 + i;
    sh.getRange(rowIdx, 3, 1, 3).merge();
    const rowRange = sh.getRange(rowIdx, 2, 1, 8);
    const bg = i === 0 ? PALETTE.goldRow : i === 1 ? PALETTE.silverRow : i === 2 ? PALETTE.bronzeRow : (i % 2 === 1 ? PALETTE.white : PALETTE.creamBg);
    rowRange
      .setBackground(bg)
      .setVerticalAlignment("middle")
      .setFontSize(10)
      .setBorder(true, true, true, true, true, true, PALETTE.border, SpreadsheetApp.BorderStyle.SOLID);

    if (top5[i]) {
      const it = top5[i];
      const medal = i === 0 ? "🥇 #1" : i === 1 ? "🥈 #2" : i === 2 ? "🥉 #3" : "#" + (i + 1);
      const uShare = totalUnitsAll > 0 ? it.qty / totalUnitsAll : 0;
      const rShare = totalItemRevAll > 0 ? it.rev / totalItemRevAll : 0;
      sh.getRange(rowIdx, 2).setValue(medal).setHorizontalAlignment("center").setFontWeight("bold");
      sh.getRange(rowIdx, 3).setValue(it.name).setFontWeight("bold");
      sh.getRange(rowIdx, 6).setValue(it.qty).setNumberFormat(INT_FMT);
      sh.getRange(rowIdx, 7).setValue(uShare).setNumberFormat(PCT_FMT);
      sh.getRange(rowIdx, 8).setValue(it.rev).setNumberFormat(PESO_FMT).setFontWeight("bold").setFontColor(PALETTE.sageText);
      sh.getRange(rowIdx, 9).setValue(rShare).setNumberFormat(PCT_FMT);
    } else {
      sh.getRange(rowIdx, 2).setValue("#" + (i + 1)).setHorizontalAlignment("center").setFontColor(PALETTE.textMuted);
      sh.getRange(rowIdx, 3).setValue("Waiting for verified orders...").setFontColor(PALETTE.textMuted).setFontStyle("italic");
      sh.getRange(rowIdx, 6).setValue(0).setNumberFormat(INT_FMT);
      sh.getRange(rowIdx, 7).setValue(0).setNumberFormat(PCT_FMT);
      sh.getRange(rowIdx, 8).setValue(0).setNumberFormat(PESO_FMT);
      sh.getRange(rowIdx, 9).setValue(0).setNumberFormat(PCT_FMT);
    }
  }
}

/* ==========================================================================
 * LIVE VISUAL ANALYTICS TAB, HIDDEN _ChartData ENGINE & EMBEDDED CHARTS
 * ========================================================================== */

const ITEM_CATEGORY_LOOKUP_ = [
  ["Americano", "Classic Coffees"], ["Cortado", "Classic Coffees"], ["Flat White", "Classic Coffees"],
  ["Latte", "Classic Coffees"], ["Cappuccino", "Classic Coffees"], ["Macchiato", "Classic Coffees"],
  ["Affogato", "Classic Coffees"], ["Caramel Latte", "Coffee Specials"], ["Salted Caramel Latte", "Coffee Specials"],
  ["Chocolate Mocha Latte", "Coffee Specials"], ["White Mocha Latte", "Coffee Specials"], ["Spanish Latte", "Coffee Specials"],
  ["Butterscotch Latte", "Coffee Specials"], ["Macadamia Nut Latte", "Coffee Specials"], ["Vanilla Latte", "Coffee Specials"],
  ["Strawberry Latte", "Coffee Specials"], ["Kokonut Latte", "Coffee Specials"], ["Cheesecake Latte", "Coffee Specials"],
  ["Peach Garden Latte", "Coffee Specials"], ["Pecan Praline Latte", "Coffee Specials"], ["Roasted Almond Latte", "Coffee Specials"],
  ["Caramel Macchiato", "Coffee Specials"], ["Salted Caramel Macchiato", "Coffee Specials"], ["Matcha Latte", "Matcha Series"],
  ["Ube Matcha Latte", "Matcha Series"], ["Dirty Matcha", "Matcha Series"], ["Strawberry Matcha", "Matcha Series"],
  ["Blueberry Matcha", "Matcha Series"], ["Caramel Drift", "Milk Cloud Foam"], ["Golden Butterscotch", "Milk Cloud Foam"],
  ["Salted Caramel Sky", "Milk Cloud Foam"], ["Chocolaty Drift", "Milk Cloud Foam"], ["Cheezy Cheesecake", "Milk Cloud Foam"],
  ["Pink Strawberry Cloud", "Milk Cloud Foam"], ["Blueberry Midnight Sky", "Milk Cloud Foam"], ["Green Apple Cloud", "Milk Cloud Foam"],
  ["Blue Lemon Horizon", "Milk Cloud Foam"], ["Hawaiian Macadamia Cloud", "Milk Cloud Foam"], ["Toasted Almond Cloud", "Milk Cloud Foam"],
  ["Sweet Peach Garden Cloud", "Milk Cloud Foam"], ["Coconut Paraiso Cloud", "Milk Cloud Foam"], ["Pecan Praline Cloud-Nine", "Milk Cloud Foam"],
  ["Blueberry Milk", "Non-Coffee Milk"], ["Strawberry Milk", "Non-Coffee Milk"], ["Biscoff Milk", "Non-Coffee Milk"],
  ["Milosaurus", "Non-Coffee Milk"], ["Milky Ube", "Non-Coffee Milk"], ["Pistachio Milk", "Non-Coffee Milk"],
  ["ChocoPistache Milk", "Non-Coffee Milk"], ["Cookies and Cream Frappe", "Frappe Series"], ["Milo Madness Frappe", "Frappe Series"],
  ["Double Choco Chip Frappe", "Frappe Series"], ["Classic Nutella Frappe", "Frappe Series"], ["Lotus Biscoff Frappe", "Frappe Series"],
  ["Classic Strawberry Frappe", "Frappe Series"], ["Classic Blueberry Frappe", "Frappe Series"], ["Ubelicious Frappe", "Frappe Series"],
  ["Matchamazing Frappe", "Frappe Series"], ["Pistachio Frappe", "Frappe Series"], ["Coffee Classic Frappucino", "Frappe Series"],
  ["Java Choco Chip Frappucino", "Frappe Series"], ["Caramel Frappucino", "Frappe Series"], ["Salted Caramel Frappucino", "Frappe Series"],
  ["Mocha Frappucino", "Frappe Series"], ["Strawberry Fizz", "Shakes & Coolers"], ["Blueberry Burst", "Shakes & Coolers"],
  ["Green Apple Rush", "Shakes & Coolers"], ["Blue Sparky Lemonade", "Shakes & Coolers"], ["Mango Milkshake", "Shakes & Coolers"],
  ["Banana Milkshake", "Shakes & Coolers"], ["Avocado Milkshake", "Shakes & Coolers"], ["Watermelon Milkshake", "Shakes & Coolers"],
  ["Vanilla Milkshake", "Shakes & Coolers"], ["Strawberry Milkshake", "Shakes & Coolers"], ["Blueberry Milkshake", "Shakes & Coolers"],
  ["Halo-Halo", "Shakes & Coolers"], ["Halo-Halo (Regular)", "Shakes & Coolers"], ["Halo-Halo (Double Scooped)", "Shakes & Coolers"],
  ["Wings Combo Meal", "Tambayan Wings"], ["8 Pieces Wings Platter", "Tambayan Wings"],
  ["15 Pieces Wings Platter", "Tambayan Wings"], ["Extra Cup of Rice", "Tambayan Wings"], ["Extra Glass of Drink", "Tambayan Wings"],
  ["Pork Tapsilog", "Silogs & Meals"], ["Beef Tapsilog", "Silogs & Meals"], ["Hotsilog", "Silogs & Meals"],
  ["Longsilog", "Silogs & Meals"], ["Cornsilog", "Silogs & Meals"], ["Spamsilog", "Silogs & Meals"],
  ["Sizzling Sisig", "Silogs & Meals"], ["Sizzling Sisig w/ Egg", "Silogs & Meals"], ["Bicol Express", "Silogs & Meals"],
  ["Siomai", "Bites & Burgers"], ["Siomai (1 pc)", "Bites & Burgers"],
  ["Squid Roll", "Bites & Burgers"], ["Squid Roll (1 pc)", "Bites & Burgers"],
  ["Squid Ball", "Bites & Burgers"], ["Squid Ball (1 pc)", "Bites & Burgers"],
  ["Fish Ball", "Bites & Burgers"], ["Fish Ball (1 pc)", "Bites & Burgers"],
  ["Tempura", "Bites & Burgers"], ["Tempura (1 pc)", "Bites & Burgers"],
  ["Kikiam", "Bites & Burgers"], ["Kikiam (1 pc)", "Bites & Burgers"],
  ["Cheese Tteokbokki", "Bites & Burgers"], ["Cheese Ramen", "Bites & Burgers"], ["Buldak Carbonara", "Bites & Burgers"],
  ["Buldak Cream Carbonara", "Bites & Burgers"], ["Buldak Sweet N Spicy", "Bites & Burgers"], ["Buldak Cheese", "Bites & Burgers"],
  ["French Fries", "Bites & Burgers"], ["Burger", "Bites & Burgers"], ["Burger w/ Egg", "Bites & Burgers"],
  ["Burger w/ Cheese N Egg", "Bites & Burgers"], ["Burger Overload", "Bites & Burgers"], ["Coke", "Bottled & Cans"],
  ["Coke Zero", "Bottled & Cans"], ["350 ml Water", "Bottled & Cans"], ["Calli", "Bottled & Cans"], ["Red Horse Canned", "Bottled & Cans"],
  ["Bacardi Gold (Shot)", "Spirits"], ["Absolut Vodka (Shot)", "Spirits"], ["Fortunela (Shot)", "Spirits"],
  ["Arbor Mist (Shot)", "Spirits"], ["Laika (Shot)", "Spirits"], ["Fontana Sweet Red (Shot)", "Spirits"],
  ["Tia Maria (Shot)", "Spirits"], ["Jose Cuervo (Shot)", "Spirits"], ["Johnnie Walker Black Label (Shot)", "Spirits"],
  ["Johnnie Walker Red (Shot)", "Spirits"], ["Jack Daniel's (Shot)", "Spirits"], ["Johnnie Walker Double Black (Shot)", "Spirits"],
  ["Fundador Exclusivo (Shot)", "Spirits"], ["Johnnie Walker Aged (Shot)", "Spirits"], ["Woodbridge Cabernet Sauvignon (Shot)", "Spirits"],
  ["Yellow Tail (Shot)", "Spirits"], ["Four Roses (Shot)", "Spirits"], ["Tanqueray London Dry Gin (Shot)", "Spirits"],
  ["Tequila Rose (Shot)", "Spirits"], ["Baileys (Shot)", "Spirits"], ["Johnnie Walker Blonde (Shot)", "Spirits"],
  ["Johnnie Walker Green Label (Shot)", "Spirits"], ["Bacardi White (Shot)", "Spirits"], ["Russian Standard Vodka (Shot)", "Spirits"],
  ["Captain Morgan (Shot)", "Spirits"], ["Scottish Legacy (Shot)", "Spirits"], ["Dewar's (Shot)", "Spirits"],
  ["Canadian Club (Shot)", "Spirits"], ["Obikwa Merlot (Shot)", "Spirits"], ["Cossack Vodka (Shot)", "Spirits"],
  ["Benchmark (Shot)", "Spirits"], ["Smirnoff Vodka (Shot)", "Spirits"], ["Paul Madison (Shot)", "Spirits"],
  ["Bacardi Black (Shot)", "Spirits"], ["VAT 69 (Shot)", "Spirits"], ["Rare J&B (Shot)", "Spirits"]
];

function ensureVisualAnalyticsAndCharts_(ss) {
  let dataSh = ss.getSheetByName(TAB_CHART_DATA);
  if (!dataSh) {
    dataSh = ss.insertSheet(TAB_CHART_DATA);
    populateChartDataFormulas_(dataSh);
    dataSh.hideSheet();
  }

  let visSh = ss.getSheetByName(TAB_VISUALS);
  if (!visSh) {
    visSh = ss.insertSheet(TAB_VISUALS);
    visSh.setTabColor("#D97706");
    visSh.setHiddenGridlines(true);
    paintVisualAnalyticsCanvas_(ss, visSh, dataSh);
  }
}

function populateChartDataFormulas_(sh) {
  sh.getRange("A1:G1").setValues([["Date", "Net Sales (₱)", "Verified Orders", "Cash (₱)", "GCash (₱)", "Maya (₱)", "Bank / Card (₱)"]]);
  sh.getRange("A2").setFormula("=IFERROR(LET(d, SORT(ARRAY_CONSTRAIN(FILTER({'Daily Summary'!A4:A, 'Daily Summary'!O4:O, 'Daily Summary'!C4:C, 'Daily Summary'!G4:J}, 'Daily Summary'!A4:A<>\"\"), 30, 7), 1, TRUE), {ARRAYFORMULA(TEXT(INDEX(d,,1), \"mmm d (ddd)\")), INDEX(d,,2), INDEX(d,,3), INDEX(d,,4), INDEX(d,,5), INDEX(d,,6), INDEX(d,,7)}))");

  sh.getRange("I1:K1").setValues([["Date", "Net Sales (₱)", "Verified Orders"]]);
  sh.getRange("I2").setFormula("=IFERROR(LET(d, SORT(FILTER({'Daily Summary'!A4:A, 'Daily Summary'!O4:O, 'Daily Summary'!C4:C}, 'Daily Summary'!A4:A>='Sales Overview'!$D$5, 'Daily Summary'!A4:A<='Sales Overview'!$F$5), 1, TRUE), {ARRAYFORMULA(TEXT(INDEX(d,,1), \"mmm d\")), INDEX(d,,2), INDEX(d,,3)}))");

  sh.getRange("M1:N5").setValues([
    ["Payment Method", "Revenue (₱)"],
    ["Cash", "=SUMIFS('Daily Summary'!$G$4:$G, 'Daily Summary'!$A$4:$A, \">=\"&'Sales Overview'!$D$5, 'Daily Summary'!$A$4:$A, \"<=\"&'Sales Overview'!$F$5)"],
    ["GCash", "=SUMIFS('Daily Summary'!$H$4:$H, 'Daily Summary'!$A$4:$A, \">=\"&'Sales Overview'!$D$5, 'Daily Summary'!$A$4:$A, \"<=\"&'Sales Overview'!$F$5)"],
    ["Maya", "=SUMIFS('Daily Summary'!$I$4:$I, 'Daily Summary'!$A$4:$A, \">=\"&'Sales Overview'!$D$5, 'Daily Summary'!$A$4:$A, \"<=\"&'Sales Overview'!$F$5)"],
    ["Bank / Card", "=SUMIFS('Daily Summary'!$J$4:$J, 'Daily Summary'!$A$4:$A, \">=\"&'Sales Overview'!$D$5, 'Daily Summary'!$A$4:$A, \"<=\"&'Sales Overview'!$F$5)"]
  ]);

  sh.getRange("M8:O12").setValues([
    ["Fulfillment & Channel", "Revenue (₱)", "Orders"],
    ["Dine-In • Counter", "=SUMIFS('Transactions'!$O$3:$O, 'Transactions'!$G$3:$G, \"<>VOIDED\", 'Transactions'!$F$3:$F, \"Dine-In\", 'Transactions'!$D$3:$D, \"Counter POS\")", "=COUNTIFS('Transactions'!$G$3:$G, \"<>VOIDED\", 'Transactions'!$F$3:$F, \"Dine-In\", 'Transactions'!$D$3:$D, \"Counter POS\")"],
    ["Takeout • Counter", "=SUMIFS('Transactions'!$O$3:$O, 'Transactions'!$G$3:$G, \"<>VOIDED\", 'Transactions'!$F$3:$F, \"Takeout\", 'Transactions'!$D$3:$D, \"Counter POS\")", "=COUNTIFS('Transactions'!$G$3:$G, \"<>VOIDED\", 'Transactions'!$F$3:$F, \"Takeout\", 'Transactions'!$D$3:$D, \"Counter POS\")"],
    ["Dine-In • Phone QR", "=SUMIFS('Transactions'!$O$3:$O, 'Transactions'!$G$3:$G, \"<>VOIDED\", 'Transactions'!$F$3:$F, \"Dine-In\", 'Transactions'!$D$3:$D, \"Phone QR\")", "=COUNTIFS('Transactions'!$G$3:$G, \"<>VOIDED\", 'Transactions'!$F$3:$F, \"Dine-In\", 'Transactions'!$D$3:$D, \"Phone QR\")"],
    ["Takeout • Phone QR", "=SUMIFS('Transactions'!$O$3:$O, 'Transactions'!$G$3:$G, \"<>VOIDED\", 'Transactions'!$F$3:$F, \"Takeout\", 'Transactions'!$D$3:$D, \"Phone QR\")", "=COUNTIFS('Transactions'!$G$3:$G, \"<>VOIDED\", 'Transactions'!$F$3:$F, \"Takeout\", 'Transactions'!$D$3:$D, \"Phone QR\")"]
  ]);

  const hRows = [["HourNum", "Hour", "Hourly Sales (₱)", "Orders"]];
  for (let h = 9; h <= 22; h++) {
    const r = hRows.length + 1;
    const lbl = h === 12 ? "12 PM" : h < 12 ? h + " AM" : (h - 12) + " PM";
    hRows.push([
      h,
      lbl,
      "=IFERROR(SUMPRODUCT(('Transactions'!$G$3:$G$5000<>\"VOIDED\")*('Transactions'!$B$3:$B$5000<>\"\")*(HOUR('Transactions'!$B$3:$B$5000)=P" + r + ")*('Transactions'!$O$3:$O$5000)), 0)",
      "=IFERROR(SUMPRODUCT(('Transactions'!$G$3:$G$5000<>\"VOIDED\")*('Transactions'!$B$3:$B$5000<>\"\")*(HOUR('Transactions'!$B$3:$B$5000)=P" + r + ")), 0)"
    ]);
  }
  sh.getRange(1, 16, hRows.length, 4).setValues(hRows);
  sh.getRange("Q2:Q15").setNumberFormat("h AM/PM");

  sh.getRange("U1:W1").setValues([["Menu Item", "Gross Sales (₱)", "Units Sold"]]);
  sh.getRange("U2").setFormula("=IFERROR(LET(t, ARRAY_CONSTRAIN(SORT(FILTER({'Best Sellers'!B3:B, 'Best Sellers'!E3:E, 'Best Sellers'!C3:C}, 'Best Sellers'!B3:B<>\"\"), 2, FALSE), 10, 3), {ARRAYFORMULA(REGEXREPLACE(REGEXREPLACE(REGEXREPLACE(REGEXREPLACE(REGEXREPLACE(INDEX(t,,1), \"^([0-9]+) Pieces Wings Platter$\", \"$1-Pc Wings\"), \"^Sizzling Sisig w/ Egg$\", \"Sisig w/ Egg\"), \"^Burger w/ Cheese N Egg$\", \"Burger Chz+Egg\"), \"^Lotus Biscoff Frappe$\", \"Biscoff Frappe\"), \"^Caramel Macchiato$\", \"Caramel Macch.\")), INDEX(t,,2), INDEX(t,,3)}))");

  sh.getRange("U14:W14").setValues([["Menu Item", "Units Sold", "Gross Sales (₱)"]]);
  sh.getRange("U15").setFormula("=IFERROR(LET(t, ARRAY_CONSTRAIN(FILTER({'Best Sellers'!B3:B, 'Best Sellers'!C3:C, 'Best Sellers'!E3:E}, 'Best Sellers'!B3:B<>\"\"), 10, 3), {ARRAYFORMULA(REGEXREPLACE(REGEXREPLACE(REGEXREPLACE(REGEXREPLACE(REGEXREPLACE(INDEX(t,,1), \"^([0-9]+) Pieces Wings Platter$\", \"$1-Pc Wings\"), \"^Sizzling Sisig w/ Egg$\", \"Sisig w/ Egg\"), \"^Burger w/ Cheese N Egg$\", \"Burger Chz+Egg\"), \"^Lotus Biscoff Frappe$\", \"Biscoff Frappe\"), \"^Caramel Macchiato$\", \"Caramel Macch.\")), INDEX(t,,2), INDEX(t,,3)}))");

  const lookupAll = [["Base Item Name", "Category"]].concat(ITEM_CATEGORY_LOOKUP_);
  sh.getRange(1, 25, lookupAll.length, 2).setValues(lookupAll);

  const cats = ["Classic Coffees", "Coffee Specials", "Matcha Series", "Milk Cloud Foam", "Non-Coffee Milk", "Frappe Series", "Shakes & Coolers", "Tambayan Wings", "Silogs & Meals", "Bites & Burgers", "Bottled & Cans", "Spirits", "Other / Custom"];
  const catRows = cats.map(function (c, i) {
    const r = 42 + i;
    return [
      c,
      "=IFERROR(SUMPRODUCT(ARRAYFORMULA((IFNA(VLOOKUP('Best Sellers'!$B$3:$B$250, $Y$2:$Z$" + lookupAll.length + ", 2, FALSE), IF('Best Sellers'!$B$3:$B$250=\"\", \"\", \"Other / Custom\"))=U" + r + ")*VALUE(N('Best Sellers'!$E$3:$E$250)))), 0)",
      "=IFERROR(SUMPRODUCT(ARRAYFORMULA((IFNA(VLOOKUP('Best Sellers'!$B$3:$B$250, $Y$2:$Z$" + lookupAll.length + ", 2, FALSE), IF('Best Sellers'!$B$3:$B$250=\"\", \"\", \"Other / Custom\"))=U" + r + ")*VALUE(N('Best Sellers'!$C$3:$C$250)))), 0)"
    ];
  });
  sh.getRange(42, 21, catRows.length, 3).setValues(catRows);
  sh.getRange("U27:W27").setValues([["Menu Category", "Gross Sales (₱)", "Units Sold"]]);
  sh.getRange("U28").setFormula("=IFERROR(SORT(FILTER(U42:W54, V42:V54>0), 2, FALSE))");

  // Repeat Customers & VIP Loyalty Engine (Cols AB:AM — case-insensitive, excludes voids & 1-letter/unnamed placeholders)
  sh.getRange("AB1:AF1").setValues([["Customer Name", "Verified Orders", "Total Spend (₱)", "Avg Order (₱)", "Last Visit"]]);
  sh.getRange("AB2").setFormula("=IFERROR(LET(rawNames, ARRAYFORMULA(REGEXREPLACE(TRIM(TO_TEXT('Transactions'!E3:E5000)), \"\\s+\", \" \")), statuses, ARRAYFORMULA(TRIM(TO_TEXT('Transactions'!G3:G5000))), totals, ARRAYFORMULA(N('Transactions'!O3:O5000)), dates, ARRAYFORMULA(TEXT('Transactions'!A3:A5000, \"yyyy-mm-dd\")), valid, ARRAYFORMULA((statuses<>\"VOIDED\")*(statuses<>\"\")*(LEN(rawNames)>=2)*NOT(REGEXMATCH(LOWER(rawNames), \"^(walk[- ]?in.*|guest.*|customer.*|unnamed.*|none|n/a|-+)$\"))), cleanTbl, FILTER({ARRAYFORMULA(PROPER(rawNames)), totals, dates}, valid), QUERY(cleanTbl, \"select Col1, count(Col1), sum(Col2), avg(Col2), max(Col3) group by Col1 order by count(Col1) desc, sum(Col2) desc label count(Col1) '', sum(Col2) '', avg(Col2) '', max(Col3) ''\", 0)))");

  sh.getRange("AH1:AJ1").setValues([["Customer", "Orders", "Total Spend (₱)"]]);
  sh.getRange("AH2").setFormula("=IFERROR(ARRAY_CONSTRAIN(FILTER({AB2:AB500, AC2:AC500, AD2:AD500}, AB2:AB500<>\"\"), 10, 3))");
  sh.getRange("AD2:AE500").setNumberFormat("₱#,##0");
  sh.getRange("AJ2:AJ11").setNumberFormat("₱#,##0");

  sh.getRange("AH14:AJ14").setValues([["Customer", "Total Spend (₱)", "Orders"]]);
  sh.getRange("AH15").setFormula("=IFERROR(ARRAY_CONSTRAIN(SORT(FILTER({AB2:AB500, AD2:AD500, AC2:AC500}, AB2:AB500<>\"\"), 2, FALSE), 10, 3))");
  sh.getRange("AI15:AI24").setNumberFormat("₱#,##0");

  sh.getRange("AL1:AM7").setValues([
    ["Metric", "Value"],
    ["Unique Named Customers", "=COUNTA(AB2:AB500)"],
    ["Repeat Regulars (2+ Orders)", "=COUNTIF(AC2:AC500, \">=2\")"],
    ["Orders from Repeat Regulars", "=SUMIF(AC2:AC500, \">=2\", AC2:AC500)"],
    ["Revenue from Repeat Regulars", "=SUMIF(AC2:AC500, \">=2\", AD2:AD500)"],
    ["Top Repeat Regular Label", "=IF(AB2=\"\", \"—\", AB2 & \"  •  \" & AC2 & IF(AC2=1, \" order\", \" orders\") & \" (\" & TEXT(AD2, \"₱#,##0\") & \")\")"],
    ["Top VIP Spend Label", "=IF(AH15=\"\", \"—\", AH15 & \"  •  \" & TEXT(AI15, \"₱#,##0\") & \" (\" & AJ15 & IF(AJ15=1, \" order\", \" orders\") & \")\")"]
  ]);
}

function paintVisualAnalyticsCanvas_(ss, visSh, dataSh) {
  const widths = [24, 140, 140, 140, 140, 20, 140, 140, 140, 140, 24];
  for (let i = 0; i < widths.length; i++) visSh.setColumnWidth(i + 1, widths[i]);
  visSh.getRange("A1:K99").setBackground(PALETTE.creamBg).setFontFamily("Arial");
  visSh.setRowHeight(1, 14);
  visSh.setRowHeight(2, 42);
  visSh.setRowHeight(3, 26);
  visSh.setRowHeight(4, 14);
  visSh.setRowHeight(5, 24);
  visSh.setRowHeight(6, 38);
  visSh.setRowHeight(7, 16);
  visSh.setRowHeight(8, 32);
  visSh.setRowHeights(9, 16, 21);
  visSh.setRowHeight(25, 14);
  visSh.setRowHeight(26, 32);
  visSh.setRowHeights(27, 16, 21);
  visSh.setRowHeight(43, 14);
  visSh.setRowHeight(44, 32);
  visSh.setRowHeights(45, 16, 21);
  visSh.setRowHeight(61, 14);
  visSh.setRowHeight(62, 32);
  visSh.setRowHeight(63, 12);
  visSh.setRowHeight(64, 24);
  visSh.setRowHeight(65, 38);
  visSh.setRowHeight(66, 12);
  visSh.setRowHeights(67, 16, 21);
  visSh.setRowHeight(83, 14);
  visSh.setRowHeight(84, 30);
  visSh.setRowHeight(85, 28);
  visSh.setRowHeights(86, 12, 27);
  visSh.setRowHeight(98, 18);

  visSh.getRange("B2:J2").merge().setValue("📊  TAMBAYAN CAFE — VISUAL ANALYTICS & CAFE INSIGHTS")
    .setBackground(PALETTE.espresso).setFontColor(PALETTE.creamBg).setFontSize(14).setFontWeight("bold").setVerticalAlignment("middle");
  visSh.getRange("B3:J3").merge()
    .setFormula("=\"Live Auto-Updating Charts   •   \" & 'Daily Summary'!C2 & \" Verified Orders   •   \" & TEXT('Daily Summary'!O2, \"₱#,##0.00\") & \" Net Revenue   •   👑 Top Regular: \" & IF('_ChartData'!AB2=\"\", \"—\", '_ChartData'!AB2 & \" (\" & '_ChartData'!AC2 & \" orders)\")")
    .setBackground(PALETTE.roast).setFontColor("#EADBC8").setFontSize(10).setVerticalAlignment("middle");
  visSh.getRange("B8:J8").merge().setValue("📈  1. DAILY REVENUE MOMENTUM & PEAK CAFE HOURS")
    .setBackground(PALETTE.espresso).setFontColor(PALETTE.creamBg).setFontSize(11).setFontWeight("bold").setVerticalAlignment("middle");
  visSh.getRange("B26:J26").merge().setValue("🍽️  2. MENU CATEGORY MIX & TOP MONEY-MAKING ITEMS")
    .setBackground(PALETTE.espresso).setFontColor(PALETTE.creamBg).setFontSize(11).setFontWeight("bold").setVerticalAlignment("middle");
  visSh.getRange("B44:J44").merge().setValue("💳  3. PAYMENT CHANNEL TRENDS & ORDER FULFILLMENT SPLIT")
    .setBackground(PALETTE.espresso).setFontColor(PALETTE.creamBg).setFontSize(11).setFontWeight("bold").setVerticalAlignment("middle");
  visSh.getRange("B62:J62").merge().setValue("👑  4. CUSTOMER LOYALTY, REPEAT REGULARS & VIP SPENDERS")
    .setBackground(PALETTE.espresso).setFontColor(PALETTE.creamBg).setFontSize(11).setFontWeight("bold").setVerticalAlignment("middle");

  function styleVisCard(lblA1, valA1, title, formula, bg, borderCol, titleCol, valCol, valSize) {
    const l = visSh.getRange(lblA1).merge();
    const v = visSh.getRange(valA1).merge();
    l.setValue(title).setBackground(bg).setFontColor(titleCol).setFontSize(9).setFontWeight("bold").setVerticalAlignment("bottom").setHorizontalAlignment("center");
    v.setFormula(formula).setBackground(bg).setFontColor(valCol).setFontSize(valSize || 11).setFontWeight("bold").setVerticalAlignment("middle").setHorizontalAlignment("center");
    visSh.getRange(l.getRow(), l.getColumn(), 2, 2).setBorder(true, true, true, true, false, false, borderCol, SpreadsheetApp.BorderStyle.SOLID);
  }

  styleVisCard("B64:C64", "B65:C65", "👑 #1 MOST REPEAT CUSTOMER", "='_ChartData'!AM6", PALETTE.amberBg, PALETTE.amberBorder, PALETTE.amberText, PALETTE.amberText, 12);
  styleVisCard("D64:E64", "D65:E65", "💎 #1 VIP CUSTOMER BY SPEND", "='_ChartData'!AM7", PALETTE.sageBg, PALETTE.sageBorder, PALETTE.sageText, PALETTE.sageText, 12);
  styleVisCard("G64:H64", "G65:H65", "🔁 REPEAT REGULARS (2+ VISITS)", "=IF('_ChartData'!AM2=0, \"—\", '_ChartData'!AM3 & \" regulars  •  \" & TEXT('_ChartData'!AM3/'_ChartData'!AM2, \"0%\") & \" of guests\")", PALETTE.caramelTint, PALETTE.caramelBorder, PALETTE.roast, PALETTE.espresso, 11);
  styleVisCard("I64:J64", "I65:J65", "💰 SALES FROM REPEAT REGULARS", "=IF('_ChartData'!AM5=0, \"—\", TEXT('_ChartData'!AM5, \"₱#,##0\") & \"  •  \" & '_ChartData'!AM4 & \" orders\")", PALETTE.lavenderBg, PALETTE.lavenderBorder, PALETTE.lavenderText, PALETTE.lavenderText, 11);

  visSh.getRange("B84:J84").merge().setValue("🏆  TOP 12 REPEAT REGULARS & LOYALTY LEADERBOARD (AUTO-RANKED FROM VERIFIED ORDERS)")
    .setBackground(PALETTE.roast).setFontColor(PALETTE.creamBg).setFontSize(11).setFontWeight("bold").setVerticalAlignment("middle");

  visSh.getRange("B85:J85").setValues([["Rank", "Customer Name", "", "Loyalty Tier", "Verified Orders", "", "Avg Spend (₱)", "Total Spend (₱)", "Last Visit"]])
    .setBackground(PALETTE.latteHeader).setFontColor(PALETTE.espresso).setFontSize(10).setFontWeight("bold").setVerticalAlignment("middle");
  visSh.getRange("C85:D85").merge();
  visSh.getRange("F85:G85").merge();
  visSh.getRange("B85").setHorizontalAlignment("center");
  visSh.getRange("E85:G85").setHorizontalAlignment("center");
  visSh.getRange("H85:I85").setHorizontalAlignment("right");
  visSh.getRange("J85").setHorizontalAlignment("center");

  for (let i = 0; i < 12; i++) {
    const r = 86 + i;
    const srcR = 2 + i;
    const medal = i === 0 ? "🥇 #1" : i === 1 ? "🥈 #2" : i === 2 ? "🥉 #3" : "#" + (i + 1);
    const bg = i === 0 ? PALETTE.goldRow : i === 1 ? PALETTE.silverRow : i === 2 ? PALETTE.bronzeRow : (i % 2 === 1 ? PALETTE.white : PALETTE.creamBg);
    visSh.getRange(r, 3, 1, 2).merge();
    visSh.getRange(r, 6, 1, 2).merge();
    visSh.getRange(r, 2, 1, 9).setBackground(bg).setVerticalAlignment("middle").setFontSize(10);
    visSh.getRange(r, 2).setFormula("=IF('_ChartData'!AB" + srcR + "=\"\", \"#" + (i + 1) + "\", \"" + medal + "\")").setHorizontalAlignment("center").setFontWeight("bold");
    visSh.getRange(r, 3).setFormula("=IF('_ChartData'!AB" + srcR + "=\"\", \"Waiting for more repeat guests...\", '_ChartData'!AB" + srcR + ")").setFontWeight("bold");
    visSh.getRange(r, 5).setFormula("=IF('_ChartData'!AB" + srcR + "=\"\", \"—\", IF('_ChartData'!AC" + srcR + ">=5, \"👑 VIP Regular\", IF('_ChartData'!AC" + srcR + ">=3, \"⭐ Loyal Regular\", IF('_ChartData'!AC" + srcR + ">=2, \"🔁 Repeat Guest\", \"🌱 First Visit\"))))").setHorizontalAlignment("center").setFontSize(9).setFontWeight("bold").setFontColor(PALETTE.roast);
    visSh.getRange(r, 6).setFormula("=IF('_ChartData'!AB" + srcR + "=\"\", 0, '_ChartData'!AC" + srcR + ")").setHorizontalAlignment("center").setNumberFormat(INT_FMT).setFontWeight("bold");
    visSh.getRange(r, 8).setFormula("=IF('_ChartData'!AB" + srcR + "=\"\", 0, '_ChartData'!AE" + srcR + ")").setHorizontalAlignment("right").setNumberFormat(PESO_FMT);
    visSh.getRange(r, 9).setFormula("=IF('_ChartData'!AB" + srcR + "=\"\", 0, '_ChartData'!AD" + srcR + ")").setHorizontalAlignment("right").setNumberFormat(PESO_FMT).setFontWeight("bold").setFontColor(PALETTE.sageText);
    visSh.getRange(r, 10).setFormula("=IF('_ChartData'!AB" + srcR + "=\"\", \"—\", '_ChartData'!AF" + srcR + ")").setHorizontalAlignment("center").setFontSize(9).setFontColor(PALETTE.textMuted);
  }
  visSh.getRange("B85:J97").setBorder(true, true, true, true, true, true, PALETTE.border, SpreadsheetApp.BorderStyle.SOLID);

  const cRepeat = visSh.newChart()
    .setChartType(Charts.ChartType.BAR)
    .addRange(dataSh.getRange("AH1:AI11"))
    .setPosition(67, 2, 0, 8)
    .setOption("title", "Most Repeat Customers — Top 10 by Order Count")
    .setOption("subtitle", "Named regulars ranked by verified repeat orders (case-insensitive)")
    .setOption("legend", { position: "none" })
    .setOption("colors", ["#D97706"])
    .setOption("width", 560)
    .setOption("height", 320)
    .build();
  visSh.insertChart(cRepeat);

  const cVip = visSh.newChart()
    .setChartType(Charts.ChartType.BAR)
    .addRange(dataSh.getRange("AH14:AI24"))
    .setPosition(67, 7, 0, 8)
    .setOption("title", "Top 10 VIP Customers — Highest Total Spend (₱)")
    .setOption("subtitle", "Named customers ranked by cumulative peso spend across verified orders")
    .setOption("legend", { position: "none" })
    .setOption("colors", ["#2E7D32"])
    .setOption("width", 560)
    .setOption("height", 320)
    .build();
  visSh.insertChart(cVip);
}

/* ==========================================================================
 * SMALL DATE & JSON UTILITIES
 * ========================================================================== */

function sortTransactionsChronologically_(rows) {
  rows.sort(function (a, b) {
    const da = String(a[0] || "");
    const db = String(b[0] || "");
    if (da !== db) return db.localeCompare(da);

    const ta = timeStrToMinutes_(a[1]);
    const tb = timeStrToMinutes_(b[1]);
    if (ta !== tb) return tb - ta;

    const msa = extractOrderEpochMs_(a[16]);
    const msb = extractOrderEpochMs_(b[16]);
    if (msa !== msb) return msb - msa;

    const na = parseInt(String(a[2] || "").replace(/[^0-9]/g, ""), 10) || 0;
    const nb = parseInt(String(b[2] || "").replace(/[^0-9]/g, ""), 10) || 0;
    if (na !== nb) return nb - na;

    return String(b[16] || "").localeCompare(String(a[16] || ""));
  });
}

function timeStrToMinutes_(val) {
  if (!val) return -1;
  if (val instanceof Date) {
    const hhmm = Utilities.formatDate(val, "Asia/Manila", "HH:mm").split(":");
    return (Number(hhmm[0]) || 0) * 60 + (Number(hhmm[1]) || 0);
  }
  const m = String(val).trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!m) return -1;
  let hr = parseInt(m[1], 10) || 0;
  const mn = parseInt(m[2], 10) || 0;
  const sc = parseInt(m[3] || "0", 10) || 0;
  const ampm = (m[4] || "").toUpperCase();
  if (ampm === "PM" && hr < 12) hr += 12;
  else if (ampm === "AM" && hr === 12) hr = 0;
  return hr * 60 + mn + sc / 60;
}

function extractOrderEpochMs_(orderId) {
  const m = String(orderId || "").match(/(?:^|_)(\d{12,15})(?:_|$)/);
  return m ? Number(m[1]) || 0 : 0;
}

function cleanDateStr_(val) {
  if (!val) return "";
  if (val instanceof Date) {
    return Utilities.formatDate(val, "Asia/Manila", "yyyy-MM-dd");
  }
  const s = String(val).trim();
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    const mo = ("0" + m[2]).slice(-2);
    const dy = ("0" + m[3]).slice(-2);
    return m[1] + "-" + mo + "-" + dy;
  }
  return s;
}

function dayOfWeekShort_(yr, mo, dy) {
  if (!yr || !mo || !dy) return "";
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const utc = new Date(Date.UTC(yr, mo - 1, dy));
  return names[utc.getUTCDay()] || "";
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
