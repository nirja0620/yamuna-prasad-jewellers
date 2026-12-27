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

  function initDefaults() {
    if ($('invAddedDate')) $('invAddedDate').value = todayStr();
    if ($('scDate')) $('scDate').value = todayStr();
    if ($('billDate')) $('billDate').value = todayStr();
    if (billRows.length === 0) addBillRow();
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
     2. Udhaar / Credit Ledger & Custom Orders
     ------------------------------------------------------------------------- */
  function renderLedgerAndOrders() {
    const st = ctx().state;
    const ledger = Array.isArray(st.ledger) ? st.ledger : [];
    const totalDue = ledger.reduce((s, e) => s + Math.max(0, Number(e.total_amount || 0) - Number(e.paid_amount || 0)), 0);
    if ($('ledgerSummaryLine')) {
      $('ledgerSummaryLine').textContent = `${ledger.length} accounts · Total Pending Udhaar: ${inr(totalDue)}`;
    }
    if ($('ledgerBody')) {
      $('ledgerEmpty').hidden = ledger.length > 0;
      $('ledgerBody').innerHTML = ledger.map((e) => {
        const bal = Math.max(0, Number(e.total_amount || 0) - Number(e.paid_amount || 0));
        const msg = `Namaste ${e.customer_name} ji, Yamuna Prasad Krishna Kumar Jewellers (Motihari) se reminder: aapka bill ${e.bill_ref || ''} ka pending balance ${inr(bal)} hai${e.due_date ? ` (due ${e.due_date})` : ''}. Dhanyawad!`;
        return `
          <tr>
            <td><strong>${esc(e.customer_name)}</strong><br><small>${esc(e.phone)}</small></td>
            <td>${esc(e.bill_ref || '—')}<br><small>${e.due_date ? `Due: ${esc(e.due_date)}` : ''}</small></td>
            <td>${inr(e.total_amount)}</td>
            <td>${inr(e.paid_amount)}</td>
            <td><strong style="color:${bal > 0 ? '#b42318' : '#065f46'}">${inr(bal)}</strong></td>
            <td><span class="pay-chip ${e.status === 'paid' ? 'pay-paid' : 'pay-pending'}">${esc(e.status)}</span></td>
            <td style="display:flex;flex-direction:column;gap:5px">
              ${bal > 0 ? `<button type="button" class="btn btn-emerald btn-sm" data-ld-pay="${esc(e.id)}">+ Payment</button>` : ''}
              ${bal > 0 ? `<a class="btn btn-wa btn-sm" target="_blank" rel="noopener" href="${waLink(e.phone, msg)}">WhatsApp</a>` : ''}
              <button type="button" class="btn btn-danger btn-sm" data-ld-del="${esc(e.id)}">Del</button>
            </td>
          </tr>
        `;
      }).join('');
    }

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
     3. Audit Log & Staff Roles
     ------------------------------------------------------------------------- */
  function renderAuditAndStaff() {
    const st = ctx().state;
    const logs = Array.isArray(st.auditLogs) ? st.auditLogs : [];
    if ($('auditBody')) {
      $('auditBody').innerHTML = logs.map((l) => `
        <tr>
          <td style="white-space:nowrap;font-size:.76rem">${new Date(l.created_at).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}</td>
          <td>${esc(l.actor_email)}<br><small>${esc(l.actor_role)}</small></td>
          <td><span class="stat-chip">${esc(l.action)}</span></td>
          <td>${esc(l.entity)}</td>
          <td>${esc(l.summary)}</td>
        </tr>
      `).join('') || '<tr><td colspan="5" style="text-align:center;color:var(--muted)">No audit history yet.</td></tr>';
    }
    const staff = Array.isArray(st.staff) ? st.staff : [];
    if ($('staffBody')) {
      $('staffBody').innerHTML = staff.map((s) => `
        <tr>
          <td><strong>${esc(s.email)}</strong></td>
          <td><span class="tier-badge tier-normal">${esc(s.role)}</span></td>
          <td>${new Date(s.created_at).toLocaleDateString('en-IN')}</td>
        </tr>
      `).join('') || '<tr><td colspan="3" style="color:var(--muted)">No staff records loaded.</td></tr>';
    }
  }

  /* -------------------------------------------------------------------------
     4. Printable GST Billing Builder
     ------------------------------------------------------------------------- */
  function syncGstForm() {
    const s = ctx().state.settings || {};
    if ($('gstGstin')) $('gstGstin').value = s.gstin || '';
    if ($('gstStateCode')) $('gstStateCode').value = s.shopStateCode || '10';
    if ($('gstPrefix')) $('gstPrefix').value = s.invoicePrefix || 'YPKK';
    if ($('gstMetalPct')) $('gstMetalPct').value = s.metalGstPct ?? 3;
    if ($('gstMakingPct')) $('gstMakingPct').value = s.makingGstPct ?? 5;
    if ($('gstSeparate')) $('gstSeparate').checked = Boolean(s.separateMakingGst);
    if ($('billNo') && !$('billNo').value) {
      $('billNo').value = `${s.invoicePrefix || 'YPKK'}-${new Date().getFullYear()}-${String((ctx().state.invoices?.length || 0) + 1).padStart(3, '0')}`;
    }
  }

  function addBillRow() {
    const r = ctx().state.rates || {};
    billRows.push({
      desc: '22K Gold Jewellery',
      hsn: '7113',
      purity: '22K (916)',
      huid: '',
      wt: 10,
      rate: Number(r.gold22) || 7195,
      makingPct: Number(r.defaultMaking) || 10,
      stone: 0
    });
    renderBill();
  }

  function computeBill() {
    const metalGstPct = Math.max(0, Number($('gstMetalPct')?.value) || 3);
    const makingGstPct = Math.max(0, Number($('gstMakingPct')?.value) || 5);
    const separate = Boolean($('gstSeparate')?.checked);
    const exCredit = Math.max(0, Number($('billExCredit')?.value) || 0);
    const paid = Math.max(0, Number($('billPaid')?.value) || 0);

    let metalSum = 0, makingSum = 0, stoneSum = 0;
    const lines = billRows.map((row) => {
      const metal = (Number(row.wt) || 0) * (Number(row.rate) || 0);
      const making = metal * ((Number(row.makingPct) || 0) / 100);
      const stone = Number(row.stone) || 0;
      const taxable = metal + making + stone;
      metalSum += metal; makingSum += making; stoneSum += stone;
      return { ...row, metal, making, stone, taxable };
    });
    const taxableTotal = metalSum + makingSum + stoneSum;
    const gstTotal = separate
      ? ((metalSum + stoneSum) * (metalGstPct / 100)) + (makingSum * (makingGstPct / 100))
      : taxableTotal * (metalGstPct / 100);
    const cgst = gstTotal / 2;
    const sgst = gstTotal / 2;
    const grandTotal = Math.max(0, Math.round(taxableTotal + gstTotal - exCredit));
    const balanceDue = Math.max(0, grandTotal - paid);
    return { lines, metalGstPct, makingGstPct, separate, taxableTotal, cgst, sgst, gstTotal, exCredit, grandTotal, paid, balanceDue };
  }

  function renderBill() {
    const calc = computeBill();
    const tbody = $('billItemsBody');
    if (tbody) {
      tbody.innerHTML = calc.lines.map((row, idx) => `
        <tr>
          <td><input type="text" data-br="${idx}" data-k="desc" value="${esc(row.desc)}" style="min-width:140px;padding:5px" /></td>
          <td><input type="text" data-br="${idx}" data-k="hsn" value="${esc(row.hsn)}" style="width:62px;padding:5px" /></td>
          <td><input type="text" data-br="${idx}" data-k="purity" value="${esc(row.purity)}" style="width:78px;padding:5px" /></td>
          <td><input type="text" data-br="${idx}" data-k="huid" value="${esc(row.huid)}" maxlength="12" style="width:76px;padding:5px" placeholder="HUID" /></td>
          <td><input type="number" step="0.01" data-br="${idx}" data-k="wt" value="${row.wt}" style="width:68px;padding:5px" /></td>
          <td><input type="number" data-br="${idx}" data-k="rate" value="${row.rate}" style="width:76px;padding:5px" /></td>
          <td><input type="number" step="0.5" data-br="${idx}" data-k="makingPct" value="${row.makingPct}" style="width:60px;padding:5px" /></td>
          <td><input type="number" data-br="${idx}" data-k="stone" value="${row.stone}" style="width:72px;padding:5px" /></td>
          <td><strong>${inr(row.taxable)}</strong></td>
          <td>${billRows.length > 1 ? `<button type="button" class="btn btn-danger btn-sm" data-br-del="${idx}">×</button>` : ''}</td>
        </tr>
      `).join('');
    }
    const s = ctx().state.settings || {};
    if ($('pbShopGst')) $('pbShopGst').textContent = `GSTIN: ${s.gstin || 'Unregistered / Editable'} · State Code: ${s.shopStateCode || '10'} (Bihar)`;
    if ($('pbMeta')) $('pbMeta').innerHTML = `No: <strong>${esc($('billNo')?.value)}</strong><br>Date: ${esc($('billDate')?.value)}<br>Mode: ${esc($('billPayMode')?.value)}`;
    if ($('pbCustomer')) $('pbCustomer').innerHTML = `<strong>Bill To:</strong> ${esc($('billCustName')?.value || 'Walk-in Customer')} ${$('billCustPhone')?.value ? `· ${esc($('billCustPhone').value)}` : ''}<br>${esc($('billCustAddr')?.value || '')} ${$('billCustGstin')?.value ? `· GSTIN: ${esc($('billCustGstin').value)}` : ''}`;
    if ($('pbRows')) {
      $('pbRows').innerHTML = calc.lines.map((r) => `
        <tr>
          <td>${esc(r.desc)}</td><td>${esc(r.hsn)}</td><td>${esc(r.purity)}</td><td>${esc(r.huid || '—')}</td>
          <td>${Number(r.wt || 0).toFixed(2)} g</td><td>${inr(r.rate)}</td><td>${inr(r.metal)}</td>
          <td>${inr(r.making)} (${r.makingPct}%)</td><td>${inr(r.stone)}</td><td><strong>${inr(r.taxable)}</strong></td>
        </tr>
      `).join('');
    }
    if ($('pbTotals')) {
      $('pbTotals').innerHTML = `
        <div class="bt-row"><span>Taxable Value</span><strong>${inr(calc.taxableTotal)}</strong></div>
        <div class="bt-row"><span>CGST (${calc.separate ? `${calc.metalGstPct / 2}% metal + ${calc.makingGstPct / 2}% making` : `${calc.metalGstPct / 2}%`})</span><strong>${inr(calc.cgst)}</strong></div>
        <div class="bt-row"><span>SGST (${calc.separate ? `${calc.metalGstPct / 2}% metal + ${calc.makingGstPct / 2}% making` : `${calc.metalGstPct / 2}%`})</span><strong>${inr(calc.sgst)}</strong></div>
        ${calc.exCredit > 0 ? `<div class="bt-row"><span>Less: Old Gold Exchange (${esc($('billExNote')?.value || '')})</span><strong>− ${inr(calc.exCredit)}</strong></div>` : ''}
        <div class="bt-row bt-grand"><span>Grand Total</span><span>${inr(calc.grandTotal)}</span></div>
        <div class="bt-row"><span>Amount Paid</span><strong>${inr(calc.paid)}</strong></div>
        <div class="bt-row"><span>Balance Due</span><strong>${inr(calc.balanceDue)}</strong></div>
      `;
    }

    const invoices = Array.isArray(ctx().state.invoices) ? ctx().state.invoices : [];
    if ($('savedBillsBody')) {
      $('savedBillsEmpty').hidden = invoices.length > 0;
      $('savedBillsBody').innerHTML = invoices.map((b) => `
        <tr>
          <td><strong>${esc(b.invoice_no)}</strong></td>
          <td>${esc(b.invoice_date)}</td>
          <td>${esc(b.customer_name)}<br><small>${esc(b.customer_phone)}</small></td>
          <td>${inr(b.taxable_value)}</td>
          <td>${inr(Number(b.cgst_amount || 0) + Number(b.sgst_amount || 0))}</td>
          <td><strong>${inr(b.grand_total)}</strong></td>
          <td>${inr(b.balance_due)}</td>
          <td><button type="button" class="btn btn-danger btn-sm" data-bill-del="${esc(b.id)}">Del</button></td>
        </tr>
      `).join('');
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

    $('invForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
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
            photoUrl: $('invPhotoUrl').value.trim(),
            note: $('invNote').value.trim()
          })
        });
        $('invForm').reset();
        $('invAddedDate').value = todayStr();
        await ctx().loadOverview();
        ctx().toast('Inventory item added & logged!');
      } catch (err) { ctx().toast(err.message, true); }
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

    $('ledgerBody')?.addEventListener('click', async (e) => {
      const pay = e.target.closest('[data-ld-pay]');
      if (pay) {
        const amt = Number(prompt('Enter payment received (₹):') || 0);
        if (amt <= 0) return;
        try {
          await ctx().api(`/api/admin/ledger/${encodeURIComponent(pay.dataset.ldPay)}`, {
            method: 'PATCH',
            body: JSON.stringify({ addPayment: amt, paymentNote: 'Showroom collection' })
          });
          await ctx().loadOverview();
          ctx().toast(`Recorded payment of ${inr(amt)}!`);
        } catch (err) { ctx().toast(err.message, true); }
        return;
      }
      const del = e.target.closest('[data-ld-del]');
      if (del && confirm('Delete this udhaar entry?')) {
        try {
          await ctx().api(`/api/admin/ledger/${encodeURIComponent(del.dataset.ldDel)}`, { method: 'DELETE' });
          await ctx().loadOverview();
          ctx().toast('Udhaar entry deleted.');
        } catch (err) { ctx().toast(err.message, true); }
      }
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
            separateMakingGst: $('gstSeparate').checked
          })
        });
        await ctx().loadOverview();
        ctx().toast('Editable GST settings saved!');
      } catch (err) { ctx().toast(err.message, true); }
    });

    $('addBillRowBtn')?.addEventListener('click', addBillRow);
    $('billItemsBody')?.addEventListener('input', (e) => {
      const inp = e.target.closest('[data-br]');
      if (!inp) return;
      const idx = Number(inp.dataset.br);
      const k = inp.dataset.k;
      billRows[idx][k] = ['wt', 'rate', 'makingPct', 'stone'].includes(k) ? Number(inp.value) || 0 : inp.value;
      renderBill();
    });
    $('billItemsBody')?.addEventListener('click', (e) => {
      const del = e.target.closest('[data-br-del]');
      if (del) { billRows.splice(Number(del.dataset.brDel), 1); renderBill(); }
    });
    ['billNo', 'billDate', 'billPayMode', 'billCustName', 'billCustPhone', 'billCustGstin', 'billCustAddr',
      'billExCredit', 'billExNote', 'billPaid', 'gstMetalPct', 'gstMakingPct', 'gstSeparate'].forEach((id) => {
      $(id)?.addEventListener('input', renderBill);
      $(id)?.addEventListener('change', renderBill);
    });
    $('printBillBtn')?.addEventListener('click', () => window.print());
    $('saveBillBtn')?.addEventListener('click', async () => {
      const calc = computeBill();
      try {
        await ctx().api('/api/admin/invoices', {
          method: 'POST',
          body: JSON.stringify({
            invoiceNo: $('billNo').value.trim(),
            invoiceDate: $('billDate').value || todayStr(),
            customerName: $('billCustName').value.trim(),
            customerPhone: $('billCustPhone').value.trim(),
            customerAddress: $('billCustAddr').value.trim(),
            customerGstin: $('billCustGstin').value.trim(),
            items: calc.lines,
            exchangeCredit: calc.exCredit,
            exchangeNote: $('billExNote').value.trim(),
            metalGstPct: calc.metalGstPct,
            makingGstPct: calc.makingGstPct,
            separateMakingGst: calc.separate,
            taxableValue: calc.taxableTotal,
            cgstAmount: calc.cgst,
            sgstAmount: calc.sgst,
            grandTotal: calc.grandTotal,
            amountPaid: calc.paid,
            balanceDue: calc.balanceDue,
            paymentMode: $('billPayMode').value.trim()
          })
        });
        await ctx().loadOverview();
        ctx().toast('GST Invoice saved to cloud!');
      } catch (err) { ctx().toast(err.message, true); }
    });
    $('savedBillsBody')?.addEventListener('click', async (e) => {
      const del = e.target.closest('[data-bill-del]');
      if (del && confirm('Delete saved invoice?')) {
        try {
          await ctx().api(`/api/admin/invoices/${encodeURIComponent(del.dataset.billDel)}`, { method: 'DELETE' });
          await ctx().loadOverview();
          ctx().toast('Invoice deleted.');
        } catch (err) { ctx().toast(err.message, true); }
      }
    });
  }

  window.ypkkRenderModules = function () {
    syncGstForm();
    renderInventory();
    renderLedgerAndOrders();
    renderAuditAndStaff();
    renderBill();
  };

  initDefaults();
  bindEvents();
})();
