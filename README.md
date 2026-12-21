# Tambayan Cafe — POS & Customer QR Menu

Offline-first **Progressive Web App (PWA)** built for **Tambayan Cafe** — runs at **₱0 cost** on both **iPad (5th Gen, iPadOS 16.7.16)** and **Samsung / Android tablets**, plus smartphones scanning the QR Menu.

## Quick Links
- **`app/index.html`** — Tablet POS (Register, Customer-Name Order Queue, Cash/GCash/Maya/Bank Checkout, Sales CSV Export, Menu Editor & Offline QR Standee Printer)
- **`app/menu.html`** — Customer QR Digital Menu (Fast mobile menu with category filters, search & "My Order List" bill estimator)
- **`DEPLOY_FREE_GUIDE.md`** — 1-minute ₱0 setup for iPad, Samsung tablets, and public QR hosting
- **`PHASE2_QR_ORDERING_PLAN.md`** — Full Phase 2 QR Phone Self-Ordering blueprint (Firebase real-time sync, GCash Ref # verification, live customer status tracker & Staff PIN security)
- **`FIREBASE_SETUP_STEPS.md`** — 2-minute free Firebase setup checklist to turn on live phone self-ordering
- **`firestore.rules`** — Ready-to-paste Firestore security rules locking staff POS actions & protecting orders

## Folder Structure
- `app/` — Ready-to-run & ready-to-deploy POS + QR Menu web app (all 135 Tambayan Cafe items pre-loaded!)
- `intake/menu/` — Original menu photos & extracted `tambayan-menu.csv`
- `intake/hardware/` — Tablet specs photo (`iPad 5th Generation, iPadOS 16.7.16`)
- `intake/tablet-and-cafe-info.md` — Confirmed cafe setup & hardware notes
