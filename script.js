/* ============================================================================
   YAMUNA PRASAD KRISHNA KUMAR JEWELLERS — Flagship Showroom JS (v2.0)
   - Live Cloud Sync from Netlify Functions + @netlify/blobs (/api/store)
   - Real auto-calculated approximate product prices from live Admin rates
   - Multi-slide Hero Carousel, Search, Multi-Facet Filters & Sorting
   - Real Cloud Booking System (YPKK-XXXX ref ID) + Track My Booking Lookup
   - Shortlist / Video-Call Reservation Drawer + Dual-Tab Rate/Exchange Calc
   - Bilingual EN | हिंदी toggle
   ============================================================================ */

(() => {
  'use strict';

  const API_BASE = /(?:^|\.)github\.io$/i.test(location.hostname)
    ? 'https://ovhlhegwufgbgslfravh.supabase.co/functions/v1/ypkk-api'
    : '';
  const apiUrl = (p) => (typeof p === 'string' && p.startsWith('/api/') ? `${API_BASE}${p}` : p);

  // Privacy-friendly visitor analytics (zero cookies, zero IPs, zero PII!)
  function getAnonSession() {
    try {
      let s = sessionStorage.getItem('ypkk_sid');
      if (!s) {
        s = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
        sessionStorage.setItem('ypkk_sid', s);
      }
      return s;
    } catch { return ''; }
  }
  function trackEvent(eventType) {
    try {
      const w = window.innerWidth;
      const deviceType = w < 680 ? 'mobile' : w < 1024 ? 'tablet' : 'desktop';
      let referrerHost = 'direct';
      if (document.referrer) {
        try {
          const h = new URL(document.referrer).hostname.toLowerCase();
          if (h && h !== location.hostname) referrerHost = h;
        } catch {}
      }
      fetch(apiUrl('/api/analytics/event'), {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventType,
          pagePath: location.pathname.slice(0, 120) || '/',
          deviceType,
          referrerHost,
          sessionHash: getAnonSession()
        })
      }).catch(() => {});
    } catch {}
  }
  setTimeout(() => trackEvent('page_view'), 600);
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-open-booking]')) trackEvent('booking_open');
    else if (e.target.closest('#openRateModalBtn, #mqbRatesBtn')) trackEvent('rate_view');
    else if (e.target.closest('a[href*="wa.me"]')) trackEvent('whatsapp_click');
    else if (e.target.closest('[data-open-item]')) trackEvent('product_view');
    else if (e.target.closest('[data-calc-tab]')) trackEvent('calc_use');
  });

  const FALLBACK_RATES = {
    gold24: 7850,
    gold22: 7195,
    gold18: 5888,
    silver925: 96,
    defaultMaking: 10,
    updatedAt: null
  };

  let SETTINGS = {
    announcement: 'Yamuna Prasad Krishna Kumar Jewellers · Motihari · 4.8★ (663 Google Reviews) · Open Daily 10 AM – 8 PM',
    offerTag: 'यमुना प्रसाद कृष्ण कुमार ज्वैलर्स · मोतिहारी',
    phoneDisplay: '099392 12560',
    phoneWa: '919939212560',
    vipFee: 499,
    upiId: '9939212560@upi'
  };
  let selectedTier = 'normal';
  let RAZORPAY = { enabled: false, keyId: '' };

  let RATES = { ...FALLBACK_RATES };
  let LIVE_MARKET = null;
  let lrUnit = 1;
  let lrInclGst = false;
  let lrCityFilter = '';

  const DEFAULT_CITIES = [
    { city: 'Motihari (Bihar)', state: 'Bihar', tag: 'Our City', delta24Per10g: 0, deltaSilverKg: 0 },
    { city: 'Patna', state: 'Bihar', tag: 'Regional', delta24Per10g: 0, deltaSilverKg: 0 },
    { city: 'Delhi', state: 'NCR', tag: 'Metro', delta24Per10g: 150, deltaSilverKg: 500 },
    { city: 'Mumbai', state: 'Maharashtra', tag: 'Bullion Hub', delta24Per10g: 0, deltaSilverKg: 0 },
    { city: 'Kolkata', state: 'West Bengal', tag: 'Metro', delta24Per10g: 100, deltaSilverKg: 500 },
    { city: 'Chennai', state: 'Tamil Nadu', tag: 'South', delta24Per10g: 650, deltaSilverKg: 2000 },
    { city: 'Hyderabad', state: 'Telangana', tag: 'South', delta24Per10g: 200, deltaSilverKg: 1500 },
    { city: 'Bengaluru', state: 'Karnataka', tag: 'South', delta24Per10g: 250, deltaSilverKg: 1000 },
    { city: 'Jaipur', state: 'Rajasthan', tag: 'North', delta24Per10g: 150, deltaSilverKg: 500 },
    { city: 'Lucknow', state: 'Uttar Pradesh', tag: 'North', delta24Per10g: 150, deltaSilverKg: 500 },
    { city: 'Ahmedabad', state: 'Gujarat', tag: 'West', delta24Per10g: 50, deltaSilverKg: 300 },
    { city: 'Pune', state: 'Maharashtra', tag: 'West', delta24Per10g: 50, deltaSilverKg: 300 }
  ];

  let CATALOGUE = [
    { id: 'yp-rani-haar', title: 'Maharani Layered Gold Haar', category: 'bridal', catLabel: 'Bridal Sets', occasion: 'bridal', purity: '22K Gold (916)', purityKey: '22k', weightGrams: 52, weightLabel: '42–65 g', makingPct: 12, fixedPrice: 0, stoneValue: 0, badge: 'In-Store Photo', isStore: true, inStock: true, featured: true, img: 'assets/images/shop-gallery-1.jpg', desc: 'Authentic multi-tier bridal Rani Haar photographed inside our Motihari showroom.' },
    { id: 'yp-kundan-bridal', title: 'Emerald Polki Bridal Suite', category: 'bridal', catLabel: 'Bridal Sets', occasion: 'bridal', purity: '22K Kundan & Polki', purityKey: '22k', weightGrams: 46, weightLabel: '40–55 g', makingPct: 14, fixedPrice: 0, stoneValue: 38000, badge: 'Bridal Edit', isStore: false, inStock: true, featured: true, img: 'assets/images/cat-bridal-kundan.jpg', desc: 'Regal bridal inspiration featuring uncut polki, emerald drops, nath & chandbalis.' },
    { id: 'yp-filigree-jhumka', title: 'Heritage Gold Filigree Jhumkas', category: 'earrings', catLabel: 'Earrings', occasion: 'festive', purity: '22K Gold (916)', purityKey: '22k', weightGrams: 14, weightLabel: '10–18 g', makingPct: 10, fixedPrice: 0, stoneValue: 0, badge: 'In-Store Photo', isStore: true, inStock: true, featured: true, img: 'assets/images/shop-gold-earring.jpg', desc: 'Intricately carved openwork gold jhumkas straight from our display counter.' },
    { id: 'yp-diamond-cluster', title: 'Celestial Diamond Cluster Piece', category: 'diamond', catLabel: 'Diamonds', occasion: 'gifting', purity: '18K Gold & Diamonds', purityKey: '18k', weightGrams: 6.5, weightLabel: '6–9 g', makingPct: 14, fixedPrice: 0, stoneValue: 48000, badge: 'In-Store Photo', isStore: true, inStock: true, featured: true, img: 'assets/images/shop-diamond-pendant.jpg', desc: 'Sparkling geometric diamond statement piece photographed at our Motihari counter.' },
    { id: 'yp-gold-kadas', title: 'Carved Temple Gold Kadas', category: 'bangles', catLabel: 'Bangles', occasion: 'bridal', purity: '22K Gold (916)', purityKey: '22k', weightGrams: 38, weightLabel: '28–54 g (pair)', makingPct: 11, fixedPrice: 0, stoneValue: 6500, badge: 'Signature', isStore: false, inStock: true, featured: true, img: 'assets/images/cat-gold-bangles.jpg', desc: 'Sculpted bridal screw-open kadas featuring heritage floral relief.' },
    { id: 'yp-solitaire-duo', title: 'Solitaire & Pavé Ring Duo', category: 'diamond', catLabel: 'Diamonds', occasion: 'gifting', purity: '18K Yellow Gold', purityKey: '18k', weightGrams: 4.8, weightLabel: '4–6 g', makingPct: 12, fixedPrice: 0, stoneValue: 64000, badge: 'Engagement', isStore: false, inStock: true, featured: true, img: 'assets/images/cat-diamond-rings.jpg', desc: 'Classic four-prong round solitaire paired with a diamond eternity band.' },
    { id: 'yp-pearl-jhumka', title: 'Pearl-Drop Bridal Jhumkas', category: 'earrings', catLabel: 'Earrings', occasion: 'bridal', purity: '22K Gold & Pearls', purityKey: '22k', weightGrams: 16, weightLabel: '12–22 g', makingPct: 10, fixedPrice: 0, stoneValue: 2500, badge: 'New Season', isStore: false, inStock: true, featured: false, img: 'assets/images/cat-jhumka-earrings.jpg', desc: 'Lotus-stud bell jhumkas edged with delicate natural pearl drops.' },
    { id: 'yp-drop-jhumka-store', title: 'Long Chain-Drop Jhumkas', category: 'earrings', catLabel: 'Earrings', occasion: 'festive', purity: '22K Gold (916)', purityKey: '22k', weightGrams: 12, weightLabel: '9–15 g', makingPct: 10, fixedPrice: 0, stoneValue: 0, badge: 'In-Store Photo', isStore: true, inStock: true, featured: false, img: 'assets/images/shop-gallery-2.jpg', desc: 'Graceful triple-chain swinging gold jhumkas from our showroom.' },
    { id: 'yp-gold-medallion', title: 'Royal Heritage Gold Necklace', category: 'gold', catLabel: 'Gold', occasion: 'festive', purity: '22K Gold (916)', purityKey: '22k', weightGrams: 28, weightLabel: '24–40 g', makingPct: 10, fixedPrice: 0, stoneValue: 0, badge: 'Classic', isStore: false, inStock: true, featured: false, img: 'assets/images/cat-gold-necklace.jpg', desc: 'Heirloom yellow-gold medallion necklace for weddings & festivals.' },
    { id: 'yp-diamond-pendant', title: 'Obsidian Pavé Gold Pendant', category: 'diamond', catLabel: 'Diamonds', occasion: 'everyday', purity: '18K Gold & Diamonds', purityKey: '18k', weightGrams: 6, weightLabel: '5–9 g', makingPct: 12, fixedPrice: 0, stoneValue: 22000, badge: 'Daily Luxe', isStore: false, inStock: true, featured: false, img: 'assets/images/cat-diamond-set.jpg', desc: 'Modern rectangular pavé diamond pendant on sculpted gold link chain.' },
    { id: 'yp-bangles-stack', title: 'Festive Antique Bangles Set', category: 'bangles', catLabel: 'Bangles', occasion: 'festive', purity: '22K Gold (916)', purityKey: '22k', weightGrams: 44, weightLabel: '36–70 g (set)', makingPct: 10, fixedPrice: 0, stoneValue: 0, badge: 'Bridal Stack', isStore: false, inStock: true, featured: false, img: 'assets/images/cat-dark-bangles.jpg', desc: 'Curated stack of intricately etched Indian gold bangles.' },
    { id: 'yp-silver-payal', title: 'Sterling Bridal Payal & Diyas', category: 'silver', catLabel: 'Silver', occasion: 'gifting', purity: '925 / Pure Silver', purityKey: 'silver', weightGrams: 120, weightLabel: '80–250 g', makingPct: 12, fixedPrice: 0, stoneValue: 0, badge: 'Silver Vault', isStore: false, inStock: true, featured: false, img: 'assets/images/cat-silver-collection.jpg', desc: 'Bridal ghungroo anklets (payal) and sculpted silver pooja diyas.' }
  ];

  const I18N = {
    en: {
      brand_short: 'Yamuna Prasad Krishna Kumar', brand_sub: 'Jewellers · Rajendra Nagar, Motihari',
      u_track: 'Track', u_video: 'Video Call', u_saved: 'Shortlist',
      nav_all: 'All Jewellery', nav_bridal: 'Bridal', nav_gold: 'Gold', nav_diamond: 'Diamonds',
      nav_earrings: 'Jhumkas', nav_bangles: 'Bangles', nav_silver: 'Silver', nav_films: 'Reels',
      nav_live: 'Live Rates', nav_calc: 'Rate & Exchange', nav_trust: 'Why Us', nav_showroom: 'Showroom', nav_book: 'Book Visit →',
      h1_title: 'Crafted Like <em>Heritage</em>.<br />Worn Like Grace.',
      h1_sub: "Explore North Bihar's trusted 4.8★ showroom for 22K gold bridal sets, sparkling diamonds, handcrafted jhumkas & pure silver — with live transparent rates updated straight from our counter.",
      cta_explore: 'Explore Collection', cta_book: 'Book Private Viewing',
      col_eyebrow: 'Live Counter Lookbook', col_title: 'Designed to <em>Shine</em>',
      col_lead: 'Every approximate price below updates automatically whenever our showroom publishes a new live gold or silver rate. Reserve any piece directly into our booking system.'
    },
    hi: {
      brand_short: 'यमुना प्रसाद कृष्ण कुमार', brand_sub: 'ज्वैलर्स · राजेंद्र नगर, मोतिहारी',
      u_track: 'ट्रैक करें', u_video: 'वीडियो कॉल', u_saved: 'शॉर्टलिस्ट',
      nav_all: 'सभी गहने', nav_bridal: 'ब्राइडल', nav_gold: 'सोना', nav_diamond: 'डायमंड',
      nav_earrings: 'झुमके', nav_bangles: 'कंगन', nav_silver: 'चांदी', nav_films: 'रील्स',
      nav_live: 'लाइव भाव', nav_calc: 'भाव व एक्सचेंज', nav_trust: 'क्यों चुनें', nav_showroom: 'शोरूम', nav_book: 'बुक करें →',
      h1_title: 'पीढ़ियों की <em>विरासत</em>,<br />शाही सुंदरता।',
      h1_sub: 'उत्तर बिहार का भरोसेमंद 4.8★ शोरूम — 22K शुद्ध गोल्ड, डायमंड, दुल्हन के लेटेस्ट हार और चांदी के आभूषण, लाइव अपडेटेड रेट के साथ।',
      cta_explore: 'कलेक्शन देखें', cta_book: 'अपॉइंटमेंट बुक करें',
      col_eyebrow: 'लाइव काउंटर कलेक्शन', col_title: 'हमारे <em>प्रमुख डिज़ाइन</em>',
      col_lead: 'हर गहने की अनुमानित कीमत एडमिन द्वारा अपडेट किए गए लाइव भाव के साथ अपने आप बदल जाती है। किसी भी डिज़ाइन को सीधे बुक करें।'
    }
  };

  let lang = localStorage.getItem('ypkk_lang') || 'en';
  let tray = [];
  try { tray = JSON.parse(localStorage.getItem('ypkk_tray') || '[]'); } catch { tray = []; }
  const filters = { cat: 'all', occasion: 'all', purity: 'all', price: 'all', sort: 'featured', search: '' };
  let activeSlide = 0;
  let slideTimer = null;
  let activeModalItem = null;

  const $ = (id) => document.getElementById(id);
  const inr = (n) => '₹' + Math.round(n || 0).toLocaleString('en-IN');
  const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = (u, fb = 'assets/images/shop-gallery-1.jpg') => {
    const raw = String(u || '').trim();
    if (/^https?:\/\//i.test(raw)) return raw;
    if (/^assets\/images\/[a-zA-Z0-9_./-]+$/.test(raw) && !raw.includes('..')) return raw;
    if (/^\/api\/photo\/img-[a-zA-Z0-9-]+$/.test(raw)) return raw;
    return fb;
  };
  const waUrl = (txt) => `https://wa.me/${SETTINGS.phoneWa}?text=${encodeURIComponent(txt)}`;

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
    const stone = Number(item.stoneValue) || 0;
    return Math.round((metal + making + stone) * 1.03);
  }

  /* -------------------------------------------------------------------------
     Cloud Data Hydration (Real Netlify Functions + @netlify/blobs)
     ------------------------------------------------------------------------- */
  async function loadCloudStore() {
    try {
      const res = await fetch(apiUrl('/api/store'), { cache: 'no-store' });
      if (!res.ok) throw new Error('offline');
      const data = await res.json();
      if (data.rates) RATES = { ...RATES, ...data.rates };
      if (data.settings) SETTINGS = { ...SETTINGS, ...data.settings };
      if (Array.isArray(data.catalogue) && data.catalogue.length > 0) CATALOGUE = data.catalogue;
      if (data.razorpay) RAZORPAY = { enabled: Boolean(data.razorpay.enabled), keyId: data.razorpay.keyId || '' };
      const pill = $('cloudSyncPill');
      if (pill) pill.textContent = '● Live Cloud Synced';
    } catch {
      const pill = $('cloudSyncPill');
      if (pill) pill.textContent = '● Showroom Preview';
    }
    applySettingsAndRates();
    renderProducts();
    updateTrayUI();
  }

  function applySettingsAndRates() {
    const bar = $('announcementBar');
    if (bar && SETTINGS.announcement) {
      bar.innerHTML = `<strong>${esc(SETTINGS.announcement.split('·')[0])}</strong>${SETTINGS.announcement.includes('·') ? ' · ' + esc(SETTINGS.announcement.split('·').slice(1).join('·')) : ''}`;
    }
    const activeTop22 = LIVE_MARKET?.perGram?.g22 || RATES.gold22;
    $('topRate22').textContent = `${inr(activeTop22)}/g`;
    $('tile24').textContent = inr(RATES.gold24);
    $('tile24Sub').textContent = `per 1g · 999 Pure`;
    $('tile22').textContent = inr(RATES.gold22);
    $('tile22Sub').textContent = `per 1g · 916 Hallmark`;
    $('tile18').textContent = inr(RATES.gold18);
    $('tile18Sub').textContent = `per 1g · 750 Diamond`;
    $('tileSilver').textContent = inr(RATES.silver925);
    $('tileSilverSub').textContent = `per 1g · 925 Sterling`;

    const updatedTxt = RATES.updatedAt
      ? `Showroom rate updated: ${new Date(RATES.updatedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`
      : 'Live counter rate';
    const topTitleTxt = LIVE_MARKET
      ? `Online Live 22K: ${inr(LIVE_MARKET.perGram.g22)}/g · Showroom Counter 22K: ${inr(RATES.gold22)}/g (${LIVE_MARKET.fetchedAtIst})`
      : updatedTxt;
    const vipFee = Number(SETTINGS.vipFee) > 0 ? Number(SETTINGS.vipFee) : 999;
    const upiId = SETTINGS.upiId || 'nirja@pingpay';
    const qrUrl = SETTINGS.qrUrl || 'assets/images/vip-upi-qr.jpg';
    if ($('vipQrImg')) $('vipQrImg').src = qrUrl;
    if ($('vipFeeDisplay')) $('vipFeeDisplay').textContent = `₹${vipFee}`;
    if ($('vipFeeAmount')) $('vipFeeAmount').textContent = `₹${vipFee}`;
    if ($('vipFeeLocked')) $('vipFeeLocked').textContent = `₹${vipFee}`;
    if ($('mqbVipFee')) $('mqbVipFee').textContent = `₹${vipFee}`;
    if ($('mqbRate22')) $('mqbRate22').textContent = `${inr(RATES.gold22)}/g`;
    if ($('rzpFeeText')) $('rzpFeeText').textContent = `₹${vipFee}`;
    if ($('vipUpiText')) $('vipUpiText').textContent = upiId;
    if ($('vipUpiDeepLink')) {
      $('vipUpiDeepLink').href = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent('Yamuna Prasad Krishna Kumar Jewellers')}&am=${vipFee}&cu=INR&tn=${encodeURIComponent('VIP Booking Fee')}`;
    }
    if (selectedTier === 'vip' && $('bSubmitBtn')) {
      $('bSubmitBtn').textContent = RAZORPAY.enabled
        ? `Pay ₹${vipFee} & Auto-Confirm VIP`
        : `Submit VIP Booking (Pending Verification)`;
    }
    if ($('rateUpdatedStamp')) $('rateUpdatedStamp').textContent = updatedTxt;
    if ($('exUpdatedStamp')) $('exUpdatedStamp').textContent = updatedTxt;
    if ($('rateModalUpdated')) $('rateModalUpdated').textContent = updatedTxt;
    if ($('openRateModalBtn')) $('openRateModalBtn').title = topTitleTxt;

    // Ready-to-Ship Privilege / Slow-Stock Promo Band + Full CMS Banners (Admin-Controlled!)
    const bn = SETTINGS.banners && typeof SETTINGS.banners === 'object' ? SETTINGS.banners : {};
    const bnSlides = Array.isArray(bn.slides) ? bn.slides : [];
    for (let i = 0; i < 3; i++) {
      const sl = bnSlides[i];
      if (!sl || typeof sl !== 'object') continue;
      if (sl.img && $(`campSlide${i}Img`)) $(`campSlide${i}Img`).src = safeUrl(sl.img, $(`campSlide${i}Img`).src);
      if (sl.eyebrow && $(`campSlide${i}Eyebrow`)) $(`campSlide${i}Eyebrow`).textContent = sl.eyebrow;
      if (sl.title && $(`campSlide${i}Title`)) {
        $(`campSlide${i}Title`).innerHTML = esc(String(sl.title)).replace(/\\n|\n/g, '<br />');
      }
      if (sl.sub && $(`campSlide${i}Sub`)) $(`campSlide${i}Sub`).textContent = sl.sub;
      const btn = $(`campSlide${i}Btn`);
      if (btn) {
        if (sl.ctaCat) btn.dataset.campCat = sl.ctaCat;
        if (sl.ctaText) btn.innerHTML = `${esc(sl.ctaText)} <span class="camp-arr">↗</span>`;
      }
    }
    if (bn.split1Img && $('campSplit1Img')) $('campSplit1Img').src = safeUrl(bn.split1Img, $('campSplit1Img').src);
    if (bn.split1Eyebrow && $('campSplit1Eyebrow')) $('campSplit1Eyebrow').textContent = bn.split1Eyebrow;
    if (bn.split1Title && $('campSplit1Title')) $('campSplit1Title').textContent = bn.split1Title;
    if (bn.split1Sub && $('campSplit1Sub')) $('campSplit1Sub').textContent = bn.split1Sub;

    if (bn.bespokeImg && $('campBespokeImg')) $('campBespokeImg').src = safeUrl(bn.bespokeImg, $('campBespokeImg').src);
    if (bn.bespokeEyebrow && $('campBespokeEyebrow')) $('campBespokeEyebrow').textContent = bn.bespokeEyebrow;
    if (bn.bespokeTitle && $('campBespokeTitle')) $('campBespokeTitle').textContent = bn.bespokeTitle;
    if (bn.bespokeSub && $('campBespokeSub')) $('campBespokeSub').textContent = bn.bespokeSub;

    const promoBand = $('promoVaultBand');
    const promoCount = CATALOGUE.filter((x) => x.isPromo && x.inStock !== false).length;
    if (promoBand) {
      promoBand.hidden = SETTINGS.promoEnabled === false;
      if (bn.promoImg && $('promoVaultImg')) $('promoVaultImg').src = safeUrl(bn.promoImg, $('promoVaultImg').src);
      if ($('promoVaultTag')) $('promoVaultTag').textContent = SETTINGS.promoTag || 'Limited Pieces · Ready Today';
      if ($('promoVaultTitle')) $('promoVaultTitle').textContent = SETTINGS.promoTitle || 'Festive Privilege on Selected Showroom Pieces';
      if ($('promoVaultSub')) $('promoVaultSub').textContent = SETTINGS.promoSub || 'Special making-charge privilege & instant Motihari pickup on curated ready-to-wear designs.';
      if ($('viewPromoItemsBtn')) {
        $('viewPromoItemsBtn').textContent = promoCount > 0 ? `View ${promoCount} Special Offer${promoCount > 1 ? 's' : ''} →` : 'View Collection →';
      }
    }
    if ($('rateModalLiveWrap')) {
      if (LIVE_MARKET?.perGram) {
        const pg = LIVE_MARKET.perGram;
        $('rateModalLiveWrap').innerHTML = `
          <p class="rm-subhead">● Online Live Market (per gram · ex-GST)</p>
          <div class="rate-modal-grid" style="margin-top:0">
            ${[
              ['24K Live (999)', `${inr(pg.g24)}/g`, `${inr(pg.g24 * 10)} / 10g`],
              ['22K Live (916)', `${inr(pg.g22)}/g`, `${inr(pg.g22 * 10)} / 10g`],
              ['18K Live (750)', `${inr(pg.g18)}/g`, `${inr(pg.g18 * 10)} / 10g`],
              ['14K Live (585)', `${inr(pg.g14)}/g`, `${inr(pg.g14 * 10)} / 10g`],
              ['999 Silver Live', `₹${pg.s999.toFixed(2)}/g`, `${inr(pg.s999 * 1000)} / kg`],
              ['925 Silver Live', `₹${pg.s925.toFixed(2)}/g`, `${inr(pg.s925 * 1000)} / kg`]
            ].map(([l, v, s]) => `<div class="rate-tile" style="border-color:rgba(179,138,55,.45)"><span class="rate-tile__lbl">${l}</span><div class="rate-tile__val">${v}</div><span class="rate-tile__sub">${s}</span></div>`).join('')}
          </div>
          <p class="rm-subhead">Motihari Showroom Counter Rate (Billing)</p>
        `;
      } else {
        $('rateModalLiveWrap').innerHTML = `<p class="rm-subhead">Motihari Showroom Counter Rate</p>`;
      }
    }
    $('rateModalGrid').innerHTML = [
      ['24K Pure Gold', `${inr(RATES.gold24)}/g`, `${inr(RATES.gold24 * 10)} / 10g`],
      ['22K Gold (916)', `${inr(RATES.gold22)}/g`, `${inr(RATES.gold22 * 10)} / 10g`],
      ['18K Gold', `${inr(RATES.gold18)}/g`, `${inr(RATES.gold18 * 10)} / 10g`],
      ['925 Silver', `${inr(RATES.silver925)}/g`, `${inr(RATES.silver925 * 1000)} / kg`]
    ].map(([l, v, s]) => `<div class="rate-tile"><span class="rate-tile__lbl">${l}</span><div class="rate-tile__val">${v}</div><span class="rate-tile__sub">${s}</span></div>`).join('');
    renderLiveRates();

    const cm = $('calcMetal');
    cm.innerHTML = `
      <option value="${RATES.gold22}" data-name="22K Gold (916)">22K Gold (916) — ${inr(RATES.gold22)}/g</option>
      <option value="${RATES.gold24}" data-name="24K Pure Gold">24K Pure Gold — ${inr(RATES.gold24)}/g</option>
      <option value="${RATES.gold18}" data-name="18K Gold">18K Gold — ${inr(RATES.gold18)}/g</option>
      <option value="${RATES.silver925}" data-name="925 Silver">925 Silver — ${inr(RATES.silver925)}/g</option>
    `;
    $('calcMaking').value = RATES.defaultMaking ?? 10;
    updateBuyCalc();
    updateExchangeCalc();
  }

  /* -------------------------------------------------------------------------
     Language Switcher
     ------------------------------------------------------------------------- */
  function applyLang(next) {
    lang = I18N[next] ? next : 'en';
    localStorage.setItem('ypkk_lang', lang);
    const dict = I18N[lang];
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const k = el.getAttribute('data-i18n');
      if (dict[k]) el.textContent = dict[k];
    });
    document.querySelectorAll('[data-i18n-html]').forEach((el) => {
      const k = el.getAttribute('data-i18n-html');
      if (dict[k]) el.innerHTML = dict[k];
    });
    document.querySelectorAll('.lang-switch button').forEach((b) => b.classList.toggle('active', b.dataset.lang === lang));
  }
  document.querySelectorAll('.lang-switch button').forEach((b) => b.addEventListener('click', () => applyLang(b.dataset.lang)));

  /* -------------------------------------------------------------------------
     Hero Carousel
     ------------------------------------------------------------------------- */
  const slides = Array.from(document.querySelectorAll('.hero-slide'));
  const dots = Array.from(document.querySelectorAll('.hero-dot'));
  // Skip heavy hero video streaming on mobile phones, slow networks, or Data Saver mode
  const isMobileViewport = window.matchMedia('(max-width: 768px)').matches;
  const netConn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  const isSlowNet = Boolean(netConn && (netConn.saveData || /2g|slow-2g/i.test(netConn.effectiveType || '')));
  const skipAutoVideo = isMobileViewport || isSlowNet;
  const heroVidInit = $('heroVideo');
  if (heroVidInit) {
    if (skipAutoVideo) {
      heroVidInit.preload = 'none';
      heroVidInit.autoplay = false;
      heroVidInit.pause();
    } else {
      heroVidInit.play().catch(() => {});
    }
  }

  function showSlide(i) {
    activeSlide = (i + slides.length) % slides.length;
    slides.forEach((s, idx) => {
      const isActive = idx === activeSlide;
      s.classList.toggle('active', isActive);
      const v = s.querySelector('video');
      if (v && !skipAutoVideo) {
        if (isActive) v.play().catch(() => {});
        else v.pause();
      }
    });
    dots.forEach((d, idx) => d.classList.toggle('active', idx === activeSlide));
  }
  function startAutoSlide() {
    clearInterval(slideTimer);
    slideTimer = setInterval(() => showSlide(activeSlide + 1), 6500);
  }
  dots.forEach((d) => d.addEventListener('click', () => { showSlide(Number(d.dataset.goto)); startAutoSlide(); }));
  $('heroPrev')?.addEventListener('click', () => { showSlide(activeSlide - 1); startAutoSlide(); });
  $('heroNext')?.addEventListener('click', () => { showSlide(activeSlide + 1); startAutoSlide(); });
  startAutoSlide();

  /* -------------------------------------------------------------------------
     Grand Editorial Campaign Ad Slider (PC Chandra–Inspired, GPU Smooth)
     ------------------------------------------------------------------------- */
  const cSlides = Array.from(document.querySelectorAll('.camp-slide'));
  const cDots = Array.from(document.querySelectorAll('.camp-dot'));
  let cActive = 0;
  let cTimer = null;
  function showCampSlide(i) {
    if (cSlides.length === 0) return;
    cActive = (i + cSlides.length) % cSlides.length;
    cSlides.forEach((s, idx) => s.classList.toggle('active', idx === cActive));
    cDots.forEach((d, idx) => d.classList.toggle('active', idx === cActive));
  }
  function startCampAuto() {
    clearInterval(cTimer);
    if (cSlides.length > 1) cTimer = setInterval(() => showCampSlide(cActive + 1), 6000);
  }
  cDots.forEach((d) => d.addEventListener('click', () => { showCampSlide(Number(d.dataset.cgoto)); startCampAuto(); }));
  $('campPrev')?.addEventListener('click', () => { showCampSlide(cActive - 1); startCampAuto(); });
  $('campNext')?.addEventListener('click', () => { showCampSlide(cActive + 1); startCampAuto(); });
  startCampAuto();
  document.querySelectorAll('[data-camp-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      location.href = `collection.html?cat=${encodeURIComponent(btn.dataset.campCat)}`;
    });
  });
  $('campPromoJumpBtn')?.addEventListener('click', () => {
    location.href = 'collection.html?cat=promo';
  });
  $('campExBtn')?.addEventListener('click', () => {
    document.querySelector('[data-calc-tab="exchange"]')?.click();
  });

  /* -------------------------------------------------------------------------
     Render Filterable & Sortable Product Grid (BlueStone Style)
     ------------------------------------------------------------------------- */
  function getFilteredItems() {
    let list = CATALOGUE.filter((item) => {
      if (filters.cat === 'promo' && !item.isPromo) return false;
      if (filters.cat !== 'all' && filters.cat !== 'promo' && item.category !== filters.cat) return false;
      if (filters.occasion !== 'all' && item.occasion !== filters.occasion) return false;
      if (filters.purity !== 'all' && item.purityKey !== filters.purity) return false;
      if (filters.search) {
        const hay = `${item.title} ${item.catLabel} ${item.purity} ${item.desc} ${item.badge}`.toLowerCase();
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
    else if (filters.sort === 'featured') list.sort((a, b) => Number(b.featured) - Number(a.featured));
    return list;
  }

  function renderProducts() {
    const grid = $('productGrid');
    if (!grid) return; // Home page stays clean; full grid renders on collection.html!
    const items = getFilteredItems();
    const isDirty = filters.cat !== 'all' || filters.occasion !== 'all' || filters.purity !== 'all' || filters.price !== 'all' || Boolean(filters.search);
    $('resultsCount').textContent = `Showing ${items.length} of ${CATALOGUE.length} designs`;
    $('resetFiltersBtn').hidden = !isDirty;

    if (items.length === 0) {
      grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:48px 16px;color:var(--ink-muted)"><strong style="font-family:var(--font-display);font-size:1.7rem;display:block;color:var(--emerald)">No matching designs found</strong>Try clearing one of your filters or search terms.</div>`;
      return;
    }

    const cards = items.map((item) => {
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
              <button type="button" class="p-icon-btn" data-vc-item="${esc(item.id)}" aria-label="Book video call for this design">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>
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
              <button type="button" class="p-btn p-btn--book" data-reserve="${esc(item.id)}">${sold ? 'Request Similar' : 'Book / Reserve'}</button>
              <a class="p-btn p-btn--wa" href="${waUrl(waMsg)}" target="_blank" rel="noopener" aria-label="Ask on WhatsApp">
                <svg viewBox="0 0 24 24" fill="currentColor"><path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.5 0 .16 5.34.16 11.9c0 2.1.55 4.14 1.6 5.95L.06 24l6.32-1.66a11.85 11.85 0 0 0 5.68 1.45h.01c6.55 0 11.9-5.34 11.9-11.9 0-3.18-1.24-6.17-3.45-8.41z"/></svg>
              </a>
            </div>
          </div>
        </article>
      `;
    });

    // Inject full-width Old Gold Exchange promo banner cleanly between Row 2 and Row 3
    if (items.length >= 8 && !isDirty) {
      cards.splice(8, 0, `
        <article class="promo-grid-card">
          <div>
            <span class="eyebrow eyebrow--light">Upgrade Program</span>
            <h3>Exchange Old Gold for New Bridal Designs</h3>
            <p>Bring your old gold to our Motihari showroom for transparent purity checking and instant value calculation against any new jewellery.</p>
          </div>
          <a href="#calculator" class="btn btn-gold btn-sm" id="inlineExPromo">Estimate Exchange Value →</a>
        </article>
      `);
    }

    grid.innerHTML = cards.join('');
    document.getElementById('inlineExPromo')?.addEventListener('click', () => {
      document.querySelector('[data-calc-tab="exchange"]')?.click();
    });
  }

  function setCategory(cat) {
    filters.cat = cat;
    document.querySelectorAll('#categoryPills .pill-btn').forEach((p) => p.classList.toggle('active', p.dataset.cat === cat));
    renderProducts();
  }

  document.querySelectorAll('#categoryPills .pill-btn').forEach((p) => p.addEventListener('click', () => setCategory(p.dataset.cat)));
  $('viewPromoItemsBtn')?.addEventListener('click', () => {
    location.href = 'collection.html?cat=promo';
  });
  document.querySelectorAll('[data-quick-cat], [data-nav-cat]').forEach((el) => {
    el.addEventListener('click', (e) => {
      const cat = el.dataset.quickCat || el.dataset.navCat;
      if (cat) {
        e.preventDefault();
        location.href = `collection.html?cat=${encodeURIComponent(cat)}`;
      }
    });
  });
  document.querySelectorAll('[data-jump-occ]').forEach((el) => {
    el.addEventListener('click', () => {
      location.href = `collection.html?occ=${encodeURIComponent(el.dataset.jumpOcc)}`;
    });
  });

  $('filterOccasion')?.addEventListener('change', (e) => { filters.occasion = e.target.value; renderProducts(); });
  $('filterPurity')?.addEventListener('change', (e) => { filters.purity = e.target.value; renderProducts(); });
  $('filterPrice')?.addEventListener('change', (e) => { filters.price = e.target.value; renderProducts(); });
  $('filterSort')?.addEventListener('change', (e) => { filters.sort = e.target.value; renderProducts(); });
  $('headerSearch')?.addEventListener('input', (e) => {
    filters.search = e.target.value.trim().toLowerCase();
    renderProducts();
  });
  $('headerSearch')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const q = e.target.value.trim();
      location.href = q ? `collection.html?q=${encodeURIComponent(q)}` : 'collection.html?cat=all';
    }
  });
  $('resetFiltersBtn')?.addEventListener('click', () => {
    Object.assign(filters, { cat: 'all', occasion: 'all', purity: 'all', price: 'all', sort: 'featured', search: '' });
    if ($('filterOccasion')) $('filterOccasion').value = 'all';
    if ($('filterPurity')) $('filterPurity').value = 'all';
    if ($('filterPrice')) $('filterPrice').value = 'all';
    if ($('filterSort')) $('filterSort').value = 'featured';
    if ($('headerSearch')) $('headerSearch').value = '';
    setCategory('all');
  });

  /* -------------------------------------------------------------------------
     Shortlist Tray & Product Grid Click Delegation
     ------------------------------------------------------------------------- */
  function updateTrayUI() {
    localStorage.setItem('ypkk_tray', JSON.stringify(tray));
    const badge = $('trayCount');
    badge.textContent = tray.length;
    badge.hidden = tray.length === 0;
    const body = $('trayItems');
    if (tray.length === 0) {
      body.innerHTML = `<p style="color:var(--ink-muted);text-align:center;margin-top:40px">Your shortlist is empty. Tap the heart icon on any piece to reserve multiple designs for a private viewing or video call.</p>`;
      return;
    }
    body.innerHTML = tray.map((id) => {
      const it = CATALOGUE.find((x) => x.id === id);
      if (!it) return '';
      const p = calcItemPrice(it);
      return `
        <div class="tray-item">
          <img src="${esc(safeUrl(it.img))}" alt="${esc(it.title)}" />
          <div>
            <strong style="font-family:var(--font-display);font-size:1.12rem">${esc(it.title)}</strong>
            <div style="font-size:0.78rem;color:var(--ink-muted)">${esc(it.purity)} ${p > 0 ? '· ' + inr(p) : ''}</div>
          </div>
          <button type="button" data-rm-tray="${esc(it.id)}" style="font-size:1.3rem;color:var(--ink-soft)" aria-label="Remove">×</button>
        </div>
      `;
    }).join('');
  }

  function toggleTray(id) {
    tray = tray.includes(id) ? tray.filter((x) => x !== id) : [...tray, id];
    updateTrayUI();
    renderProducts();
  }

  /* -------------------------------------------------------------------------
     Booking Popup Modal (reuses the live booking form seamlessly!)
     ------------------------------------------------------------------------- */
  const bookingModal = $('bookingModal');
  const bookingModalSlot = $('bookingModalSlot');
  const bookingHomeParent = $('bookingCardHome')?.parentElement;
  const bookingCard = $('bookingCardHome');

  function openBookingPopup(mode, noteText, tier) {
    if (mode && $('bMode')) $('bMode').value = mode;
    if (typeof noteText === 'string' && $('bNote')) $('bNote').value = noteText;
    if (tier) setTier(tier);
    if (bookingCard && bookingModalSlot && !bookingModalSlot.contains(bookingCard)) {
      bookingModalSlot.appendChild(bookingCard);
    }
    $('heroVideo')?.pause();
    bookingModal.hidden = false;
    setTimeout(() => $('bName')?.focus(), 180);
  }

  function closeBookingPopup() {
    bookingModal.hidden = true;
    if (activeSlide === 0 && window.scrollY < 500) $('heroVideo')?.play().catch(() => {});
    if (bookingCard && bookingHomeParent && !bookingHomeParent.contains(bookingCard)) {
      bookingHomeParent.appendChild(bookingCard);
    }
  }

  $('closeBookingModal')?.addEventListener('click', closeBookingPopup);
  bookingModal?.addEventListener('click', (e) => {
    if (e.target === bookingModal) closeBookingPopup();
  });

  document.querySelectorAll('[data-open-booking]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      openBookingPopup(undefined, undefined, el.dataset.bookingTier || undefined);
    });
  });

  function prefillBooking(mode, noteText, tier) {
    openBookingPopup(mode, noteText, tier);
  }

  $('productGrid')?.addEventListener('click', (e) => {
    const wish = e.target.closest('[data-wish]');
    if (wish) { e.stopPropagation(); toggleTray(wish.dataset.wish); return; }
    const vc = e.target.closest('[data-vc-item]');
    if (vc) {
      e.stopPropagation();
      const it = CATALOGUE.find((x) => x.id === vc.dataset.vcItem);
      if (it) prefillBooking('Live Video-Call Shopping', `Video call preview requested for: ${it.title} (${it.purity})`);
      return;
    }
    const resBtn = e.target.closest('[data-reserve]');
    if (resBtn) {
      const it = CATALOGUE.find((x) => x.id === resBtn.dataset.reserve);
      if (it) prefillBooking('Reserve Shortlisted Pieces', `Interested in: ${it.title} (${it.purity}, Est. ${inr(calcItemPrice(it))})`);
      return;
    }
    const media = e.target.closest('[data-open-item]');
    if (media) openProductModal(media.dataset.openItem);
  });

  $('trayItems').addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm-tray]');
    if (rm) toggleTray(rm.dataset.rmTray);
  });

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
    if ($('pmHuid')) $('pmHuid').textContent = it.huid ? it.huid : 'BIS Hallmarked · On tag';
    $('pmStock').textContent = it.inStock === false ? 'Sold Out (Can Re-order)' : 'Available at Showroom';
    $('pmSaveBtn').textContent = tray.includes(id) ? 'Saved in Shortlist ✓' : 'Add to Shortlist';
    $('pmWaLink').href = waUrl(`Namaste! Please share details for: ${it.title} (${it.purity}, ${it.weightLabel}).`);
    $('productModal').hidden = false;
  }

  $('pmBookBtn').addEventListener('click', () => {
    if (!activeModalItem) return;
    $('productModal').hidden = true;
    prefillBooking('Reserve Shortlisted Pieces', `Selected piece: ${activeModalItem.title} (${activeModalItem.purity}, Est. ${inr(calcItemPrice(activeModalItem))})`);
  });
  $('pmSaveBtn').addEventListener('click', () => {
    if (!activeModalItem) return;
    toggleTray(activeModalItem.id);
    $('pmSaveBtn').textContent = tray.includes(activeModalItem.id) ? 'Saved in Shortlist ✓' : 'Add to Shortlist';
  });

  $('reserveTrayBtn').addEventListener('click', () => {
    if (tray.length === 0) return;
    const names = tray.map((id) => CATALOGUE.find((x) => x.id === id)?.title).filter(Boolean);
    $('trayDrawer').hidden = true;
    prefillBooking('Reserve Shortlisted Pieces', `Shortlisted (${names.length}): ${names.join(', ')}`);
  });
  $('trayWaBtn').addEventListener('click', () => {
    if (tray.length === 0) return;
    const names = tray.map((id) => CATALOGUE.find((x) => x.id === id)?.title).filter(Boolean).join('\n• ');
    window.open(waUrl(`Namaste! My shortlisted designs:\n• ${names}`), '_blank', 'noopener');
  });

  /* -------------------------------------------------------------------------
     Dual-Tab Calculator (New Purchase + Old Gold Exchange)
     ------------------------------------------------------------------------- */
  function updateBuyCalc() {
    const rate = Number($('calcMetal').value) || RATES.gold22;
    const wt = Math.max(0, Number($('calcWeight').value) || 0);
    const mp = Math.max(0, Number($('calcMaking').value) || 0);
    const st = Math.max(0, Number($('calcStone').value) || 0);
    const metal = rate * wt;
    const making = metal * (mp / 100);
    const gst = (metal + making + st) * 0.03;
    $('estMetal').textContent = inr(metal);
    $('estMakingLbl').textContent = `Making Charges (${mp}%)`;
    $('estMaking').textContent = inr(making);
    $('estStone').textContent = inr(st);
    $('estGst').textContent = inr(gst);
    $('estTotal').textContent = inr(metal + making + st + gst);
  }
  function updateExchangeCalc() {
    const k = Number($('exPurity').value) || 22;
    const grossWt = Math.max(0, Number($('exWeight').value) || 0);
    const stoneDed = Math.max(0, Number($('exStoneDeduct')?.value) || 0);
    const netWt = Math.max(0, grossWt - stoneDed);
    const effRate = Math.round(RATES.gold24 * (k / 24));
    const finalVal = Math.max(0, effRate * netWt);
    $('exBase24').textContent = `${inr(RATES.gold24)}/g`;
    if ($('exNetWt')) $('exNetWt').textContent = `${netWt.toFixed(2)} g`;
    $('exEffRate').textContent = `${inr(effRate)}/g`;
    if ($('exGrossVal')) $('exGrossVal').textContent = inr(finalVal);
    $('exValue').textContent = inr(finalVal);
  }
  ['calcMetal', 'calcWeight', 'calcMaking', 'calcStone'].forEach((id) => $(id).addEventListener('input', updateBuyCalc));
  ['exPurity', 'exWeight', 'exStoneDeduct'].forEach((id) => $(id)?.addEventListener('input', updateExchangeCalc));

  document.querySelectorAll('.calc-tab').forEach((t) => {
    t.addEventListener('click', () => {
      document.querySelectorAll('.calc-tab').forEach((x) => x.classList.remove('active'));
      t.classList.add('active');
      $('calcBuyPane').hidden = t.dataset.calcTab !== 'buy';
      $('calcExchangePane').hidden = t.dataset.calcTab !== 'exchange';
    });
  });

  $('bookWithEstimateBtn').addEventListener('click', () => {
    const mName = $('calcMetal').options[$('calcMetal').selectedIndex]?.dataset?.name || 'Gold';
    prefillBooking('Gold & Diamond Viewing', `Estimated budget: ${$('estTotal').textContent} for ${$('calcWeight').value}g ${mName}`);
  });
  $('bookExchangeBtn').addEventListener('click', () => {
    prefillBooking('Old Gold Exchange Valuation', `Old gold exchange: ${$('exWeight').value}g (${$('exPurity').value}K), est. ${$('exValue').textContent}. ${$('exNote').value}`);
  });

  /* -------------------------------------------------------------------------
     REAL Cloud Booking Submission (NO WhatsApp-only!)
     ------------------------------------------------------------------------- */
  const bDate = $('bDate');
  if (bDate) {
    const today = new Date().toISOString().split('T')[0];
    bDate.min = today;
    bDate.value = today;
  }

  function setTier(tier) {
    selectedTier = tier === 'vip' ? 'vip' : 'normal';
    const vipFee = Number(SETTINGS.vipFee) > 0 ? Number(SETTINGS.vipFee) : 999;
    $('tierNormalBtn').classList.toggle('active', selectedTier === 'normal');
    $('tierVipBtn').classList.toggle('active', selectedTier === 'vip');
    $('vipPayBox').hidden = selectedTier !== 'vip';
    const useRzp = selectedTier === 'vip' && RAZORPAY.enabled;
    if ($('vipRazorpayPanel')) $('vipRazorpayPanel').hidden = !useRzp;
    if ($('vipManualQrLayout')) $('vipManualQrLayout').hidden = useRzp;
    if ($('vipUpiDeepLink')) $('vipUpiDeepLink').hidden = useRzp;
    $('bPaymentRef').required = selectedTier === 'vip' && !useRzp;
    $('bSubmitBtn').textContent = selectedTier === 'vip'
      ? (useRzp ? `Pay ₹${vipFee} & Auto-Confirm VIP` : `Submit VIP Booking (Pending Verification)`)
      : 'Confirm Free Booking';
  }
  function compressProof(file, maxDim = 1100, q = 0.8) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onerror = reject;
      r.onload = () => {
        const img = new Image();
        img.onerror = () => resolve(r.result);
        img.onload = () => {
          const s = Math.min(1, maxDim / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * s);
          c.height = Math.round(img.height * s);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL('image/jpeg', q));
        };
        img.src = r.result;
      };
      r.readAsDataURL(file);
    });
  }
  $('tierNormalBtn')?.addEventListener('click', () => setTier('normal'));
  $('tierVipBtn')?.addEventListener('click', () => setTier('vip'));
  $('copyUpiBtn')?.addEventListener('click', () => {
    const id = $('vipUpiText').textContent.trim();
    navigator.clipboard?.writeText(id).catch(() => {});
    $('copyUpiBtn').textContent = 'Copied ✓';
    setTimeout(() => { $('copyUpiBtn').textContent = 'Copy'; }, 2000);
  });

  $('bookingForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('bSubmitBtn');
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Saving Booking...';

    const selectedItems = tray.map((id) => CATALOGUE.find((x) => x.id === id)?.title).filter(Boolean);
    const box = $('bookingConfirm');

    // Auto-Verified Razorpay Checkout Flow (when keys are configured in Netlify)
    if (selectedTier === 'vip' && RAZORPAY.enabled) {
      btn.textContent = 'Opening Secure Checkout...';
      try {
        const ordRes = await fetch(apiUrl('/api/payments/razorpay/create-order'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: $('bName').value.trim(),
            phone: $('bPhone').value.trim(),
            date: $('bDate').value,
            timeSlot: $('bSlot').value,
            mode: $('bMode').value,
            budget: $('bBudget').value,
            note: $('bNote').value.trim(),
            items: selectedItems
          })
        });
        const ord = await ordRes.json();
        if (!ordRes.ok) throw new Error(ord.error || 'Could not start Razorpay checkout.');
        if (typeof window.Razorpay !== 'function') throw new Error('Razorpay checkout script failed to load. Refresh and try again.');

        const rzpCheckout = new window.Razorpay({
          key: ord.keyId,
          amount: ord.amount,
          currency: ord.currency,
          order_id: ord.orderId,
          name: 'Yamuna Prasad Krishna Kumar Jewellers',
          description: `VIP Priority Booking (${ord.bookingId})`,
          prefill: { name: $('bName').value.trim(), contact: $('bPhone').value.trim() },
          theme: { color: '#0b2e26' },
          handler: async (resp) => {
            try {
              const vRes = await fetch(apiUrl('/api/payments/razorpay/verify'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ bookingId: ord.bookingId, ...resp })
              });
              const vData = await vRes.json();
              if (!vRes.ok) throw new Error(vData.error || 'Payment verification failed.');
              box.innerHTML = `
                <strong>★ VIP BOOKING AUTO-VERIFIED &amp; CONFIRMED!</strong><br>
                Reference ID: <strong class="ref">${esc(ord.bookingId)}</strong><br>
                Payment ID: <code>${esc(resp.razorpay_payment_id)}</code> · Paid: <strong>₹${Math.round(ord.amount / 100)}</strong> ✓
                <div style="margin-top:10px"><button type="button" class="btn btn-emerald btn-sm" id="confTrackRzp">Track Booking</button></div>
              `;
              box.hidden = false;
              $('confTrackRzp')?.addEventListener('click', () => {
                closeBookingPopup();
                $('trackInput').value = ord.bookingId;
                $('trackModal').hidden = false;
                runTrackLookup(ord.bookingId);
              });
              $('bookingForm').reset();
              setTier('normal');
              bDate.value = new Date().toISOString().split('T')[0];
            } catch (verErr) {
              box.innerHTML = `<strong style="color:var(--danger)">${esc(verErr.message)}</strong>`;
              box.hidden = false;
            }
          }
        });
        rzpCheckout.open();
      } catch (err) {
        box.innerHTML = `<strong style="color:var(--danger)">${esc(err.message)}</strong>`;
        box.hidden = false;
      } finally {
        btn.disabled = false;
        btn.textContent = orig;
      }
      return;
    }

    let proofPath = '';
    let paymentRef = '';
    let paidAmount = 0;

    if (selectedTier === 'vip') {
      paymentRef = $('bPaymentRef').value.replace(/\D/g, '');
      if (paymentRef.length !== 12) {
        box.innerHTML = `<strong style="color:var(--danger)">Please enter a valid 12-digit numeric UTR / Transaction Reference Number.</strong>`;
        box.hidden = false;
        btn.disabled = false;
        btn.textContent = orig;
        return;
      }
      paidAmount = Number(SETTINGS.vipFee) > 0 ? Number(SETTINGS.vipFee) : 999;
      const proofFile = $('bProofFile')?.files?.[0];
      if (proofFile) {
        btn.textContent = 'Uploading Payment Proof...';
        try {
          const dataUrl = await compressProof(proofFile);
          const upRes = await fetch(apiUrl('/api/bookings/upload-proof'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ dataUrl })
          });
          const upJson = await upRes.json();
          if (upRes.ok && upJson.proofPath) proofPath = upJson.proofPath;
          else if (!upRes.ok) throw new Error(upJson.error || 'Could not upload screenshot.');
        } catch (upErr) {
          box.innerHTML = `<strong style="color:var(--danger)">${esc(upErr.message || 'Screenshot upload failed. Try JPG/PNG under 3 MB.')}</strong>`;
          box.hidden = false;
          btn.disabled = false;
          btn.textContent = orig;
          return;
        }
      }
    }

    const payload = {
      name: $('bName').value.trim(),
      phone: $('bPhone').value.trim(),
      date: $('bDate').value,
      timeSlot: $('bSlot').value,
      mode: $('bMode').value,
      budget: $('bBudget').value,
      note: $('bNote').value.trim(),
      items: selectedItems,
      tier: selectedTier,
      paymentRef,
      paidAmount,
      proofPath
    };
    try {
      const res = await fetch(apiUrl('/api/bookings'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save booking');
      const refId = data.booking.id;
      const waMsg = `Namaste! My booking ID is ${refId}.\nName: ${payload.name}\nDate: ${payload.date} (${payload.timeSlot})\nType: ${payload.mode}`;
      const tierLabel = payload.tier === 'vip' ? '★ VIP PRIORITY BOOKING' : 'Normal Free Booking';
      const vipNote = payload.tier === 'vip' ? `<br>Payment Ref: <code>${esc(payload.paymentRef)}</code> (Pending showroom verification)` : '';
      box.innerHTML = `
        <strong>${tierLabel} Saved in Our Cloud System!</strong><br>
        Reference ID: <strong class="ref">${esc(refId)}</strong>${vipNote}<br>
        Saved for <strong>${esc(payload.date)}</strong> (${esc(payload.timeSlot)}). Track status anytime using the <strong>Track</strong> button at the top.
        <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-emerald btn-sm" id="confTrackNow">Track Status Now</button>
          <a href="${waUrl(waMsg)}" target="_blank" rel="noopener" class="btn btn-wa btn-sm">Optional: Send on WhatsApp</a>
        </div>
      `;
      box.hidden = false;
      $('confTrackNow')?.addEventListener('click', () => {
        closeBookingPopup();
        $('trackInput').value = refId;
        if ($('trackLast4')) $('trackLast4').value = payload.phone.replace(/\D/g, '').slice(-4);
        $('trackModal').hidden = false;
        runTrackLookup(refId, payload.phone.replace(/\D/g, '').slice(-4));
      });
      $('bookingForm').reset();
      $('bPaymentRef').value = '';
      setTier('normal');
      bDate.value = new Date().toISOString().split('T')[0];
    } catch (err) {
      box.innerHTML = `<strong style="color:var(--danger)">${esc(err.message)}</strong><br>Please try again or call us at <strong>099392 12560</strong>.`;
      box.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  });

  /* -------------------------------------------------------------------------
     Track My Booking Lookup (Requires exact Booking ID + Last 4 phone digits)
     ------------------------------------------------------------------------- */
  async function runTrackLookup(q, last4) {
    const out = $('trackResults');
    out.innerHTML = `<p style="font-size:.86rem;color:var(--ink-muted)">Checking showroom records...</p>`;
    try {
      const res = await fetch(apiUrl(`/api/bookings/track?q=${encodeURIComponent(q)}&last4=${encodeURIComponent(last4 || '')}`), { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Search failed');
      if (!data.matches || data.matches.length === 0) {
        out.innerHTML = `<p style="font-size:.86rem;color:var(--ink-muted)">No booking matched ID "<strong>${esc(q)}</strong>" and those last 4 digits.</p>`;
        return;
      }
      const payMap = {
        paid: 'Verified / Paid ✓',
        partial: 'Partial / Short Paid ⚠',
        rejected: 'Rejected / Not Received ✕',
        pending_verification: 'Pending Bank Verification',
        awaiting_payment: 'Awaiting Payment'
      };
      out.innerHTML = data.matches.map((m) => `
        <div style="border:1px solid var(--line);border-radius:8px;padding:12px 14px;background:var(--ivory)">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
            <strong style="font-family:monospace;color:var(--emerald)">${esc(m.id)} ${m.tier === 'vip' ? '<span style="background:#6a1d28;color:#f8e5b2;padding:2px 6px;border-radius:4px;font-size:.62rem;margin-left:4px">★ VIP</span>' : ''}</strong>
            <span class="status-chip status-${esc(m.status)}">${esc(m.status)}</span>
          </div>
          <div style="font-size:0.86rem;margin-top:4px"><strong>${esc(m.mode)}</strong> · ${esc(m.date || 'Flexible')} (${esc(m.timeSlot || '')})</div>
          ${m.tier === 'vip' ? `<div style="font-size:0.78rem;color:#6a1d28;margin-top:3px">VIP Fee: ₹${Number(m.feeAmount) || 999} · Payment: <strong>${esc(payMap[m.paymentStatus] || 'Pending Bank Verification')}</strong>${m.paymentFlag ? ` · <em>${esc(m.paymentFlag)}</em>` : ''}</div>` : ''}
          ${m.adminNote ? `<p style="font-size:0.8rem;color:var(--emerald);margin-top:4px">Showroom note: ${esc(m.adminNote)}</p>` : ''}
        </div>
      `).join('');
    } catch (err) {
      out.innerHTML = `<p style="color:var(--danger);font-size:.86rem">${esc(err.message)}</p>`;
    }
  }
  $('trackForm').addEventListener('submit', (e) => {
    e.preventDefault();
    runTrackLookup($('trackInput').value.trim(), $('trackLast4')?.value.trim() || '');
  });

  /* -------------------------------------------------------------------------
     Modals, Drawers, Lightbox & Video Cards
     ------------------------------------------------------------------------- */
  $('openRateModalBtn').addEventListener('click', () => { $('rateModal').hidden = false; });
  $('openTrackBtn').addEventListener('click', () => { $('trackModal').hidden = false; });
  $('mqbTrackBtn')?.addEventListener('click', () => { $('trackModal').hidden = false; });
  $('mbbTrackBtn')?.addEventListener('click', () => { $('trackModal').hidden = false; });
  $('mqbRatesBtn')?.addEventListener('click', () => { $('rateModal').hidden = false; });
  $('inlineTrackBtn').addEventListener('click', () => { $('trackModal').hidden = false; });
  $('mobileTrackTrigger')?.addEventListener('click', () => { $('mobileDrawer').hidden = true; $('trackModal').hidden = false; });
  $('quickVideoCallBtn')?.addEventListener('click', () => prefillBooking('Live Video-Call Shopping', 'Please arrange a live video call tour of gold & diamond designs.'));
  $('openTrayBtn').addEventListener('click', () => { $('trayDrawer').hidden = false; });
  $('closeTrayBtn').addEventListener('click', () => { $('trayDrawer').hidden = true; });
  $('trayDrawer').addEventListener('click', (e) => { if (e.target === $('trayDrawer')) $('trayDrawer').hidden = true; });
  $('mobileMenuOpen').addEventListener('click', () => { $('mobileDrawer').hidden = false; });
  $('mobileMenuClose').addEventListener('click', () => { $('mobileDrawer').hidden = true; });
  $('mobileBookTrigger').addEventListener('click', (e) => {
    e.preventDefault();
    $('mobileDrawer').hidden = true;
    openBookingPopup();
  });

  document.querySelectorAll('[data-close]').forEach((b) => {
    b.addEventListener('click', () => { $(b.dataset.close).hidden = true; });
  });
  document.querySelectorAll('.modal-backdrop').forEach((bg) => {
    bg.addEventListener('click', (e) => {
      if (e.target === bg) {
        if (bg.id === 'lightbox') closeLightbox();
        else bg.hidden = true;
      }
    });
  });

  function closeLightbox() {
    const v = $('lbVid');
    v.pause(); v.removeAttribute('src'); v.load();
    $('lightbox').hidden = true;
  }
  $('lbClose').addEventListener('click', closeLightbox);

  document.querySelectorAll('[data-lb]').forEach((t) => {
    t.addEventListener('click', () => {
      $('lbVid').hidden = true;
      $('lbImg').hidden = false;
      $('lbImg').src = t.dataset.lb;
      $('lbCap').textContent = t.dataset.cap || '';
      $('lightbox').hidden = false;
    });
  });

  document.querySelectorAll('.v-card-trigger').forEach((card) => {
    const vid = card.querySelector('video');
    if (card.classList.contains('v-card')) {
      card.addEventListener('mouseenter', () => vid?.play().catch(() => {}));
      card.addEventListener('mouseleave', () => vid?.pause());
    }
    const open = () => {
      $('lbImg').hidden = true;
      const lv = $('lbVid');
      lv.hidden = false;
      lv.poster = card.dataset.poster || '';
      lv.src = card.dataset.video;
      $('lbCap').textContent = card.dataset.title || '';
      $('lightbox').hidden = false;
      lv.play().catch(() => {});
    };
    card.addEventListener('click', open);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeLightbox();
      closeBookingPopup();
      ['rateModal', 'trackModal', 'productModal', 'trayDrawer', 'mobileDrawer'].forEach((id) => { $(id).hidden = true; });
    }
  });

  /* -------------------------------------------------------------------------
     GPU-Composited Scroll Progress Bar (rAF + scaleX — Zero Layout Thrash!)
     + Smart Video Play/Pause Manager (pauses off-screen videos for 60 FPS!)
     ------------------------------------------------------------------------- */
  const progBar = $('scrollProgress');
  let rafPending = false;
  function updateProgress() {
    rafPending = false;
    if (!progBar) return;
    const h = document.documentElement;
    const max = Math.max(1, h.scrollHeight - h.clientHeight);
    const ratio = Math.min(1, Math.max(0, window.scrollY / max));
    progBar.style.transform = `scaleX(${ratio.toFixed(4)})`;
  }
  window.addEventListener('scroll', () => {
    if (!rafPending) {
      rafPending = true;
      requestAnimationFrame(updateProgress);
    }
  }, { passive: true });
  updateProgress();

  // Pause hero video immediately when scrolled past hero (huge CPU/GPU win!)
  const heroSection = document.querySelector('.hero-carousel');
  const heroVid = $('heroVideo');
  if (heroSection && heroVid && !skipAutoVideo) {
    new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting && activeSlide === 0) heroVid.play().catch(() => {});
        else heroVid.pause();
      });
    }, { threshold: 0.08 }).observe(heroSection);
  }

  // On desktop only, gracefully play visible lazy-reel videos (max viewport visibility);
  // on phones, show crisp instant posters and stream smoothly ONLY when tapped!
  const isTouchSmall = window.matchMedia('(max-width: 768px)').matches;
  const lazyReels = document.querySelectorAll('video.lazy-reel');
  if (!isTouchSmall && lazyReels.length) {
    const reelIO = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        const v = entry.target;
        if (entry.isIntersecting) v.play().catch(() => {});
        else v.pause();
      });
    }, { threshold: 0.35 });
    lazyReels.forEach((v) => reelIO.observe(v));
  }

  const revealTargets = document.querySelectorAll(
    '.occ-card, .trust-card, .mosaic-tile, .rev-card, .faq-item'
  );
  revealTargets.forEach((el, idx) => {
    el.classList.add('anim-reveal');
    el.style.setProperty('--delay', `${(idx % 3) * 40}ms`);
  });

  const revealIO = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('in-view');
        revealIO.unobserve(entry.target);
      }
    });
  }, { threshold: 0.04, rootMargin: '0px 0px 60px 0px' });

  revealTargets.forEach((el) => revealIO.observe(el));

  /* -------------------------------------------------------------------------
     Scroll-Spy Active Navigation Highlighter + Live "Now Viewing" Indicator
     ------------------------------------------------------------------------- */
  const SPY_SECTIONS = [
    { id: 'campaignAds', spy: 'campaign', label: 'Campaigns & Bridal Showcase' },
    { id: 'collections', spy: 'collections', label: 'Collections · Bridal · Gold · Diamonds · Jhumkas · Bangles · Silver' },
    { id: 'films', spy: 'films', label: 'Reels & Ad Films' },
    { id: 'live-rates', spy: 'live-rates', label: 'Live Gold & Silver Rates (All Cities)' },
    { id: 'calculator', spy: 'calculator', label: 'Price & Exchange Calculator' },
    { id: 'trust', spy: 'trust', label: 'Why Families Choose Us' },
    { id: 'showroom', spy: 'showroom', label: 'Motihari Showroom Gallery' },
    { id: 'reviews', spy: 'reviews', label: '4.8★ Customer Reviews' },
    { id: 'faq', spy: 'faq', label: 'FAQs' },
    { id: 'book', spy: 'book', label: 'Book Showroom Appointment' }
  ];
  const spyNavLinks = Array.from(document.querySelectorAll('#subnavLinks a[data-spy]'));
  const spyIndicator = $('spyIndicator');
  const spyIndicatorText = $('spyIndicatorText');
  let lastSpyId = '';
  let navCenterTimer = null;

  function setActiveSpy(secId) {
    if (secId === lastSpyId) return;
    lastSpyId = secId;
    const meta = SPY_SECTIONS.find((s) => s.id === secId);
    spyNavLinks.forEach((a) => {
      const match = Boolean(meta && a.dataset.spy === meta.spy);
      // For collections highlight only "All Jewellery" so 7 department tabs don't all light up simultaneously
      const isPrimary = a.dataset.spy === 'collections' ? a.dataset.navCat === 'all' : true;
      a.classList.toggle('is-active', match && isPrimary);
    });
    if (spyIndicator && spyIndicatorText) {
      if (meta && window.scrollY > 220) {
        spyIndicator.hidden = false;
        spyIndicatorText.textContent = `Viewing: ${meta.label}`;
      } else {
        spyIndicator.hidden = true;
      }
    }
    // Never call scrollIntoView during active touch scroll — center subnav gently after scroll settles!
    if (window.innerWidth <= 960) {
      clearTimeout(navCenterTimer);
      navCenterTimer = setTimeout(() => {
        const activeLink = document.querySelector('#subnavLinks a.is-active');
        const track = document.querySelector('.subnav__inner');
        if (activeLink && track) {
          const targetLeft = activeLink.offsetLeft - (track.clientWidth / 2) + (activeLink.offsetWidth / 2);
          track.scrollLeft = Math.max(0, targetLeft);
        }
      }, 140);
    }
  }

  function updateScrollSpy() {
    if (!spyNavLinks.length) return;
    if (window.scrollY < 220) {
      if (spyIndicator) spyIndicator.hidden = true;
      if (lastSpyId !== '') {
        lastSpyId = '';
        spyNavLinks.forEach((a) => a.classList.remove('is-active'));
      }
      return;
    }
    const probeY = window.scrollY + Math.min(240, window.innerHeight * 0.32);
    let currentId = '';
    for (const s of SPY_SECTIONS) {
      const el = $(s.id);
      if (!el) continue;
      if (el.offsetTop <= probeY) currentId = s.id;
    }
    setActiveSpy(currentId);
  }
  let spyRaf = false;
  window.addEventListener('scroll', () => {
    if (!spyRaf) {
      spyRaf = true;
      requestAnimationFrame(() => { spyRaf = false; updateScrollSpy(); });
    }
  }, { passive: true });
  setTimeout(updateScrollSpy, 250);

  /* -------------------------------------------------------------------------
     Always Open at Top (prevents mid-page scroll restoration on mobile/desktop)
     ------------------------------------------------------------------------- */
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.scrollTo(0, 0);
  window.addEventListener('pageshow', () => {
    if (!location.hash) window.scrollTo(0, 0);
  });

  /* -------------------------------------------------------------------------
     Live Online Gold & Silver Market Rates (All Purities + All Indian Cities)
     ------------------------------------------------------------------------- */
  function renderLiveRates() {
    if (!$('lrPurityCards')) return;
    const gstMult = lrInclGst ? 1.03 : 1;
    const isLive = Boolean(LIVE_MARKET?.perGram);
    const pg = isLive
      ? LIVE_MARKET.perGram
      : {
          g24: RATES.gold24,
          g22: RATES.gold22,
          g18: RATES.gold18,
          g14: Math.round(RATES.gold24 * (14 / 24)),
          s999: Number((RATES.silver925 / 0.925).toFixed(2)),
          s925: Number(RATES.silver925)
        };
    const fmtUnit = (perG) => inr(perG * lrUnit * gstMult);
    const unitLbl = lrUnit === 1 ? '1g' : `${lrUnit}g`;

    if ($('topRate22')) $('topRate22').textContent = `${inr(pg.g22)}/g`;
    if ($('mqbRate22')) $('mqbRate22').textContent = `${inr(pg.g22)}/g`;

    const setCard = (valId, subId, priceTxt, subTxt) => {
      if ($(valId)) $(valId).textContent = priceTxt;
      if ($(subId)) $(subId).textContent = subTxt;
    };
    const gstTag = lrInclGst ? 'incl. 3% GST' : 'ex-GST';
    setCard('lrVal24', 'lrSub24', fmtUnit(pg.g24), `${inr(pg.g24 * gstMult)}/g · Showroom: ${inr(RATES.gold24)}/g`);
    setCard('lrVal22', 'lrSub22', fmtUnit(pg.g22), `${inr(pg.g22 * gstMult)}/g · Showroom: ${inr(RATES.gold22)}/g`);
    setCard('lrVal18', 'lrSub18', fmtUnit(pg.g18), `${inr(pg.g18 * gstMult)}/g · Showroom: ${inr(RATES.gold18)}/g`);
    setCard('lrVal14', 'lrSub14', fmtUnit(pg.g14), `${inr(pg.g14 * gstMult)}/g · ${unitLbl} ${gstTag}`);
    setCard('lrValS999', 'lrSubS999', fmtUnit(pg.s999), `${inr(pg.s999 * 1000 * gstMult)} / kg`);
    setCard('lrValS925', 'lrSubS925', fmtUnit(pg.s925), `${inr(pg.s925 * 1000 * gstMult)}/kg · Showroom: ${inr(RATES.silver925)}/g`);

    if ($('lrStatusBadge')) {
      if (isLive) {
        $('lrStatusBadge').className = 'lr-status-chip';
        $('lrStatusBadge').textContent = LIVE_MARKET.stale ? '● Live Feed (Cached)' : '● LIVE Online Market Feed';
      } else {
        $('lrStatusBadge').className = 'lr-status-chip is-fallback';
        $('lrStatusBadge').textContent = '● Showing Showroom Counter Rates';
      }
    }
    if ($('lrSpotInfo')) {
      if (isLive && LIVE_MARKET.source) {
        const ib = LIVE_MARKET.ibja ? ` · IBJA 22K: ${inr(LIVE_MARKET.ibja.g22)}/g` : '';
        $('lrSpotInfo').textContent = `Source: ${LIVE_MARKET.source}${ib}`;
      } else {
        $('lrSpotInfo').textContent = 'Connects automatically to official IBJA & Patna bullion feed';
      }
    }
    if ($('lrUpdatedAt')) {
      $('lrUpdatedAt').textContent = isLive
        ? `Updated: ${LIVE_MARKET.fetchedAtIst} · Auto every 5 min`
        : 'Press Refresh to fetch live online rates';
    }

    if ($('lrTh24')) $('lrTh24').textContent = `24K (999) / ${unitLbl}`;
    if ($('lrTh22')) $('lrTh22').textContent = `22K (916) / ${unitLbl}`;
    if ($('lrTh18')) $('lrTh18').textContent = `18K (750) / ${unitLbl}`;
    if ($('lrTh14')) $('lrTh14').textContent = `14K (585) / ${unitLbl}`;
    if ($('lrCityUnitSub')) {
      $('lrCityUnitSub').textContent = `Prices shown per ${unitLbl} (Gold) & per 1 kg (Silver), ${gstTag}, making charges excluded.`;
    }

    const tbody = $('lrCityBody');
    if (!tbody) return;
    const cities = Array.isArray(LIVE_MARKET?.cities) && LIVE_MARKET.cities.length ? LIVE_MARKET.cities : DEFAULT_CITIES;
    const q = lrCityFilter.trim().toLowerCase();
    const filtered = cities.filter((c) => !q || `${c.city} ${c.state} ${c.tag}`.toLowerCase().includes(q));
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--ink-muted);padding:18px">No matching city found for "${esc(lrCityFilter)}".</td></tr>`;
      return;
    }
    tbody.innerHTML = filtered.map((c) => {
      const d24PerG = (Number(c.delta24Per10g) || 0) / 10;
      const g24 = pg.g24 + d24PerG;
      const g22 = g24 * (22 / 24);
      const g18 = g24 * (18 / 24);
      const g14 = g24 * (14 / 24);
      const sKg = pg.s999 * 1000 + (Number(c.deltaSilverKg) || 0);
      const isLocal = /motihari/i.test(c.city);
      const localBadge = isLocal
        ? `<span class="lr-local-tag">Our City</span><div style="font-size:0.72rem;font-weight:500;color:var(--ink-muted);margin-top:2px">Showroom Counter: 22K ${inr(RATES.gold22)}/g · 24K ${inr(RATES.gold24)}/g</div>`
        : `<div style="font-size:0.7rem;font-weight:400;color:var(--ink-soft)">${esc(c.state)}</div>`;
      return `
        <tr class="${isLocal ? 'lr-row-local' : ''}">
          <td>${esc(c.city)}${localBadge}</td>
          <td>${inr(g24 * lrUnit * gstMult)}</td>
          <td><strong>${inr(g22 * lrUnit * gstMult)}</strong></td>
          <td>${inr(g18 * lrUnit * gstMult)}</td>
          <td>${inr(g14 * lrUnit * gstMult)}</td>
          <td>${inr(sKg * gstMult)}</td>
        </tr>
      `;
    }).join('');
  }

  async function loadLiveBullionRates(force = false) {
    const btn = $('lrRefreshBtn');
    if (btn && force) { btn.disabled = true; btn.textContent = '↻ Updating...'; }
    try {
      const res = await fetch(apiUrl(`/api/live-rates${force ? '?refresh=1' : ''}`), { cache: force ? 'no-store' : 'default' });
      if (!res.ok) throw new Error('feed unavailable');
      const data = await res.json();
      if (data?.ok && data?.perGram?.g24) {
        LIVE_MARKET = data;
        applySettingsAndRates();
      }
    } catch {
      renderLiveRates();
    } finally {
      if (btn && force) { btn.disabled = false; btn.textContent = '↻ Refresh'; }
    }
  }

  document.querySelectorAll('[data-lr-unit]').forEach((b) => {
    b.addEventListener('click', () => {
      lrUnit = Number(b.dataset.lrUnit) || 10;
      document.querySelectorAll('[data-lr-unit]').forEach((x) => x.classList.toggle('active', Number(x.dataset.lrUnit) === lrUnit));
      renderLiveRates();
    });
  });
  $('lrInclGst')?.addEventListener('change', (e) => {
    lrInclGst = Boolean(e.target.checked);
    renderLiveRates();
  });
  $('lrRefreshBtn')?.addEventListener('click', () => loadLiveBullionRates(true));
  $('lrCitySearch')?.addEventListener('input', (e) => {
    lrCityFilter = e.target.value || '';
    renderLiveRates();
  });

  /* -------------------------------------------------------------------------
     Boot
     ------------------------------------------------------------------------- */
  $('yearNow').textContent = new Date().getFullYear();
  applyLang(lang);
  applySettingsAndRates();
  renderProducts();
  updateTrayUI();
  loadCloudStore();
  loadLiveBullionRates(false);
  setInterval(() => {
    if (document.visibilityState === 'visible') loadLiveBullionRates(false);
  }, 5 * 60 * 1000);
})();
