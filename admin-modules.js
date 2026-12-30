/* ============================================================================
   YP Jewellers Admin v2 Modules:
     - Stock & Inventory (Item code, QR tag, weight, purity, HUID, days in stock)
     - Daily Stock Matching Report + Change History (Audit Log) + Staff Roles
     - Udhaar / Credit Ledger + Custom Orders (Locked vs Open Rate + WhatsApp)
     - Printable GST Billing (CA-editable GST rates, CGST/SGST, HSN, HUID)
   ============================================================================ */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
  const todayStr = () => new Date().toISOString().split('T')[0];
  const ctx = () => window.YPKK_ADMIN || { state: {}, api: async () => ({}), toast: () => {}, esc: (s) => String(s || ''), safeUrl: (u) => u };
  const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const digits = (s) => String(s || '').replace(/\D/g, '');
  const waLink = (phone, msg) => {
    const d = digits(phone);
    const num = d.length === 10 ? '91' + d : d;
    return `https://wa.me/${num}?text=${encodeURIComponent(msg)}`;
  };
  const daysSince = (dateStr) => {
    if (!dateStr) return 0;
    const ms = Date.now() - new Date(dateStr).getTime();
    return Math.max(0, Math.floor(ms / 86400000));
  };

  let billRows = [];
  let exRows = [];
  let billPeriod = 'today'; // DEFAULT: Today's Bills only! ('today' | 'archive' | 'month' | 'all')
  let selectedOwnerStaff = '';
  let kbFilter = 'all';
  let selectedKhataId = '';
  let isViewingSavedBill = false;
  let editingInvoiceId = '';
  let billNoManualEdit = false;
  let isSavingBill = false;
  let savedBillLocked = false;
  let lastSavedBillFingerprint = '';
  let lastSavedBillAt = 0;
  let lastAddBtnAt = 0;
  let ledgerPayBusy = false;
  let activeAfterPrintHandler = null;

  function canRunAddAction() {
    const now = Date.now();
    if (now - lastAddBtnAt < 380) return false;
    lastAddBtnAt = now;
    return true;
  }

  function formatShortIstTime(ts) {
    if (!ts) return '';
    try {
      const d = new Date(ts);
      const t = d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });
      if (istDateOf(ts) === istDateOf(Date.now())) return `Today · ${t}`;
      const dm = d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' });
      return `${dm} · ${t}`;
    } catch { return String(ts).slice(0, 10); }
  }

  function getScopedInvoices() {
    const allInvoices = Array.isArray(ctx().state.invoices) ? ctx().state.invoices : [];
    const priv = Boolean(ctx().state.privileged);
    const curUser = ctx().state.admin || {};
    return priv
      ? allInvoices
      : allInvoices.filter((b) =>
          (b.billed_by_user_id && b.billed_by_user_id === curUser.userId) ||
          (b.billed_by_staff_id && b.billed_by_staff_id === curUser.staffId) ||
          (b.billed_by_email && b.billed_by_email === curUser.email)
        );
  }

  function renderRecentBillsSidebar(scopedInvoices = null) {
    const listEl = $('recentBillsList');
    if (!listEl) return;
    const rows = Array.isArray(scopedInvoices) ? scopedInvoices : getScopedInvoices();
    if ($('recentBillsCount')) $('recentBillsCount').textContent = String(rows.length);
    const recent = rows.slice(0, 8);
    if (!recent.length) {
      listEl.innerHTML = `<p style="font-size:.78rem;color:var(--muted);margin:6px 0;line-height:1.45">No bills yet. Save your first bill and it will appear right here for quick edit &amp; reprint.</p>`;
      return;
    }
    listEl.innerHTML = recent.map((b) => {
      const cnt = Array.isArray(b.items) ? b.items.length : 0;
      const bal = Number(b.balance_due || 0);
      const isEd = editingInvoiceId && editingInvoiceId === b.id;
      const statusHtml = bal > 0
        ? `<span style="color:#b42318;font-weight:700">Due ${inr(bal)}</span>`
        : `<span style="color:#047857;font-weight:700">Paid</span>`;
      const dtLbl = formatShortIstTime(b.created_at || b.invoice_date);
      return `
        <div class="brs-item${isEd ? ' editing' : ''}">
          <div class="brs-item-top">
            <strong>${esc(b.customer_name || 'Walk-in')}</strong>
            <span class="brs-amt">${inr(b.grand_total)}</span>
          </div>
          <div class="brs-meta">${esc(b.invoice_no)} · ${cnt} pc · ${esc(dtLbl)}<br>${statusHtml}${b.billed_by_staff_id ? ` · ${esc(b.billed_by_staff_id)}` : ''}</div>
          <div class="brs-actions">
            <button type="button" data-brs-edit="${esc(b.id)}">${isEd ? '✎ Editing' : '✎ Edit'}</button>
            <button type="button" data-brs-print="${esc(b.id)}" style="flex:0 0 42px" title="View &amp; Print">🖨</button>
          </div>
        </div>
      `;
    }).join('');
  }

  function updateEditBanner() {
    const banner = $('editingBillBanner');
    const txt = $('editingBillText');
    if (!banner || !txt) return;
    if (!editingInvoiceId) {
      banner.hidden = true;
      return;
    }
    const inv = (ctx().state.invoices || []).find((x) => x.id === editingInvoiceId);
    banner.hidden = false;
    txt.textContent = inv
      ? `✎ Editing ${inv.invoice_no} (${inv.customer_name}) — Saving will update this bill in place (no duplicate)`
      : `✎ Editing Bill — Saving will update in place (no duplicate)`;
  }

  function unlockSaveBillBtn() {
    if (editingInvoiceId) return;
    if (!savedBillLocked || isViewingSavedBill) return;
    savedBillLocked = false;
    const btn = $('saveBillBtn');
    if (btn) {
      btn.disabled = false;
      btn.textContent = '💾 Save Bill to Cloud';
    }
    if (!billNoManualEdit && $('billNo')) {
      $('billNo').value = nextInvoiceNumber($('billType')?.value || 'tax_invoice');
      updateBillComputedUI();
    }
  }

  function billFingerprint(calc) {
    const itemsKey = calc.lines.map((l) => `${l.stockId || l.desc}:${l.netWt.toFixed(2)}:${Math.round(l.taxable)}`).join('|');
    return `${digits($('billCustPhone')?.value || '')}::${($('billCustName')?.value || '').trim().toLowerCase()}::${Math.round(calc.grandTotal)}::${itemsKey}`;
  }

  function formatIstDateTime(ts) {
    if (!ts) return '—';
    try {
      return new Date(ts).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit', hour12: true
      }) + ' IST';
    } catch { return String(ts).slice(0, 16); }
  }

  function renderBillItemsMini(inv) {
    const items = Array.isArray(inv.items) ? inv.items : [];
    const wt = Number(inv.total_net_wt || items.reduce((a, it) => a + Number(it.netWt ?? it.wt ?? 0), 0));
    if (items.length === 0) return `0 pc · ${wt.toFixed(2)} g`;
    const listHtml = items.map((it) => {
      const iWt = Number(it.netWt ?? it.wt ?? 0).toFixed(2);
      const iTax = Number(it.taxable ?? ((Number(it.metal) || 0) + (Number(it.making) || 0) + (Number(it.stone) || 0)));
      return `<li><strong>${esc(it.desc || 'Item')}</strong> · ${esc(it.purity || '')} · ${iWt}g${it.huid ? ` · HUID:${esc(it.huid)}` : ''} · <strong>${inr(iTax)}</strong></li>`;
    }).join('');
    return `
      <details class="bill-items-mini">
        <summary>${items.length} pc · ${wt.toFixed(2)} g (view items)</summary>
        <ul>${listHtml}</ul>
      </details>
    `;
  }

  function paymentModeSum(rows) {
    const modes = { cash: 0, upi: 0, card: 0, bank: 0, advance: 0 };
    rows.forEach((b) => {
      const sp = b.payment_split && typeof b.payment_split === 'object' ? b.payment_split : {};
      if (Object.values(sp).some((v) => Number(v) > 0)) {
        modes.cash += Number(sp.cash || 0);
        modes.upi += Number(sp.upi || 0);
        modes.card += Number(sp.card || 0);
        modes.bank += Number(sp.bank || 0);
        modes.advance += Number(sp.advance || 0);
      } else {
        const m = String(b.payment_mode || '').toLowerCase();
        const amt = Number(b.amount_paid || 0);
        if (m.includes('upi')) modes.upi += amt;
        else if (m.includes('card')) modes.card += amt;
        else if (m.includes('bank') || m.includes('neft') || m.includes('rtgs')) modes.bank += amt;
        else modes.cash += amt;
      }
    });
    return modes;
  }

  const PURITY_OPTS = [
    { key: '24k', label: '24K (999)', factor: 1, src: 'gold24' },
    { key: '22k', label: '22K (916)', factor: 1, src: 'gold22' },
    { key: '18k', label: '18K (750)', factor: 1, src: 'gold18' },
    { key: '14k', label: '14K (585)', factor: 14 / 24, src: 'gold24' },
    { key: 'silver925', label: '925 Silver', factor: 1, src: 'silver925' },
    { key: 'silver999', label: '999 Silver', factor: 999 / 925, src: 'silver925' }
  ];

  function rateForPurity(key) {
    const r = ctx().state.rates || {};
    const opt = PURITY_OPTS.find((p) => p.key === key) || PURITY_OPTS[1];
    const base = Number(r[opt.src]) || (opt.src === 'silver925' ? 96 : opt.src === 'gold24' ? 7850 : opt.src === 'gold18' ? 5888 : 7195);
    return Math.round(base * opt.factor);
  }

  function amountInWordsINR(num) {
    let n = Math.round(Math.max(0, Number(num) || 0));
    if (n === 0) return 'Rupees Zero Only';
    const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    const twoDigits = (x) => x < 20 ? ones[x] : `${tens[Math.floor(x / 10)]}${x % 10 ? ' ' + ones[x % 10] : ''}`;
    const threeDigits = (x) => {
      const h = Math.floor(x / 100);
      const rem = x % 100;
      return `${h ? ones[h] + ' Hundred' : ''}${h && rem ? ' ' : ''}${rem ? twoDigits(rem) : ''}`;
    };
    const parts = [];
    const cr = Math.floor(n / 10000000); n %= 10000000;
    const lk = Math.floor(n / 100000); n %= 100000;
    const th = Math.floor(n / 1000); n %= 1000;
    if (cr) parts.push(`${twoDigits(cr)} Crore`);
    if (lk) parts.push(`${twoDigits(lk)} Lakh`);
    if (th) parts.push(`${twoDigits(th)} Thousand`);
    if (n) parts.push(threeDigits(n));
    return `Rupees ${parts.join(' ')} Only`;
  }

  function nextInvoiceNumber(type = 'tax_invoice') {
    const s = ctx().state.settings || {};
    const admin = ctx().state.admin || {};
    const priv = Boolean(ctx().state.privileged);
    const invs = Array.isArray(ctx().state.invoices) ? ctx().state.invoices : [];
    const basePref = type === 'estimate' ? 'EST' : type === 'advance' ? 'ADV' : (s.invoicePrefix || 'YPKK');
    const yr = new Date().getFullYear();
    const count = invs.filter((x) => (x.bill_type || 'tax_invoice') === type).length + 1;
    // Counter-scoped numbering for staff so RLS-isolated staff accounts never collide
    if (!priv && admin.staffId) {
      const tag = String(admin.staffId).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      return `${basePref}-${yr}-${tag}-${String(count).padStart(3, '0')}`;
    }
    return `${basePref}-${yr}-${String(count).padStart(3, '0')}`;
  }

  const JEWELLERY_PRESETS = [
    // Earrings
    { name: 'Jhumka', purityKey: '22k', hsn: '7113' },
    { name: 'Bridal Jhumka', purityKey: '22k', hsn: '7113' },
    { name: 'Chandbali', purityKey: '22k', hsn: '7113' },
    { name: 'Gold Bali / Hoop Earrings', purityKey: '22k', hsn: '7113' },
    { name: 'Gold Tops / Studs', purityKey: '22k', hsn: '7113' },
    { name: 'Sui Dhaga Earrings', purityKey: '22k', hsn: '7113' },
    { name: 'Kanbali', purityKey: '22k', hsn: '7113' },
    { name: 'Kaanpasha / Ear Chain', purityKey: '22k', hsn: '7113' },
    { name: 'Drop Earrings', purityKey: '22k', hsn: '7113' },
    // Necklaces & Bridal
    { name: 'Bridal Rani Haar', purityKey: '22k', hsn: '7113' },
    { name: 'Long Haar / Sita Haar', purityKey: '22k', hsn: '7113' },
    { name: 'Choker Set', purityKey: '22k', hsn: '7113' },
    { name: 'Short Gold Necklace', purityKey: '22k', hsn: '7113' },
    { name: 'Kanthi Haar', purityKey: '22k', hsn: '7113' },
    { name: 'Hasli / Hansuli', purityKey: '22k', hsn: '7113' },
    { name: 'Mangalsutra', purityKey: '22k', hsn: '7113' },
    { name: 'Short Mangalsutra', purityKey: '22k', hsn: '7113' },
    { name: 'Gold Chain', purityKey: '22k', hsn: '7113' },
    { name: 'Men Gold Chain', purityKey: '22k', hsn: '7113' },
    { name: 'Pendant Set', purityKey: '22k', hsn: '7113' },
    { name: 'Gold Locket / Pendant', purityKey: '22k', hsn: '7113' },
    { name: 'Kundan Bridal Set', purityKey: '22k', hsn: '7113' },
    { name: 'Polki Necklace Set', purityKey: '22k', hsn: '7113' },
    // Bangles, Rings & Hands
    { name: 'Gold Bangles (Chudi Pair)', purityKey: '22k', hsn: '7113' },
    { name: 'Gold Kada', purityKey: '22k', hsn: '7113' },
    { name: 'Bridal Choora / Kangan', purityKey: '22k', hsn: '7113' },
    { name: 'Gold Pola / Shakha', purityKey: '22k', hsn: '7113' },
    { name: 'Gold Bracelet', purityKey: '22k', hsn: '7113' },
    { name: 'Ladies Bracelet', purityKey: '22k', hsn: '7113' },
    { name: 'Men Bracelet', purityKey: '22k', hsn: '7113' },
    { name: 'Haathphool / Panja', purityKey: '22k', hsn: '7113' },
    { name: 'Bajuband (Armlet)', purityKey: '22k', hsn: '7113' },
    { name: 'Ladies Gold Ring (Anguthi)', purityKey: '22k', hsn: '7113' },
    { name: 'Men Gold Ring', purityKey: '22k', hsn: '7113' },
    { name: 'Couple Ring Pair', purityKey: '18k', hsn: '7113' },
    // Bridal Head & Nose
    { name: 'Maang Tikka', purityKey: '22k', hsn: '7113' },
    { name: 'Matha Patti', purityKey: '22k', hsn: '7113' },
    { name: 'Borla', purityKey: '22k', hsn: '7113' },
    { name: 'Bridal Nath (Nose Ring)', purityKey: '22k', hsn: '7113' },
    { name: 'Nose Pin / Loung', purityKey: '22k', hsn: '7113' },
    { name: 'Kamarbandh (Waistband)', purityKey: '22k', hsn: '7113' },
    // Diamond Jewellery
    { name: 'Diamond Ring', purityKey: '18k', hsn: '7113' },
    { name: 'Diamond Solitaire Ring', purityKey: '18k', hsn: '7113' },
    { name: 'Diamond Earrings', purityKey: '18k', hsn: '7113' },
    { name: 'Diamond Necklace Set', purityKey: '18k', hsn: '7113' },
    { name: 'Diamond Pendant Set', purityKey: '18k', hsn: '7113' },
    { name: 'Diamond Nose Pin', purityKey: '18k', hsn: '7113' },
    { name: 'Diamond Bracelet', purityKey: '18k', hsn: '7113' },
    { name: 'Diamond Mangalsutra', purityKey: '18k', hsn: '7113' },
    // Coins & Bullion
    { name: 'Gold Coin (24K)', purityKey: '24k', hsn: '7118' },
    { name: 'Gold Ginni (22K)', purityKey: '22k', hsn: '7118' },
    { name: 'Gold Bar / Bullion', purityKey: '24k', hsn: '7118' },
    // Silver Items
    { name: 'Silver Payal (Anklet)', purityKey: 'silver925', hsn: '7114' },
    { name: 'Bridal Silver Payal', purityKey: 'silver925', hsn: '7114' },
    { name: 'Silver Bichhiya (Toe Ring)', purityKey: 'silver925', hsn: '7114' },
    { name: 'Silver Chain', purityKey: 'silver925', hsn: '7114' },
    { name: 'Silver Bracelet / Kada', purityKey: 'silver925', hsn: '7114' },
    { name: 'Silver Ring', purityKey: 'silver925', hsn: '7114' },
    { name: 'Silver Coin', purityKey: 'silver999', hsn: '7118' },
    { name: 'Silver Diya (Pooja)', purityKey: 'silver925', hsn: '7114' },
    { name: 'Silver Glass', purityKey: 'silver925', hsn: '7114' },
    { name: 'Silver Bowl (Katori)', purityKey: 'silver925', hsn: '7114' },
    { name: 'Silver Plate (Thali)', purityKey: 'silver925', hsn: '7114' },
    { name: 'Silver Spoon (Chammach)', purityKey: 'silver925', hsn: '7114' },
    { name: 'Silver Idol (Ganesh / Laxmi)', purityKey: 'silver925', hsn: '7114' },
    { name: 'Silver Sindoor Dani', purityKey: 'silver925', hsn: '7114' },
    { name: 'Silver Baby Nazariya / Bangles', purityKey: 'silver925', hsn: '7114' }
  ];

  const ITEM_FIELD_ORDER = ['desc', 'purityKey', 'hsn', 'huid', 'grossWt', 'lessWt', 'makingType', 'makingVal', 'stone', 'huidFee', 'disc'];

  function findPreset(name) {
    const q = String(name || '').trim().toLowerCase();
    return q ? JEWELLERY_PRESETS.find((p) => p.name.toLowerCase() === q) : null;
  }

  function populatePresetLists() {
    const dl = $('jewelleryItemPresets');
    if (dl && !dl.children.length) {
      dl.innerHTML = JEWELLERY_PRESETS.map((p) => `<option value="${esc(p.name)}"></option>`).join('');
    }
    const sel = $('quickPresetAdd');
    if (sel && sel.options.length <= 1) {
      sel.innerHTML = `<option value="">+ Quick Add Jewellery Item...</option>` +
        JEWELLERY_PRESETS.map((p) => `<option value="${esc(p.name)}">${esc(p.name)} (${p.purityKey.toUpperCase()})</option>`).join('');
    }
  }

  function initDefaults() {
    if ($('invAddedDate')) $('invAddedDate').value = todayStr();
    if ($('scDate')) $('scDate').value = todayStr();
    if ($('billDate')) $('billDate').value = todayStr();
    if ($('zcDate')) $('zcDate').value = todayStr();
    populatePresetLists();
    if (billRows.length === 0) addBillRow(null, false);
  }

  /* -------------------------------------------------------------------------
     1. Stock & Inventory + QR Tag + Daily Matching + Audit Log
     ------------------------------------------------------------------------- */
  function renderInventory() {
    const st = ctx().state;
    const list = Array.isArray(st.inventory) ? st.inventory : [];
    const q = ($('invSearch')?.value || '').trim().toLowerCase();
    const filtered = list.filter((it) => {
      if (!q) return true;
      return `${it.item_code} ${it.title} ${it.huid} ${it.category} ${it.status}`.toLowerCase().includes(q);
    });
    const inStockCount = list.filter((x) => x.status === 'in_stock').length;
    const netGold = list.filter((x) => x.status === 'in_stock' && x.purity_key !== 'silver').reduce((s, x) => s + Number(x.net_weight || 0), 0);
    if ($('invSummaryLine')) {
      $('invSummaryLine').textContent = `${list.length} total items · ${inStockCount} in stock · ${netGold.toFixed(2)} g gold in stock`;
    }
    if ($('scSysCount')) $('scSysCount').value = inStockCount;

    const body = $('invBody');
    if (!body) return;
    $('invEmpty').hidden = filtered.length > 0;
    body.innerHTML = filtered.map((it) => {
      const days = daysSince(it.added_date);
      const ageCls = days > 90 && it.status === 'in_stock' ? 'age-warn' : 'age-ok';
      const photo = it.photo_url ? `<img class="inv-thumb" src="${esc(ctx().safeUrl(it.photo_url))}" alt="" />` : '';
      return `
        <tr>
          <td><strong>${esc(it.item_code)}</strong>${photo}</td>
          <td><strong>${esc(it.title)}</strong><div style="font-size:.75rem;color:var(--muted)">${esc(it.category)} · ${esc(it.purity)}</div></td>
          <td>G: ${Number(it.gross_weight || 0).toFixed(2)} g<br><strong>N: ${Number(it.net_weight || 0).toFixed(2)} g</strong></td>
          <td>${it.huid ? `<code>${esc(it.huid)}</code>` : '<span style="color:var(--muted)">—</span>'}</td>
          <td><span class="${ageCls}">${days} days</span></td>
          <td>
            <select class="status-sel" data-inv-status="${esc(it.id)}">
              ${['in_stock', 'reserved', 'repair', 'sold'].map((s) => `<option value="${s}" ${it.status === s ? 'selected' : ''}>${s.replace('_', ' ')}</option>`).join('')}
            </select>
          </td>
          <td style="display:flex;flex-direction:column;gap:5px">
            <button type="button" class="btn btn-outline btn-sm" data-inv-qr="${esc(it.id)}">QR Tag</button>
            <button type="button" class="btn btn-danger btn-sm" data-inv-del="${esc(it.id)}">Del</button>
          </td>
        </tr>
      `;
    }).join('');

    // Category summary for daily stock check
    const byCat = {};
    list.filter((x) => x.status === 'in_stock').forEach((x) => { byCat[x.category] = (byCat[x.category] || 0) + 1; });
    if ($('scCategoryBreakdown')) {
      $('scCategoryBreakdown').innerHTML = Object.entries(byCat).map(([c, n]) => `<span class="stat-chip">${esc(c)}: <strong>${n}</strong></span>`).join('') || '<span class="stat-chip">No in-stock items</span>';
    }
    const checks = Array.isArray(st.stockChecks) ? st.stockChecks : [];
    if ($('scHistoryBody')) {
      $('scHistoryBody').innerHTML = checks.map((c) => `
        <tr>
          <td>${esc(c.check_date)}</td>
          <td>${c.system_count}</td>
          <td>${c.physical_count}</td>
          <td><strong style="color:${c.variance === 0 ? '#065f46' : '#b42318'}">${c.variance > 0 ? '+' : ''}${c.variance}</strong></td>
          <td>${esc(c.checked_by)}</td>
          <td>${esc(c.note)}</td>
        </tr>
      `).join('');
    }
  }

  function openQrTag(item) {
    const payload = `YPKK|${item.item_code}|${item.purity}|${Number(item.net_weight || 0).toFixed(2)}g|HUID:${item.huid || 'NA'}`;
    const wrap = $('qrSvgWrap');
    if (window.qrcode) {
      const qr = window.qrcode(0, 'M');
      qr.addData(payload);
      qr.make();
      wrap.innerHTML = qr.createSvgTag(4, 2);
    } else {
      wrap.innerHTML = `<div style="border:1px solid var(--emerald);padding:12px;font-size:.72rem;text-align:center"><strong>${esc(item.item_code)}</strong><br>QR lib offline</div>`;
    }
    $('qrTagText').innerHTML = `
      <strong>${esc(item.item_code)}</strong> · ${esc(item.title)}<br>
      ${esc(item.purity)} · Net: <strong>${Number(item.net_weight || 0).toFixed(2)} g</strong><br>
      ${item.huid ? `HUID: <code>${esc(item.huid)}</code>` : 'BIS Hallmarked'}<br>
      <small>Yamuna Prasad Krishna Kumar Jewellers</small>
    `;
    $('qrModal').hidden = false;
  }

  /* -------------------------------------------------------------------------
     2. Khatabook (Customer-Wise Khata, Daily Cashbook & Custom Orders)
     ------------------------------------------------------------------------- */
  function renderKhataStatement(entry) {
    const panel = $('khataDetailPanel');
    if (!panel) return;
    if (!entry) { panel.hidden = true; panel.innerHTML = ''; return; }
    const bal = Math.max(0, Number(entry.total_amount || 0) - Number(entry.paid_amount || 0));
    const rawHist = Array.isArray(entry.payments) ? entry.payments : [];
    const timeline = rawHist.length > 0
      ? rawHist
      : [
          { type: 'gave', amount: Number(entry.total_amount || 0), date: String(entry.created_at || '').slice(0, 10), note: entry.bill_ref || entry.note || 'Udhaar' },
          ...(Number(entry.paid_amount) > 0 ? [{ type: 'got', amount: Number(entry.paid_amount), date: String(entry.updated_at || '').slice(0, 10), note: 'Paid' }] : [])
        ];
    let running = 0;
    const rowsHtml = timeline.map((ev) => {
      const isGave = ev.type === 'gave';
      const amt = Number(ev.amount || 0);
      running += isGave ? amt : -amt;
      return `
        <tr>
          <td style="white-space:nowrap">${esc(ev.date || '—')}</td>
          <td>${esc(ev.note || (isGave ? 'Udhaar Given' : 'Payment Received'))}<br><small style="color:var(--muted)">By ${esc(ev.by || 'Staff')}</small></td>
          <td style="color:#b91c1c;font-weight:700">${isGave ? inr(amt) : '—'}</td>
          <td style="color:#047857;font-weight:700">${!isGave ? inr(amt) : '—'}</td>
          <td><strong>${inr(Math.max(0, running))}</strong></td>
        </tr>
      `;
    }).join('');
    const waStmt = `📒 Khata Statement — Yamuna Prasad Krishna Kumar Jewellers, Motihari\n` +
      `Customer: ${entry.customer_name} (${entry.phone})\n` +
      `Total Udhaar (Diye): ${inr(entry.total_amount)}\n` +
      `Total Jama (Mile): ${inr(entry.paid_amount)}\n` +
      `Pending Balance (Lena Hai): ${inr(bal)}\n` +
      (entry.due_date ? `Due Date: ${entry.due_date}\n` : '') +
      `— Recent Entries —\n` +
      timeline.slice(-5).map((ev) => `${ev.date || ''} | ${ev.type === 'gave' ? 'Diye −' : 'Mile +'}${inr(ev.amount)} (${ev.note || ''})`).join('\n');

    panel.hidden = false;
    panel.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;border-bottom:2px solid var(--gold);padding-bottom:10px;margin-bottom:12px">
        <div>
          <h3 style="font-family:var(--font-display);font-size:1.55rem;color:var(--emerald);margin:0">Yamuna Prasad Krishna Kumar Jewellers · Khata Statement</h3>
          <div style="font-size:.86rem;margin-top:2px"><strong>${esc(entry.customer_name)}</strong> · ${esc(entry.phone)}${entry.bill_ref ? ` · Bill: ${esc(entry.bill_ref)}` : ''}${entry.due_date ? ` · Due: ${esc(entry.due_date)}` : ''}</div>
        </div>
        <div style="text-align:right">
          <div style="font-size:.72rem;text-transform:uppercase;color:${bal > 0 ? '#b91c1c' : '#047857'};font-weight:700">${bal > 0 ? 'Lena Hai (Balance Due)' : '✓ Settled'}</div>
          <strong style="font-size:1.45rem;color:${bal > 0 ? '#b91c1c' : '#047857'}">${inr(bal)}</strong>
        </div>
      </div>
      <div class="bill-summary-chips" style="margin-bottom:10px">
        <span class="stat-chip">Total Diye (Udhaar): <strong style="color:#b91c1c">${inr(entry.total_amount)}</strong></span>
        <span class="stat-chip">Total Mile (Jama): <strong style="color:#047857">${inr(entry.paid_amount)}</strong></span>
        <span class="stat-chip">Entries: <strong>${timeline.length}</strong></span>
      </div>
      <div class="table-wrap">
        <table class="data-table" style="background:#fff;min-width:520px">
          <thead><tr><th>Date</th><th>Details</th><th>Diye (Udhaar)</th><th>Mile (Jama)</th><th>Balance</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
      <div class="no-print" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
        <button type="button" class="btn-kb-gave" data-ld-gave="${esc(entry.id)}">− Diye (Add Udhaar)</button>
        <button type="button" class="btn-kb-got" data-ld-pay="${esc(entry.id)}">+ Mile (Record Payment)</button>
        <button type="button" class="btn btn-emerald btn-sm" id="printKhataStmtBtn">🖨 Print Statement</button>
        <a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="${waLink(entry.phone, waStmt)}">Send Statement on WhatsApp</a>
        <button type="button" class="btn btn-outline btn-sm" id="closeKhataStmtBtn" style="color:var(--emerald);border-color:var(--line)">Close ×</button>
      </div>
    `;
  }

  function renderCashbook() {
    const body = $('cashbookBody');
    if (!body) return;
    const all = Array.isArray(ctx().state.cashbook) ? ctx().state.cashbook : [];
    const fDate = $('cbFilterDate')?.value || '';
    const rows = fDate ? all.filter((x) => String(x.entry_date || '').slice(0, 10) === fDate) : all;
    const totalIn = rows.filter((x) => x.entry_type === 'in').reduce((s, x) => s + Number(x.amount || 0), 0);
    const totalOut = rows.filter((x) => x.entry_type === 'out').reduce((s, x) => s + Number(x.amount || 0), 0);
    if ($('cbInTotal')) $('cbInTotal').textContent = inr(totalIn);
    if ($('cbOutTotal')) $('cbOutTotal').textContent = inr(totalOut);
    if ($('cbNetTotal')) $('cbNetTotal').textContent = inr(totalIn - totalOut);
    $('cashbookEmpty').hidden = rows.length > 0;
    const priv = Boolean(ctx().state.privileged);
    body.innerHTML = rows.map((x) => `
      <tr>
        <td style="white-space:nowrap">${esc(x.entry_date)}</td>
        <td><span class="${x.entry_type === 'in' ? 'pay-chip pay-paid' : 'age-warn'}">${x.entry_type === 'in' ? '+ Cash In' : '− Cash Out'}</span></td>
        <td><strong>${esc(x.category)}</strong>${x.party_name ? `<br><small>${esc(x.party_name)}</small>` : ''}</td>
        <td>${esc(x.note || '—')}</td>
        <td>${esc(x.payment_mode || 'Cash')}</td>
        <td class="${x.entry_type === 'in' ? 'cb-in' : 'cb-out'}">${x.entry_type === 'in' ? '+' : '−'}${inr(x.amount)}</td>
        <td><small>${esc(x.created_by || '—')}</small></td>
        <td>${priv ? `<button type="button" class="btn btn-danger btn-sm" data-cb-del="${esc(x.id)}">Del</button>` : ''}</td>
      </tr>
    `).join('');
  }

  function renderLedgerAndOrders() {
    const st = ctx().state;
    const ledger = Array.isArray(st.ledger) ? st.ledger : [];
    const todayIst = istDateOf(Date.now());
    const weekLater = new Date(Date.now() + 7 * 86400000 + 5.5 * 3600000).toISOString().split('T')[0];

    const totalDue = ledger.reduce((s, e) => s + Math.max(0, Number(e.total_amount || 0) - Number(e.paid_amount || 0)), 0);
    const totalGot = ledger.reduce((s, e) => s + Number(e.paid_amount || 0), 0);
    const overdueCnt = ledger.filter((e) => {
      const bal = Math.max(0, Number(e.total_amount || 0) - Number(e.paid_amount || 0));
      return bal > 0 && e.due_date && String(e.due_date) < todayIst;
    }).length;
    if ($('kbTotalDue')) $('kbTotalDue').textContent = inr(totalDue);
    if ($('kbTotalGot')) $('kbTotalGot').textContent = inr(totalGot);
    if ($('kbOverdueCnt')) $('kbOverdueCnt').textContent = overdueCnt;
    if ($('ledgerSummaryLine')) {
      $('ledgerSummaryLine').textContent = `${ledger.length} Khata · Lena Hai: ${inr(totalDue)}`;
    }

    const q = ($('kbSearch')?.value || '').trim().toLowerCase();
    const filtered = ledger.filter((e) => {
      const bal = Math.max(0, Number(e.total_amount || 0) - Number(e.paid_amount || 0));
      if (kbFilter === 'overdue' && !(bal > 0 && e.due_date && e.due_date < todayIst)) return false;
      if (kbFilter === 'today' && !(bal > 0 && e.due_date === todayIst)) return false;
      if (kbFilter === 'week' && !(bal > 0 && e.due_date && e.due_date >= todayIst && e.due_date <= weekLater)) return false;
      if (kbFilter === 'settled' && bal > 0) return false;
      if (q && !`${e.customer_name} ${e.phone} ${e.bill_ref || ''} ${e.note || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });

    if ($('ledgerBody')) {
      $('ledgerEmpty').hidden = filtered.length > 0;
      const priv = Boolean(st.privileged);
      $('ledgerBody').innerHTML = filtered.map((e) => {
        const bal = Math.max(0, Number(e.total_amount || 0) - Number(e.paid_amount || 0));
        let dueBadge = '';
        if (bal > 0 && e.due_date) {
          if (e.due_date < todayIst) dueBadge = `<span class="due-badge due-overdue">Overdue</span>`;
          else if (e.due_date === todayIst) dueBadge = `<span class="due-badge due-today">Due Today</span>`;
          else if (e.due_date <= weekLater) dueBadge = `<span class="due-badge due-week">Due ${esc(e.due_date)}</span>`;
        }
        const hiMsg = `Namaste ${e.customer_name} ji 🙏\nYamuna Prasad Krishna Kumar Jewellers (Motihari) se namr nivedan: aapke khata${e.bill_ref ? ` (Bill ${e.bill_ref})` : ''} mein ${inr(bal)} baki hai${e.due_date ? ` (Due: ${e.due_date})` : ''}.\nKripya suvidha anusar bhugtan kar dein. Dhanyawad!`;
        return `
          <div class="kb-row ${selectedKhataId === e.id ? 'selected' : ''}">
            <div class="kb-cust" style="cursor:pointer" data-ld-view="${esc(e.id)}">
              <strong>${esc(e.customer_name)} ${dueBadge}</strong>
              <small>${esc(e.phone)}${e.bill_ref ? ` · Bill ${esc(e.bill_ref)}` : ''}${e.due_date ? ` · Due ${esc(e.due_date)}` : ''}</small>
            </div>
            <div class="kb-amt ${bal > 0 ? 'kb-amt--due' : 'kb-amt--paid'}">
              <strong>${bal > 0 ? inr(bal) : '₹0'}</strong>
              <small>${bal > 0 ? 'Lena Hai' : '✓ Settled'}</small>
            </div>
            <div class="kb-btns">
              <button type="button" class="btn-kb-gave" data-ld-gave="${esc(e.id)}">− Diye</button>
              <button type="button" class="btn-kb-got" data-ld-pay="${esc(e.id)}">+ Mile</button>
              <button type="button" class="btn btn-outline btn-sm" data-ld-view="${esc(e.id)}" style="color:var(--emerald);border-color:var(--line)">Statement</button>
            </div>
            <div class="kb-btns">
              ${bal > 0 ? `<a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="${waLink(e.phone, hiMsg)}">Reminder</a>` : ''}
              ${priv ? `<button type="button" class="btn btn-danger btn-sm" data-ld-del="${esc(e.id)}">Del</button>` : ''}
            </div>
          </div>
        `;
      }).join('');
    }
    renderKhataStatement(selectedKhataId ? ledger.find((x) => x.id === selectedKhataId) : null);
    renderCashbook();

    const orders = Array.isArray(st.customOrders) ? st.customOrders : [];
    if ($('coBody')) {
      $('coEmpty').hidden = orders.length > 0;
      $('coBody').innerHTML = orders.map((o) => {
        const bal = Math.max(0, Number(o.est_total || 0) - Number(o.advance_paid || 0));
        const msg = o.status === 'ready'
          ? `Namaste ${o.customer_name} ji! Aapka custom order ${o.id} (${o.design_desc}) Yamuna Prasad Krishna Kumar Jewellers me READY hai. Kripya pickup karein. Est. balance: ${inr(bal)}.`
          : `Namaste ${o.customer_name} ji, aapke custom order ${o.id} (${o.design_desc}) ka status: ${o.status.replace('_', ' ')}. Delivery: ${o.delivery_date || 'TBA'}.`;
        return `
          <tr>
            <td><strong>${esc(o.id)}</strong><br>${esc(o.customer_name)}<br><small>${esc(o.phone)}</small></td>
            <td>${esc(o.design_desc)}<div style="font-size:.75rem;color:var(--muted)">${esc(o.purity)} · ${Number(o.est_weight || 0)} g</div></td>
            <td><span class="stat-chip">${o.rate_mode === 'locked' ? `Locked ₹${o.locked_rate}/g` : 'Open Rate'}</span></td>
            <td>Adv: ${inr(o.advance_paid)}<br><strong>Bal: ${inr(bal)}</strong></td>
            <td>${esc(o.delivery_date || '—')}</td>
            <td>
              <select class="status-sel" data-co-status="${esc(o.id)}">
                ${['ordered', 'in_making', 'ready', 'delivered', 'cancelled'].map((s) => `<option value="${s}" ${o.status === s ? 'selected' : ''}>${s.replace('_', ' ')}</option>`).join('')}
              </select>
            </td>
            <td style="display:flex;flex-direction:column;gap:5px">
              <a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="${waLink(o.phone, msg)}">WhatsApp</a>
              <button type="button" class="btn btn-danger btn-sm" data-co-del="${esc(o.id)}">Del</button>
            </td>
          </tr>
        `;
      }).join('');
    }
  }

  /* -------------------------------------------------------------------------
     3. Owner Dashboard (Alerts, Analytics, Filterable Trigger Audit, Logins & Staff)
     ------------------------------------------------------------------------- */
  function istDateOf(ts) {
    if (!ts) return '';
    return new Date(new Date(ts).getTime() + 5.5 * 60 * 60 * 1000).toISOString().split('T')[0];
  }

  function renderAuditAndStaff() {
    const st = ctx().state;
    const priv = Boolean(st.privileged);
    const logs = Array.isArray(st.auditLogs) ? st.auditLogs : [];
    const logins = Array.isArray(st.staffLogins) ? st.staffLogins : [];
    const staff = Array.isArray(st.staff) ? st.staff : [];
    const analytics = st.analytics || null;
    const todayIst = istDateOf(Date.now());

    // Populate Inventory tab mini audit only for privileged users
    if ($('auditBody')) {
      $('auditBody').innerHTML = priv
        ? (logs.slice(0, 25).map((l) => `
          <tr>
            <td style="white-space:nowrap;font-size:.76rem">${esc(l.created_at_ist || l.created_at)}</td>
            <td>${esc(l.actor_staff_id || l.actor_email)}<br><small>${esc(l.actor_role)}</small></td>
            <td><span class="stat-chip">${esc(l.action)}</span></td>
            <td>${esc(l.entity)}</td>
            <td>${esc(l.summary)}</td>
          </tr>
        `).join('') || '<tr><td colspan="5" style="text-align:center;color:var(--muted)">No audit history yet.</td></tr>')
        : '<tr><td colspan="5" style="text-align:center;color:var(--muted)">🔒 Audit logs are restricted to Owner & Developer roles (enforced by RLS).</td></tr>';
    }

    // Owner Dashboard KPIs & Alerts
    if (priv && $('ownChangesToday')) {
      const todayChanges = logs.filter((l) => istDateOf(l.created_at) === todayIst);
      const alerts = logs.filter((l) => l.is_alert);
      const loginsToday = logins.filter((l) => istDateOf(l.logged_in_at) === todayIst);
      $('ownChangesToday').textContent = todayChanges.length;
      $('ownAlertsCount').textContent = alerts.length;
      $('ownLoginsToday').textContent = loginsToday.length;
      $('ownVisitors').textContent = analytics ? `${analytics.todayViews} / ${analytics.total7dViews}` : '0 / 0';

      // Alerts Feed
      if ($('ownerAlertsFeed')) {
        const badgeLbl = {
          deleted_bill: '🚨 DELETED BILL',
          rate_change: '💰 RATE CHANGE',
          stock_change: '📦 STOCK CHANGE',
          deleted_booking: '🗑 DELETED BOOKING',
          staff_change: '👤 STAFF CHANGE'
        };
        $('ownerAlertsFeed').innerHTML = alerts.slice(0, 12).map((a) => `
          <div style="padding:10px 12px;border-radius:8px;border:1px solid ${a.alert_type === 'deleted_bill' ? '#fca5a5' : '#fde68a'};background:${a.alert_type === 'deleted_bill' ? '#fef2f2' : '#fffbeb'};font-size:.82rem">
            <strong>${esc(badgeLbl[a.alert_type] || 'ALERT')}</strong> · ${esc(a.summary)}
            <div style="font-size:.73rem;color:var(--muted);margin-top:2px">By <strong>${esc(a.actor_staff_id || a.actor_email)}</strong> (${esc(a.actor_role)}) · ${esc(a.created_at_ist || a.created_at)}</div>
          </div>
        `).join('') || '<p style="font-size:.84rem;color:var(--muted)">No alerts yet. Deleted bills, rate updates &amp; stock changes will highlight here automatically.</p>';
      }

      // Analytics Summary
      if ($('ownerAnalyticsBox') && analytics) {
        const topRefs = Object.entries(analytics.byRef || {}).sort((a, b) => b[1] - a[1]).slice(0, 5)
          .map(([k, v]) => `${esc(k)}: <strong>${v}</strong>`).join('<br>') || 'No data yet';
        const devs = Object.entries(analytics.byDevice || {})
          .map(([k, v]) => `${esc(k)}: <strong>${v}</strong>`).join(' · ') || '—';
        const evs = Object.entries(analytics.byEvent || {})
          .map(([k, v]) => `${esc(k.replace('_', ' '))}: <strong>${v}</strong>`).join('<br>') || '—';
        $('ownerAnalyticsBox').innerHTML = `
          <div style="padding:12px;background:var(--ivory);border:1px solid var(--line);border-radius:8px;font-size:.84rem">
            <strong>Page Views</strong><br>Today: <strong>${analytics.todayViews}</strong> (Unique: ${analytics.uniqueToday})<br>Last 7d: <strong>${analytics.total7dViews}</strong> (Unique: ${analytics.uniqueSessions7d})
          </div>
          <div style="padding:12px;background:var(--ivory);border:1px solid var(--line);border-radius:8px;font-size:.84rem">
            <strong>Devices</strong><br>${devs}
          </div>
          <div style="padding:12px;background:var(--ivory);border:1px solid var(--line);border-radius:8px;font-size:.84rem">
            <strong>Top Referrers</strong><br>${topRefs}
          </div>
          <div style="padding:12px;background:var(--ivory);border:1px solid var(--line);border-radius:8px;font-size:.84rem">
            <strong>Visitor Actions</strong><br>${evs}
          </div>
        `;
      }

      // Filter dropdown options for staff
      const sel = $('audStaffFilter');
      if (sel) {
        const curVal = sel.value;
        const actors = Array.from(new Set(logs.map((l) => l.actor_email).filter(Boolean)));
        sel.innerHTML = `<option value="">All Staff</option>` + actors.map((em) => `<option value="${esc(em)}" ${curVal === em ? 'selected' : ''}>${esc(em)}</option>`).join('');
      }
      renderFilteredOwnerAudit();

      // Staff login times
      if ($('ownerLoginsBody')) {
        $('ownerLoginsBody').innerHTML = logins.map((l) => `
          <tr>
            <td style="white-space:nowrap;font-size:.78rem">${esc(l.logged_in_ist || l.logged_in_at)}</td>
            <td><strong>${esc(l.staff_id || '—')}</strong><br><small>${esc(l.email)}</small></td>
            <td><span class="tier-badge tier-normal">${esc(l.role)}</span></td>
            <td style="font-size:.74rem;max-width:260px;overflow:hidden;text-overflow:ellipsis">${esc(l.user_agent || '—')}</td>
          </tr>
        `).join('') || '<tr><td colspan="4" style="color:var(--muted)">No login records yet.</td></tr>';
      }

      renderOwnerBillingReport();
    }

    // Staff Account Manager
    if ($('staffBody')) {
      $('staffBody').innerHTML = staff.map((s) => `
        <tr>
          <td><strong>${esc(s.staff_id || '—')}</strong><br><small>${esc(s.full_name || '')}</small></td>
          <td>${esc(s.email)}</td>
          <td><span class="tier-badge ${s.role === 'staff' ? 'tier-normal' : 'tier-vip'}">${esc(s.role)}</span></td>
          <td><span class="pay-chip ${s.is_active === false ? 'pay-pending' : 'pay-paid'}">${s.is_active === false ? 'Disabled' : 'Active'}</span></td>
          <td style="font-size:.76rem">${s.last_login_at ? new Date(s.last_login_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' }) + ' IST' : 'Never'}</td>
          <td style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="btn btn-outline btn-sm" data-st-reset="${esc(s.user_id)}" style="color:var(--emerald);border-color:var(--line)">Reset PW</button>
            ${s.role !== 'owner' ? `<button type="button" class="btn ${s.is_active === false ? 'btn-emerald' : 'btn-danger'} btn-sm" data-st-toggle="${esc(s.user_id)}" data-cur="${s.is_active !== false}">${s.is_active === false ? 'Enable' : 'Disable'}</button>` : ''}
          </td>
        </tr>
      `).join('') || '<tr><td colspan="6" style="color:var(--muted)">Owner/Developer access required to view staff accounts.</td></tr>';
    }
  }

  function renderFilteredOwnerAudit() {
    const body = $('ownerAuditBody');
    if (!body) return;
    const logs = Array.isArray(ctx().state.auditLogs) ? ctx().state.auditLogs : [];
    const who = $('audStaffFilter')?.value || '';
    const dt = $('audDateFilter')?.value || '';
    const ent = $('audEntityFilter')?.value || '';
    const alertsOnly = Boolean($('audAlertsOnly')?.checked);
    const filtered = logs.filter((l) => {
      if (who && l.actor_email !== who) return false;
      if (dt && istDateOf(l.created_at) !== dt) return false;
      if (ent && l.entity !== ent) return false;
      if (alertsOnly && !l.is_alert) return false;
      return true;
    });
    body.innerHTML = filtered.map((l) => `
      <tr>
        <td style="white-space:nowrap;font-size:.76rem">${esc(l.created_at_ist || l.created_at)}</td>
        <td><strong>${esc(l.actor_staff_id || l.actor_email)}</strong><br><small>${esc(l.actor_role)}</small></td>
        <td><span class="stat-chip" style="${l.is_alert ? 'background:#fef2f2;border-color:#fca5a5;color:#991b1b' : ''}">${esc(l.action)}</span><br><small>${esc(l.entity)}</small></td>
        <td>
          <div>${esc(l.summary)}</div>
          <details style="margin-top:4px;font-size:.72rem;color:var(--muted)">
            <summary style="cursor:pointer">View old → new value</summary>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:4px">
              <pre style="white-space:pre-wrap;background:#fef2f2;padding:6px;border-radius:4px;max-height:140px;overflow:auto">${esc(l.old_value ? JSON.stringify(l.old_value, null, 2) : 'null')}</pre>
              <pre style="white-space:pre-wrap;background:#ecfdf5;padding:6px;border-radius:4px;max-height:140px;overflow:auto">${esc(l.new_value ? JSON.stringify(l.new_value, null, 2) : 'null')}</pre>
            </div>
          </details>
        </td>
      </tr>
    `).join('') || '<tr><td colspan="4" style="text-align:center;color:var(--muted)">No matching audit records.</td></tr>';
  }

  /* -------------------------------------------------------------------------
     3B. Owner Billing Summary, GSTR-1 Liability & Staff Sales Leaderboard
     ------------------------------------------------------------------------- */
  function billStaffLabel(inv) {
    const sid = inv.billed_by_staff_id || inv.created_by || '—';
    const nm = inv.billed_by_name && inv.billed_by_name !== inv.billed_by_email ? ` (${inv.billed_by_name})` : '';
    return `${sid}${nm}`;
  }

  function getFilteredOwnerBills() {
    const invs = Array.isArray(ctx().state.invoices) ? ctx().state.invoices : [];
    const from = $('ownBillFrom')?.value || '';
    const to = $('ownBillTo')?.value || '';
    const who = $('ownBillStaffFilter')?.value || '';
    const bt = $('ownBillTypeFilter')?.value || 'all';
    return invs.filter((b) => {
      const dt = String(b.invoice_date || '').slice(0, 10);
      if (from && dt < from) return false;
      if (to && dt > to) return false;
      if (who && (b.billed_by_staff_id || b.created_by || '') !== who) return false;
      if (bt !== 'all' && (b.bill_type || 'tax_invoice') !== bt) return false;
      return true;
    });
  }

  function renderOwnerBillingReport() {
    if (!$('ownBillTodayVal')) return;
    const allInvs = Array.isArray(ctx().state.invoices) ? ctx().state.invoices : [];
    const todayIst = istDateOf(Date.now());

    // Populate staff dropdown
    const sf = $('ownBillStaffFilter');
    if (sf) {
      const cur = sf.value;
      const actors = Array.from(new Set(allInvs.map((b) => b.billed_by_staff_id || b.created_by).filter(Boolean)));
      sf.innerHTML = `<option value="">All Staff</option>` + actors.map((id) => `<option value="${esc(id)}" ${cur === id ? 'selected' : ''}>${esc(id)}</option>`).join('');
    }

    const todayBills = allInvs.filter((b) => String(b.invoice_date || '').slice(0, 10) === todayIst && (b.bill_type || 'tax_invoice') === 'tax_invoice');
    const todaySum = todayBills.reduce((s, b) => s + Number(b.grand_total || 0), 0);
    $('ownBillTodayVal').textContent = inr(todaySum);
    $('ownBillTodayCnt').textContent = `${todayBills.length} bill${todayBills.length === 1 ? '' : 's'} today`;

    const rows = getFilteredOwnerBills();
    const totalSales = rows.reduce((s, b) => s + Number(b.grand_total || 0), 0);
    const totalCollected = rows.reduce((s, b) => s + Number(b.amount_paid || 0), 0);
    const totalPending = rows.reduce((s, b) => s + Number(b.balance_due || 0), 0);
    const totalCgst = rows.reduce((s, b) => s + Number(b.cgst_amount || 0), 0);
    const totalSgst = rows.reduce((s, b) => s + Number(b.sgst_amount || 0), 0);
    const totalIgst = rows.reduce((s, b) => s + Number(b.igst_amount || 0), 0);
    const totalWt = rows.reduce((s, b) => s + Number(b.total_net_wt || (Array.isArray(b.items) ? b.items.reduce((a, it) => a + Number(it.netWt ?? it.wt ?? 0), 0) : 0)), 0);
    const totalEx = rows.reduce((s, b) => s + Number(b.exchange_credit || 0), 0);

    $('ownBillTotalVal').textContent = inr(totalSales);
    $('ownBillTotalCnt').textContent = `${rows.length} bill${rows.length === 1 ? '' : 's'} · ${totalWt.toFixed(2)} g net`;
    $('ownBillCollectedVal').textContent = inr(totalCollected);
    $('ownBillPendingVal').textContent = `Pending / Udhaar: ${inr(totalPending)}`;
    $('ownBillGstVal').textContent = inr(totalCgst + totalSgst + totalIgst);
    $('ownBillAvgVal').textContent = `Avg bill: ${inr(rows.length ? totalSales / rows.length : 0)}`;

    // Payment Mode Breakup
    const modes = { cash: 0, upi: 0, card: 0, bank: 0, advance: 0 };
    rows.forEach((b) => {
      const sp = b.payment_split && typeof b.payment_split === 'object' ? b.payment_split : {};
      const hasSplit = Object.values(sp).some((v) => Number(v) > 0);
      if (hasSplit) {
        modes.cash += Number(sp.cash || 0);
        modes.upi += Number(sp.upi || 0);
        modes.card += Number(sp.card || 0);
        modes.bank += Number(sp.bank || 0);
        modes.advance += Number(sp.advance || 0);
      } else {
        const m = String(b.payment_mode || '').toLowerCase();
        const amt = Number(b.amount_paid || 0);
        if (m.includes('upi')) modes.upi += amt;
        else if (m.includes('card')) modes.card += amt;
        else if (m.includes('bank') || m.includes('neft') || m.includes('rtgs')) modes.bank += amt;
        else modes.cash += amt;
      }
    });
    // Quick Staff Selector Pills (View ALL or click any specific staff!)
    if ($('ownStaffQuickPills')) {
      const curSf = $('ownBillStaffFilter')?.value || '';
      const allInvs = Array.isArray(ctx().state.invoices) ? ctx().state.invoices : [];
      const staffTotals = {};
      allInvs.forEach((b) => {
        const k = b.billed_by_staff_id || b.created_by || 'UNKNOWN';
        if (!staffTotals[k]) staffTotals[k] = { cnt: 0, sum: 0 };
        staffTotals[k].cnt += 1;
        staffTotals[k].sum += Number(b.grand_total || 0);
      });
      const keys = Object.keys(staffTotals).sort((a, b) => staffTotals[b].sum - staffTotals[a].sum);
      $('ownStaffQuickPills').innerHTML =
        `<strong style="font-size:.76rem;color:var(--emerald);margin-right:4px">👤 Inspect Staff:</strong>` +
        `<button type="button" class="b-pill ${!curSf ? 'active' : ''}" data-own-quick-staff="">All Staff (${allInvs.length})</button>` +
        keys.map((k) => `<button type="button" class="b-pill ${curSf === k ? 'active' : ''}" data-own-quick-staff="${esc(k)}">${esc(k)} · ${staffTotals[k].cnt} bill${staffTotals[k].cnt === 1 ? '' : 's'} · ${inr(staffTotals[k].sum)}</button>`).join('');
    }

    if ($('ownBillPayBreakup')) {
      $('ownBillPayBreakup').innerHTML = [
        `Cash: <strong>${inr(modes.cash)}</strong>`,
        `UPI: <strong>${inr(modes.upi)}</strong>`,
        `Card: <strong>${inr(modes.card)}</strong>`,
        `Bank: <strong>${inr(modes.bank)}</strong>`,
        `Advance Adj: <strong>${inr(modes.advance)}</strong>`,
        `Old Exchange: <strong>${inr(totalEx)}</strong>`,
        `CGST: <strong>${inr(totalCgst)}</strong>`,
        `SGST: <strong>${inr(totalSgst)}</strong>`,
        `IGST: <strong>${inr(totalIgst)}</strong>`
      ].map((t) => `<span class="stat-chip">${t}</span>`).join('');
    }

    // Staff-Wise Sales Leaderboard (click "View Bills" to inspect exact bills & items!)
    const byStaff = {};
    rows.forEach((b) => {
      const key = b.billed_by_staff_id || b.created_by || 'UNKNOWN';
      if (!byStaff[key]) byStaff[key] = { key, name: b.billed_by_name || b.billed_by_email || '', count: 0, wt: 0, sales: 0, paid: 0, bal: 0, bills: [] };
      const wt = Number(b.total_net_wt || (Array.isArray(b.items) ? b.items.reduce((a, it) => a + Number(it.netWt ?? it.wt ?? 0), 0) : 0));
      byStaff[key].count += 1;
      byStaff[key].wt += wt;
      byStaff[key].sales += Number(b.grand_total || 0);
      byStaff[key].paid += Number(b.amount_paid || 0);
      byStaff[key].bal += Number(b.balance_due || 0);
      byStaff[key].bills.push(b);
    });
    const leaders = Object.values(byStaff).sort((a, b) => b.sales - a.sales);
    if ($('ownStaffSalesBody')) {
      $('ownStaffSalesBody').innerHTML = leaders.map((l) => `
        <tr style="${selectedOwnerStaff === l.key ? 'background:#fdf9ee' : ''}">
          <td><strong>${esc(l.key)}</strong>${l.name ? `<br><small>${esc(l.name)}</small>` : ''}</td>
          <td><strong>${l.count}</strong> bill${l.count === 1 ? '' : 's'}</td>
          <td>${l.wt.toFixed(2)} g</td>
          <td><strong>${inr(l.sales)}</strong></td>
          <td style="color:#065f46">${inr(l.paid)}</td>
          <td style="color:${l.bal > 0 ? '#b42318' : 'var(--muted)'}">${inr(l.bal)}</td>
          <td>${inr(l.sales / l.count)}</td>
          <td><button type="button" class="btn ${selectedOwnerStaff === l.key ? 'btn-emerald' : 'btn-outline'} btn-sm" data-own-staff-detail="${esc(l.key)}">${selectedOwnerStaff === l.key ? 'Hide ▴' : 'View Bills ▾'}</button></td>
        </tr>
      `).join('') || '<tr><td colspan="8" style="text-align:center;color:var(--muted)">No bills match the selected filters yet.</td></tr>';
    }

    // Expandable Staff Detail Breakdown Panel
    const detPanel = $('ownStaffDetailPanel');
    if (detPanel) {
      const target = selectedOwnerStaff ? byStaff[selectedOwnerStaff] : null;
      if (!target) {
        detPanel.hidden = true;
        detPanel.innerHTML = '';
      } else {
        const stToday = target.bills.filter((b) => String(b.invoice_date || '').slice(0, 10) === todayIst);
        const stTodayVal = stToday.reduce((s, b) => s + Number(b.grand_total || 0), 0);
        const m = paymentModeSum(target.bills);
        const tLbl = { tax_invoice: 'TAX INV', estimate: 'ESTIMATE', advance: 'ADVANCE' };
        detPanel.hidden = false;
        detPanel.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">
            <div>
              <strong style="font-size:1.05rem;color:var(--emerald)">👤 ${esc(target.key)} ${target.name ? `· ${esc(target.name)}` : ''}</strong>
              <div style="font-size:.78rem;color:var(--muted)">Today: <strong>${stToday.length} bill${stToday.length === 1 ? '' : 's'} (${inr(stTodayVal)})</strong> · Filtered Total: <strong>${target.count} bill${target.count === 1 ? '' : 's'} (${inr(target.sales)})</strong></div>
            </div>
            <button type="button" class="btn btn-outline btn-sm" id="closeStaffDetailBtn" style="color:var(--emerald);border-color:var(--line)">Close ×</button>
          </div>
          <div class="bill-summary-chips" style="margin-bottom:10px">
            <span class="stat-chip">Cash: <strong>${inr(m.cash)}</strong></span>
            <span class="stat-chip">UPI: <strong>${inr(m.upi)}</strong></span>
            <span class="stat-chip">Card: <strong>${inr(m.card)}</strong></span>
            <span class="stat-chip">Bank: <strong>${inr(m.bank)}</strong></span>
            <span class="stat-chip">Net Wt: <strong>${target.wt.toFixed(2)} g</strong></span>
            <span class="stat-chip">Collected: <strong style="color:#065f46">${inr(target.paid)}</strong></span>
            <span class="stat-chip">Pending: <strong style="color:${target.bal > 0 ? '#b42318' : '#065f46'}">${inr(target.bal)}</strong></span>
          </div>
          <div class="table-wrap">
            <table class="data-table" style="background:#fff">
              <thead><tr><th>Invoice / Type</th><th>Date &amp; Time (IST)</th><th>Customer</th><th>Items Added (Exact Breakdown)</th><th>Payment</th><th>Total / Bal</th><th>Print</th></tr></thead>
              <tbody>
                ${target.bills.map((b) => `
                  <tr>
                    <td><strong>${esc(b.invoice_no)}</strong><br><span class="tier-badge tier-normal">${tLbl[b.bill_type] || 'TAX INV'}</span></td>
                    <td style="font-size:.75rem;white-space:nowrap">${esc(formatIstDateTime(b.created_at || b.invoice_date))}</td>
                    <td>${esc(b.customer_name)}<br><small>${esc(b.customer_phone)}</small></td>
                    <td style="min-width:220px">${renderBillItemsMini(b)}</td>
                    <td style="font-size:.74rem">${esc(b.payment_mode || '—')}</td>
                    <td><strong>${inr(b.grand_total)}</strong><br><small style="color:${Number(b.balance_due) > 0 ? '#b42318' : '#065f46'}">Bal: ${inr(b.balance_due)}</small></td>
                    <td><button type="button" class="btn btn-outline btn-sm" data-own-reprint="${esc(b.id)}">View/Print</button></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `;
      }
    }

    // Detailed Bills Register
    if ($('ownBillsBody')) {
      const typeLbl = { tax_invoice: 'TAX INV', estimate: 'ESTIMATE', advance: 'ADVANCE' };
      $('ownBillsBody').innerHTML = rows.map((b) => {
        const gst = Number(b.cgst_amount || 0) + Number(b.sgst_amount || 0) + Number(b.igst_amount || 0);
        return `
          <tr>
            <td><strong>${esc(b.invoice_no)}</strong><br><span class="tier-badge tier-normal">${typeLbl[b.bill_type] || 'TAX INV'}</span></td>
            <td style="font-size:.75rem;white-space:nowrap">${esc(formatIstDateTime(b.created_at || b.invoice_date))}</td>
            <td>${esc(b.customer_name)}<br><small>${esc(b.customer_phone)}</small></td>
            <td><strong>${esc(b.billed_by_staff_id || b.created_by || '—')}</strong>${b.salesperson ? `<br><small>Sales: ${esc(b.salesperson)}</small>` : ''}</td>
            <td style="min-width:190px">${renderBillItemsMini(b)}</td>
            <td>${inr(b.taxable_value)}</td>
            <td>${inr(gst)}</td>
            <td>${b.exchange_credit > 0 ? inr(b.exchange_credit) : '—'}</td>
            <td><strong>${inr(b.grand_total)}</strong></td>
            <td>Paid: ${inr(b.amount_paid)}<br><small style="color:${Number(b.balance_due) > 0 ? '#b42318' : '#065f46'}">Bal: ${inr(b.balance_due)}</small></td>
            <td><button type="button" class="btn btn-outline btn-sm" data-own-reprint="${esc(b.id)}">View/Print</button></td>
          </tr>
        `;
      }).join('') || '<tr><td colspan="11" style="text-align:center;color:var(--muted)">No bills saved yet. Create your first bill in the GST Billing tab!</td></tr>';
    }
  }

  function exportOwnerSalesCsv() {
    const rows = getFilteredOwnerBills();
    if (!rows.length) { ctx().toast('No bills to export.', true); return; }
    const header = ['Invoice No', 'Type', 'Date', 'Customer', 'Phone', 'PAN', 'Customer GSTIN', 'Place of Supply', 'Billed By Staff ID', 'Salesperson', 'Items', 'Net Wt (g)', 'Taxable Value', 'CGST', 'SGST', 'IGST', 'Discount', 'Exchange Credit', 'Grand Total', 'Paid', 'Balance Due', 'Payment Mode'];
    const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [header.map(csvCell).join(',')];
    rows.forEach((b) => {
      lines.push([
        b.invoice_no, b.bill_type || 'tax_invoice', b.invoice_date, b.customer_name, b.customer_phone,
        b.customer_pan || '', b.customer_gstin || '', b.place_of_supply || '10-Bihar',
        b.billed_by_staff_id || b.created_by || '', b.salesperson || '',
        Array.isArray(b.items) ? b.items.length : 0, Number(b.total_net_wt || 0).toFixed(2),
        b.taxable_value, b.cgst_amount, b.sgst_amount, b.igst_amount || 0,
        b.discount_amount || 0, b.exchange_credit || 0, b.grand_total,
        b.amount_paid, b.balance_due, b.payment_mode || ''
      ].map(csvCell).join(','));
    });
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ypkk-gst-sales-${todayStr()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    ctx().toast(`Exported ${rows.length} bills to CSV for CA / GSTR-1!`);
  }

  /* -------------------------------------------------------------------------
     4. Pro Commercial Jewellery GST Billing Engine (Multi-item, Stock, Exchange, Split Pay)
     ------------------------------------------------------------------------- */
  let ratesSyncedOnce = false;
  function syncGstForm() {
    const s = ctx().state.settings || {};
    const r = ctx().state.rates || {};
    const admin = ctx().state.admin || {};
    populatePresetLists();
    if ($('gstGstin')) $('gstGstin').value = s.gstin || '';
    if ($('gstStateCode')) $('gstStateCode').value = s.shopStateCode || '10';
    if ($('gstPrefix')) $('gstPrefix').value = s.invoicePrefix || 'YPKK';
    if ($('gstMetalPct')) $('gstMetalPct').value = s.metalGstPct ?? 3;
    if ($('gstMakingPct')) $('gstMakingPct').value = s.makingGstPct ?? 5;
    if ($('gstHuidFee')) $('gstHuidFee').value = s.huidChargeDefault ?? 45;
    if ($('gstSeparate')) $('gstSeparate').checked = Boolean(s.separateMakingGst);
    if ($('gstTerms')) $('gstTerms').value = s.billTerms || '';
    if ($('billActorBadge')) {
      $('billActorBadge').textContent = `Billed By: ${admin.staffId || String(admin.role || 'STAFF').toUpperCase()}${admin.fullName ? ' · ' + admin.fullName : ''}`;
    }
    if ($('billNo') && !isViewingSavedBill && !billNoManualEdit) {
      $('billNo').value = nextInvoiceNumber($('billType')?.value || 'tax_invoice');
    }
    // Always keep untouched live bills synced to current DB gold/silver rates
    if (!isViewingSavedBill && r.gold22) {
      billRows.forEach((row) => {
        row.rate = rateForPurity(row.purityKey || '22k');
        if (!row._touched) {
          row.makingVal = Number(r.defaultMaking ?? row.makingVal);
          row.huidFee = Number(s.huidChargeDefault ?? 45);
        }
      });
      ratesSyncedOnce = true;
    }
    // Populate live in-stock picker
    const pick = $('billStockPick');
    if (pick) {
      const inv = (ctx().state.inventory || []).filter((x) => x.status === 'in_stock');
      pick.innerHTML = `<option value="">— Select an in-stock piece (${inv.length} ready) —</option>` +
        inv.map((it) => `<option value="${esc(it.id)}">${esc(it.item_code)} · ${esc(it.title)} (${esc(it.purity)}, N:${Number(it.net_weight || 0).toFixed(2)}g${it.huid ? `, HUID:${esc(it.huid)}` : ''})</option>`).join('');
    }
  }

  function addBillRow(prefill = null, focusNew = true) {
    const s = ctx().state.settings || {};
    const r = ctx().state.rates || {};
    const pKey = prefill?.purityKey || '22k';
    const defHuidFee = Number(s.huidChargeDefault ?? 45);
    billRows.push({
      _touched: Boolean(prefill),
      stockId: prefill?.stockId || '',
      stockCode: prefill?.stockCode || '',
      desc: prefill?.desc || '',
      hsn: prefill?.hsn || (pKey.includes('silver') ? '7114' : '7113'),
      purityKey: pKey,
      purity: prefill?.purity || (PURITY_OPTS.find((p) => p.key === pKey)?.label || '22K (916)'),
      huid: prefill?.huid || '',
      grossWt: prefill ? Number(prefill.grossWt) : 0,
      lessWt: prefill ? Number(prefill.lessWt) : 0,
      rate: prefill?.rate || rateForPurity(pKey),
      makingType: prefill?.makingType || 'pct', // 'pct' | 'pg' | 'flat'
      makingVal: prefill?.makingVal ?? (Number(r.defaultMaking) || 10),
      stone: prefill?.stone || 0,
      huidFee: prefill?.huidFee ?? defHuidFee,
      disc: prefill?.disc || 0
    });
    renderBillRows();
    updateBillComputedUI();
    if (focusNew) {
      const idx = billRows.length - 1;
      const target = document.querySelector(`[data-br="${idx}"][data-k="${prefill ? 'grossWt' : 'desc'}"]`);
      target?.focus();
    }
  }

  function addExRow() {
    exRows.push({
      desc: 'Old 22K Gold',
      purityKey: '22k',
      grossWt: 10,
      stoneDed: 0,
      meltPct: 5
    });
    renderExRows();
    updateBillComputedUI();
  }

  function computeBill() {
    const metalGstPct = Math.max(0, Number($('gstMetalPct')?.value) || 3);
    const makingGstPct = Math.max(0, Number($('gstMakingPct')?.value) || 5);
    const separate = Boolean($('gstSeparate')?.checked);
    const posVal = $('billPos')?.value || '10-Bihar|intra';
    const [placeOfSupply, supplyMode] = posVal.split('|');
    const isInterstate = supplyMode === 'inter';
    const overallDisc = Math.max(0, Number($('billOverallDisc')?.value) || 0);
    const autoRound = Boolean($('billAutoRound')?.checked);

    let grossSum = 0, lessSum = 0, netSum = 0, metalSum = 0, makingSum = 0, stoneSum = 0, huidFeeSum = 0, rowDiscSum = 0;
    const lines = billRows.map((row) => {
      const grossWt = Math.max(0, Number(row.grossWt) || 0);
      const lessWt = Math.min(grossWt, Math.max(0, Number(row.lessWt) || 0));
      const netWt = Math.max(0, grossWt - lessWt);
      // Lock rate to LIVE showroom rate for all new bills (keep saved rate only when reprinting historical bill)
      const rate = isViewingSavedBill ? Math.max(0, Number(row.rate) || 0) : rateForPurity(row.purityKey || '22k');
      const metal = netWt * rate;
      const mVal = Math.max(0, Number(row.makingVal) || 0);
      const making = row.makingType === 'pg' ? netWt * mVal
        : row.makingType === 'flat' ? mVal
        : metal * (mVal / 100);
      const stone = Math.max(0, Number(row.stone) || 0);
      const huidFee = Math.max(0, Number(row.huidFee) || 0);
      const disc = Math.max(0, Number(row.disc) || 0);
      const taxable = Math.max(0, metal + making + stone + huidFee - disc);
      grossSum += grossWt; lessSum += lessWt; netSum += netWt;
      metalSum += metal; makingSum += making; stoneSum += stone; huidFeeSum += huidFee; rowDiscSum += disc;
      return { ...row, grossWt, lessWt, netWt, wt: netWt, rate, metal, making, stone, huidFee, disc, taxable };
    });

    const exComputed = exRows.map((ex) => {
      const gw = Math.max(0, Number(ex.grossWt) || 0);
      const sd = Math.min(gw, Math.max(0, Number(ex.stoneDed) || 0));
      const netAfterStone = Math.max(0, gw - sd);
      const melt = Math.min(40, Math.max(0, Number(ex.meltPct) || 0));
      const fineWt = netAfterStone * (1 - melt / 100);
      const rate = rateForPurity(ex.purityKey || '22k');
      const value = Math.round(fineWt * rate);
      return { ...ex, grossWt: gw, stoneDed: sd, netWt: fineWt, rate, value };
    });
    const exCredit = exComputed.reduce((s, x) => s + x.value, 0);

    const subTaxable = Math.max(0, metalSum + makingSum + stoneSum + huidFeeSum - rowDiscSum);
    const taxableTotal = Math.max(0, subTaxable - overallDisc);
    const rawGst = separate
      ? (Math.max(0, metalSum + stoneSum + huidFeeSum - rowDiscSum - overallDisc) * (metalGstPct / 100)) + (makingSum * (makingGstPct / 100))
      : taxableTotal * (metalGstPct / 100);
    const billType = $('billType')?.value || 'tax_invoice';
    const gstTotal = billType === 'tax_invoice' ? rawGst : 0;
    const cgst = isInterstate ? 0 : gstTotal / 2;
    const sgst = isInterstate ? 0 : gstTotal / 2;
    const igst = isInterstate ? gstTotal : 0;

    const exactGrand = Math.max(0, taxableTotal + gstTotal - exCredit);
    const grandTotal = autoRound ? Math.round(exactGrand) : Number(exactGrand.toFixed(2));
    const roundOff = autoRound ? Number((grandTotal - exactGrand).toFixed(2)) : 0;

    const paymentSplit = {
      cash: Math.max(0, Number($('payCash')?.value) || 0),
      upi: Math.max(0, Number($('payUpi')?.value) || 0),
      card: Math.max(0, Number($('payCard')?.value) || 0),
      bank: Math.max(0, Number($('payBank')?.value) || 0),
      advance: Math.max(0, Number($('payAdvance')?.value) || 0)
    };
    const paid = Object.values(paymentSplit).reduce((s, v) => s + v, 0);
    const balanceDue = Math.max(0, Math.round(grandTotal - paid));
    const modeParts = Object.entries(paymentSplit).filter(([, v]) => v > 0).map(([k, v]) => `${k.toUpperCase()}:${inr(v)}`);
    const paymentMode = modeParts.length ? modeParts.join(' + ') : 'Unpaid / Credit';

    return {
      billType, placeOfSupply, isInterstate, lines, exComputed, exCredit,
      grossSum, lessSum, netSum, metalSum, makingSum, stoneSum, huidFeeSum, rowDiscSum, overallDisc,
      metalGstPct, makingGstPct, separate, taxableTotal, cgst, sgst, igst, gstTotal,
      roundOff, grandTotal, paymentSplit, paymentMode, paid, balanceDue
    };
  }

  // Rebuild item cards ONLY on add/delete/stock-pick/load/reset — NEVER during typing!
  function renderBillRows() {
    const wrap = $('billItemsBody');
    if (!wrap) return;
    wrap.innerHTML = billRows.map((row, idx) => `
      <div class="bill-item-card" data-row-card="${idx}">
        <div class="bic-head">
          <span class="bic-num">Item #${idx + 1}${row.stockCode ? ` · 📦 ${esc(row.stockCode)}` : ''}</span>
          <div style="display:flex;align-items:center;gap:10px">
            <span class="bic-total" id="bicTotal_${idx}">₹0</span>
            ${billRows.length > 1 ? `<button type="button" class="btn btn-danger btn-sm" data-br-del="${idx}" title="Remove item">Remove ×</button>` : ''}
          </div>
        </div>
        <div class="bic-grid">
          <div class="bic-f bic-f--wide">
            <label for="br_${idx}_desc">Item Name (type or pick)</label>
            <input id="br_${idx}_desc" type="text" list="jewelleryItemPresets" data-br="${idx}" data-k="desc" value="${esc(row.desc)}" placeholder="e.g. Jhumka, Rani Haar, Payal..." autocomplete="off" />
          </div>
          <div class="bic-f">
            <label for="br_${idx}_purity">Purity</label>
            <select id="br_${idx}_purity" data-br="${idx}" data-k="purityKey">
              ${PURITY_OPTS.map((p) => `<option value="${p.key}" ${row.purityKey === p.key ? 'selected' : ''}>${p.label}</option>`).join('')}
            </select>
          </div>
          <div class="bic-f">
            <label for="br_${idx}_hsn">HSN</label>
            <select id="br_${idx}_hsn" data-br="${idx}" data-k="hsn">
              ${['7113', '7114', '7118', '7102'].map((h) => `<option value="${h}" ${row.hsn === h ? 'selected' : ''}>${h}</option>`).join('')}
            </select>
          </div>
          <div class="bic-f">
            <label for="br_${idx}_huid">HUID (6-char)</label>
            <input id="br_${idx}_huid" type="text" data-br="${idx}" data-k="huid" value="${esc(row.huid)}" maxlength="12" placeholder="Optional" style="text-transform:uppercase" />
          </div>
          <div class="bic-f">
            <label for="br_${idx}_grossWt">Gross Wt (g)</label>
            <input id="br_${idx}_grossWt" type="number" step="0.01" min="0" data-br="${idx}" data-k="grossWt" value="${row.grossWt || ''}" placeholder="0.00" />
          </div>

          <div class="bic-f">
            <label for="br_${idx}_lessWt">Less / Stone (g)</label>
            <input id="br_${idx}_lessWt" type="number" step="0.01" min="0" data-br="${idx}" data-k="lessWt" value="${row.lessWt || ''}" placeholder="0.00" />
          </div>
          <div class="bic-f">
            <label>Net Wt (g)</label>
            <div class="bic-net-pill" id="bicNet_${idx}">0.00 g</div>
          </div>
          <div class="bic-f">
            <label>Live Rate (₹/g)</label>
            <div class="bic-rate-pill" id="bicRate_${idx}">${inr(row.rate)}/g<small>${isViewingSavedBill ? '● SAVED BILL' : '● LIVE LOCKED'}</small></div>
          </div>
          <div class="bic-f">
            <label for="br_${idx}_makingVal">Making Charge</label>
            <div class="bic-making-wrap">
              <select aria-label="Making type" data-br="${idx}" data-k="makingType">
                <option value="pct" ${row.makingType === 'pct' ? 'selected' : ''}>%</option>
                <option value="pg" ${row.makingType === 'pg' ? 'selected' : ''}>₹/g</option>
                <option value="flat" ${row.makingType === 'flat' ? 'selected' : ''}>₹</option>
              </select>
              <input id="br_${idx}_makingVal" type="number" step="0.5" min="0" data-br="${idx}" data-k="makingVal" value="${row.makingVal}" />
            </div>
          </div>
          <div class="bic-f">
            <label for="br_${idx}_stone">Stone / Diamond (₹)</label>
            <input id="br_${idx}_stone" type="number" min="0" data-br="${idx}" data-k="stone" value="${row.stone || ''}" placeholder="0" />
          </div>
          <div class="bic-f">
            <label for="br_${idx}_huidFee">HUID Fee / Disc (₹)</label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px">
              <input id="br_${idx}_huidFee" type="number" min="0" data-br="${idx}" data-k="huidFee" value="${row.huidFee}" title="Hallmark / HUID fee" />
              <input id="br_${idx}_disc" type="number" min="0" data-br="${idx}" data-k="disc" value="${row.disc || ''}" placeholder="Disc" title="Item discount ₹" />
            </div>
          </div>
        </div>
      </div>
    `).join('');
  }

  function renderExRows() {
    const wrap = $('billExWrap');
    if (!wrap) return;
    wrap.innerHTML = exRows.length === 0
      ? '<small style="color:var(--muted)">No old gold/silver exchange added. Click “+ Add Old Exchange Item” if customer is exchanging old jewellery.</small>'
      : exRows.map((ex, idx) => `
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:6px;font-size:.8rem">
            <input type="text" data-ex="${idx}" data-k="desc" value="${esc(ex.desc)}" placeholder="Old item" style="width:130px;padding:5px;border:1px solid var(--line);border-radius:5px" />
            <select data-ex="${idx}" data-k="purityKey" style="padding:5px;border:1px solid var(--line);border-radius:5px">
              ${PURITY_OPTS.map((p) => `<option value="${p.key}" ${ex.purityKey === p.key ? 'selected' : ''}>${p.label}</option>`).join('')}
            </select>
            <label>G:<input type="number" step="0.01" min="0" data-ex="${idx}" data-k="grossWt" value="${ex.grossWt}" style="width:62px;padding:4px;margin-left:2px" /></label>
            <label>Ded:<input type="number" step="0.01" min="0" data-ex="${idx}" data-k="stoneDed" value="${ex.stoneDed}" style="width:54px;padding:4px;margin-left:2px" /></label>
            <label>Melt%:<input type="number" step="0.5" min="0" max="40" data-ex="${idx}" data-k="meltPct" value="${ex.meltPct}" style="width:50px;padding:4px;margin-left:2px" /></label>
            <span class="stat-chip" id="exChip_${idx}">Net: 0g = ₹0</span>
            <button type="button" class="btn btn-danger btn-sm" data-ex-del="${idx}">×</button>
          </div>
        `).join('');
  }

  function renderBill() {
    renderBillRows();
    renderExRows();
    updateBillComputedUI();
  }

  // Updates ONLY computed readouts & print preview — NEVER destroys focused inputs!
  function updateBillComputedUI() {
    const calc = computeBill();
    calc.lines.forEach((row, idx) => {
      const nt = $(`bicNet_${idx}`);
      if (nt) nt.textContent = `${row.netWt.toFixed(2)} g`;
      const rp = $(`bicRate_${idx}`);
      if (rp) rp.innerHTML = `${inr(row.rate)}/g<small>${isViewingSavedBill ? '● SAVED BILL' : '● LIVE LOCKED'}</small>`;
      const tt = $(`bicTotal_${idx}`);
      if (tt) tt.textContent = inr(row.taxable);
    });
    calc.exComputed.forEach((c, idx) => {
      const chip = $(`exChip_${idx}`);
      if (chip) chip.innerHTML = `Net: ${c.netWt.toFixed(2)}g × ${inr(c.rate)} = <strong>${inr(c.value)}</strong>`;
    });

    if ($('billItemsSummary')) {
      $('billItemsSummary').innerHTML = [
        `Items: <strong>${calc.lines.length}</strong>`,
        `Gross: <strong>${calc.grossSum.toFixed(2)} g</strong>`,
        `Net: <strong>${calc.netSum.toFixed(2)} g</strong>`,
        `Metal: <strong>${inr(calc.metalSum)}</strong>`,
        `Making: <strong>${inr(calc.makingSum)}</strong>`,
        `Stone: <strong>${inr(calc.stoneSum)}</strong>`,
        `HUID Fee: <strong>${inr(calc.huidFeeSum)}</strong>`,
        calc.rowDiscSum + calc.overallDisc > 0 ? `Disc: <strong>− ${inr(calc.rowDiscSum + calc.overallDisc)}</strong>` : ''
      ].filter(Boolean).map((t) => `<span class="stat-chip">${t}</span>`).join('');
    }

    if ($('billPayStatusLine')) {
      $('billPayStatusLine').innerHTML = calc.balanceDue > 0
        ? `Grand Total: <strong>${inr(calc.grandTotal)}</strong> · Paid: <strong style="color:#065f46">${inr(calc.paid)}</strong> · <span style="color:#b42318">Balance Due: ${inr(calc.balanceDue)}</span>`
        : `<span style="color:#065f46">✓ Full Payment Matched: ${inr(calc.paid)} / ${inr(calc.grandTotal)}</span>`;
    }

    // PAN Mandatory IT Rule 114B warning (≥ ₹2,00,000)
    if ($('billPanWarning')) {
      $('billPanWarning').hidden = !(calc.billType === 'tax_invoice' && calc.grandTotal >= 200000 && !($('billCustPan')?.value || '').trim());
    }

    // Printable Invoice Sheet
    const s = ctx().state.settings || {};
    const admin = ctx().state.admin || {};
    const docTitles = { tax_invoice: 'TAX INVOICE', estimate: 'ESTIMATE / QUOTATION', advance: 'ADVANCE RECEIPT' };
    if ($('pbDocTitle')) $('pbDocTitle').textContent = docTitles[calc.billType] || 'TAX INVOICE';
    if ($('pbShopGst')) $('pbShopGst').textContent = s.gstin ? `GSTIN: ${s.gstin} · State Code: ${s.shopStateCode || '10'} (Bihar)` : `State Code: ${s.shopStateCode || '10'} (Bihar)`;
    if ($('pbMeta')) $('pbMeta').innerHTML = `No: <strong>${esc($('billNo')?.value)}</strong><br>Date: ${esc($('billDate')?.value)}<br>Supply: ${esc(calc.placeOfSupply)}<br>Billed By: <strong>${esc($('billSalesperson')?.value.trim() || admin.staffId || admin.fullName || 'Staff')}</strong>`;
    if ($('pbCustomer')) $('pbCustomer').innerHTML = `
      <div><strong>Bill To:</strong> ${esc($('billCustName')?.value || 'Walk-in Customer')} ${$('billCustPhone')?.value ? `· ${esc($('billCustPhone').value)}` : ''}<br>${esc($('billCustAddr')?.value || '')}</div>
      <div style="text-align:right">${$('billCustPan')?.value ? `PAN: <strong>${esc($('billCustPan').value.toUpperCase())}</strong><br>` : ''}${$('billCustGstin')?.value ? `GSTIN: <strong>${esc($('billCustGstin').value.toUpperCase())}</strong>` : ''}</div>
    `;
    if ($('pbRows')) {
      $('pbRows').innerHTML = calc.lines.map((r) => {
        const mkLbl = r.makingType === 'pg' ? `₹${r.makingVal}/g` : r.makingType === 'flat' ? 'Flat' : `${r.makingVal}%`;
        return `
          <tr>
            <td>${esc(r.desc)}${r.stockCode ? ` <small>[${esc(r.stockCode)}]</small>` : ''}</td>
            <td>${esc(r.hsn)}</td><td>${esc(r.purity)}</td><td>${esc(r.huid || '—')}</td>
            <td class="num">${r.grossWt.toFixed(2)}</td><td class="num">${r.lessWt.toFixed(2)}</td>
            <td class="num"><strong>${r.netWt.toFixed(2)}</strong></td>
            <td class="num">${inr(r.rate)}</td><td class="num">${inr(r.metal)}</td>
            <td class="num">${inr(r.making)} <small>(${mkLbl})</small></td>
            <td class="num">${inr(r.stone + r.huidFee)}${r.stone > 0 && r.huidFee > 0 ? `<br><small>(${inr(r.stone)}+${inr(r.huidFee)})</small>` : ''}</td>
            <td class="num">${r.disc > 0 ? '−' + inr(r.disc) : '—'}</td>
            <td class="num"><strong>${inr(r.taxable)}</strong></td>
          </tr>
        `;
      }).join('');
    }
    if ($('pbExchangeBox')) {
      $('pbExchangeBox').innerHTML = calc.exComputed.length > 0
        ? `<div style="margin:6px 0 10px;padding:7px 10px;background:#fefce8;border:1px solid #eab308;border-radius:6px;font-size:.74rem">
            <strong>Old Gold / Silver Exchange Adjusted:</strong>
            ${calc.exComputed.map((x) => `${esc(x.desc)} (${x.grossWt.toFixed(2)}g gross, ${x.meltPct}% melt → ${x.netWt.toFixed(2)}g net = <strong>${inr(x.value)}</strong>)`).join(' · ')}
          </div>`
        : '';
    }
    if ($('pbWordsAndPay')) {
      const showQr = Boolean($('billShowQr')?.checked);
      const qrSrc = ctx().safeUrl(s.qrUrl || 'assets/images/vip-upi-qr.jpg', 'assets/images/vip-upi-qr.jpg');
      const upiId = s.upiId || 'nirja@pingpay';
      const payAmtTxt = calc.balanceDue > 0 ? `Pay Balance: <strong>${inr(calc.balanceDue)}</strong>` : `Scan to Pay via UPI`;
      const qrHtml = showQr
        ? `<div class="bill-qr-row">
            <img class="bill-qr-img" src="${esc(qrSrc)}" alt="UPI Payment QR" onerror="this.src='assets/images/vip-upi-qr.jpg'" />
            <div style="font-size:.73rem;line-height:1.45">
              <strong style="color:var(--emerald)">${payAmtTxt}</strong><br>
              UPI ID: <code>${esc(upiId)}</code><br>
              <small style="color:var(--muted)">GPay / PhonePe / Paytm / BHIM</small>
            </div>
          </div>`
        : '';
      $('pbWordsAndPay').innerHTML = `
        <strong>Amount in Words:</strong><br>${esc(amountInWordsINR(calc.grandTotal))}<br>
        <div style="margin-top:6px;border-top:1px dashed var(--line);padding-top:6px">
          <strong>Payment Breakup:</strong> ${esc(calc.paymentMode)}<br>
          ${$('billNote')?.value ? `<strong>Note:</strong> ${esc($('billNote').value)}` : ''}
        </div>
        ${qrHtml}
      `;
    }
    if ($('pbTotals')) {
      const subtotalBeforeDisc = calc.metalSum + calc.makingSum + calc.stoneSum + calc.huidFeeSum;
      const totalDisc = calc.rowDiscSum + calc.overallDisc;
      const gstRows = calc.billType === 'tax_invoice'
        ? (calc.isInterstate
          ? `<div class="bt-row"><span>IGST (${calc.separate ? `${calc.metalGstPct}% / ${calc.makingGstPct}%` : `${calc.metalGstPct}%`})</span><strong>${inr(calc.igst)}</strong></div>`
          : `<div class="bt-row"><span>CGST (${calc.separate ? `${calc.metalGstPct / 2}% / ${calc.makingGstPct / 2}%` : `${calc.metalGstPct / 2}%`})</span><strong>${inr(calc.cgst)}</strong></div>
             <div class="bt-row"><span>SGST (${calc.separate ? `${calc.metalGstPct / 2}% / ${calc.makingGstPct / 2}%` : `${calc.metalGstPct / 2}%`})</span><strong>${inr(calc.sgst)}</strong></div>`)
        : `<div class="bt-row"><span><em>Non-GST ${calc.billType === 'estimate' ? 'Estimate' : 'Advance Receipt'}</em></span><span>—</span></div>`;
      $('pbTotals').innerHTML = `
        <div class="bt-row"><span>Net Weight Total</span><strong>${calc.netSum.toFixed(2)} g</strong></div>
        ${totalDisc > 0 ? `<div class="bt-row"><span>Subtotal (Before Discount)</span><strong>${inr(subtotalBeforeDisc)}</strong></div>` : ''}
        ${calc.rowDiscSum > 0 ? `<div class="bt-row" style="color:#065f46"><span>Less: Item Discount</span><strong>− ${inr(calc.rowDiscSum)}</strong></div>` : ''}
        ${calc.overallDisc > 0 ? `<div class="bt-row" style="color:#065f46"><span>Less: Bill Discount</span><strong>− ${inr(calc.overallDisc)}</strong></div>` : ''}
        ${totalDisc > 0 ? `<div class="bt-row" style="color:#065f46;font-size:.78rem;background:#ecfdf5;padding:3px 6px;border-radius:4px"><span><strong>Total Discount Applied</strong></span><strong>− ${inr(totalDisc)}</strong></div>` : ''}
        <div class="bt-row"><span>Taxable Value</span><strong>${inr(calc.taxableTotal)}</strong></div>
        ${gstRows}
        ${calc.exCredit > 0 ? `<div class="bt-row"><span>Less: Old Exchange</span><strong>− ${inr(calc.exCredit)}</strong></div>` : ''}
        ${calc.roundOff !== 0 ? `<div class="bt-row"><span>Round Off</span><span>${calc.roundOff > 0 ? '+' : ''}₹${calc.roundOff.toFixed(2)}</span></div>` : ''}
        <div class="bt-row bt-grand"><span>Grand Total</span><span>${inr(calc.grandTotal)}</span></div>
        <div class="bt-row"><span>Total Paid</span><strong>${inr(calc.paid)}</strong></div>
        <div class="bt-row"><span>Balance Due</span><strong style="color:${calc.balanceDue > 0 ? '#b42318' : '#065f46'}">${inr(calc.balanceDue)}</strong></div>
      `;
    }
    if ($('pbTerms')) {
      $('pbTerms').textContent = s.billTerms || 'Terms: Goods once sold can be exchanged as per showroom policy with original bill & HUID intact. Subject to Motihari jurisdiction.';
    }

    // Role-Aware Billing Summary Card + Saved Bills Register (in Billing tab)
    const priv = Boolean(ctx().state.privileged);
    const curUser = ctx().state.admin || {};
    const todayIst = istDateOf(Date.now());
    const monthPrefix = todayIst.slice(0, 7);

    // Extra defence-in-depth alongside Postgres RLS: staff sees only own bills
    const scopedInvoices = getScopedInvoices();
    renderRecentBillsSidebar(scopedInvoices);
    updateEditBanner();

    if ($('billStaffFilter') && priv) {
      const curSf = $('billStaffFilter').value;
      const actors = Array.from(new Set(scopedInvoices.map((b) => b.billed_by_staff_id || b.created_by).filter(Boolean)));
      $('billStaffFilter').innerHTML = `<option value="">All Staff (${actors.length})</option>` +
        actors.map((id) => `<option value="${esc(id)}" ${curSf === id ? 'selected' : ''}>${esc(id)}</option>`).join('');
    }
    const staffFilterVal = priv ? ($('billStaffFilter')?.value || '') : '';
    const exactDateVal = $('billArchiveDate')?.value || '';
    const periodRows = scopedInvoices.filter((b) => {
      const dt = String(b.invoice_date || '').slice(0, 10);
      if (exactDateVal) {
        if (dt !== exactDateVal) return false;
      } else {
        if (billPeriod === 'today' && dt !== todayIst) return false;
        if (billPeriod === 'archive' && dt >= todayIst) return false;
        if (billPeriod === 'month' && !dt.startsWith(monthPrefix)) return false;
      }
      if (staffFilterVal && (b.billed_by_staff_id || b.created_by || '') !== staffFilterVal) return false;
      return true;
    });

    const todayScoped = scopedInvoices.filter((b) => String(b.invoice_date || '').slice(0, 10) === todayIst && (!staffFilterVal || (b.billed_by_staff_id || b.created_by || '') === staffFilterVal));
    const todayAmt = todayScoped.reduce((a, b) => a + Number(b.grand_total || 0), 0);
    const totalAmt = periodRows.reduce((a, b) => a + Number(b.grand_total || 0), 0);
    const totalPaidAmt = periodRows.reduce((a, b) => a + Number(b.amount_paid || 0), 0);
    const totalBalAmt = periodRows.reduce((a, b) => a + Number(b.balance_due || 0), 0);
    const totalNetWt = periodRows.reduce((a, b) => a + Number(b.total_net_wt || (Array.isArray(b.items) ? b.items.reduce((x, it) => x + Number(it.netWt ?? it.wt ?? 0), 0) : 0)), 0);

    if ($('billTabSummaryTitle')) {
      $('billTabSummaryTitle').textContent = priv
        ? 'Showroom Total Billing Summary (All Staff)'
        : `My Billing Summary — ${curUser.staffId || curUser.fullName || 'Staff'}`;
    }
    if ($('billTabSummarySub')) {
      $('billTabSummarySub').textContent = priv
        ? 'Total bills cut by all staff & showroom total sales. Select any staff or period below.'
        : 'Aapne jitne bills kate hain aur total kitne ki sale ki hai — sirf aapke bills yahan dikhte hain (RLS secured).';
    }
    if ($('btKpiTodayLbl')) $('btKpiTodayLbl').textContent = priv ? 'Today' : 'My Today';
    if ($('btKpiTodayVal')) $('btKpiTodayVal').textContent = inr(todayAmt);
    if ($('btKpiTodayCnt')) $('btKpiTodayCnt').textContent = `(${todayScoped.length})`;
    const pLbl = exactDateVal ? exactDateVal : billPeriod === 'today' ? 'Today' : billPeriod === 'archive' ? 'Archive' : billPeriod === 'month' ? 'Month' : 'Total';
    if ($('btKpiTotalLbl')) $('btKpiTotalLbl').textContent = priv ? pLbl : `My ${pLbl}`;
    if ($('btKpiTotalVal')) $('btKpiTotalVal').textContent = inr(totalAmt);
    if ($('btKpiTotalCnt')) $('btKpiTotalCnt').textContent = `(${periodRows.length} · ${totalNetWt.toFixed(1)}g)`;
    if ($('btKpiCollectedVal')) $('btKpiCollectedVal').textContent = inr(totalPaidAmt);
    if ($('btKpiPendingVal')) $('btKpiPendingVal').textContent = `Due: ${inr(totalBalAmt)}`;

    if ($('btStaffBreakdownBar')) {
      if (priv) {
        const stMap = {};
        periodRows.forEach((b) => {
          const k = b.billed_by_staff_id || b.created_by || 'STAFF';
          if (!stMap[k]) stMap[k] = { cnt: 0, sum: 0 };
          stMap[k].cnt += 1;
          stMap[k].sum += Number(b.grand_total || 0);
        });
        $('btStaffBreakdownBar').innerHTML = Object.entries(stMap)
          .sort((a, b) => b[1].sum - a[1].sum)
          .map(([k, v]) => `<span class="stat-chip">👤 ${esc(k)}: <strong>${v.cnt} bill${v.cnt === 1 ? '' : 's'}</strong> · ${inr(v.sum)}</span>`).join('') ||
          '<span class="stat-chip">No bills in this period yet.</span>';
      } else {
        const pm = paymentModeSum(periodRows);
        $('btStaffBreakdownBar').innerHTML = [
          `Cash: <strong>${inr(pm.cash)}</strong>`,
          `UPI: <strong>${inr(pm.upi)}</strong>`,
          `Card: <strong>${inr(pm.card)}</strong>`,
          `Bank: <strong>${inr(pm.bank)}</strong>`
        ].map((t) => `<span class="stat-chip">${t}</span>`).join('');
      }
    }

    const bq = ($('billSearch')?.value || '').trim().toLowerCase();
    const filteredInvs = periodRows.filter((b) => !bq || `${b.invoice_no} ${b.customer_name} ${b.customer_phone} ${b.billed_by_staff_id} ${b.created_by} ${b.salesperson}`.toLowerCase().includes(bq));
    if ($('savedBillsSummary')) {
      $('savedBillsSummary').textContent = priv
        ? `Showing ${filteredInvs.length} bill${filteredInvs.length === 1 ? '' : 's'} · Total ${inr(totalAmt)} · Expand any row to see items added.`
        : `Showing ${filteredInvs.length} of your bill${filteredInvs.length === 1 ? '' : 's'} · Your Total ${inr(totalAmt)} · Expand any row to see items.`;
    }
    if ($('savedBillsBody')) {
      $('savedBillsEmpty').hidden = filteredInvs.length > 0;
      const tLbl = { tax_invoice: 'TAX INV', estimate: 'ESTIMATE', advance: 'ADVANCE' };
      $('savedBillsBody').innerHTML = filteredInvs.map((b) => {
        const cnt = Array.isArray(b.items) ? b.items.length : 0;
        const gst = Number(b.cgst_amount || 0) + Number(b.sgst_amount || 0) + Number(b.igst_amount || 0);
        const waMsg = `Namaste ${b.customer_name} ji! Thank you for shopping at Yamuna Prasad Krishna Kumar Jewellers, Motihari.\nBill No: ${b.invoice_no} (${b.invoice_date})\nItems: ${cnt}\nGrand Total: ${inr(b.grand_total)}\nPaid: ${inr(b.amount_paid)}\nBalance: ${inr(b.balance_due)}\nBilled By: ${b.billed_by_staff_id || b.created_by || 'Staff'}`;
        return `
          <tr>
            <td><strong>${esc(b.invoice_no)}</strong><br><span class="tier-badge tier-normal">${tLbl[b.bill_type] || 'TAX INV'}</span></td>
            <td style="font-size:.75rem;white-space:nowrap">${esc(formatIstDateTime(b.created_at || b.invoice_date))}</td>
            <td>${esc(b.customer_name)}<br><small>${esc(b.customer_phone)}</small></td>
            <td><strong>${esc(b.billed_by_staff_id || b.created_by || '—')}</strong>${b.salesperson ? `<br><small>${esc(b.salesperson)}</small>` : ''}</td>
            <td style="min-width:190px">${renderBillItemsMini(b)}</td>
            <td>${inr(b.taxable_value)}<br><small>GST: ${inr(gst)}</small></td>
            <td><strong>${inr(b.grand_total)}</strong></td>
            <td>Paid: ${inr(b.amount_paid)}<br><small style="color:${Number(b.balance_due) > 0 ? '#b42318' : '#065f46'}">Bal: ${inr(b.balance_due)}</small></td>
            <td style="display:flex;flex-direction:column;gap:4px">
              <button type="button" class="btn btn-outline btn-sm" data-bill-load="${esc(b.id)}">View/Print</button>
              ${b.customer_phone ? `<a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="${waLink(b.customer_phone, waMsg)}">WhatsApp</a>` : ''}
              ${priv ? `<button type="button" class="btn btn-danger btn-sm" data-bill-del="${esc(b.id)}">Del</button>` : ''}
            </td>
          </tr>
        `;
      }).join('');
    }
  }

  function loadBillIntoBuilder(inv, forEdit = false) {
    if (!inv) return;
    if (activeAfterPrintHandler) {
      window.removeEventListener('afterprint', activeAfterPrintHandler);
      activeAfterPrintHandler = null;
    }
    editingInvoiceId = forEdit ? (inv.id || '') : '';
    isViewingSavedBill = true;
    billNoManualEdit = true;
    savedBillLocked = !forEdit;
    if ($('billNo')) $('billNo').readOnly = forEdit;
    const sBtn = $('saveBillBtn');
    if (sBtn) {
      sBtn.disabled = !forEdit;
      sBtn.textContent = forEdit
        ? `💾 Update Bill (${inv.invoice_no || 'Bill'})`
        : `✓ Viewing Saved (${inv.invoice_no || 'Bill'})`;
    }
    $('billType').value = inv.bill_type || 'tax_invoice';
    $('billNo').value = inv.invoice_no || '';
    $('billDate').value = inv.invoice_date || todayStr();
    $('billCustName').value = inv.customer_name || '';
    $('billCustPhone').value = inv.customer_phone || '';
    $('billCustAddr').value = inv.customer_address || '';
    $('billCustGstin').value = inv.customer_gstin || '';
    if ($('billCustPan')) $('billCustPan').value = inv.customer_pan || '';
    if ($('billSalesperson')) $('billSalesperson').value = inv.salesperson || inv.billed_by_staff_id || '';
    if ($('billPos')) $('billPos').value = `${inv.place_of_supply || '10-Bihar'}|${inv.is_interstate ? 'inter' : 'intra'}`;
    if ($('billOverallDisc')) $('billOverallDisc').value = Number(inv.discount_amount) || 0;
    if ($('billNote')) $('billNote').value = inv.note || '';
    billRows = (Array.isArray(inv.items) && inv.items.length ? inv.items : []).map((it) => ({
      _touched: true,
      stockId: it.stockId || '',
      stockCode: it.stockCode || '',
      desc: it.desc || 'Jewellery',
      hsn: it.hsn || '7113',
      purityKey: it.purityKey || '22k',
      purity: it.purity || '22K (916)',
      huid: it.huid || '',
      grossWt: Number(it.grossWt ?? it.wt ?? 0),
      lessWt: Number(it.lessWt ?? 0),
      rate: Number(it.rate || 0),
      makingType: it.makingType || 'pct',
      makingVal: Number(it.makingVal ?? it.makingPct ?? 10),
      stone: Number(it.stone || 0),
      huidFee: Number(it.huidFee || 0),
      disc: Number(it.disc || 0)
    }));
    if (billRows.length === 0) addBillRow();
    exRows = Array.isArray(inv.exchange_items) ? inv.exchange_items.map((x) => ({
      desc: x.desc || 'Old Gold', purityKey: x.purityKey || '22k',
      grossWt: Number(x.grossWt || 0), stoneDed: Number(x.stoneDed || 0), meltPct: Number(x.meltPct ?? 5)
    })) : [];
    const sp = inv.payment_split && typeof inv.payment_split === 'object' ? inv.payment_split : {};
    $('payCash').value = Number(sp.cash || 0);
    $('payUpi').value = Number(sp.upi || 0);
    $('payCard').value = Number(sp.card || 0);
    $('payBank').value = Number(sp.bank || 0);
    $('payAdvance').value = Number(sp.advance || 0);
    if (!Object.values(sp).some((v) => Number(v) > 0) && Number(inv.amount_paid) > 0) {
      $('payCash').value = Number(inv.amount_paid);
    }
    // Jump to Billing tab → New Bill view
    document.querySelector('[data-tab="billing"]')?.click();
    switchBillingSubView('new');
    renderBill();
    if (forEdit) {
      $('editingBillBanner')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      $('billCustName')?.focus();
      ctx().toast(`✎ Editing ${inv.invoice_no} — changes will update this bill in place (no duplicate)!`);
    } else {
      if ($('billPreviewDetails')) $('billPreviewDetails').open = true;
      $('printableBill')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      ctx().toast(`Loaded bill ${inv.invoice_no} — ready to view or print!`);
    }
  }

  function resetBlankBill(silent = false) {
    if (activeAfterPrintHandler) {
      window.removeEventListener('afterprint', activeAfterPrintHandler);
      activeAfterPrintHandler = null;
    }
    editingInvoiceId = '';
    isViewingSavedBill = false;
    billNoManualEdit = false;
    savedBillLocked = false;
    if ($('billNo')) $('billNo').readOnly = false;
    if ($('editingBillBanner')) $('editingBillBanner').hidden = true;
    const sBtn = $('saveBillBtn');
    if (sBtn) {
      sBtn.disabled = false;
      sBtn.textContent = '💾 Save Bill to Cloud';
    }
    const t = $('billType')?.value || 'tax_invoice';
    if ($('billNo')) $('billNo').value = nextInvoiceNumber(t);
    if ($('billDate')) $('billDate').value = todayStr();
    ['billCustName', 'billCustPhone', 'billCustAddr', 'billCustGstin', 'billCustPan', 'billNote', 'billUdhaarDue'].forEach((id) => { if ($(id)) $(id).value = ''; });
    ['payCash', 'payUpi', 'payCard', 'payBank', 'payAdvance', 'billOverallDisc'].forEach((id) => { if ($(id)) $(id).value = 0; });
    if ($('billPostUdhaar')) $('billPostUdhaar').checked = false;
    if ($('custLookupBadge')) $('custLookupBadge').hidden = true;
    billRows = [];
    exRows = [];
    addBillRow(null, false);
    if (!silent) {
      $('billCustName')?.focus();
      ctx().toast('Ready for a new bill!');
    }
  }

  /* -------------------------------------------------------------------------
     Event Bindings
     ------------------------------------------------------------------------- */
  function bindEvents() {
    $('invSearch')?.addEventListener('input', renderInventory);
    $('openStockCheckBtn')?.addEventListener('click', () => {
      $('stockCheckCard').hidden = !$('stockCheckCard').hidden;
    });
    $('closeQrModal')?.addEventListener('click', () => { $('qrModal').hidden = true; });

    $('invPhotoFile')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      const pv = $('invPhotoPreview');
      if (!pv) return;
      if (!f) { pv.hidden = true; pv.removeAttribute('src'); return; }
      pv.src = URL.createObjectURL(f);
      pv.hidden = false;
    });

    $('invForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('invForm').querySelector('button[type="submit"]');
      const orig = btn?.textContent || '+ Add Stock Item';
      if (btn) { btn.disabled = true; btn.textContent = 'Uploading...'; }
      try {
        let photoUrl = '';
        const file = $('invPhotoFile')?.files?.[0];
        if (file && typeof ctx().compressImage === 'function') {
          const compressed = await ctx().compressImage(file, 1000, 0.82);
          const up = await ctx().api('/api/admin/upload', {
            method: 'POST',
            body: JSON.stringify({ dataUrl: compressed })
          });
          photoUrl = up.url || '';
        }
        await ctx().api('/api/admin/inventory', {
          method: 'POST',
          body: JSON.stringify({
            itemCode: $('invCode').value.trim(),
            title: $('invTitle').value.trim(),
            category: $('invCategory').value,
            purityKey: $('invPurityKey').value,
            purity: $('invPurityKey').options[$('invPurityKey').selectedIndex].text,
            grossWeight: Number($('invGrossWt').value) || 0,
            netWeight: Number($('invNetWt').value) || 0,
            huid: $('invHuid').value.trim(),
            status: $('invStatus').value,
            addedDate: $('invAddedDate').value || todayStr(),
            photoUrl,
            note: $('invNote').value.trim()
          })
        });
        $('invForm').reset();
        if ($('invPhotoPreview')) { $('invPhotoPreview').hidden = true; $('invPhotoPreview').removeAttribute('src'); }
        $('invAddedDate').value = todayStr();
        await ctx().loadOverview();
        ctx().toast('Inventory item & photo saved to cloud!');
      } catch (err) { ctx().toast(err.message, true); }
      finally { if (btn) { btn.disabled = false; btn.textContent = orig; } }
    });

    $('invBody')?.addEventListener('change', async (e) => {
      const sel = e.target.closest('[data-inv-status]');
      if (!sel) return;
      try {
        await ctx().api(`/api/admin/inventory/${encodeURIComponent(sel.dataset.invStatus)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: sel.value })
        });
        await ctx().loadOverview();
        ctx().toast('Stock status updated!');
      } catch (err) { ctx().toast(err.message, true); }
    });

    $('invBody')?.addEventListener('click', async (e) => {
      const qr = e.target.closest('[data-inv-qr]');
      if (qr) {
        const it = (ctx().state.inventory || []).find((x) => x.id === qr.dataset.invQr);
        if (it) openQrTag(it);
        return;
      }
      const del = e.target.closest('[data-inv-del]');
      if (del && confirm('Remove this inventory item?')) {
        try {
          await ctx().api(`/api/admin/inventory/${encodeURIComponent(del.dataset.invDel)}`, { method: 'DELETE' });
          await ctx().loadOverview();
          ctx().toast('Inventory item deleted.');
        } catch (err) { ctx().toast(err.message, true); }
      }
    });

    $('stockCheckForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await ctx().api('/api/admin/stock-checks', {
          method: 'POST',
          body: JSON.stringify({
            checkDate: $('scDate').value || todayStr(),
            systemCount: Number($('scSysCount').value) || 0,
            physicalCount: Number($('scPhysCount').value) || 0,
            note: $('scNote').value.trim()
          })
        });
        $('scNote').value = '';
        await ctx().loadOverview();
        ctx().toast('Daily stock matching report saved!');
      } catch (err) { ctx().toast(err.message, true); }
    });

    $('ledgerForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await ctx().api('/api/admin/ledger', {
          method: 'POST',
          body: JSON.stringify({
            customerName: $('ldName').value.trim(),
            phone: $('ldPhone').value.trim(),
            billRef: $('ldBillRef').value.trim(),
            totalAmount: Number($('ldTotal').value) || 0,
            paidAmount: Number($('ldPaid').value) || 0,
            dueDate: $('ldDue').value || null,
            note: $('ldNote').value.trim()
          })
        });
        $('ledgerForm').reset();
        await ctx().loadOverview();
        ctx().toast('Udhaar entry saved!');
      } catch (err) { ctx().toast(err.message, true); }
    });

    // Khatabook Sub-Tab Switcher (Khata Book | Daily Cashbook | Custom Orders)
    document.querySelectorAll('[data-kview]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const v = btn.dataset.kview || 'khata';
        document.querySelectorAll('[data-kview]').forEach((x) => x.classList.toggle('active', x.dataset.kview === v));
        if ($('khataViewMain')) $('khataViewMain').hidden = v !== 'khata';
        if ($('khataViewCashbook')) $('khataViewCashbook').hidden = v !== 'cashbook';
        if ($('khataViewOrders')) $('khataViewOrders').hidden = v !== 'orders';
        if (v === 'cashbook') {
          if ($('cbDate') && !$('cbDate').value) $('cbDate').value = istDateOf(Date.now());
          renderCashbook();
        }
      });
    });

    document.querySelectorAll('#kbFilterPills .b-pill').forEach((p) => {
      p.addEventListener('click', () => {
        kbFilter = p.dataset.kbf || 'all';
        document.querySelectorAll('#kbFilterPills .b-pill').forEach((x) => x.classList.toggle('active', x.dataset.kbf === kbFilter));
        renderLedgerAndOrders();
      });
    });
    $('kbSearch')?.addEventListener('input', renderLedgerAndOrders);

    $('ledgerBody')?.addEventListener('click', async (e) => {
      const vw = e.target.closest('[data-ld-view]');
      if (vw) {
        selectedKhataId = selectedKhataId === vw.dataset.ldView ? '' : vw.dataset.ldView;
        renderLedgerAndOrders();
        if (selectedKhataId) $('khataDetailPanel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return;
      }
      const gave = e.target.closest('[data-ld-gave]');
      if (gave) {
        if (ledgerPayBusy) return;
        const amt = Number(prompt('Udhaar Diye (Amount ₹):') || 0);
        if (amt <= 0) return;
        const note = prompt('Note / Item details (optional):', 'New Udhaar') || 'New Udhaar';
        ledgerPayBusy = true;
        gave.disabled = true;
        try {
          await ctx().api(`/api/admin/ledger/${encodeURIComponent(gave.dataset.ldGave)}`, {
            method: 'PATCH', body: JSON.stringify({ addCharge: amt, paymentNote: note })
          });
          selectedKhataId = gave.dataset.ldGave;
          await ctx().loadOverview();
          ctx().toast(`− Diye: Added ${inr(amt)} Udhaar!`);
        } catch (err) { ctx().toast(err.message, true); }
        finally { ledgerPayBusy = false; gave.disabled = false; }
        return;
      }
      const pay = e.target.closest('[data-ld-pay]');
      if (pay) {
        if (ledgerPayBusy) return;
        const amt = Number(prompt('Jama Mile (Payment received ₹):') || 0);
        if (amt <= 0) return;
        const note = prompt('Payment note (Cash/UPI/etc.):', 'Showroom collection') || 'Showroom collection';
        ledgerPayBusy = true;
        pay.disabled = true;
        try {
          await ctx().api(`/api/admin/ledger/${encodeURIComponent(pay.dataset.ldPay)}`, {
            method: 'PATCH', body: JSON.stringify({ addPayment: amt, paymentNote: note })
          });
          selectedKhataId = pay.dataset.ldPay;
          await ctx().loadOverview();
          ctx().toast(`+ Mile: Recorded ${inr(amt)} payment!`);
        } catch (err) { ctx().toast(err.message, true); }
        finally { ledgerPayBusy = false; pay.disabled = false; }
        return;
      }
      const del = e.target.closest('[data-ld-del]');
      if (del && confirm('Delete this customer khata entry?')) {
        try {
          await ctx().api(`/api/admin/ledger/${encodeURIComponent(del.dataset.ldDel)}`, { method: 'DELETE' });
          if (selectedKhataId === del.dataset.ldDel) selectedKhataId = '';
          await ctx().loadOverview();
          ctx().toast('Khata entry deleted.');
        } catch (err) { ctx().toast(err.message, true); }
      }
    });

    $('khataDetailPanel')?.addEventListener('click', async (e) => {
      if (e.target.closest('#closeKhataStmtBtn')) { selectedKhataId = ''; renderLedgerAndOrders(); return; }
      if (e.target.closest('#printKhataStmtBtn')) {
        document.body.classList.remove('printing-zreport');
        document.body.classList.add('printing-statement');
        window.print();
        setTimeout(() => document.body.classList.remove('printing-statement'), 1200);
        return;
      }
      const gave = e.target.closest('[data-ld-gave]');
      if (gave) { document.querySelector(`#ledgerBody [data-ld-gave="${gave.dataset.ldGave}"]`)?.click(); return; }
      const pay = e.target.closest('[data-ld-pay]');
      if (pay) { document.querySelector(`#ledgerBody [data-ld-pay="${pay.dataset.ldPay}"]`)?.click(); }
    });

    // Daily Cashbook Events
    $('cbFilterDate')?.addEventListener('change', renderCashbook);
    $('cbShowAllBtn')?.addEventListener('click', () => { if ($('cbFilterDate')) $('cbFilterDate').value = ''; renderCashbook(); });
    $('cashbookForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await ctx().api('/api/admin/cashbook', {
          method: 'POST',
          body: JSON.stringify({
            entryType: $('cbType').value,
            amount: Number($('cbAmount').value) || 0,
            entryDate: $('cbDate').value || istDateOf(Date.now()),
            category: $('cbCategory').value,
            paymentMode: $('cbMode').value,
            partyName: $('cbParty').value.trim(),
            note: $('cbNote').value.trim()
          })
        });
        $('cashbookForm').reset();
        if ($('cbDate')) $('cbDate').value = istDateOf(Date.now());
        await ctx().loadOverview();
        ctx().toast('Cashbook entry saved!');
      } catch (err) { ctx().toast(err.message, true); }
    });
    $('cashbookBody')?.addEventListener('click', async (e) => {
      const del = e.target.closest('[data-cb-del]');
      if (del && confirm('Delete this cashbook entry?')) {
        try {
          await ctx().api(`/api/admin/cashbook/${encodeURIComponent(del.dataset.cbDel)}`, { method: 'DELETE' });
          await ctx().loadOverview();
          ctx().toast('Cashbook entry deleted.');
        } catch (err) { ctx().toast(err.message, true); }
      }
    });

    // Archive date & Owner Clear Demo Bills
    $('billArchiveDate')?.addEventListener('change', updateBillComputedUI);
    $('clearDemoBillsBtn')?.addEventListener('click', async () => {
      const modeAns = prompt('Type "OLD" to clear only bills BEFORE today, OR "ALL" to clear ALL demo bills (testing cleanup):', 'OLD');
      if (!modeAns) return;
      const m = modeAns.trim().toUpperCase();
      if (m !== 'OLD' && m !== 'ALL') { ctx().toast('Cancelled — type OLD or ALL.', true); return; }
      const confirmAns = prompt(`⚠ ${m === 'ALL' ? 'This will DELETE ALL bills!' : 'This will DELETE all bills before today!'}\nType DELETE in capitals to confirm:`);
      if (String(confirmAns || '').trim().toUpperCase() !== 'DELETE') { ctx().toast('Cancelled safely — no bills deleted.'); return; }
      try {
        const res = await ctx().api('/api/admin/invoices/clear-demo', {
          method: 'POST', body: JSON.stringify({ mode: m === 'ALL' ? 'all' : 'before_today', confirm: 'DELETE' })
        });
        await ctx().loadOverview();
        ctx().toast(`Cleared ${res.deletedCount || 0} demo bills (logged in Owner Audit Alerts)!`);
      } catch (err) { ctx().toast(err.message, true); }
    });

    $('coForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await ctx().api('/api/admin/custom-orders', {
          method: 'POST',
          body: JSON.stringify({
            customerName: $('coName').value.trim(),
            phone: $('coPhone').value.trim(),
            designDesc: $('coDesc').value.trim(),
            purityKey: $('coPurityKey').value,
            purity: $('coPurityKey').options[$('coPurityKey').selectedIndex].text,
            estWeight: Number($('coWeight').value) || 0,
            rateMode: $('coRateMode').value,
            lockedRate: Number($('coLockedRate').value) || 0,
            estTotal: Number($('coEstTotal').value) || 0,
            advancePaid: Number($('coAdvance').value) || 0,
            deliveryDate: $('coDelivery').value || null
          })
        });
        $('coForm').reset();
        await ctx().loadOverview();
        ctx().toast('Custom order saved!');
      } catch (err) { ctx().toast(err.message, true); }
    });

    $('coBody')?.addEventListener('change', async (e) => {
      const sel = e.target.closest('[data-co-status]');
      if (!sel) return;
      try {
        await ctx().api(`/api/admin/custom-orders/${encodeURIComponent(sel.dataset.coStatus)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: sel.value })
        });
        await ctx().loadOverview();
        ctx().toast('Order status updated!');
      } catch (err) { ctx().toast(err.message, true); }
    });

    $('coBody')?.addEventListener('click', async (e) => {
      const del = e.target.closest('[data-co-del]');
      if (del && confirm('Delete this custom order?')) {
        try {
          await ctx().api(`/api/admin/custom-orders/${encodeURIComponent(del.dataset.coDel)}`, { method: 'DELETE' });
          await ctx().loadOverview();
          ctx().toast('Custom order deleted.');
        } catch (err) { ctx().toast(err.message, true); }
      }
    });

    $('gstConfigForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await ctx().api('/api/admin/settings', {
          method: 'PUT',
          body: JSON.stringify({
            gstin: $('gstGstin').value.trim(),
            shopStateCode: $('gstStateCode').value.trim(),
            invoicePrefix: $('gstPrefix').value.trim(),
            metalGstPct: Number($('gstMetalPct').value) || 3,
            makingGstPct: Number($('gstMakingPct').value) || 5,
            huidChargeDefault: Number($('gstHuidFee').value) || 0,
            billTerms: $('gstTerms').value.trim(),
            separateMakingGst: $('gstSeparate').checked
          })
        });
        await ctx().loadOverview();
        ctx().toast('Editable GST settings & bill terms saved!');
      } catch (err) { ctx().toast(err.message, true); }
    });

    $('addBillRowBtn')?.addEventListener('click', () => {
      if (!canRunAddAction()) return;
      unlockSaveBillBtn();
      addBillRow();
    });
    $('newBlankBillBtn')?.addEventListener('click', () => resetBlankBill(false));
    $('cancelEditBillBtn')?.addEventListener('click', () => resetBlankBill(false));
    $('brsViewAllBtn')?.addEventListener('click', () => switchBillingSubView('saved'));
    $('recentBillsList')?.addEventListener('click', (e) => {
      const ed = e.target.closest('[data-brs-edit]');
      if (ed) {
        const inv = (ctx().state.invoices || []).find((x) => x.id === ed.dataset.brsEdit);
        loadBillIntoBuilder(inv, true);
        return;
      }
      const pr = e.target.closest('[data-brs-print]');
      if (pr) {
        const inv = (ctx().state.invoices || []).find((x) => x.id === pr.dataset.brsPrint);
        loadBillIntoBuilder(inv, false);
      }
    });
    $('addFromStockBtn')?.addEventListener('click', () => {
      if (!canRunAddAction()) return;
      const id = $('billStockPick')?.value;
      if (!id) { ctx().toast('Select a stock item first.', true); return; }
      const it = (ctx().state.inventory || []).find((x) => x.id === id);
      if (!it) return;
      if (billRows.some((r) => r.stockId && r.stockId === it.id)) {
        ctx().toast(`⚠ ${it.item_code} is already added in this bill!`, true);
        return;
      }
      unlockSaveBillBtn();
      const pk = it.purity_key === 'silver' ? 'silver925' : (['24k', '22k', '18k'].includes(it.purity_key) ? it.purity_key : '22k');
      addBillRow({
        stockId: it.id,
        stockCode: it.item_code,
        desc: it.title,
        hsn: it.category === 'coin' ? '7118' : (it.purity_key === 'silver' ? '7114' : '7113'),
        purityKey: pk,
        purity: it.purity || (PURITY_OPTS.find((p) => p.key === pk)?.label || '22K (916)'),
        huid: it.huid || '',
        grossWt: Number(it.gross_weight || it.net_weight || 0),
        lessWt: Math.max(0, Number(it.gross_weight || 0) - Number(it.net_weight || 0))
      });
      $('billStockPick').value = '';
      ctx().toast(`Added ${it.item_code} from live stock!`);
    });
    $('addExRowBtn')?.addEventListener('click', () => {
      if (!canRunAddAction()) return;
      unlockSaveBillBtn();
      addExRow();
    });

    $('quickPresetAdd')?.addEventListener('change', (e) => {
      const val = e.target.value;
      if (!val) return;
      const p = findPreset(val);
      e.target.value = '';
      if (!p) return;
      addBillRow({
        desc: p.name,
        purityKey: p.purityKey,
        hsn: p.hsn,
        grossWt: 0,
        lessWt: 0
      }, true);
      ctx().toast(`Added "${p.name}" (${p.purityKey.toUpperCase()}) — enter Gross Weight & press Enter!`);
    });

    $('billItemsBody')?.addEventListener('input', (e) => {
      const inp = e.target.closest('[data-br]');
      if (!inp || inp.tagName === 'SELECT') return;
      const idx = Number(inp.dataset.br);
      const k = inp.dataset.k;
      billRows[idx]._touched = true;
      billRows[idx][k] = ['grossWt', 'lessWt', 'rate', 'makingVal', 'stone', 'huidFee', 'disc'].includes(k) ? Number(inp.value) || 0 : inp.value;
      // Auto-set purity/HSN/rate when user picks a jewellery preset from datalist!
      if (k === 'desc') {
        const preset = findPreset(inp.value);
        if (preset) {
          billRows[idx].purityKey = preset.purityKey;
          billRows[idx].purity = PURITY_OPTS.find((p) => p.key === preset.purityKey)?.label || preset.purityKey;
          billRows[idx].hsn = preset.hsn;
          billRows[idx].rate = rateForPurity(preset.purityKey);
          const pSel = document.querySelector(`[data-br="${idx}"][data-k="purityKey"]`);
          const hSel = document.querySelector(`[data-br="${idx}"][data-k="hsn"]`);
          const rInp = document.querySelector(`[data-br="${idx}"][data-k="rate"]`);
          if (pSel) pSel.value = preset.purityKey;
          if (hSel) hSel.value = preset.hsn;
          if (rInp) rInp.value = billRows[idx].rate;
        }
      }
      updateBillComputedUI(); // ZERO focus loss — cursor NEVER jumps!
    });
    $('billItemsBody')?.addEventListener('change', (e) => {
      const sel = e.target.closest('select[data-br]');
      if (!sel) return;
      const idx = Number(sel.dataset.br);
      const k = sel.dataset.k;
      billRows[idx]._touched = true;
      billRows[idx][k] = sel.value;
      if (k === 'purityKey') {
        const opt = PURITY_OPTS.find((p) => p.key === sel.value);
        billRows[idx].purity = opt ? opt.label : sel.value;
        billRows[idx].rate = rateForPurity(sel.value);
        if (sel.value.includes('silver')) billRows[idx].hsn = '7114';
        const rInp = document.querySelector(`[data-br="${idx}"][data-k="rate"]`);
        const hSel = document.querySelector(`[data-br="${idx}"][data-k="hsn"]`);
        if (rInp) rInp.value = billRows[idx].rate;
        if (hSel) hSel.value = billRows[idx].hsn;
      }
      updateBillComputedUI();
    });
    // Tally / Marg-style smooth ENTER key navigation inside Item Cart!
    $('billItemsBody')?.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const el = e.target.closest('[data-br]');
      if (!el) return;
      e.preventDefault();
      const idx = Number(el.dataset.br);
      const k = el.dataset.k;
      const pos = ITEM_FIELD_ORDER.indexOf(k);
      if (pos >= 0 && pos < ITEM_FIELD_ORDER.length - 1) {
        const nextKey = ITEM_FIELD_ORDER[pos + 1];
        const nextEl = document.querySelector(`[data-br="${idx}"][data-k="${nextKey}"]`);
        if (nextEl) { nextEl.focus(); if (nextEl.select) nextEl.select(); }
      } else if (idx < billRows.length - 1) {
        const nextRowEl = document.querySelector(`[data-br="${idx + 1}"][data-k="desc"]`);
        nextRowEl?.focus();
      } else {
        addBillRow(null, true);
      }
    });
    // Smooth ENTER navigation from Customer fields straight into Item #1!
    const CUST_ENTER_ORDER = ['billCustName', 'billCustPhone', 'billCustPan', 'billCustAddr'];
    CUST_ENTER_ORDER.forEach((id, i) => {
      $(id)?.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (i < CUST_ENTER_ORDER.length - 1) $(CUST_ENTER_ORDER[i + 1])?.focus();
        else document.querySelector('[data-br="0"][data-k="desc"]')?.focus();
      });
    });

    $('billItemsBody')?.addEventListener('click', (e) => {
      const del = e.target.closest('[data-br-del]');
      if (del) { billRows.splice(Number(del.dataset.brDel), 1); renderBill(); }
    });

    $('billExWrap')?.addEventListener('input', (e) => {
      const inp = e.target.closest('[data-ex]');
      if (!inp || inp.tagName === 'SELECT') return;
      const idx = Number(inp.dataset.ex);
      const k = inp.dataset.k;
      exRows[idx][k] = ['grossWt', 'stoneDed', 'meltPct'].includes(k) ? Number(inp.value) || 0 : inp.value;
      updateBillComputedUI();
    });
    $('billExWrap')?.addEventListener('change', (e) => {
      const sel = e.target.closest('select[data-ex]');
      if (!sel) return;
      exRows[Number(sel.dataset.ex)][sel.dataset.k] = sel.value;
      updateBillComputedUI();
    });
    $('billExWrap')?.addEventListener('click', (e) => {
      const del = e.target.closest('[data-ex-del]');
      if (del) { exRows.splice(Number(del.dataset.exDel), 1); renderBill(); }
    });

    $('billNo')?.addEventListener('input', () => { billNoManualEdit = true; updateBillComputedUI(); });
    $('billType')?.addEventListener('change', () => {
      if (editingInvoiceId) { updateBillComputedUI(); return; }
      isViewingSavedBill = false;
      billNoManualEdit = false;
      $('billNo').value = nextInvoiceNumber($('billType').value);
      updateBillComputedUI();
    });
    ['billDate', 'billPos', 'billCustName', 'billCustPhone', 'billCustPan', 'billCustGstin', 'billSalesperson', 'billCustAddr',
      'billOverallDisc', 'billNote', 'billAutoRound', 'payCash', 'payUpi', 'payCard', 'payBank', 'payAdvance',
      'gstMetalPct', 'gstMakingPct', 'gstSeparate'].forEach((id) => {
      $(id)?.addEventListener('input', updateBillComputedUI);
      $(id)?.addEventListener('change', updateBillComputedUI);
    });
    $('billSearch')?.addEventListener('input', updateBillComputedUI);

    $('ownStaffQuickPills')?.addEventListener('click', (e) => {
      const pill = e.target.closest('[data-own-quick-staff]');
      if (!pill) return;
      const val = pill.dataset.ownQuickStaff || '';
      if ($('ownBillStaffFilter')) $('ownBillStaffFilter').value = val;
      selectedOwnerStaff = val;
      renderOwnerBillingReport();
      if (val) $('ownStaffDetailPanel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });

    $('fillFullCashBtn')?.addEventListener('click', () => {
      const c = computeBill();
      ['payUpi', 'payCard', 'payBank', 'payAdvance'].forEach((id) => { $(id).value = 0; });
      $('payCash').value = Math.round(c.grandTotal);
      updateBillComputedUI();
    });
    $('fillFullUpiBtn')?.addEventListener('click', () => {
      const c = computeBill();
      ['payCash', 'payCard', 'payBank', 'payAdvance'].forEach((id) => { $(id).value = 0; });
      $('payUpi').value = Math.round(c.grandTotal);
      updateBillComputedUI();
    });

    // Single shared auto-save engine: GUARANTEES every bill saves to cloud EXACTLY ONCE
    // and supports in-place PATCH updates when editing from Recent Bills (zero duplicate!)
    async function ensureBillSavedOnce(trigger = 'manual') {
      const isEditMode = Boolean(editingInvoiceId);
      if (savedBillLocked && !isEditMode) return { ok: true, alreadySaved: true, updated: false };
      if (isSavingBill) {
        ctx().toast('Saving bill to cloud... please wait a second.', true);
        return { ok: false };
      }
      const calc = computeBill();
      const custName = $('billCustName').value.trim();
      const hasValue = calc.grandTotal > 0 || calc.netSum > 0 || calc.exCredit > 0;
      if (!custName) {
        ctx().toast('Pehle Customer Name daalein — bill auto-save karke print/share hoga!', true);
        $('billCustName')?.focus();
        return { ok: false };
      }
      if (!hasValue) {
        ctx().toast('Pehle kam se kam 1 item ka Weight / amount daalein!', true);
        return { ok: false };
      }
      const curInvNo = $('billNo').value.trim();
      if (!isEditMode) {
        if (curInvNo && (ctx().state.invoices || []).some((x) => x.invoice_no === curInvNo)) {
          savedBillLocked = true;
          isViewingSavedBill = true;
          const btn = $('saveBillBtn');
          if (btn) { btn.disabled = true; btn.textContent = `✓ Saved (${curInvNo})`; }
          return { ok: true, alreadySaved: true, updated: false };
        }
        const fp = billFingerprint(calc);
        if (fp === lastSavedBillFingerprint && Date.now() - lastSavedBillAt < 300000) {
          savedBillLocked = true;
          isViewingSavedBill = true;
          ctx().toast('Ye bill pehle hi cloud mein save ho chuka hai (duplicate blocked)!', true);
          return { ok: true, alreadySaved: true, updated: false };
        }
      }

      isSavingBill = true;
      const markStockIds = !isEditMode && $('billMarkSold')?.checked ? calc.lines.map((l) => l.stockId).filter(Boolean) : [];
      const btn = $('saveBillBtn');
      const orig = isEditMode ? `💾 Update Bill (${curInvNo})` : '💾 Save Bill to Cloud';
      if (btn) { btn.disabled = true; btn.textContent = isEditMode ? 'Updating Bill...' : 'Saving to Cloud...'; }
      try {
        const endpoint = isEditMode
          ? `/api/admin/invoices/${encodeURIComponent(editingInvoiceId)}`
          : '/api/admin/invoices';
        const res = await ctx().api(endpoint, {
          method: isEditMode ? 'PATCH' : 'POST',
          body: JSON.stringify({
            billType: calc.billType,
            invoiceNo: curInvNo,
            invoiceDate: $('billDate').value || todayStr(),
            placeOfSupply: calc.placeOfSupply,
            isInterstate: calc.isInterstate,
            customerName: custName,
            customerPhone: $('billCustPhone').value.trim(),
            customerAddress: $('billCustAddr').value.trim(),
            customerGstin: $('billCustGstin').value.trim(),
            customerPan: $('billCustPan')?.value.trim() || '',
            salesperson: $('billSalesperson')?.value.trim() || '',
            items: calc.lines,
            exchangeItems: calc.exComputed,
            exchangeCredit: calc.exCredit,
            exchangeNote: calc.exComputed.map((x) => `${x.desc} ${x.netWt.toFixed(2)}g`).join(', '),
            discountAmount: calc.overallDisc,
            hallmarkTotal: calc.huidFeeSum,
            roundOff: calc.roundOff,
            totalGrossWt: calc.grossSum,
            totalNetWt: calc.netSum,
            metalGstPct: calc.metalGstPct,
            makingGstPct: calc.makingGstPct,
            separateMakingGst: calc.separate,
            taxableValue: calc.taxableTotal,
            cgstAmount: calc.cgst,
            sgstAmount: calc.sgst,
            igstAmount: calc.igst,
            grandTotal: calc.grandTotal,
            amountPaid: calc.paid,
            balanceDue: calc.balanceDue,
            paymentMode: calc.paymentMode,
            paymentSplit: calc.paymentSplit,
            note: $('billNote')?.value.trim() || '',
            termsText: ctx().state.settings?.billTerms || '',
            markStockIds,
            postUdhaar: !isEditMode && Boolean($('billPostUdhaar')?.checked),
            udhaarDueDate: $('billUdhaarDue')?.value || null
          })
        });
        const savedNo = res.invoice?.invoice_no || curInvNo;
        if (savedNo && $('billNo')) $('billNo').value = savedNo;
        if (!isEditMode) {
          lastSavedBillFingerprint = billFingerprint(calc);
          lastSavedBillAt = Date.now();
        }
        savedBillLocked = true;
        isViewingSavedBill = true;
        await ctx().loadOverview();
        updateBillComputedUI();
        const extra = [];
        if (res.stockMarkedSold?.length) extra.push(`${res.stockMarkedSold.length} stock SOLD`);
        if (res.linkedLedgerId) extra.push('Udhaar added');
        if (btn) { btn.disabled = true; btn.textContent = isEditMode ? `✓ Updated (${savedNo})` : `✓ Auto-Saved (${savedNo})`; }
        const msgAction = isEditMode ? 'updated (no duplicate!)' : (trigger === 'manual' ? 'saved & form reset for next bill!' : 'auto-saved (sirf 1 baar)!');
        ctx().toast(`✓ Bill ${savedNo} ${msgAction}${extra.length ? ' · ' + extra.join(' · ') : ''}`);
        return { ok: true, alreadySaved: false, updated: isEditMode, invoiceNo: savedNo };
      } catch (err) {
        if (btn) { btn.disabled = false; btn.textContent = orig; }
        ctx().toast(err.message, true);
        return { ok: false };
      } finally {
        isSavingBill = false;
      }
    }

    function printAndAutoReset(isThermal, shouldReset) {
      if (activeAfterPrintHandler) {
        window.removeEventListener('afterprint', activeAfterPrintHandler);
        activeAfterPrintHandler = null;
      }
      document.body.classList.remove('printing-zreport', 'printing-statement');
      if (isThermal) $('printableBill')?.classList.add('bill-thermal');
      else $('printableBill')?.classList.remove('bill-thermal');
      if ($('billPreviewDetails')) $('billPreviewDetails').open = true;

      activeAfterPrintHandler = () => {
        activeAfterPrintHandler = null;
        if (isThermal) $('printableBill')?.classList.remove('bill-thermal');
        if (shouldReset) resetBlankBill(true);
      };
      window.addEventListener('afterprint', activeAfterPrintHandler, { once: true });
      setTimeout(() => window.print(), 80);
    }

    $('printBillBtn')?.addEventListener('click', async () => {
      const sv = await ensureBillSavedOnce('print');
      if (!sv.ok) return;
      printAndAutoReset(false, !sv.alreadySaved);
    });
    $('printThermalBtn')?.addEventListener('click', async () => {
      const sv = await ensureBillSavedOnce('thermal');
      if (!sv.ok) return;
      printAndAutoReset(true, !sv.alreadySaved);
    });
    $('waBillShareBtn')?.addEventListener('click', async () => {
      const ph = $('billCustPhone')?.value || '';
      if (!digits(ph)) { ctx().toast('Enter customer 10-digit mobile number to send on WhatsApp.', true); return; }
      const c = computeBill();
      const nm = $('billCustName')?.value || 'Valued Customer';
      const sv = await ensureBillSavedOnce('whatsapp');
      if (!sv.ok) return;
      const finalNo = sv.invoiceNo || $('billNo').value;
      const finalDate = $('billDate').value;
      const msg = `Namaste ${nm} ji! Yamuna Prasad Krishna Kumar Jewellers (Motihari)\n` +
        `Bill No: ${finalNo} (${finalDate})\n` +
        `Items: ${c.lines.length} | Net Wt: ${c.netSum.toFixed(2)} g\n` +
        `Taxable: ${inr(c.taxableTotal)} | GST: ${inr(c.gstTotal)}\n` +
        (c.exCredit > 0 ? `Old Exchange: −${inr(c.exCredit)}\n` : '') +
        `Grand Total: ${inr(c.grandTotal)}\nPaid: ${inr(c.paid)} | Balance: ${inr(c.balanceDue)}\nDhanyawad!`;
      window.open(waLink(ph, msg), '_blank', 'noopener');
      if (!sv.alreadySaved) resetBlankBill(true);
    });

    $('saveBillBtn')?.addEventListener('click', async () => {
      if (savedBillLocked && !editingInvoiceId) {
        ctx().toast('Ye bill pehle hi cloud mein saved hai! Naye bill ke liye "+ New Blank Bill" dabayein.', true);
        return;
      }
      const sv = await ensureBillSavedOnce('manual');
      if (sv.ok && !sv.alreadySaved) resetBlankBill(true);
    });

    ['ownBillFrom', 'ownBillTo', 'ownBillStaffFilter', 'ownBillTypeFilter'].forEach((id) => {
      $(id)?.addEventListener('change', () => {
        if (id === 'ownBillStaffFilter') selectedOwnerStaff = $('ownBillStaffFilter').value || '';
        renderOwnerBillingReport();
      });
    });
    $('exportSalesCsvBtn')?.addEventListener('click', exportOwnerSalesCsv);
    $('ownStaffSalesBody')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-own-staff-detail]');
      if (!btn) return;
      const k = btn.dataset.ownStaffDetail;
      selectedOwnerStaff = selectedOwnerStaff === k ? '' : k;
      renderOwnerBillingReport();
      if (selectedOwnerStaff) $('ownStaffDetailPanel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    $('ownStaffDetailPanel')?.addEventListener('click', (e) => {
      if (e.target.closest('#closeStaffDetailBtn')) {
        selectedOwnerStaff = '';
        renderOwnerBillingReport();
        return;
      }
      const rp = e.target.closest('[data-own-reprint]');
      if (!rp) return;
      const inv = (ctx().state.invoices || []).find((x) => x.id === rp.dataset.ownReprint);
      loadBillIntoBuilder(inv);
    });
    $('ownBillsBody')?.addEventListener('click', (e) => {
      const rp = e.target.closest('[data-own-reprint]');
      if (!rp) return;
      const inv = (ctx().state.invoices || []).find((x) => x.id === rp.dataset.ownReprint);
      loadBillIntoBuilder(inv);
    });
    document.querySelectorAll('#billPeriodPills .b-pill').forEach((p) => {
      p.addEventListener('click', () => {
        billPeriod = p.dataset.bp || 'today';
        if ($('billArchiveDate')) $('billArchiveDate').value = '';
        document.querySelectorAll('#billPeriodPills .b-pill').forEach((x) => x.classList.toggle('active', x.dataset.bp === billPeriod));
        updateBillComputedUI();
      });
    });
    $('billStaffFilter')?.addEventListener('change', updateBillComputedUI);
    $('billShowQr')?.addEventListener('change', updateBillComputedUI);

    // 1. Repeat Customer Auto-Fill Lookup (by last 10 mobile digits)
    function lookupRepeatCustomer(autoFillEmpty = true) {
      const badge = $('custLookupBadge');
      if (!badge) return;
      const d = digits($('billCustPhone')?.value || '').slice(-10);
      if (d.length < 10) { badge.hidden = true; return; }
      const st = ctx().state;
      const matchPhone = (p) => digits(p).slice(-10) === d;
      const invs = (st.invoices || []).filter((x) => matchPhone(x.customer_phone));
      const led = (st.ledger || []).filter((x) => matchPhone(x.phone));
      const cos = (st.customOrders || []).filter((x) => matchPhone(x.phone));
      const bks = (st.bookings || []).filter((x) => matchPhone(x.phone));
      const latestInv = invs[0];
      const latestLed = led[0];
      const latestCo = cos[0];
      const latestBk = bks[0];
      if (!latestInv && !latestLed && !latestCo && !latestBk) { badge.hidden = true; return; }

      const foundName = latestInv?.customer_name || latestLed?.customer_name || latestCo?.customer_name || latestBk?.name || '';
      const foundAddr = latestInv?.customer_address || '';
      const foundPan = latestInv?.customer_pan || '';
      const foundGstin = latestInv?.customer_gstin || '';
      const prevTotal = invs.reduce((s, x) => s + Number(x.grand_total || 0), 0);
      const dueBal = led.reduce((s, x) => s + Math.max(0, Number(x.total_amount || 0) - Number(x.paid_amount || 0)), 0);

      if (autoFillEmpty) {
        if (!$('billCustName').value.trim() && foundName) $('billCustName').value = foundName;
        if (!$('billCustAddr').value.trim() && foundAddr) $('billCustAddr').value = foundAddr;
        if ($('billCustPan') && !$('billCustPan').value.trim() && foundPan) $('billCustPan').value = foundPan;
        if ($('billCustGstin') && !$('billCustGstin').value.trim() && foundGstin) $('billCustGstin').value = foundGstin;
      }

      badge.className = 'cust-lookup-badge' + (dueBal > 0 ? ' has-due' : '');
      badge.hidden = false;
      badge.innerHTML = `
        <span>★ <strong>Repeat Customer:</strong> ${esc(foundName)} · ${invs.length} bill${invs.length === 1 ? '' : 's'} (${inr(prevTotal)})${dueBal > 0 ? ` · <strong>Pending Udhaar: ${inr(dueBal)}</strong>` : ' · No Udhaar Due'}${cos.length ? ` · ${cos.length} custom order` : ''}</span>
        <button type="button" class="btn btn-outline btn-sm" id="applyCustAutofillBtn" style="color:var(--emerald);border-color:var(--line)">Auto-Fill Details</button>
      `;
      $('applyCustAutofillBtn')?.addEventListener('click', () => {
        if (foundName) $('billCustName').value = foundName;
        if (foundAddr) $('billCustAddr').value = foundAddr;
        if ($('billCustPan') && foundPan) $('billCustPan').value = foundPan;
        if ($('billCustGstin') && foundGstin) $('billCustGstin').value = foundGstin;
        renderBill();
        ctx().toast(`Auto-filled ${foundName}'s saved details!`);
      });
    }
    $('billCustPhone')?.addEventListener('input', () => lookupRepeatCustomer(true));
    $('billCustPhone')?.addEventListener('blur', () => lookupRepeatCustomer(true));

    // 2. QR / Barcode Scanner Box (parses YPKK|CODE|... or raw item code / HUID)
    $('billScanInput')?.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const raw = $('billScanInput').value.trim();
      if (!raw) return;
      const parts = raw.includes('|') ? raw.split('|') : [raw];
      const code = (parts[0].toUpperCase() === 'YPKK' && parts[1] ? parts[1] : parts[0]).trim().toUpperCase();
      const inv = ctx().state.inventory || [];
      const item = inv.find((x) => String(x.item_code || '').toUpperCase() === code) ||
        inv.find((x) => x.huid && String(x.huid).toUpperCase() === code);
      $('billScanInput').value = '';
      if (!item) {
        ctx().toast(`Stock item "${code}" not found in inventory.`, true);
        return;
      }
      if (item.status !== 'in_stock') {
        ctx().toast(`⚠ "${item.item_code}" status is "${item.status.toUpperCase()}" (not in stock)!`, true);
        return;
      }
      if (billRows.some((r) => r.stockId && r.stockId === item.id)) {
        ctx().toast(`⚠ ${item.item_code} is already added in this bill!`, true);
        return;
      }
      unlockSaveBillBtn();
      const pk = item.purity_key === 'silver' ? 'silver925' : (['24k', '22k', '18k'].includes(item.purity_key) ? item.purity_key : '22k');
      addBillRow({
        stockId: item.id,
        stockCode: item.item_code,
        desc: item.title,
        hsn: item.category === 'coin' ? '7118' : (item.purity_key === 'silver' ? '7114' : '7113'),
        purityKey: pk,
        purity: item.purity || (PURITY_OPTS.find((p) => p.key === pk)?.label || '22K (916)'),
        huid: item.huid || '',
        grossWt: Number(item.gross_weight || item.net_weight || 0),
        lessWt: Math.max(0, Number(item.gross_weight || 0) - Number(item.net_weight || 0))
      });
      ctx().toast(`📷 Scanned & added ${item.item_code} (${item.title})!`);
    });

    // 3. Day-End Cash Drawer Closing / Z-Report
    function computeZReport() {
      const targetDate = $('zcDate')?.value || istDateOf(Date.now());
      const st = ctx().state;
      const priv = Boolean(st.privileged);
      const curUser = st.admin || {};
      const all = (st.invoices || []).filter((b) => {
        const dt = String(b.invoice_date || '').slice(0, 10);
        if (dt !== targetDate) return false;
        if ((b.bill_type || 'tax_invoice') === 'estimate') return false;
        if (!priv) {
          return (b.billed_by_user_id && b.billed_by_user_id === curUser.userId) ||
            (b.billed_by_staff_id && b.billed_by_staff_id === curUser.staffId) ||
            (b.billed_by_email && b.billed_by_email === curUser.email);
        }
        return true;
      });
      const pm = paymentModeSum(all);
      const sales = all.reduce((s, b) => s + Number(b.grand_total || 0), 0);
      const exTotal = all.reduce((s, b) => s + Number(b.exchange_credit || 0), 0);
      const udhaarTotal = all.reduce((s, b) => s + Number(b.balance_due || 0), 0);
      const opening = Math.max(0, Number($('zcOpening')?.value) || 0);
      const expense = Math.max(0, Number($('zcExpense')?.value) || 0);
      const actual = Math.max(0, Number($('zcActual')?.value) || 0);
      const expectedCash = Math.max(0, opening + pm.cash - expense);
      const variance = actual - expectedCash;
      return { targetDate, priv, scopeName: priv ? 'All Showroom Counters' : (curUser.staffId || 'Staff'), count: all.length, sales, pm, exTotal, udhaarTotal, opening, expense, actual, expectedCash, variance };
    }

    function renderZReport() {
      if (!$('zcTiles')) return;
      const z = computeZReport();
      if ($('zcSubtitle')) $('zcSubtitle').textContent = `Date: ${z.targetDate} · Scope: ${z.scopeName} · ${z.count} bill${z.count === 1 ? '' : 's'} (Estimates excluded)`;
      $('zcTiles').innerHTML = [
        ['Opening Cash', inr(z.opening), ''],
        ['Cash Sales (+)', inr(z.pm.cash), ''],
        ['Cash Out / Exp (−)', inr(z.expense), ''],
        ['Expected Drawer Cash', inr(z.expectedCash), 'zreport-tile--accent'],
        ['UPI Sales', inr(z.pm.upi), ''],
        ['Card Sales', inr(z.pm.card), ''],
        ['Bank / RTGS', inr(z.pm.bank), ''],
        ['Advance Adjusted', inr(z.pm.advance), ''],
        ['Old Exchange', inr(z.exTotal), ''],
        ['Pending / Udhaar', inr(z.udhaarTotal), ''],
        ['Total Billing', inr(z.sales), 'zreport-tile--accent']
      ].map(([l, v, cls]) => `<div class="zreport-tile ${cls}"><span>${l}</span><strong>${v}</strong></div>`).join('');

      const vl = $('zcVarianceLine');
      if (vl) {
        if (z.actual === 0 && z.expectedCash > 0) {
          vl.style.background = '#f1f5f9'; vl.style.color = '#334155';
          vl.textContent = `Enter Actual Counted Cash above to check drawer match (Expected: ${inr(z.expectedCash)}).`;
        } else if (z.variance === 0) {
          vl.style.background = '#d1fae5'; vl.style.color = '#065f46';
          vl.textContent = `✓ CASH DRAWER MATCHED EXACTLY! Counted: ${inr(z.actual)} = Expected: ${inr(z.expectedCash)}`;
        } else if (z.variance < 0) {
          vl.style.background = '#fee2e2'; vl.style.color = '#991b1b';
          vl.textContent = `⚠ CASH SHORT: −${inr(Math.abs(z.variance))} (Counted ${inr(z.actual)} vs Expected ${inr(z.expectedCash)})`;
        } else {
          vl.style.background = '#dbeafe'; vl.style.color = '#1e40af';
          vl.textContent = `ℹ CASH OVER: +${inr(z.variance)} (Counted ${inr(z.actual)} vs Expected ${inr(z.expectedCash)})`;
        }
      }
    }

    function switchBillingSubView(view) {
      document.querySelectorAll('.bill-subtab').forEach((b) => b.classList.toggle('active', b.dataset.bview === view));
      if ($('billViewNew')) $('billViewNew').hidden = view !== 'new';
      if ($('billViewSaved')) $('billViewSaved').hidden = view !== 'saved';
      if ($('dayCloseCard')) $('dayCloseCard').hidden = view !== 'dayclose';
      if ($('billPreviewDetails')) $('billPreviewDetails').hidden = view !== 'new';
      if (view === 'dayclose') {
        if ($('zcDate') && !$('zcDate').value) $('zcDate').value = istDateOf(Date.now());
        renderZReport();
      }
      if (view === 'saved') updateBillComputedUI();
    }
    document.querySelectorAll('.bill-subtab').forEach((btn) => {
      btn.addEventListener('click', () => switchBillingSubView(btn.dataset.bview || 'new'));
    });
    $('closeDayCloseBtn')?.addEventListener('click', () => switchBillingSubView('new'));
    ['zcDate', 'zcOpening', 'zcExpense', 'zcActual', 'zcNote'].forEach((id) => {
      $(id)?.addEventListener('input', renderZReport);
      $(id)?.addEventListener('change', renderZReport);
    });
    $('printZReportBtn')?.addEventListener('click', () => {
      renderZReport();
      document.body.classList.add('printing-zreport');
      window.print();
      setTimeout(() => document.body.classList.remove('printing-zreport'), 1200);
    });
    $('waZReportBtn')?.addEventListener('click', () => {
      const z = computeZReport();
      const ownerWa = ctx().state.settings?.phoneWa || '919939212560';
      const note = $('zcNote')?.value.trim() || '';
      const msg = `🧮 Day-End Closing (Z-Report) — ${z.targetDate}\n` +
        `Yamuna Prasad Krishna Kumar Jewellers (${z.scopeName})\n` +
        `Bills: ${z.count} | Total Billing: ${inr(z.sales)}\n` +
        `Cash Sales: ${inr(z.pm.cash)} | UPI: ${inr(z.pm.upi)} | Card: ${inr(z.pm.card)} | Bank: ${inr(z.pm.bank)}\n` +
        `Old Exchange: ${inr(z.exTotal)} | Pending Udhaar: ${inr(z.udhaarTotal)}\n` +
        `Opening Cash: ${inr(z.opening)} | Cash Out: ${inr(z.expense)}\n` +
        `Expected Cash: ${inr(z.expectedCash)} | Counted: ${inr(z.actual)} | Diff: ${z.variance >= 0 ? '+' : '−'}${inr(Math.abs(z.variance))}` +
        (note ? `\nNote: ${note}` : '');
      window.open(waLink(ownerWa, msg), '_blank', 'noopener');
    });
    $('refreshAdminLiveBtn')?.addEventListener('click', () => fetchAdminLiveRates(true));
    $('applyLiveRatesBtn')?.addEventListener('click', () => {
      const pg = adminLiveRates?.perGram;
      if (!pg?.g24) { ctx().toast('Live rate load ho raha hai — 2 second baad try karein.', true); return; }
      if ($('rateGold24')) $('rateGold24').value = Math.round(pg.g24);
      if ($('rateGold22')) $('rateGold22').value = Math.round(pg.g22);
      if ($('rateGold18')) $('rateGold18').value = Math.round(pg.g18);
      if ($('rateSilver925')) $('rateSilver925').value = Math.max(1, Math.round(pg.s925 || 133));
      ctx().toast(`✓ Filled live Patna/IBJA rates (22K ₹${Math.round(pg.g22)}/g)! Now click "Publish Live Rates" to save.`);
    });
    ['audStaffFilter', 'audDateFilter', 'audEntityFilter', 'audAlertsOnly'].forEach((id) => {
      $(id)?.addEventListener('change', renderFilteredOwnerAudit);
    });

    $('createStaffForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await ctx().api('/api/admin/staff', {
          method: 'POST',
          body: JSON.stringify({
            fullName: $('stFullName').value.trim(),
            staffId: $('stStaffId').value.trim(),
            role: $('stRole').value,
            email: $('stEmail').value.trim(),
            password: $('stPassword').value
          })
        });
        $('createStaffForm').reset();
        await ctx().loadOverview();
        ctx().toast('Staff account created! Share only their Staff ID & password privately.');
      } catch (err) { ctx().toast(err.message, true); }
    });

    $('staffBody')?.addEventListener('click', async (e) => {
      const rst = e.target.closest('[data-st-reset]');
      if (rst) {
        const pw = prompt('Enter new password (min 8 characters):');
        if (!pw || pw.length < 8) return;
        try {
          await ctx().api(`/api/admin/staff/${encodeURIComponent(rst.dataset.stReset)}`, {
            method: 'PATCH', body: JSON.stringify({ newPassword: pw })
          });
          ctx().toast('Staff password reset successfully!');
        } catch (err) { ctx().toast(err.message, true); }
        return;
      }
      const tog = e.target.closest('[data-st-toggle]');
      if (tog) {
        const active = tog.dataset.cur !== 'true';
        if (!confirm(`${active ? 'Enable' : 'Disable'} this staff account?`)) return;
        try {
          await ctx().api(`/api/admin/staff/${encodeURIComponent(tog.dataset.stToggle)}`, {
            method: 'PATCH', body: JSON.stringify({ isActive: active })
          });
          await ctx().loadOverview();
          ctx().toast(active ? 'Staff account enabled!' : 'Staff account disabled & blocked!');
        } catch (err) { ctx().toast(err.message, true); }
      }
    });

    $('savedBillsBody')?.addEventListener('click', async (e) => {
      const load = e.target.closest('[data-bill-load]');
      if (load) {
        const inv = (ctx().state.invoices || []).find((x) => x.id === load.dataset.billLoad);
        loadBillIntoBuilder(inv);
        return;
      }
      const del = e.target.closest('[data-bill-del]');
      if (del && confirm('Delete saved invoice? (Owner action — logged as alert!)')) {
        try {
          await ctx().api(`/api/admin/invoices/${encodeURIComponent(del.dataset.billDel)}`, { method: 'DELETE' });
          await ctx().loadOverview();
          ctx().toast('Invoice deleted & logged in alerts.');
        } catch (err) { ctx().toast(err.message, true); }
      }
    });
  }

  let adminLiveRates = null;

  function fmtCompactInr(n) {
    const v = Number(n) || 0;
    if (v >= 100000) return `₹${(v / 100000).toFixed(1)}L`;
    if (v >= 1000) return `₹${(v / 1000).toFixed(1)}k`;
    return `₹${Math.round(v)}`;
  }

  function renderGoldTrendSvg(containerId, badgeId, hist) {
    const box = $(containerId);
    if (!box) return;
    const pts = Array.isArray(hist) && hist.length >= 2 ? hist : [];
    if (!pts.length) {
      box.innerHTML = `<p style="font-size:.82rem;color:var(--muted);text-align:center;margin:0">Loading 14-day IBJA gold history...</p>`;
      return;
    }
    const vals = pts.map((p) => Number(p.g22) || 0);
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const span = Math.max(10, maxV - minV);
    const W = 420, H = 165, padL = 16, padR = 16, padT = 22, padB = 28;
    const xOf = (i) => padL + (i / (pts.length - 1)) * (W - padL - padR);
    const yOf = (v) => padT + (1 - (v - minV) / span) * (H - padT - padB);
    const linePts = pts.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.g22).toFixed(1)}`).join(' ');
    const areaPts = `${padL},${H - padB} ${linePts} ${xOf(pts.length - 1).toFixed(1)},${H - padB}`;
    const first = vals[0], last = vals[vals.length - 1];
    const diff = last - first;
    if ($(badgeId)) {
      $(badgeId).textContent = `${diff >= 0 ? '▲ +' : '▼ −'}₹${Math.abs(diff)}/g`;
      $(badgeId).style.color = diff >= 0 ? '#065f46' : '#b91c1c';
    }
    box.innerHTML = `
      <svg class="svg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="14 day 22K gold price trend">
        <defs>
          <linearGradient id="goldArea_${containerId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#B38A37" stop-opacity="0.34" />
            <stop offset="100%" stop-color="#B38A37" stop-opacity="0.02" />
          </linearGradient>
        </defs>
        <line x1="${padL}" y1="${H - padB}" x2="${W - padR}" y2="${H - padB}" stroke="#D5D0C5" stroke-width="1" />
        <polygon points="${areaPts}" fill="url(#goldArea_${containerId})" />
        <polyline points="${linePts}" fill="none" stroke="#002E21" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" />
        ${pts.map((p, i) => (i === 0 || i === pts.length - 1 || i === Math.floor(pts.length / 2))
          ? `<circle cx="${xOf(i).toFixed(1)}" cy="${yOf(p.g22).toFixed(1)}" r="4" fill="#B38A37" stroke="#fff" stroke-width="1.5" />
             <text x="${xOf(i).toFixed(1)}" y="${(yOf(p.g22) - 8).toFixed(1)}" text-anchor="${i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle'}" font-size="10.5" font-weight="700" fill="#002E21">₹${p.g22.toLocaleString('en-IN')}</text>
             <text x="${xOf(i).toFixed(1)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle'}" font-size="10" fill="#6b7280">${esc(p.date)}</text>`
          : '').join('')}
      </svg>
      <div style="display:flex;justify-content:space-between;font-size:.73rem;color:var(--muted);margin-top:4px">
        <span>14d Low: <strong>${inr(minV)}/g</strong></span>
        <span>14d High: <strong>${inr(maxV)}/g</strong></span>
        <span>Latest IBJA 22K: <strong>${inr(last)}/g</strong></span>
      </div>
    `;
  }

  function renderAdminCharts() {
    const allInvs = Array.isArray(ctx().state.invoices) ? ctx().state.invoices : [];
    const todayIst = istDateOf(Date.now());

    // 1. 7-Day Sales Bar Chart
    const salesBox = $('chartSales7d');
    if (salesBox) {
      const days = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(Date.now() - i * 86400000 + 5.5 * 3600000);
        const iso = d.toISOString().split('T')[0];
        const lbl = d.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' });
        const dayBills = allInvs.filter((b) => String(b.invoice_date || '').slice(0, 10) === iso);
        const total = dayBills.reduce((s, b) => s + Number(b.grand_total || 0), 0);
        days.push({ iso, lbl, total, count: dayBills.length, isToday: i === 0 });
      }
      const sum7 = days.reduce((s, x) => s + x.total, 0);
      if ($('chartSales7dTotal')) $('chartSales7dTotal').textContent = inr(sum7);
      const maxS = Math.max(1000, ...days.map((d) => d.total));
      const W = 420, H = 175, padB = 34, padT = 26;
      const bw = 36, gap = (W - 32 - bw * 7) / 6;
      salesBox.innerHTML = `
        <svg class="svg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Last 7 days sales bar chart">
          <line x1="12" y1="${H - padB}" x2="${W - 12}" y2="${H - padB}" stroke="#D5D0C5" stroke-width="1" />
          ${days.map((d, i) => {
            const x = 16 + i * (bw + gap);
            const h = d.total > 0 ? Math.max(8, ((H - padB - padT) * d.total) / maxS) : 4;
            const y = H - padB - h;
            const fill = d.isToday ? '#B38A37' : '#0B4635';
            return `
              <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw}" height="${h.toFixed(1)}" rx="6" fill="${fill}" opacity="${d.total > 0 ? 1 : 0.2}" />
              <text x="${(x + bw / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#002E21">${d.total > 0 ? fmtCompactInr(d.total) : '—'}</text>
              <text x="${(x + bw / 2).toFixed(1)}" y="${H - 18}" text-anchor="middle" font-size="10.5" font-weight="${d.isToday ? '800' : '600'}" fill="${d.isToday ? '#7B5802' : '#404944'}">${d.isToday ? 'Today' : d.lbl}</text>
              <text x="${(x + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="9" fill="#6b7280">${d.count}b</text>
            `;
          }).join('')}
        </svg>
      `;
    }

    // 2. Payment Mode Donut Chart
    const payBox = $('chartPayDonut');
    if (payBox) {
      const m = paymentModeSum(allInvs);
      const due = allInvs.reduce((s, b) => s + Number(b.balance_due || 0), 0);
      if ($('chartPayCount')) $('chartPayCount').textContent = `${allInvs.length} bill${allInvs.length === 1 ? '' : 's'}`;
      const segs = [
        { lbl: 'Cash', val: m.cash, col: '#002E21' },
        { lbl: 'UPI', val: m.upi, col: '#B38A37' },
        { lbl: 'Card', val: m.card, col: '#18503E' },
        { lbl: 'Bank/RTGS', val: m.bank, col: '#3B82F6' },
        { lbl: 'Udhaar Due', val: due, col: '#B91C1C' }
      ].filter((s) => s.val > 0);
      const grand = segs.reduce((s, x) => s + x.val, 0);
      if (!grand) {
        payBox.innerHTML = `<p style="font-size:.82rem;color:var(--muted);text-align:center;margin:0">Abhi koi bill nahi bana — pehla bill banate hi Cash/UPI chart dikhega.</p>`;
      } else {
        const R = 52, C = 2 * Math.PI * R;
        let offset = 0;
        const arcs = segs.map((s) => {
          const frac = s.val / grand;
          const len = frac * C;
          const svg = `<circle cx="72" cy="72" r="${R}" fill="none" stroke="${s.col}" stroke-width="22" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 72 72)" />`;
          offset += len;
          return svg;
        }).join('');
        payBox.innerHTML = `
          <div class="donut-wrap">
            <svg width="144" height="144" viewBox="0 0 144 144" role="img" aria-label="Payment mode breakdown">
              <circle cx="72" cy="72" r="${R}" fill="none" stroke="#EAE6DD" stroke-width="22" />
              ${arcs}
              <text x="72" y="68" text-anchor="middle" font-size="10" fill="#6b7280" font-weight="700">TOTAL</text>
              <text x="72" y="84" text-anchor="middle" font-size="14" fill="#002E21" font-weight="800">${fmtCompactInr(grand)}</text>
            </svg>
            <div class="donut-legend">
              ${segs.map((s) => `
                <div class="dl-row">
                  <span class="dl-name"><span class="dl-dot" style="background:${s.col}"></span>${esc(s.lbl)}</span>
                  <span class="dl-val">${inr(s.val)} (${Math.round((s.val / grand) * 100)}%)</span>
                </div>
              `).join('')}
            </div>
          </div>
        `;
      }
    }

    // 3. Staff Sales Horizontal Bars
    const staffBox = $('chartStaffBars');
    if (staffBox) {
      const map = {};
      allInvs.forEach((b) => {
        const k = b.billed_by_staff_id || b.created_by || 'STAFF';
        if (!map[k]) map[k] = { k, sum: 0, cnt: 0 };
        map[k].sum += Number(b.grand_total || 0);
        map[k].cnt += 1;
      });
      const list = Object.values(map).sort((a, b) => b.sum - a.sum).slice(0, 6);
      if ($('chartStaffCount')) $('chartStaffCount').textContent = `${list.length} staff`;
      if (!list.length) {
        staffBox.innerHTML = `<p style="font-size:.82rem;color:var(--muted);text-align:center;margin:0">Staff billing bars pehle bill ke baad dikhenge.</p>`;
      } else {
        const maxSt = Math.max(1, list[0].sum);
        staffBox.innerHTML = `<div class="staff-bars">` + list.map((s) => `
          <div class="bar-h-row">
            <div class="bar-h-top">
              <span>${esc(s.k)} <small style="color:var(--muted)">(${s.cnt} bill${s.cnt === 1 ? '' : 's'})</small></span>
              <strong>${inr(s.sum)}</strong>
            </div>
            <div class="bar-h-track"><div class="bar-h-fill" style="width:${Math.max(4, Math.round((s.sum / maxSt) * 100))}%"></div></div>
          </div>
        `).join('') + `</div>`;
      }
    }

    // 4. 14-Day Gold Trend Chart (both Owner Dashboard & Live Rates tab!)
    const hist = adminLiveRates?.history14d || [];
    renderGoldTrendSvg('chartGoldTrend', 'chartGoldTrendDelta', hist);
    renderGoldTrendSvg('ratesTrendChart', 'ratesTrendBadge', hist);
  }

  function renderAdminRateCompare() {
    const wrap = $('adminLiveRateCompare');
    if (!wrap) return;
    const sr = ctx().state.rates || {};
    const lr = adminLiveRates;
    const patna = lr?.patnaRetail || null;
    const ibja = lr?.ibja || null;
    const pg = lr?.perGram || null;
    if ($('adminLiveRateSource')) {
      $('adminLiveRateSource').textContent = lr
        ? `Live Source: ${lr.source} · Updated ${lr.fetchedAtIst}`
        : 'Checking official IBJA & GoodReturns Patna retail rates...';
    }
    const fmt = (v) => (v > 0 ? `${inr(v)}/g` : '—');
    wrap.innerHTML = `
      <div class="rc-box rc-box--live">
        <h4>📍 Patna / Bihar Retail (Live)</h4>
        <div class="rc-line"><span>24K Gold (999)</span><strong>${fmt(patna?.g24 || pg?.g24)}</strong></div>
        <div class="rc-line"><span>22K Gold (916)</span><strong>${fmt(patna?.g22 || pg?.g22)}</strong></div>
        <div class="rc-line"><span>18K Gold (750)</span><strong>${fmt(patna?.g18 || pg?.g18)}</strong></div>
        <small>GoodReturns Patna — wahi rate jo customers online dekhte hain</small>
      </div>
      <div class="rc-box">
        <h4>🏛 IBJA Official Bullion (ex-GST)</h4>
        <div class="rc-line"><span>Gold 999 (24K)</span><strong>${fmt(ibja?.g24)}</strong></div>
        <div class="rc-line"><span>Gold 916 (22K)</span><strong>${fmt(ibja?.g22)}</strong></div>
        <div class="rc-line"><span>Gold 750 (18K)</span><strong>${fmt(ibja?.g18)}</strong></div>
        <div class="rc-line"><span>Silver 999</span><strong>${ibja?.s999 ? `₹${ibja.s999}/g` : '—'}</strong></div>
      </div>
      <div class="rc-box">
        <h4>🏪 Your Showroom Billing Rate</h4>
        <div class="rc-line"><span>24K Gold</span><strong>${fmt(sr.gold24)}</strong></div>
        <div class="rc-line"><span>22K Gold</span><strong>${fmt(sr.gold22)}</strong></div>
        <div class="rc-line"><span>18K Gold</span><strong>${fmt(sr.gold18)}</strong></div>
        <div class="rc-line"><span>925 Silver</span><strong>${fmt(sr.silver925)}</strong></div>
      </div>
    `;
    const warn = $('adminLiveRateWarn');
    if (warn && pg?.g22 && sr.gold22) {
      const diff = Math.abs(pg.g22 - sr.gold22);
      warn.hidden = false;
      if (diff >= 300) {
        warn.className = 'rc-warn';
        warn.innerHTML = `⚠ Aapka Showroom 22K rate (${inr(sr.gold22)}/g) aur Live Patna 22K rate (${inr(pg.g22)}/g) mein <strong>${inr(diff)}/g ka farq</strong> hai! Upar <strong>“⚡ Fill Today's Live Rate”</strong> dabakar turant update kar lo.`;
      } else {
        warn.className = 'rc-warn rc-ok';
        warn.innerHTML = `✓ Aapka Showroom 22K rate (${inr(sr.gold22)}/g) Live Market (${inr(pg.g22)}/g) ke bilkul aas-paas hai!`;
      }
    }
    renderGoldTrendSvg('chartGoldTrend', 'chartGoldTrendDelta', lr?.history14d || []);
    renderGoldTrendSvg('ratesTrendChart', 'ratesTrendBadge', lr?.history14d || []);
  }

  async function fetchAdminLiveRates(force = false) {
    const btn = $('refreshAdminLiveBtn');
    if (btn && force) { btn.disabled = true; btn.textContent = '↻ Checking...'; }
    try {
      const res = await fetch(`https://ovhlhegwufgbgslfravh.supabase.co/functions/v1/ypkk-api/api/live-rates${force ? '?refresh=1' : ''}`, { cache: force ? 'no-store' : 'default' });
      const data = await res.json();
      if (data?.ok) {
        adminLiveRates = data;
        renderAdminRateCompare();
      }
    } catch {}
    finally {
      if (btn && force) { btn.disabled = false; btn.textContent = '↻ Check Live'; }
    }
  }

  window.ypkkRenderModules = function () {
    syncGstForm();
    renderInventory();
    renderLedgerAndOrders();
    renderAuditAndStaff();
    renderAdminCharts();
    renderAdminRateCompare();
    renderBill();
    if (!adminLiveRates) fetchAdminLiveRates(false);
  };

  initDefaults();
  bindEvents();
})();
