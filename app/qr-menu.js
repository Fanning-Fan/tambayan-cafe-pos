// Tambayan Cafe - Customer QR Digital Menu

(function () {
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }

  const CATEGORY_NOTES = {
    "classic-coffee": "Available Hot or Iced at the same price.",
    "coffee-specials": "Available Hot or Iced at the same price.",
    "milk-cloud": "Sweet, flavored milk topped with a rich, salted cold foam — ₱99 each.",
    "wings": "Wing Flavors: Buffalo • Garlic Parmesan Cheese • Yangneom • Smoky BBQ • Salted Egg • Honey Sriracha. Combo Drinks: Cucumber or Iced Lemon Tea."
  };

  function loadMenu() {
    try {
      const saved = localStorage.getItem("tambayan_menu_v1");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return window.TAMBAYAN_DEFAULT_MENU || [];
  }

  const items = loadMenu();
  let activeCat = "all";
  let query = "";
  let wishlist = [];

  function formatPHP(n) {
    return "₱" + (Number(n) || 0).toLocaleString("en-PH");
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderCategoryBar() {
    const bar = document.getElementById("qrCatBar");
    bar.innerHTML = window.TAMBAYAN_CATEGORIES.map((c) => {
      const cls = c.id === activeCat ? "cat-chip active" : "cat-chip";
      return `<button class="${cls}" data-cat="${c.id}">${c.icon} ${escapeHtml(c.name)}</button>`;
    }).join("");

    bar.querySelectorAll(".cat-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeCat = btn.dataset.cat;
        renderCategoryBar();
        renderMenu();
      });
    });
  }

  function renderMenu() {
    const container = document.getElementById("qrMenuContainer");
    const q = query.trim().toLowerCase();
    const catsToShow = window.TAMBAYAN_CATEGORIES.filter(
      (c) => c.id !== "all" && (activeCat === "all" || c.id === activeCat)
    );

    let html = "";
    catsToShow.forEach((cat) => {
      const catItems = items.filter((it) => {
        if (it.category !== cat.id) return false;
        if (q && !it.name.toLowerCase().includes(q) && !(it.desc || "").toLowerCase().includes(q)) return false;
        return true;
      });
      if (catItems.length === 0) return;

      const note = CATEGORY_NOTES[cat.id];
      html += `<section class="cat-section">
        <div class="cat-heading">
          <h2>${cat.icon} ${escapeHtml(cat.name)}</h2>
          <span style="font-size:12px;color:var(--muted);">${catItems.length} items</span>
        </div>
        ${note ? `<div class="cat-note">${escapeHtml(note)}</div>` : ""}
        ${catItems.map((it) => {
          const hotIced = it.modifiers && it.modifiers.includes("temp") ? "Hot / Iced" : "";
          const subText = [hotIced, it.desc || ""].filter(Boolean).join(" • ");
          return `
            <div class="menu-card ${it.available ? "" : "sold-out"}">
              <div class="menu-info">
                <div class="menu-title-row">
                  <span class="menu-name">${escapeHtml(it.name)}</span>
                  ${!it.available ? `<span class="menu-badge soldout">Sold Out</span>` : it.badge ? `<span class="menu-badge">${escapeHtml(it.badge)}</span>` : ""}
                </div>
                ${subText ? `<div class="menu-desc">${escapeHtml(subText)}</div>` : ""}
              </div>
              <div class="menu-right">
                <span class="menu-price">${formatPHP(it.price)}</span>
                ${it.available ? `<button class="add-wish-btn" data-add="${escapeHtml(it.id)}" aria-label="Add to my order list">+</button>` : ""}
              </div>
            </div>
          `;
        }).join("")}
      </section>`;
    });

    container.innerHTML = html || `<div style="text-align:center;padding:48px 16px;color:var(--muted);">No items match "${escapeHtml(query)}".</div>`;

    container.querySelectorAll("button[data-add]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = items.find((x) => x.id === btn.dataset.add);
        if (!item) return;
        const found = wishlist.find((w) => w.id === item.id);
        if (found) found.qty += 1;
        else wishlist.push({ id: item.id, name: item.name, price: item.price, qty: 1 });
        updateWishBar();
      });
    });
  }

  function updateWishBar() {
    const bar = document.getElementById("wishBar");
    const count = wishlist.reduce((s, w) => s + w.qty, 0);
    const total = wishlist.reduce((s, w) => s + w.qty * w.price, 0);
    document.getElementById("wishCount").textContent = count;
    document.getElementById("wishTotal").textContent = formatPHP(total);
    document.getElementById("sheetGrandTotal").textContent = formatPHP(total);
    bar.classList.toggle("visible", count > 0);
    if (count === 0) document.getElementById("wishSheet").classList.remove("open");
    renderWishSheet();
  }

  function renderWishSheet() {
    const body = document.getElementById("wishListBody");
    body.innerHTML = wishlist.map((w, idx) => `
      <div class="wish-row">
        <div>
          <div style="font-weight:700;font-size:15px;">${escapeHtml(w.name)}</div>
          <div style="font-size:12.5px;color:var(--muted);">${formatPHP(w.price)} each</div>
        </div>
        <div class="qty-mini">
          <button data-wact="dec" data-idx="${idx}">-</button>
          <span style="font-weight:800;min-width:20px;text-align:center;">${w.qty}</span>
          <button data-wact="inc" data-idx="${idx}">+</button>
        </div>
      </div>
    `).join("");

    body.querySelectorAll("button[data-wact]").forEach((b) => {
      b.addEventListener("click", () => {
        const idx = Number(b.dataset.idx);
        if (!wishlist[idx]) return;
        if (b.dataset.wact === "inc") wishlist[idx].qty++;
        else {
          wishlist[idx].qty--;
          if (wishlist[idx].qty <= 0) wishlist.splice(idx, 1);
        }
        updateWishBar();
      });
    });
  }

  document.getElementById("qrSearch").addEventListener("input", (e) => {
    query = e.target.value;
    renderMenu();
  });

  document.getElementById("wishBar").addEventListener("click", () => {
    document.getElementById("wishSheet").classList.add("open");
  });
  document.getElementById("closeWishSheet").addEventListener("click", () => {
    document.getElementById("wishSheet").classList.remove("open");
  });
  document.getElementById("clearWishBtn").addEventListener("click", () => {
    wishlist = [];
    updateWishBar();
  });

  renderCategoryBar();
  renderMenu();
})();
