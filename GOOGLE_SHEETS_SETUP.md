# Tambayan Cafe POS — Live Google Sheets Dashboard & Sync Guide

Your POS automatically syncs every verified order, edit, and void to a color-coded, easy-on-the-eyes **Google Sheet** whenever the tablet has Wi-Fi, while keeping **`⬇️ Export CSV`** right beside it as a backup.

## What Gets Created & Updated Automatically (4 Color-Coded Tabs)

1. **`📊 Sales Overview` (Executive Dashboard + Custom Date-Range Filter)**
   - **Clickable Period Filter (`From Date` → `To Date`):** Double-click either date box (`D5` or `F5`) to open Google Sheets' built-in calendar picker. All 8 color-coded KPI cards (**Total Net Sales**, **Verified Orders**, **Avg Spend per Order**, **Counter vs Phone QR**, **Cash**, **GCash**, **Maya & Bank/Card**, and **Takeout Boxes / Discounts / Voids**) recalculate **instantly** for that exact date window.
   - **At-a-Glance Period Comparison Table:** Compares **Today**, **Yesterday**, **Last 7 Days**, **This Month (MTD)**, **Last Month**, **Your Custom Filter**, and **All-Time Overall** side by side without touching a single filter.
   - **Top 5 Best Sellers Snapshot:** Highlights your 🥇 #1, 🥈 #2, and 🥉 #3 top-selling items right on the first screen.

2. **`📅 Daily Summary`**
   - Frozen All-Time Totals strip at the top plus day-by-day rows showing Date, Day of Week (`Mon`–`Sun`), Verified Orders, Counter vs Phone QR split, Voided count, Cash, GCash, Maya, Bank/Card, Takeout Boxes & Fees, Discounts, Avg Order Value, and **Total Net Sales (₱)**.

3. **`🧾 Transactions`**
   - Every Counter POS and Phone QR order arranged newest-first with soft pastel status & payment badges (`Cash` mint, `GCash` sky blue, `Maya` teal, `Bank/Card` lavender, `COMPLETED` sage green, `VOIDED` soft rose).
   - **Edits and voids update the existing row in place by Order ID — zero duplicate rows.**

4. **`🏆 Best Sellers`**
   - Full ranked menu leaderboard showing Units Sold, Share of Units (`%`), Gross Item Sales (`₱`), and Share of Revenue (`%`).

## How Offline-to-Wi-Fi Sync Works
- If Wi-Fi drops during a rush, orders save locally on the tablet and **`📊 Sales`** displays **`🟡 X waiting for Wi-Fi`**.
- As soon as Wi-Fi reconnects, queued orders, edits, and voids upload automatically in the background and the badge turns **`🟢 Synced to Sheets`**.

## One-Time Setup Steps (If Linking a New Sheet Manually)
1. Create a blank Google Sheet (`https://sheets.new`) and copy its URL (`https://docs.google.com/spreadsheets/d/.../edit`).
2. Click **Extensions → Apps Script**, replace `Code.gs` with the full contents of `GOOGLE_SHEETS_APPS_SCRIPT.gs`, and click **Save**.
3. Click **Deploy → New deployment** → choose **Web app** (*Execute as:* `Me`, *Who has access:* `Anyone`), authorize access, and copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).
4. In Tambayan POS **`📊 Sales`**, tap **`⚙️`**, paste both URLs, and tap **`💾 Save & Sync All Orders`**.
