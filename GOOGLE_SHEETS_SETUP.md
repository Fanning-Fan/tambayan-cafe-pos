# Tambayan Cafe POS — Live Google Sheets Dashboard & Sync Guide

Your POS automatically syncs every verified order, edit, and void to a color-coded, easy-on-the-eyes **Google Sheet** whenever the tablet has Wi-Fi, while keeping **`⬇️ Export CSV`** right beside it as a backup.

## What Gets Created & Updated Automatically (5 Color-Coded Tabs + 12 Live Charts)

1. **`📊 Sales Overview` (Executive Dashboard + Custom Date-Range Filter + Live Period Visuals)**
   - **Clickable Period Filter (`From Date` → `To Date`):** Double-click either date box (`D5` or `F5`) to open Google Sheets' built-in calendar picker. All 8 color-coded KPI cards (**Total Net Sales**, **Verified Orders**, **Avg Spend per Order**, **Counter vs Phone QR**, **Cash**, **GCash**, **Maya & Bank/Card**, and **Takeout Boxes / Discounts / Voids**) AND the **2 Period Visual Snapshot charts** (**Selected Period — Daily Net Sales & Orders** combo chart + **Selected Period — Payment Method Mix** donut chart) recalculate **instantly** for that exact date window.
   - **At-a-Glance Period Comparison Table:** Compares **Today**, **Yesterday**, **Last 7 Days**, **This Month (MTD)**, **Last Month**, **Your Custom Filter**, and **All-Time Overall** side by side without touching a single filter.
   - **Top 5 Best Sellers Snapshot:** Highlights your 🥇 #1, 🥈 #2, and 🥉 #3 top-selling items right on the first screen.

2. **`📈 Visual Analytics` (Dedicated Bento-Grid Chart Dashboard + Smart Cafe & Loyalty Insights)**
   - **8 Actionable Insight Cards:** Auto-highlights **Peak Rush Hour** (`8 PM • 21 orders`), **Record Single-Day Sales**, **#1 Revenue Menu Category**, **Dine-In vs. Takeout Order Split (%)**, **👑 #1 Most Repeat Customer**, **💎 #1 VIP Customer by Spend**, **🔁 Repeat Regulars (`2+ Visits`)**, and **💰 Sales from Repeat Regulars**.
   - **8 Live Auto-Updating Charts + Regulars Leaderboard:**
     1. **Daily Net Sales & Order Volume** — Chronological combo chart (`₱` revenue bars + verified order count curve).
     2. **Peak Cafe Hours (`9 AM – 10 PM`)** — Time-of-day sales & order rush pattern for staffing and kitchen prep.
     3. **Revenue by Menu Category (`₱`)** — Ranked horizontal bar chart showing which menu categories drive gross sales.
     4. **Top 10 Money-Making Menu Items (`₱`)** — Highest peso revenue earners on the menu.
     5. **Daily Payment Mix** — Stacked daily breakdown across **Cash**, **GCash**, **Maya**, and **Bank / Card**.
     6. **Fulfillment & Channel Revenue Share** — Donut breakdown across **Dine-In vs. Takeout** and **Counter POS vs. Phone QR**.
     7. **Most Repeat Customers — Top 10 by Order Count** — Case-insensitive named regulars ranked by verified repeat visits (ignores voids and unnamed/1-letter placeholders).
     8. **Top 10 VIP Customers — Highest Total Spend (`₱`)** — Customers ranked by cumulative peso spend across verified orders.
     9. **🏆 Top 12 Repeat Regulars & Loyalty Leaderboard** — Live auto-ranked table with 🥇🥈🥉 tiers (`👑 VIP Regular`, `⭐ Loyal Regular`, `🔁 Repeat Guest`), Order Count, Avg Spend, Lifetime Spend, and Last Visit date.

3. **`📅 Daily Summary`**
   - Frozen All-Time Totals strip at the top plus day-by-day rows showing Date, Day of Week (`Mon`–`Sun`), Verified Orders, Counter vs Phone QR split, Voided count, Cash, GCash, Maya, Bank/Card, Takeout Boxes & Fees, Discounts, Avg Order Value, and **Total Net Sales (₱)**.

4. **`🧾 Transactions`**
   - Every Counter POS and Phone QR order arranged newest-first with soft pastel status & payment badges (`Cash` mint, `GCash` sky blue, `Maya` teal, `Bank/Card` lavender, `COMPLETED` sage green, `VOIDED` soft rose).
   - **Edits and voids update the existing row in place by Order ID — zero duplicate rows.**

5. **`🏆 Best Sellers` (+ Side-by-Side Revenue vs. Volume Charts)**
   - Full ranked menu leaderboard showing Units Sold, Share of Units (`%`), Gross Item Sales (`₱`), and Share of Revenue (`%`), paired with side-by-side **Top 10 by Gross Revenue (`₱`)** and **Top 10 by Units Sold** horizontal bar charts.

## How Offline-to-Wi-Fi Sync Works
- If Wi-Fi drops during a rush, orders save locally on the tablet and **`📊 Sales`** displays **`🟡 X waiting for Wi-Fi`**.
- As soon as Wi-Fi reconnects, queued orders, edits, and voids upload automatically in the background and the badge turns **`🟢 Synced to Sheets`**.

## One-Time Setup Steps (If Linking a New Sheet Manually)
1. Create a blank Google Sheet (`https://sheets.new`) and copy its URL (`https://docs.google.com/spreadsheets/d/.../edit`).
2. Click **Extensions → Apps Script**, replace `Code.gs` with the full contents of `GOOGLE_SHEETS_APPS_SCRIPT.gs`, and click **Save**.
3. Click **Deploy → New deployment** → choose **Web app** (*Execute as:* `Me`, *Who has access:* `Anyone`), authorize access, and copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).
4. In Tambayan POS **`📊 Sales`**, tap **`⚙️`**, paste both URLs, and tap **`💾 Save & Sync All Orders`**.
