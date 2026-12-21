# Zero-Cost Setup Guide (iPad 5th Gen, Samsung Tablets & QR Menu)

Good news: **You do NOT need to spend any money (₱0 total, ₱0/month)**, and the **exact same app** works on both your **iPad (5th generation, iPadOS 16.7.16)** and **any Samsung / Android tablet**!

---

## Step 1: Test Immediately on Your Laptop (Offline)
Double-click either file inside the `app/` folder to try them in your browser right now:
- **`app/index.html`** — Tablet POS Register, Active Orders Queue, Sales Reports & QR Standee Printer
- **`app/menu.html`** — Customer Mobile QR Menu

---

## Step 2: Put It Online for Free (₱0/month, ~1 Minute)
Putting the `app/` folder on a free static host gives you an `https://` link so:
1. Customers can scan your QR code using **their own mobile data** (no need to share your slow cafe Wi-Fi!).
2. Your iPad or Samsung tablet caches the entire POS app onto its own storage (**100% Offline Mode**) so slow or disconnected Wi-Fi never interrupts order punching.

### Easiest ₱0 Option — Netlify Drop (No installs needed):
1. Go to **https://app.netlify.com/drop** (sign up for a free account — no credit card needed).
2. Drag and drop the **`app`** folder (`C:\Users\Uziah Uriel D. Eslit\.gemini\antigravity\scratch\cafe-pos\app`) onto the page.
3. Rename your site under *Site Configuration > Change site name* to something clean like `tambayan-cafe` so your links become:
   - **Tablet POS Link:** `https://tambayan-cafe.netlify.app/`
   - **Customer QR Menu Link:** `https://tambayan-cafe.netlify.app/menu.html`

*(Alternative ₱0 hosts that work the exact same way: **Cloudflare Pages** at `pages.cloudflare.com` or **GitHub Pages**.)*

---

## Step 3: Install as a Full-Screen App on Your Tablet

### On Your iPad (5th Generation, iPadOS 16.7.16):
1. Connect to Wi-Fi once and open your POS link (`https://.../`) in **Safari**.
2. Tap the **Share** icon (square with upward arrow at the top right).
3. Scroll down and tap **Add to Home Screen** → **Add**.
4. Open **Tambayan POS** from your iPad Home Screen! It runs full-screen with no browser bars and works **even if Wi-Fi turns off**.
5. *(Optional Kiosk Lock)* Go to **Settings → Accessibility → Guided Access** to lock the iPad onto the POS screen during cafe hours.

### On Any Samsung / Android Tablet:
1. Open the **exact same POS link** in **Google Chrome**.
2. Tap the **⋮ (three dots)** menu → **Add to Home screen** (or **Install app**).
3. Open **Tambayan POS** from the Home Screen — identical full-screen offline experience!

---

## Step 4: Print Your Counter / Table QR Code
1. Open **Tambayan POS** → tap the **📱 Menu & QR** tab.
2. Confirm your public `.../menu.html` URL is in the box.
3. Tap **🖨️ Print QR Standee** (or screenshot/save as PDF) and place it at the counter and tables!
