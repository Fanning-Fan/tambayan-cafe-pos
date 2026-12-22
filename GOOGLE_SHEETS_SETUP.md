# Tambayan Cafe POS — Live Google Sheets Sync Setup

Your POS automatically syncs every verified order, edit, and void to a formatted **Google Sheet** whenever the tablet has Wi-Fi, while keeping the **`⬇️ Export CSV`** button as a backup.

## What Gets Created Automatically
1. **`Daily Summary`** — Daily totals for Verified Orders, Voided Orders, Cash, GCash, Maya, Bank/Card, Takeout Boxes, Takeout Fees, Discounts, and **Total Net Revenue (₱)**.
2. **`Transactions`** — Every Counter POS and Phone QR order arranged newest-first with Customer Name, Channel, Payment Method/Ref, Items Ordered, Takeout Boxes, Discount, Total Paid, and Sync Timestamp. **Edits and voids update the existing row in place by Order ID (zero duplicate rows).**
3. **`Best Sellers`** — Ranked item leaderboard showing Total Qty Sold and Gross Item Sales (₱).

## How Offline-to-Wi-Fi Sync Works
- If Wi-Fi drops during a rush, orders save locally on the tablet and the badge in **`📊 Sales`** shows **`🟡 X waiting for Wi-Fi`**.
- The moment Wi-Fi reconnects, all queued new orders and edited/voided orders sync automatically in the background and the badge turns **`🟢 Synced to Sheets`**.

## One-Time Setup Steps (If Creating a New Sheet Later)
1. Create a blank Google Sheet at `https://sheets.new` and copy its browser URL (`https://docs.google.com/spreadsheets/d/.../edit`).
2. Click **Extensions → Apps Script**, replace `Code.gs` with the full contents of `GOOGLE_SHEETS_APPS_SCRIPT.gs`, and click **Save**.
3. Click **Deploy → New deployment** → select type **Web app**:
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
4. Authorize access and copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).
5. In the Tambayan POS **`📊 Sales`** tab, tap **`⚙️`**, paste both the **Google Sheet Link** and **Web App Sync URL**, and tap **`💾 Save & Sync All Orders`**. (These links are saved privately in Staff-protected Firebase Firestore `config/sheets` so any authorized POS device gets them automatically.)
