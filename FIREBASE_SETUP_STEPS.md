# 2-Minute Free Firebase Setup (Activates Live QR Self-Ordering)

All Phase 2 code is already built and deployed! Follow these 4 quick steps once (₱0/month **Spark Free Plan**, no credit card needed) and paste your `firebaseConfig` snippet in chat so I can connect it live.

---

### Step 1: Create Your Free Firebase Project
1. Open **https://console.firebase.google.com** (sign in with your Google account).
2. Click **Create a project** (or **Get started with a Firebase project**).
3. Name it **`tambayan-cafe-pos`**.
4. Toggle **OFF** *"Enable Google Analytics"* (not needed — makes creation instant) → click **Create project**.

---

### Step 2: Create Your Staff POS Unlock PIN
1. In the left sidebar, click **Build → Authentication** → **Get started**.
2. Under *Sign-in method*, click **Email/Password** → toggle **Enable** ON → click **Save**.
3. Click the **Users** tab (at the top) → **Add user**:
   - **Email:** `staff@tambayan.cafe`
   - **Password:** *(Enter a 6+ digit/character **Staff PIN** you want for unlocking the cafe iPad, e.g. `246810`)*
4. Click **Add user**. *(On the iPad, you'll only ever enter that PIN once—Firebase remembers it automatically!)*

---

### Step 3: Turn On Cloud Firestore & Paste Security Rules
1. In the left sidebar, click **Build → Firestore Database** → **Create database**.
2. Location: choose **`asia-southeast1 (Singapore)`** *(fastest server near the Philippines)* → **Next**.
3. Choose **Start in production mode** → **Create**.
4. Once created, click the **Rules** tab at the top, replace everything in the editor with the contents of **`firestore.rules`** in this repo, and click **Publish**.

---

### Step 4: Copy the Web Config & Send It to Me in Chat
1. Click the **⚙️ Gear icon** (top-left next to *Project Overview*) → **Project settings**.
2. Scroll down to *Your apps* and click the **`</>` (Web)** icon.
3. App nickname: `Tambayan Web` *(leave Firebase Hosting unchecked — we already host on Netlify!)* → click **Register app**.
4. Copy the `firebaseConfig` block shown on screen (looks like `apiKey: "...", projectId: "..."`) and **paste it to me in chat**!

As soon as you paste it, I'll save it into `app/firebase-config.js` and push to GitHub/Netlify—and live QR Self-Ordering will turn on immediately!
