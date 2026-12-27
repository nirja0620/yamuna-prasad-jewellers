/* ============================================================================
   Dedicated Collection Page JS (Yamuna Prasad Krishna Kumar Jewellers)
   - Reads ?cat=, ?occ=, ?q= from URL so every section opens its own clean page
   - Live Supabase rates & catalogue hydration (/api/store)
   - Auto-calculated prices, HUID, availability, Special Offers & Shortlist
   ============================================================================ */
(() => {
  'use strict';

  const API_BASE = /(?:^|\.)github\.io$/i.test(location.hostname)
    ? 'https://ovhlhegwufgbgslfravh.supabase.co/functions/v1/ypkk-api'
    : '';
  const apiUrl = (p) => (typeof p === 'string' && p.startsWith('/api/') ? `${API_BASE}${p}` : p);

  const CAT_META = {
    all: ['All Jewellery Collection', 'Browse our full Motihari showroom lookbook with live auto-calculated prices (incl. 3% GST).'],
    promo: ['★ Special Offers & Ready-to-Ship', 'Limited showroom privilege pieces ready for instant pickup at Main Rd, Motihari.'],
    bridal: ['Bridal Sets & Rani Haars', 'Heirloom 22K gold bridal suites, kundan chokers & wedding trousseaus.'],
    gold: ['22K Gold Jewellery', 'Timeless hallmarked necklaces, chains & heritage ornaments updated at today’s rate.'],
    diamond: ['Diamonds & Solitaires', 'Certified brilliant-cut diamond rings, pendants & contemporary 18K designs.'],
    earrings: ['Jhumkas & Earrings', 'Lightweight daily studs to ornate bridal bell jhumkas & triple-chain drops.'],
    bangles: ['Bangles & Kadas', 'Carved temple screw-open kadas & festive gold bangle stacks.'],
    silver: ['Pure Silver & Pooja Vault', 'Bridal ghungroo payals, sterling diyas, idols & auspicious gifting pieces.']
  };

  let RATES = { gold24: 7850, gold22: 7195, gold18: 5888, silver925: 96, defaultMaking: 10, updatedAt: null };
  let SETTINGS = { phoneWa: '919939212560', announcement: '' };
  let CATALOGUE = [];
  let tray = [];
  try { tray = JSON.parse(localStorage.getItem('ypkk_tray') || '[]'); } catch { tray = []; }
  let activeModalItem = null;

  const params = new URLSearchParams(location.search);
  const filters = {
    cat: (params.get('cat') || 'all').toLowerCase(),
    occasion: (params.get('occ') || 'all').toLowerCase(),
    purity: 'all',
    price: 'all',
    sort: 'featured',
    search: (params.get('q') || '').trim().toLowerCase()
  };

  const $ = (id) => document.getElementById(id);
  const inr = (n) => '₹' + Math.round(n || 0).toLocaleString('en-IN');
  const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = (u, fb = 'assets/images/shop-gallery-1.jpg') => {
    const raw = String(u || '').trim();
    if (/^https?:\/\//i.test(raw)) return raw;
    if (/^assets\/images\/[a-zA-Z0-9_./-]+$/.test(raw) && !raw.includes('..')) return raw;
    return fb;
  };
  const waUrl = (txt) => `https://wa.me/${SETTINGS.phoneWa || '919939212560'}?text=${encodeURIComponent(txt)}`;

  function calcItemPrice(item) {
    if (Number(item.fixedPrice) > 0) return Math.round(Number(item.fixedPrice));
    const rate = item.purityKey === '24k' ? RATES.gold24
      : item.purityKey === '18k' ? RATES.gold18
      : item.purityKey === 'silver' ? RATES.silver925
      : RATES.gold22;
    const wt = Number(item.weightGrams) || 0;
    if (wt <= 0) return 0;
    const metal = rate * wt;
    const making = metal * ((Number(item.makingPct) || RATES.defaultMaking) / 100);
    return Math.round((metal + making + (Number(item.stoneValue) || 0)) * 1.03);
  }

  function applyHeaderMeta() {
    const [title, sub] = CAT_META[filters.cat] || CAT_META.all;
    document.title = `${title} | Yamuna Prasad Krishna Kumar Jewellers`;
    if ($('colTitle')) $('colTitle').textContent = title;
    if ($('colSub')) $('colSub').textContent = sub;
    document.querySelectorAll('#categoryPills .pill-btn').forEach((p) => {
      p.classList.toggle('active', p.dataset.cat === filters.cat);
    });
    if ($('filterOccasion')) $('filterOccasion').value = filters.occasion;
    if ($('colSearch') && filters.search) $('colSearch').value = params.get('q') || '';
  }

  function renderRatesAndAnnouncement() {
    if (SETTINGS.announcement && $('announcementBar')) {
      const parts = SETTINGS.announcement.split('·');
      $('announcementBar').innerHTML = `<strong>${esc(parts[0])}</strong>${parts.length > 1 ? ' · ' + esc(parts.slice(1).join('·')) : ''}`;
    }
    if ($('topRate22')) $('topRate22').textContent = `${inr(RATES.gold22)}/g`;
    const stamp = RATES.updatedAt ? `Last updated: ${new Date(RATES.updatedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}` : 'Live counter rate';
    if ($('rateModalUpdated')) $('rateModalUpdated').textContent = stamp;
    if ($('rateModalGrid')) {
      $('rateModalGrid').innerHTML = [
        ['24K Pure Gold', `${inr(RATES.gold24)}/g`, `${inr(RATES.gold24 * 10)} / 10g`],
        ['22K Gold (916)', `${inr(RATES.gold22)}/g`, `${inr(RATES.gold22 * 10)} / 10g`],
        ['18K Gold', `${inr(RATES.gold18)}/g`, `${inr(RATES.gold18 * 10)} / 10g`],
        ['925 Silver', `${inr(RATES.silver925)}/g`, `${inr(RATES.silver925 * 1000)} / kg`]
      ].map(([l, v, s]) => `<div class="rate-tile"><span class="rate-tile__lbl">${l}</span><div class="rate-tile__val">${v}</div><span class="rate-tile__sub">${s}</span></div>`).join('');
    }
  }

  function getFiltered() {
    const list = CATALOGUE.filter((item) => {
      if (filters.cat === 'promo' && !item.isPromo) return false;
      if (filters.cat !== 'all' && filters.cat !== 'promo' && item.category !== filters.cat) return false;
      if (filters.occasion !== 'all' && item.occasion !== filters.occasion) return false;
      if (filters.purity !== 'all' && item.purityKey !== filters.purity) return false;
      if (filters.search) {
        const hay = `${item.title} ${item.catLabel} ${item.purity} ${item.desc} ${item.badge} ${item.huid || ''}`.toLowerCase();
        if (!hay.includes(filters.search)) return false;
      }
      if (filters.price !== 'all') {
        const p = calcItemPrice(item);
        if (filters.price === 'under50' && (p === 0 || p >= 50000)) return false;
        if (filters.price === '50to150' && (p < 50000 || p > 150000)) return false;
        if (filters.price === 'above150' && p <= 150000) return false;
      }
      return true;
    });
    if (filters.sort === 'price-asc') list.sort((a, b) => calcItemPrice(a) - calcItemPrice(b));
    else if (filters.sort === 'price-desc') list.sort((a, b) => calcItemPrice(b) - calcItemPrice(a));
    else list.sort((a, b) => Number(b.featured) - Number(a.featured));
    return list;
  }

  function renderProducts() {
    const grid = $('productGrid');
    if (!grid) return;
    const items = getFiltered();
    const isDirty = filters.occasion !== 'all' || filters.purity !== 'all' || filters.price !== 'all' || Boolean(filters.search);
    $('resultsCount').textContent = `Showing ${items.length} design${items.length === 1 ? '' : 's'}`;
    $('resetFiltersBtn').hidden = !isDirty;

    if (items.length === 0) {
      grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:54px 16px;color:var(--ink-muted)"><strong style="font-family:var(--font-display);font-size:1.8rem;display:block;color:var(--emerald)">${filters.cat === 'promo' ? 'No Special Offers tagged yet' : 'No matching designs found'}</strong>${filters.cat === 'promo' ? 'Browse our full collection or ask at our showroom counter for today’s offers.' : 'Try clearing a filter or exploring another category.'}<div style="margin-top:16px"><a href="collection.html?cat=all" class="btn btn-gold btn-sm">View All Jewellery</a></div></div>`;
      return;
    }

    grid.innerHTML = items.map((item) => {
      const price = calcItemPrice(item);
      const saved = tray.includes(item.id);
      const sold = item.inStock === false;
      const badgeCls = sold ? 'p-badge p-badge--sold' : (item.isPromo ? 'p-badge p-badge--promo' : (item.isStore ? 'p-badge p-badge--store' : 'p-badge'));
      const badgeTxt = sold ? 'Sold Out' : (item.isPromo ? (item.promoLabel || 'Special Offer') : (item.badge || 'Showroom'));
      const waMsg = `Namaste Yamuna Prasad Krishna Kumar Jewellers, I want details for: ${item.title} (${item.purity}, ${item.weightLabel}).`;
      return `
        <article class="p-card">
          <div class="p-card__media" data-open-item="${esc(item.id)}">
            <img src="${esc(safeUrl(item.img))}" alt="${esc(item.title)}" loading="lazy" decoding="async" onerror="this.src='assets/images/shop-gallery-1.jpg'" />
            <span class="${badgeCls}">${esc(badgeTxt)}</span>
            <div class="p-actions-float">
              <button type="button" class="p-icon-btn ${saved ? 'saved' : ''}" data-wish="${esc(item.id)}" aria-label="Save to shortlist">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
              </button>
            </div>
          </div>
          <div class="p-card__body">
            <span class="p-card__cat">${esc(item.catLabel || item.category)}</span>
            <h3 class="p-card__title">${esc(item.title)}</h3>
            <div class="p-card__price-row">
              <span class="p-card__price">${price > 0 ? inr(price) : 'Ask Rate'}</span>
              ${price > 0 ? '<span class="p-card__price-tag">Est. incl. GST</span>' : ''}
            </div>
            <div class="p-card__specs">${esc(item.purity)} · ${esc(item.weightLabel || 'Custom')}${item.huid ? ` · HUID: ${esc(item.huid)}` : ''}</div>
            <div class="p-card__btns">
              <a class="p-btn p-btn--book" href="index.html#book">${sold ? 'Request Similar' : 'Book / Reserve'}</a>
              <a class="p-btn p-btn--wa" href="${waUrl(waMsg)}" target="_blank" rel="noopener" aria-label="Ask on WhatsApp">
                <svg viewBox="0 0 24 24" fill="currentColor"><path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.5 0 .16 5.34.16 11.9c0 2.1.55 4.14 1.6 5.95L.06 24l6.32-1.66a11.85 11.85 0 0 0 5.68 1.45h.01c6.55 0 11.9-5.34 11.9-11.9 0-3.18-1.24-6.17-3.45-8.41z"/></svg>
              </a>
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  function updateTrayUI() {
    localStorage.setItem('ypkk_tray', JSON.stringify(tray));
    const badge = $('trayCount');
    if (badge) { badge.textContent = tray.length; badge.hidden = tray.length === 0; }
    const body = $('trayItems');
    if (!body) return;
    if (tray.length === 0) {
      body.innerHTML = `<p style="color:var(--ink-muted);text-align:center;margin-top:40px">Your shortlist is empty. Tap the heart icon on any piece to save it for your showroom visit.</p>`;
      return;
    }
    body.innerHTML = tray.map((id) => {
      const it = CATALOGUE.find((x) => x.id === id);
      if (!it) return '';
      const p = calcItemPrice(it);
      return `<div class="tray-item"><img src="${esc(safeUrl(it.img))}" alt="${esc(it.title)}" /><div><strong style="font-family:var(--font-display);font-size:1.1rem">${esc(it.title)}</strong><div style="font-size:.78rem;color:var(--ink-muted)">${esc(it.purity)} ${p > 0 ? '· ' + inr(p) : ''}</div></div><button type="button" data-rm-tray="${esc(it.id)}" style="font-size:1.3rem;color:var(--ink-soft)" aria-label="Remove">×</button></div>`;
    }).join('');
  }

  function toggleTray(id) {
    tray = tray.includes(id) ? tray.filter((x) => x !== id) : [...tray, id];
    updateTrayUI();
    renderProducts();
  }

  function openProductModal(id) {
    const it = CATALOGUE.find((x) => x.id === id);
    if (!it) return;
    activeModalItem = it;
    const p = calcItemPrice(it);
    $('pmImg').src = safeUrl(it.img);
    $('pmCat').textContent = it.catLabel || it.category;
    $('pmTitle').textContent = it.title;
    $('pmPrice').textContent = p > 0 ? `${inr(p)} (Est. incl. GST)` : 'Ask Live Rate';
    $('pmDesc').textContent = it.desc || '';
    $('pmPurity').textContent = it.purity;
    $('pmWeight').textContent = it.weightLabel || `${it.weightGrams} g`;
    $('pmMaking').textContent = `${it.makingPct || RATES.defaultMaking}%`;
    $('pmHuid').textContent = it.huid ? it.huid : 'BIS Hallmarked · On tag';
    $('pmStock').textContent = it.inStock === false ? 'Sold Out (Can Re-order)' : 'Available at Showroom';
    $('pmSaveBtn').textContent = tray.includes(id) ? 'Saved in Shortlist ✓' : 'Add to Shortlist';
    $('pmWaLink').href = waUrl(`Namaste! Please share details for: ${it.title} (${it.purity}, ${it.weightLabel}).`);
    $('productModal').hidden = false;
  }

  async function init() {
    applyHeaderMeta();
    try {
      const res = await fetch(apiUrl('/api/store'), { cache: 'no-store' });
      const data = await res.json();
      if (data.rates) RATES = { ...RATES, ...data.rates };
      if (data.settings) SETTINGS = { ...SETTINGS, ...data.settings };
      if (Array.isArray(data.catalogue)) CATALOGUE = data.catalogue;
      if ($('cloudSyncPill')) $('cloudSyncPill').textContent = '● Live Cloud Synced';
    } catch {
      if ($('cloudSyncPill')) $('cloudSyncPill').textContent = '● Offline Preview';
    }
    renderRatesAndAnnouncement();
    renderProducts();
    updateTrayUI();

    // Privacy-friendly page_view event (no cookies, no IP, no PII)
    try {
      let sid = sessionStorage.getItem('ypkk_sid');
      if (!sid) { sid = Math.random().toString(36).slice(2, 10) + Date.now().toString(36); sessionStorage.setItem('ypkk_sid', sid); }
      const w = window.innerWidth;
      fetch(apiUrl('/api/analytics/event'), {
        method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventType: 'page_view', pagePath: `/collection/${filters.cat}`, deviceType: w < 680 ? 'mobile' : w < 1024 ? 'tablet' : 'desktop', referrerHost: 'internal', sessionHash: sid })
      }).catch(() => {});
    } catch {}
  }

  $('colSearch')?.addEventListener('input', (e) => { filters.search = e.target.value.trim().toLowerCase(); renderProducts(); });
  $('filterOccasion')?.addEventListener('change', (e) => { filters.occasion = e.target.value; renderProducts(); });
  $('filterPurity')?.addEventListener('change', (e) => { filters.purity = e.target.value; renderProducts(); });
  $('filterPrice')?.addEventListener('change', (e) => { filters.price = e.target.value; renderProducts(); });
  $('filterSort')?.addEventListener('change', (e) => { filters.sort = e.target.value; renderProducts(); });
  $('resetFiltersBtn')?.addEventListener('click', () => {
    filters.occasion = 'all'; filters.purity = 'all'; filters.price = 'all'; filters.search = '';
    $('filterOccasion').value = 'all'; $('filterPurity').value = 'all'; $('filterPrice').value = 'all'; $('colSearch').value = '';
    renderProducts();
  });
  $('productGrid')?.addEventListener('click', (e) => {
    const wish = e.target.closest('[data-wish]');
    if (wish) { e.stopPropagation(); toggleTray(wish.dataset.wish); return; }
    const media = e.target.closest('[data-open-item]');
    if (media) openProductModal(media.dataset.openItem);
  });
  $('trayItems')?.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm-tray]');
    if (rm) toggleTray(rm.dataset.rmTray);
  });
  $('pmSaveBtn')?.addEventListener('click', () => {
    if (!activeModalItem) return;
    toggleTray(activeModalItem.id);
    $('pmSaveBtn').textContent = tray.includes(activeModalItem.id) ? 'Saved in Shortlist ✓' : 'Add to Shortlist';
  });
  $('trayWaBtn')?.addEventListener('click', () => {
    if (tray.length === 0) return;
    const names = tray.map((id) => CATALOGUE.find((x) => x.id === id)?.title).filter(Boolean).join('\n• ');
    window.open(waUrl(`Namaste! My shortlisted designs:\n• ${names}`), '_blank', 'noopener');
  });
  $('openRateModalBtn')?.addEventListener('click', () => { $('rateModal').hidden = false; });
  $('openTrayBtn')?.addEventListener('click', () => { $('trayDrawer').hidden = false; });
  $('closeTrayBtn')?.addEventListener('click', () => { $('trayDrawer').hidden = true; });
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => { $(b.dataset.close).hidden = true; }));
  document.querySelectorAll('.modal-backdrop, .drawer-bg').forEach((bg) => {
    bg.addEventListener('click', (e) => { if (e.target === bg) bg.hidden = true; });
  });

  init();
})();
