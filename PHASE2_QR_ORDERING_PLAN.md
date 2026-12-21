# Phase 2 Blueprint — Tambayan Cafe QR Phone Self-Ordering

Finalized design specification from our `/grill-me` session. Ready to build whenever Phase 1 testing at the cafe is complete!

---

## 1. End-to-End Customer & Staff Flow

```mermaid
sequenceDiagram
    participant C as Customer Phone (menu.html)
    participant FB as Google Firebase (Free Spark Plan)
    participant POS as Cafe iPad POS (index.html)

    C->>C: Scans Universal QR Code & builds cart (Hot/Iced, Wing flavors, etc.)
    C->>C: Enters Name + Dine-In (optional spot note) or Takeout
    alt Pays via GCash / QR Ph
        C->>C: Saves GCash QR / copies number, pays in GCash, enters last 4-6 digits of Ref #
    else Pays Cash
        C->>C: Selects "Pay Cash at Counter"
    end
    C->>FB: Submits Pending Order (<1 KB payload — ultra-fast on slow Wi-Fi)
    FB-->>POS: Instant <1s push -> Audio Chime + Top Incoming Banner
    alt Verified GCash
        POS->>FB: Staff taps "Verify & Prep" (1 tap)
    else Cash or Adjustment (e.g., Senior/PWD 20% ID)
        POS->>POS: Staff taps "Take Cash / Edit" (calculates change or edits items/discounts)
        POS->>FB: Confirms payment & moves to Preparing
    end
    FB-->>C: Live Tracker updates -> "☕ Preparing Your Order"
    POS->>FB: Staff taps "Mark Ready" when food/drinks are done
    FB-->>C: Dine-In: "🔔 Your order is on its way to you!" / Takeout: "🔔 Ready for pickup at counter!"
```

---

## 2. Locked-In Design Decisions

1. **Payment & Kitchen Prep Verification:**
   - Customers order on their phone and immediately choose either:
     - **GCash / QR Ph:** Displays a **Downloadable QR Image** + **Copyable GCash Number & Account Name** (since customers can't point their camera at their own phone screen), and asks for the **Last 4–6 digits of the Reference #** (0.1 KB text — avoids heavy screenshot uploads on slow cafe Wi-Fi).
     - **Pay Cash at Counter:** Submits the itemized order ahead of time so they just hand cash to the cashier without dictating items at the counter.
   - Orders do **not** go straight to kitchen prep until staff verify payment on the iPad.

2. **Customer Identification & Universal QR Placement:**
   - **One Universal QR Code** everywhere (tables, counter, standees) pointing to `https://tambayan-cafe.netlify.app/menu.html`.
   - Customer enters **Customer Name** + chooses **Dine-In** *(with an optional "Spot / Table description" note so staff can easily deliver to them)* or **Takeout**.

3. **Store Hours, Slow Wi-Fi Fallback & Anti-Spam:**
   - **"QR Ordering: OPEN / CLOSED" Master Switch** on the iPad POS top bar:
     - When **CLOSED** (after hours, or if cafe internet goes down), scanning the QR code gracefully falls back to the **Phase 1 View-Only Digital Menu**.
   - **Optional Standee PIN** (OFF by default; toggleable ON in 1 tap on the iPad if outside prank orders ever occur).

4. **Customer Phone Post-Order Experience:**
   - Live status ticket saved on the customer's phone (`localStorage` + Firebase real-time listener) so refreshing doesn't lose their tracker:
     1. `⏳ Waiting for Cashier Verification` *(prompts Cash customers to pay at counter, or shows GCash Ref # being checked)*
     2. `☕ Preparing Your Order`
     3. `🔔 Ready!` — **Dine-In:** *"Your order is on its way to you!"* | **Takeout:** *"Ready for pickup at the counter!"*
   - Includes an **"Order Another Round"** button (pre-fills their Customer Name for a new ticket).

5. **Single-iPad Staff Alerting & Editing:**
   - **Audio Chime + Top Banner Alert** visible from any tab on the iPad whenever an incoming QR order lands.
   - **3 Actions on Incoming QR Orders:**
     - **✅ Verify & Prep** — 1-tap approval for verified GCash orders.
     - **💵 Take Cash / Edit / Senior-PWD Discount** — Opens cash change calculator or loads the order into the Register to add/swap items or apply a verified **20% Senior/PWD discount**.
     - **✕ Decline** — Cancels fake/unpaid orders with a short reason shown on the customer's phone.

6. **Menu & Alcohol Policy:**
   - **All 135 menu items** (including Spirits per shot & Red Horse) are orderable via QR.
   - Alcohol items display a subtle *"18+ • Valid ID may be checked upon verification"* badge on the QR menu.
   - Toggling **"Sold Out"** or editing prices on the iPad syncs live to all customer phones.

7. **Security (Public Website Protection):**
   - Since `tambayan-cafe.netlify.app` is public, the POS (`index.html`) will be gated by a **Staff Login / PIN** (cached on the cafe iPad via Firebase Auth session so staff don't re-enter it every order).
   - **Firebase Security Rules** ensure public visitors can **only**:
     - Read the active menu & store OPEN/CLOSED status
     - Create a new `pending_verification` order
     - Read their own order document by unguessable order token
   - Only authenticated Staff sessions can list all orders, verify payments, view sales totals, or edit prices / GCash details.

8. **Cloud Backend (₱0/month):**
   - **Google Firebase (Free Spark Plan)** — ₱0/month, no credit card required, never auto-pauses during holidays, instant `<1s` real-time sync, built-in offline queue for spotty cafe Wi-Fi, and burns **0 Netlify compute credits**.

---

## 3. Checklist When Ready to Build Phase 2

When you tell me *"Let's build Phase 2"*, we will just need:
1. A free Firebase project created at https://console.firebase.google.com (takes ~2 minutes — I'll walk you through clicking Create Project & copying the web config snippet).
2. Your cafe's **GCash / QR Ph image** and **GCash Number + Account Name display** (which you can drop into `intake/branding/` or upload right inside the POS Settings tab!).
