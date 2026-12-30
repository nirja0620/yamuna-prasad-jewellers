/* ============================================================================
   YP Jewellers Cloud Admin
   - Automatically uses SUPABASE AUTH (email + password JWT + RLS) once
     SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are configured.
   - Falls back cleanly to transition server login during migration.
   ============================================================================ */

(() => {
  'use strict';

  const TOKEN_KEY = 'ypkk_admin_token';
  const API_BASE = /(?:^|\.)github\.io$/i.test(location.hostname)
    ? 'https://ovhlhegwufgbgslfravh.supabase.co/functions/v1/ypkk-api'
    : '';
  const apiUrl = (p) => (typeof p === 'string' && p.startsWith('/api/') ? `${API_BASE}${p}` : p);
  let authMode = 'supabase';
  let sbClient = null;
  let token = sessionStorage.getItem(TOKEN_KEY) || '';
  let bookingFilter = 'all';
  let state = { rates: {}, settings: {}, catalogue: [], bookings: [] };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = (u, fb = 'assets/images/shop-gallery-1.jpg') => {
    const raw = String(u || '').trim();
    if (/^https?:\/\//i.test(raw)) return raw;
    if (/^assets\/images\/[a-zA-Z0-9_./-]+$/.test(raw) && !raw.includes('..')) return raw;
    if (/^\/api\/photo\/img-[a-zA-Z0-9-]+$/.test(raw)) return raw;
    return fb;
  };

  function toast(msg, isErr = false) {
    const el = $('toast');
    el.textContent = msg;
    el.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 4200);
  }

  async function api(url, opts = {}) {
    const res = await fetch(apiUrl(url), {
      ...opts,
      credentials: API_BASE ? 'omit' : 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(opts.headers || {})
      }
    });
    if (res.status === 401 && url !== '/api/admin/login') {
      logout();
      throw new Error('Session expired. Please sign in again.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  function showDashboard() {
    $('loginScreen').hidden = true;
    $('dashboard').hidden = false;
  }

  function logout() {
    if (sbClient) {
      // scope: 'local' logs out ONLY this tab, keeping other tabs (e.g. Owner tab) signed in
      sbClient.auth.signOut({ scope: 'local' }).catch(() => {});
    } else if (token) {
      fetch(apiUrl('/api/admin/logout'), { method: 'POST', credentials: API_BASE ? 'omit' : 'same-origin' }).catch(() => {});
    }
    token = '';
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem('ypkk_tab_auth');
    $('dashboard').hidden = true;
    $('loginScreen').hidden = false;
    $('adminPassword').value = '';
  }

  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('loginError').textContent = '';
    try {
      if (authMode === 'supabase' && sbClient) {
        const rawId = $('adminEmail').value.trim();
        const email = rawId.includes('@') ? rawId.toLowerCase() : `${rawId.toLowerCase().replace(/[^a-z0-9_-]/g, '')}@staff.ypkk.local`;
        const password = $('adminPassword').value;
        const { data, error } = await sbClient.auth.signInWithPassword({ email, password });
        if (error) throw new Error(error.message);
        token = data.session?.access_token || '';
        // Record staff login timestamp in public.staff_logins
        await api('/api/admin/record-login', { method: 'POST' }).catch(() => {});
        await loadOverview();
        showDashboard();
        toast('Signed in with individual Supabase account + RLS!');
      } else {
        const data = await api('/api/admin/login', {
          method: 'POST',
          body: JSON.stringify({ password: $('adminPassword').value })
        });
        token = data.token;
        sessionStorage.setItem(TOKEN_KEY, token);
        await loadOverview();
        showDashboard();
        toast('Connected to transition cloud database.');
      }
    } catch (err) {
      $('loginError').textContent = err.message;
    }
  });
  $('logoutBtn').addEventListener('click', logout);

  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      $(`panel-${btn.dataset.tab}`).classList.add('active');
    });
  });

  async function loadOverview() {
    state = await api('/api/admin/overview');
    state.bookings = state.bookings || state.enquiries || [];
    window.YPKK_ADMIN = { state, api, toast, esc, safeUrl, loadOverview, compressImage };
    renderAll();
    if (typeof window.ypkkRenderModules === 'function') window.ypkkRenderModules();
  }

  function renderAll() {
    const r = state.rates || {};
    $('kpiGold22').textContent = `₹${Number(r.gold22 || 7195).toLocaleString('en-IN')}/g`;
    $('kpiRateTime').textContent = r.updatedAt ? `Updated ${new Date(r.updatedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}` : 'Live rate';
    $('kpiCat').textContent = state.catalogue.length;
    $('kpiTotalB').textContent = state.bookings.length;
    $('kpiNewB').textContent = state.bookings.filter((b) => String(b.status).toLowerCase() === 'new').length;

    $('rateGold24').value = r.gold24 ?? 7850;
    $('rateGold22').value = r.gold22 ?? 7195;
    $('rateGold18').value = r.gold18 ?? 5888;
    $('rateSilver925').value = r.silver925 ?? 96;
    $('rateDefaultMaking').value = r.defaultMaking ?? 10;

    const s = state.settings || {};
    $('setAnnouncement').value = s.announcement || '';
    $('setPhoneDisplay').value = s.phoneDisplay || '099392 12560';
    $('setPhoneWa').value = s.phoneWa || '919939212560';
    if ($('setVipFee')) $('setVipFee').value = s.vipFee ?? 999;
    if ($('setUpiId')) $('setUpiId').value = s.upiId || 'nirja@pingpay';
    populateBannersForm();
    const rzpBox = $('rzpStatusBox');
    if (rzpBox) {
      rzpBox.innerHTML = state.razorpayEnabled
        ? `<strong style="color:#065f46">● Razorpay Auto-Verify ACTIVE</strong> — VIP bookings auto-confirm via signed webhook/HMAC verification!`
        : `<strong style="color:#92400e">○ Razorpay Keys Not Added Yet</strong> — Currently using manual UPI QR + UTR verification. To turn on 100% auto-verify, add <code>RAZORPAY_KEY_ID</code> &amp; <code>RAZORPAY_KEY_SECRET</code> (and optional <code>RAZORPAY_WEBHOOK_SECRET</code>) in Supabase Edge Function secrets (<code>ypkk-api</code>), then redeploy.`;
    }

    renderBookings();
    renderCatalogue();
    const priv = Boolean(state.privileged);
    document.querySelectorAll('.priv-only').forEach((el) => { el.hidden = !priv; });
    if ($('schemaV2Banner')) $('schemaV2Banner').hidden = state.schemaV2Ready !== false;
    if (state.admin?.email && $('modePill')) {
      const idLbl = state.admin.staffId ? `${state.admin.staffId} · ` : '';
      $('modePill').textContent = `● ${String(state.admin.role || 'staff').toUpperCase()}: ${idLbl}${state.admin.email}`;
    }
    if ($('ratesForm')) {
      $('ratesForm').querySelectorAll('input,button[type="submit"]').forEach((el) => { el.disabled = !priv; });
    }
    if (typeof window.ypkkRenderModules === 'function') window.ypkkRenderModules();
  }

  function updateFilterPillCounts() {
    const all = state.bookings;
    const counts = {
      all: all.length,
      new: all.filter((b) => String(b.status).toLowerCase() === 'new').length,
      confirmed: all.filter((b) => String(b.status).toLowerCase() === 'confirmed').length,
      vip: all.filter((b) => b.tier === 'vip').length,
      completed: all.filter((b) => String(b.status).toLowerCase() === 'completed').length,
      cancelled: all.filter((b) => String(b.status).toLowerCase() === 'cancelled').length
    };
    const labels = { all: 'All', new: 'New', confirmed: 'Confirmed', vip: '★ VIP', completed: 'Completed', cancelled: 'Cancelled' };
    document.querySelectorAll('#bookingFilterPills .b-pill').forEach((p) => {
      const k = p.dataset.bf;
      p.textContent = `${labels[k]} (${counts[k] ?? 0})`;
      p.classList.toggle('active', k === bookingFilter);
    });
  }

  function renderBookings() {
    updateFilterPillCounts();
    const q = $('bSearch').value.trim().toLowerCase();
    const rows = state.bookings.filter((b) => {
      if (bookingFilter === 'vip' && b.tier !== 'vip') return false;
      if (bookingFilter !== 'all' && bookingFilter !== 'vip' && String(b.status).toLowerCase() !== bookingFilter) return false;
      if (!q) return true;
      return `${b.id} ${b.name} ${b.phone} ${b.mode} ${b.note} ${b.paymentRef || ''} ${(b.items || []).join(' ')}`.toLowerCase().includes(q);
    });
    $('bookingsEmpty').hidden = rows.length > 0;
    $('bookingsBody').innerHTML = rows.map((b) => {
      const digits = String(b.phone || '').replace(/\D/g, '');
      const wa = digits.length === 10 ? `91${digits}` : digits;
      const msg = encodeURIComponent(`Namaste ${b.name}, regarding your ${b.tier === 'vip' ? 'VIP ' : ''}booking ${b.id} at Yamuna Prasad Krishna Kumar Jewellers (${b.date || 'upcoming'}):`);
      const itemsHtml = Array.isArray(b.items) && b.items.length ? `<div style="font-size:.76rem;color:#967028;margin-top:4px">Items: ${esc(b.items.join(', '))}</div>` : '';
      const isVip = b.tier === 'vip';
      const tierBadge = isVip
        ? `<span class="tier-badge tier-vip">★ VIP · ₹${Number(b.feeAmount) || 499}</span>`
        : `<span class="tier-badge tier-normal">Normal · Free</span>`;
      const payHtml = isVip
        ? `<div style="margin-top:6px">
            <select class="status-sel" data-bpay="${esc(b.id)}">
              <option value="pending_verification" ${b.paymentStatus === 'pending_verification' ? 'selected' : ''}>Payment: Pending Check</option>
              <option value="paid" ${b.paymentStatus === 'paid' ? 'selected' : ''}>Payment: Full Paid ✓</option>
              <option value="partial" ${b.paymentStatus === 'partial' ? 'selected' : ''}>Payment: Short / Partial ⚠</option>
              <option value="rejected" ${b.paymentStatus === 'rejected' ? 'selected' : ''}>Payment: Fake / Rejected ✕</option>
            </select><br>
            <small style="color:var(--muted)">UTR: <strong>${esc(b.paymentRef || '—')}</strong> · Declared: ₹${Number(b.paidAmount || b.feeAmount || 0)}</small>
            ${b.paymentFlag ? `<div style="font-size:0.72rem;color:#b42318;font-weight:700;margin-top:2px">⚠ ${esc(b.paymentFlag)}</div>` : ''}
            ${b.proofPath ? `<div style="margin-top:4px"><button type="button" class="btn btn-outline btn-sm" style="padding:4px 9px;font-size:0.7rem" data-view-proof="${esc(b.proofPath)}">View Private Proof ↗</button></div>` : `<div style="font-size:0.7rem;color:var(--muted);margin-top:2px">No screenshot uploaded</div>`}
          </div>`
        : '';
      return `
        <tr>
          <td><strong style="font-family:monospace;color:var(--emerald)">${esc(b.id)}</strong><br>${tierBadge}<br><small style="color:var(--muted)">${new Date(b.createdAt).toLocaleDateString('en-IN')}</small></td>
          <td><strong>${esc(b.name)}</strong><br><a href="tel:${esc(b.phone)}" style="color:var(--emerald)">${esc(b.phone)}</a></td>
          <td>${esc(b.mode)}<br><small style="color:var(--muted)">${esc(b.date || 'Flexible')} · ${esc(b.timeSlot || '')}</small>${b.budget ? `<br><small>Budget: ${esc(b.budget)}</small>` : ''}${payHtml}</td>
          <td style="max-width:230px">${esc(b.note || '—')}${itemsHtml}</td>
          <td>
            <select class="status-sel" data-bstatus="${esc(b.id)}">
              ${['new', 'confirmed', 'completed', 'cancelled'].map((s) => `<option value="${s}" ${String(b.status).toLowerCase() === s ? 'selected' : ''}>${s.toUpperCase()}</option>`).join('')}
            </select>
            <input class="note-inp" type="text" data-bnote="${esc(b.id)}" value="${esc(b.adminNote || '')}" placeholder="Reply note shown in Track..." />
          </td>
          <td>
            <div style="display:grid;gap:6px">
              <button type="button" class="btn btn-emerald btn-sm" data-bsave="${esc(b.id)}">Save</button>
              <a class="btn btn-wa" href="https://wa.me/${wa}?text=${msg}" target="_blank" rel="noopener">WhatsApp</a>
              <button type="button" class="btn btn-danger" data-bdel="${esc(b.id)}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  const DEFAULT_CAMPAIGN_SLIDES = [
    {
      eyebrow: 'New Year 2027 Celebration · Motihari',
      title: 'HAPPY NEW YEAR 2027\nGRAND GOLD EDIT',
      sub: 'Welcome 2027 with BIS 916 hallmarked bridal sets, fresh designs & special New Year making-charge privilege at our Rajendra Nagar showroom.',
      ctaText: 'Explore 2027 Offers',
      ctaCat: 'promo',
      img: 'assets/images/new-year-2027-banner.jpg'
    },
    {
      eyebrow: 'Handpicked for the Wedding Season',
      title: 'ROYAL 22K BRIDAL\nSIGNATURE EDIT',
      sub: 'Timeless Rani Haars, sculpted temple kadas & heirloom polki suites — crafted for unforgettable moments in Motihari.',
      ctaText: 'Explore Bridal',
      ctaCat: 'bridal',
      img: 'assets/images/hero-gold-bridal.jpg'
    },
    {
      eyebrow: 'Forever Sparkling · New Arrivals',
      title: 'SOLITAIRE & DIAMOND\nLUMINOUS VAULT',
      sub: 'Brilliant-cut engagement rings, pavé pendants & modern everyday diamonds crafted in hallmarked 18K gold.',
      ctaText: 'Explore Diamonds',
      ctaCat: 'diamond',
      img: 'assets/images/cat-halo-ring.jpg'
    }
  ];

  function populateBannersForm() {
    if (!$('bannersForm')) return;
    const s = state.settings || {};
    const b = s.banners && typeof s.banners === 'object' ? s.banners : {};
    const slides = Array.isArray(b.slides) ? b.slides : [];

    $('bannerPromoEnabled').checked = s.promoEnabled !== false;
    $('bannerPromoTag').value = s.promoTag || 'Limited Pieces · Ready Today';
    $('bannerPromoTitle').value = s.promoTitle || 'Festive Privilege on Selected Showroom Pieces';
    $('bannerPromoSub').value = s.promoSub || 'Special making-charge privilege & instant Motihari pickup on curated ready-to-wear designs.';
    const pImg = safeUrl(b.promoImg, 'assets/images/cat-gold-necklace.jpg');
    $('bannerPromoUrl').value = pImg;
    $('bannerPromoPreview').src = pImg;

    for (let i = 0; i < 3; i++) {
      const def = DEFAULT_CAMPAIGN_SLIDES[i];
      const sl = slides[i] && typeof slides[i] === 'object' ? slides[i] : {};
      $(`cs${i}Eyebrow`).value = sl.eyebrow || def.eyebrow;
      $(`cs${i}Title`).value = String(sl.title || def.title).replace(/<br\s*\/?>/gi, '\n').replace(/\n/g, '\\n');
      $(`cs${i}Sub`).value = sl.sub || def.sub;
      $(`cs${i}CtaText`).value = sl.ctaText || def.ctaText;
      $(`cs${i}CtaCat`).value = sl.ctaCat || def.ctaCat;
      const img = safeUrl(sl.img, def.img);
      $(`cs${i}Url`).value = img;
      $(`cs${i}Preview`).src = img;
    }

    $('sp1Eyebrow').value = b.split1Eyebrow || 'A Little More to Love';
    $('sp1Title').value = b.split1Title || 'Exclusive 22KT Collection';
    $('sp1Sub').value = b.split1Sub || 'Sculpted temple kadas, bridal stacks & heirloom necklaces with transparent live counter pricing.';
    const sp1Img = safeUrl(b.split1Img, 'assets/images/cat-dark-bangles.jpg');
    $('sp1Url').value = sp1Img;
    $('sp1Preview').src = sp1Img;

    $('bspEyebrow').value = b.bespokeEyebrow || 'Personalized Craftsmanship & Exchange';
    $('bspTitle').value = b.bespokeTitle || 'CRAFTED JUST FOR YOUR STORY';
    $('bspSub').value = b.bespokeSub || 'Custom bridal sets made to order (locked or open rate) & transparent old gold exchange right at our Rajendra Nagar showroom.';
    const bspImg = safeUrl(b.bespokeImg, 'assets/images/editorial-showroom.jpg');
    $('bspUrl').value = bspImg;
    $('bspPreview').src = bspImg;
  }

  function bindBannerPreview(fileId, urlId, previewId) {
    $(fileId)?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const objUrl = URL.createObjectURL(f);
      $(previewId).src = objUrl;
    });
    $(urlId)?.addEventListener('input', (e) => {
      const u = e.target.value.trim();
      if (u) $(previewId).src = safeUrl(u);
    });
  }
  bindBannerPreview('bannerPromoFile', 'bannerPromoUrl', 'bannerPromoPreview');
  bindBannerPreview('cs0File', 'cs0Url', 'cs0Preview');
  bindBannerPreview('cs1File', 'cs1Url', 'cs1Preview');
  bindBannerPreview('cs2File', 'cs2Url', 'cs2Preview');
  bindBannerPreview('sp1File', 'sp1Url', 'sp1Preview');
  bindBannerPreview('bspFile', 'bspUrl', 'bspPreview');

  function renderCatalogue() {
    $('adminCatGrid').innerHTML = state.catalogue.map((it) => `
      <article class="cat-card">
        <img src="${esc(safeUrl(it.img))}" alt="${esc(it.title)}" onerror="this.src='assets/images/shop-gallery-1.jpg'" />
        <div class="cat-card__body">
          <span class="cat-card__meta">${esc(it.catLabel || it.category)} · ${esc(it.purityKey?.toUpperCase() || '')} · ${it.inStock === false ? 'SOLD OUT' : 'IN STOCK'}${it.isPromo ? ` · ★ ${esc(it.promoLabel || 'OFFER')}` : ''}</span>
          <strong>${esc(it.title)}</strong>
          <small style="color:var(--muted)">${esc(it.weightLabel || it.weightGrams + ' g')} · Making ${it.makingPct ?? 10}%${it.huid ? ` · HUID ${esc(it.huid)}` : ''}</small>
          <div class="cat-card__btns" style="grid-template-columns:1fr 1fr">
            <button type="button" class="btn btn-emerald btn-sm" data-edit-cat="${esc(it.id)}">✎ Edit</button>
            <button type="button" class="btn btn-outline btn-sm" data-toggle-promo="${esc(it.id)}" data-cur="${Boolean(it.isPromo)}">${it.isPromo ? 'No Offer' : '★ Offer'}</button>
          </div>
          <div class="cat-card__btns" style="grid-template-columns:1fr 1fr;padding-top:4px">
            <button type="button" class="btn btn-outline btn-sm" data-toggle-stock="${esc(it.id)}" data-cur="${it.inStock !== false}">${it.inStock === false ? 'In Stock' : 'Sold Out'}</button>
            <button type="button" class="btn btn-danger btn-sm" data-del-cat="${esc(it.id)}">Delete</button>
          </div>
        </div>
      </article>
    `).join('');
  }

  /* -------------------------------------------------------------------------
     Canvas Auto-Compression for Instant Mobile Photo Upload to Netlify Blobs
     ------------------------------------------------------------------------- */
  function compressImage(file, maxDim = 1200, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => resolve(reader.result);
        img.onload = () => {
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /* -------------------------------------------------------------------------
     Actions
     ------------------------------------------------------------------------- */
  $('ratesForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/admin/rates', {
        method: 'PUT',
        body: JSON.stringify({
          gold24: Number($('rateGold24').value),
          gold22: Number($('rateGold22').value),
          gold18: Number($('rateGold18').value),
          silver925: Number($('rateSilver925').value),
          defaultMaking: Number($('rateDefaultMaking').value)
        })
      });
      state.rates = res.rates;
      renderAll();
      toast('Live bullion rates published globally! Every website visitor now sees the new rates.');
    } catch (err) {
      toast(err.message, true);
    }
  });

  $('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      let qrUrl = state.settings?.qrUrl || 'assets/images/vip-upi-qr.jpg';
      const qrFile = $('setQrFile')?.files?.[0];
      if (qrFile) {
        const compressed = await compressImage(qrFile, 900, 0.9);
        const up = await api('/api/admin/upload', { method: 'POST', body: JSON.stringify({ dataUrl: compressed }) });
        qrUrl = up.url;
      }
      const res = await api('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          announcement: $('setAnnouncement').value.trim(),
          phoneDisplay: $('setPhoneDisplay').value.trim(),
          phoneWa: $('setPhoneWa').value.trim(),
          vipFee: Number.isFinite(Number($('setVipFee').value)) ? Number($('setVipFee').value) : 999,
          upiId: $('setUpiId').value.trim(),
          qrUrl
        })
      });
      state.settings = res.settings;
      if ($('setQrFile')) $('setQrFile').value = '';
      toast('Settings, VIP fee, UPI ID & QR saved to cloud!');
    } catch (err) {
      toast(err.message, true);
    }
  });

  async function maybeUploadBanner(fileId, urlId, maxDim = 1600) {
    const file = $(fileId)?.files?.[0];
    if (file) {
      const compressed = await compressImage(file, maxDim, 0.84);
      const up = await api('/api/admin/upload', { method: 'POST', body: JSON.stringify({ dataUrl: compressed }) });
      $(fileId).value = '';
      return up.url;
    }
    return $(urlId).value.trim();
  }

  $('bannersForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('saveBannersBtn');
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Uploading & Saving Banners...';
    try {
      const [promoImg, cs0Img, cs1Img, cs2Img, sp1Img, bspImg] = await Promise.all([
        maybeUploadBanner('bannerPromoFile', 'bannerPromoUrl', 1100),
        maybeUploadBanner('cs0File', 'cs0Url', 1600),
        maybeUploadBanner('cs1File', 'cs1Url', 1600),
        maybeUploadBanner('cs2File', 'cs2Url', 1600),
        maybeUploadBanner('sp1File', 'sp1Url', 1100),
        maybeUploadBanner('bspFile', 'bspUrl', 1600)
      ]);
      const slides = [cs0Img, cs1Img, cs2Img].map((img, i) => ({
        eyebrow: $(`cs${i}Eyebrow`).value.trim(),
        title: $(`cs${i}Title`).value.trim().replace(/\\n/g, '\n'),
        sub: $(`cs${i}Sub`).value.trim(),
        ctaText: $(`cs${i}CtaText`).value.trim() || 'Explore',
        ctaCat: $(`cs${i}CtaCat`).value,
        img: safeUrl(img, DEFAULT_CAMPAIGN_SLIDES[i].img)
      }));
      const banners = {
        slides,
        promoImg: safeUrl(promoImg, 'assets/images/cat-gold-necklace.jpg'),
        split1Eyebrow: $('sp1Eyebrow').value.trim(),
        split1Title: $('sp1Title').value.trim(),
        split1Sub: $('sp1Sub').value.trim(),
        split1Img: safeUrl(sp1Img, 'assets/images/cat-dark-bangles.jpg'),
        bespokeEyebrow: $('bspEyebrow').value.trim(),
        bespokeTitle: $('bspTitle').value.trim(),
        bespokeSub: $('bspSub').value.trim(),
        bespokeImg: safeUrl(bspImg, 'assets/images/editorial-showroom.jpg')
      };
      const res = await api('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          promoEnabled: $('bannerPromoEnabled').checked,
          promoTag: $('bannerPromoTag').value.trim(),
          promoTitle: $('bannerPromoTitle').value.trim(),
          promoSub: $('bannerPromoSub').value.trim(),
          banners
        })
      });
      state.settings = res.settings;
      populateBannersForm();
      toast('All Banners & Special Offers updated LIVE on website!');
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  });

  $('bSearch').addEventListener('input', renderBookings);
  document.querySelectorAll('#bookingFilterPills .b-pill').forEach((p) => {
    p.addEventListener('click', () => {
      bookingFilter = p.dataset.bf;
      renderBookings();
    });
  });
  $('refreshBtn').addEventListener('click', () => loadOverview().then(() => toast('Bookings refreshed!')));

  $('bookingsBody').addEventListener('click', async (e) => {
    const viewProof = e.target.closest('[data-view-proof]');
    if (viewProof) {
      const p = viewProof.dataset.viewProof;
      try {
        const res = await fetch(apiUrl(`/api/admin/proof?path=${encodeURIComponent(p)}`), {
          credentials: API_BASE ? 'omit' : 'same-origin',
          headers: token ? { Authorization: `Bearer ${token}` } : {}
        });
        if (!res.ok) throw new Error('Could not open payment proof.');
        const ct = res.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          const data = await res.json();
          if (data.url && /^https?:\/\//i.test(data.url)) window.open(data.url, '_blank', 'noopener,noreferrer');
        } else {
          const blob = await res.blob();
          const objUrl = URL.createObjectURL(blob);
          window.open(objUrl, '_blank', 'noopener,noreferrer');
          setTimeout(() => URL.revokeObjectURL(objUrl), 60000);
        }
      } catch (err) { toast(err.message, true); }
      return;
    }
    const save = e.target.closest('[data-bsave]');
    if (save) {
      const id = save.dataset.bsave;
      const status = document.querySelector(`[data-bstatus="${id}"]`).value;
      const adminNote = document.querySelector(`[data-bnote="${id}"]`).value;
      const paySel = document.querySelector(`[data-bpay="${id}"]`);
      const paymentStatus = paySel ? paySel.value : undefined;
      try {
        const res = await api(`/api/admin/bookings/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status, adminNote, ...(paymentStatus ? { paymentStatus } : {}) })
        });
        const idx = state.bookings.findIndex((x) => x.id === id);
        if (idx >= 0 && res.booking) state.bookings[idx] = res.booking;
        // Keep the updated booking visible so it NEVER appears to disappear!
        if (bookingFilter !== 'all' && bookingFilter !== 'vip' && bookingFilter !== status) {
          bookingFilter = 'all';
        }
        renderAll();
        toast(`Booking ${id} saved as ${status.toUpperCase()} — visible in All & ${status.toUpperCase()} tabs!`);
      } catch (err) { toast(err.message, true); }
      return;
    }
    const del = e.target.closest('[data-bdel]');
    if (del) {
      const id = del.dataset.bdel;
      if (!confirm(`Delete booking ${id}?`)) return;
      try {
        await api(`/api/admin/bookings/${encodeURIComponent(id)}`, { method: 'DELETE' });
        state.bookings = state.bookings.filter((x) => x.id !== id);
        renderAll();
        toast(`Booking ${id} deleted.`);
      } catch (err) { toast(err.message, true); }
    }
  });

  $('addItemForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('addItemBtn');
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Uploading to Cloud...';

    try {
      let img = $('itemImgUrl').value.trim();
      const file = $('itemPhotoFile').files?.[0];
      if (file) {
        const compressed = await compressImage(file);
        const up = await api('/api/admin/upload', {
          method: 'POST',
          body: JSON.stringify({ dataUrl: compressed })
        });
        img = up.url;
      }

      const res = await api('/api/admin/catalogue', {
        method: 'POST',
        body: JSON.stringify({
          title: $('itemTitle').value.trim(),
          category: $('itemCategory').value,
          occasion: $('itemOccasion').value,
          purityKey: $('itemPurityKey').value,
          purity: $('itemPurityKey').options[$('itemPurityKey').selectedIndex].text.replace(' (live rate)', ''),
          weightGrams: Number($('itemWeightGrams').value) || 0,
          weightLabel: $('itemWeightLabel').value.trim(),
          makingPct: Number($('itemMakingPct').value) || 10,
          stoneValue: Number($('itemStoneValue').value) || 0,
          fixedPrice: Number($('itemFixedPrice').value) || 0,
          badge: $('itemBadge').value.trim() || 'In-Store Photo',
          huid: $('itemHuid') ? $('itemHuid').value.trim().toUpperCase() : '',
          isStore: $('itemIsStore').checked,
          featured: $('itemFeatured').checked,
          img,
          desc: $('itemDesc').value.trim()
        })
      });
      state.catalogue = res.catalogue;
      $('addItemForm').reset();
      $('itemMakingPct').value = 10;
      $('itemStoneValue').value = 0;
      $('itemFixedPrice').value = 0;
      $('itemBadge').value = 'In-Store Photo';
      $('itemIsStore').checked = true;
      $('itemFeatured').checked = true;
      renderAll();
      toast('New photo & jewellery design published live globally!');
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  });

  function closeEditModal() {
    if ($('editItemModal')) $('editItemModal').hidden = true;
  }
  $('closeEditModal')?.addEventListener('click', closeEditModal);
  $('cancelEditBtn')?.addEventListener('click', closeEditModal);
  $('editItemModal')?.addEventListener('click', (e) => {
    if (e.target === $('editItemModal')) closeEditModal();
  });

  $('editItemForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('editItemId').value;
    if (!id) return;
    const btn = $('saveEditItemBtn');
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Saving...';
    try {
      const res = await api(`/api/admin/catalogue/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: $('editTitle').value.trim(),
          badge: $('editBadge').value.trim(),
          huid: $('editHuid').value.trim().toUpperCase(),
          weightGrams: Number($('editWeightGrams').value) || 0,
          weightLabel: $('editWeightLabel').value.trim(),
          makingPct: Number($('editMakingPct').value) || 0,
          stoneValue: Number($('editStoneValue').value) || 0,
          fixedPrice: Number($('editFixedPrice').value) || 0,
          promoLabel: $('editPromoLabel').value.trim() || 'Special Offer',
          isPromo: $('editIsPromo').checked,
          featured: $('editFeatured').checked,
          inStock: $('editInStock').checked
        })
      });
      state.catalogue = res.catalogue;
      closeEditModal();
      renderAll();
      toast('Item updated live on website!');
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  });

  $('adminCatGrid').addEventListener('click', async (e) => {
    const editBtn = e.target.closest('[data-edit-cat]');
    if (editBtn) {
      const item = state.catalogue.find((x) => x.id === editBtn.dataset.editCat);
      if (!item || !$('editItemModal')) return;
      $('editItemId').value = item.id;
      $('editTitle').value = item.title || '';
      $('editBadge').value = item.badge || '';
      $('editHuid').value = item.huid || '';
      $('editWeightGrams').value = Number(item.weightGrams) || 0;
      $('editWeightLabel').value = item.weightLabel || '';
      $('editMakingPct').value = Number(item.makingPct) ?? 10;
      $('editStoneValue').value = Number(item.stoneValue) || 0;
      $('editFixedPrice').value = Number(item.fixedPrice) || 0;
      $('editPromoLabel').value = item.promoLabel || 'Special Offer';
      $('editIsPromo').checked = Boolean(item.isPromo);
      $('editFeatured').checked = Boolean(item.featured);
      $('editInStock').checked = item.inStock !== false;
      $('editItemModal').hidden = false;
      return;
    }
    const promo = e.target.closest('[data-toggle-promo]');
    if (promo) {
      const id = promo.dataset.togglePromo;
      const isPromo = promo.dataset.cur !== 'true';
      try {
        const res = await api(`/api/admin/catalogue/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ isPromo, promoLabel: isPromo ? 'Special Offer' : 'Special Offer' })
        });
        state.catalogue = res.catalogue;
        renderAll();
        toast(isPromo ? '★ Promoted in Special Offers band!' : 'Removed from Special Offers.');
      } catch (err) { toast(err.message, true); }
      return;
    }
    const toggle = e.target.closest('[data-toggle-stock]');
    if (toggle) {
      const id = toggle.dataset.toggleStock;
      const inStock = toggle.dataset.cur !== 'true';
      try {
        const res = await api(`/api/admin/catalogue/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ inStock })
        });
        state.catalogue = res.catalogue;
        renderAll();
        toast(inStock ? 'Marked In Stock!' : 'Marked Sold Out!');
      } catch (err) { toast(err.message, true); }
      return;
    }
    const del = e.target.closest('[data-del-cat]');
    if (del) {
      const id = del.dataset.delCat;
      if (!confirm('Remove this jewellery piece from the live website?')) return;
      try {
        const res = await api(`/api/admin/catalogue/${encodeURIComponent(id)}`, { method: 'DELETE' });
        state.catalogue = res.catalogue;
        renderAll();
        toast('Design deleted from live catalogue.');
      } catch (err) { toast(err.message, true); }
    }
  });

  // Bootstrap auth mode from server (never leaks service_role key!)
  async function initAdmin() {
    try {
      const cfg = await (await fetch(apiUrl('/api/config'), { cache: 'no-store' })).json();
      authMode = cfg.authMode || 'legacy';
      if (authMode === 'supabase' && cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase?.createClient) {
        // Clear any legacy shared localStorage Supabase session so new tabs ALWAYS ask for login
        try {
          Object.keys(localStorage).forEach((k) => {
            if (/^sb-.*-auth-token$/i.test(k)) localStorage.removeItem(k);
          });
        } catch {}
        // Per-tab isolated sessionStorage: Owner & Staff can stay logged in side-by-side in separate tabs!
        sbClient = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            storage: window.sessionStorage,
            storageKey: 'ypkk_tab_auth'
          }
        });
        $('emailFieldWrap').hidden = false;
        $('adminEmail').required = true;
        $('authSubtitle').textContent = 'Supabase Authenticated Admin · Row-Level Security Active';
        $('modePill').textContent = '● Supabase Auth + RLS';
        const { data } = await sbClient.auth.getSession();
        if (data?.session?.access_token) {
          token = data.session.access_token;
          await loadOverview();
          showDashboard();
        }
        sbClient.auth.onAuthStateChange((_ev, sess) => {
          token = sess?.access_token || '';
        });
        return;
      }
      $('modePill').textContent = '● Transition Blobs Mode';
    } catch {}
    if (token) {
      loadOverview().then(showDashboard).catch(() => logout());
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initAdmin);
  else initAdmin();
})();
