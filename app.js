'use strict';
const { fmt, parseOMR, carStats, compute, decision, checkTxs, validateTx, dealEval, recoveryPlan, validateBackup, DEFAULTS, todayMuscat, sanitizeSettings, canDeleteCar, escapeHtml } = Finance;
const $ = (s, r = document) => r.querySelector(s);
const esc = escapeHtml;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const today = () => todayMuscat(new Date());
const plain = b => (b < 0 ? '-' : '') + Math.floor(Math.abs(b) / 1000) + '.' + String(Math.abs(b) % 1000).padStart(3, '0');
const OMR = b => fmt(b) + ' ر.ع';
const TL = { collection: 'تحصيل', purchase: 'شراء سيارة', prep: 'تجهيز سيارة', expense: 'مصروف شغل', loan: 'قرض شغل', debtpay: 'سداد دين شغل', personalRepay: 'رد دين شخصي', household: 'مصاريف البيت', income: 'دخل شخصي' };
const MAIN = ['collection', 'purchase', 'prep', 'expense', 'loan', 'debtpay', 'personalRepay'];
const CATS = ['قطع غيار', 'تصليح', 'كهرباء', 'برمجة', 'تنجيد', 'تسجيل وتأمين', 'نقل وشحن', 'صيانة', 'أخرى'];
const HC = ['إيجار', 'فواتير', 'أكل وشرب', 'مواصلات', 'أسرة', 'صحة', 'اتصالات', 'أخرى'];
const ST = ['تحت التجهيز', 'جاهزة للبيع', 'معروضة للبيع', 'محجوزة', 'مباعة'];
const CHK = ['حادث خفيف دون ضرر هيكلي', 'فحص المحرك والفتيس وأنظمة الأمان', 'قطع الغيار متوفرة', 'التكلفة الكاملة معروفة', 'موديل سريع البيع', 'إمكانية التجهيز خلال المدة المحددة', 'تأمين السيولة والالتزامات', 'موافقة المستثمرين', 'مطابقة الحسابات السابقة'];
const INFLOW = ['collection', 'loan', 'personalRepay'];

let S = { settings: { ...DEFAULTS }, cars: [], txs: [] }, view = 'dash', loadErr = null;
let flt = { type: '', car: '', month: '' }, dealIn = { days: '', price: '', prep: '', reserve: '0', sale: '' }, lastFp = '', lastT = 0;

const carName = id => { const c = S.cars.find(x => x.id === id); return c ? `${c.name} ${c.model || ''}`.trim() : 'سيارة محذوفة'; };
const carOpts = () => S.cars.map(c => [c.id, `${c.name} ${c.model || ''} #${c.id.slice(-4)}`]);
function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, 3200); }
async function save(n) {
  if (loadErr) throw new Error('تعذر تحميل البيانات المحفوظة، لذلك أُوقف الحفظ حمايةً لها. أعد تشغيل التطبيق.');
  const e = checkTxs(n.settings, n.cars, n.txs); if (e) throw new Error(e);
  try { await DB.saveAll(n); } catch (x) { throw new Error('فشل الحفظ في قاعدة البيانات (لم يتغير شيء): ' + (x && x.message || x)); }
  S = n;
}
async function commit(n) { await save(n); render(); }
const kpi = (l, v, c = '', calc = true) => `<div class="kpi ${c} ${calc ? 'calc' : ''}"><small>${l}</small><b>${v}</b></div>`;

/* ---------- generic form sheet ---------- */
function fieldHTML(f, v) {
  const val = v[f.k] == null ? '' : v[f.k];
  if (f.t === 'select' || f.t === 'yn') {
    const o = f.t === 'yn' ? [['1', 'نعم'], ['0', 'لا']] : f.o;
    return `<select name="${f.k}" ${f.re ? 'data-re' : ''}>${f.empty ? '<option value="">— اختر —</option>' : ''}${o.map(([a, b]) => `<option value="${esc(a)}" ${String(val) === String(a) ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>`;
  }
  if (f.t === 'textarea') return `<textarea name="${f.k}">${esc(val)}</textarea>`;
  const ty = f.t === 'date' ? 'date' : f.t === 'number' ? 'number' : 'text';
  return `<input name="${f.k}" type="${ty}" ${f.t === 'money' ? 'inputmode="decimal" placeholder="0.000"' : ''} ${f.t === 'number' ? 'inputmode="numeric"' : ''} value="${esc(val)}">`;
}
function readForm(fm, fields, raw) {
  const v = {};
  for (const f of fields) {
    const el = fm.elements[f.k]; if (!el) continue; let x = el.value;
    if (!raw) {
      if (f.t === 'money') { if (x.trim() === '') { if (!f.opt) throw new Error('أدخل ' + f.l); x = 0; } else { x = parseOMR(x); if (x === null) throw new Error('مبلغ غير صحيح في: ' + f.l + ' (حتى 3 خانات عشرية)'); } }
      else if (f.t === 'number') { x = parseInt(x, 10); if (isNaN(x)) x = 0; }
      else if (f.t === 'yn') x = x === '1';
    }
    v[f.k] = x;
  }
  return v;
}
function closeSheet() { $('#sheet').hidden = true; $('#sheet').innerHTML = ''; }
function openForm(o) {
  const sh = $('#sheet'); let vals = { ...o.init };
  o.fields.forEach(f => { if (f.t === 'money' && typeof vals[f.k] === 'number') vals[f.k] = plain(vals[f.k]); if (f.t === 'yn' && typeof vals[f.k] === 'boolean') vals[f.k] = vals[f.k] ? '1' : '0'; });
  const draw = () => {
    const vis = o.fields.filter(f => !f.show || f.show(vals));
    sh.innerHTML = `<div class="sheet"><h2>${o.title}</h2><form novalidate>${vis.map(f => `<label>${f.l}${fieldHTML(f, vals)}${f.h ? `<small>${f.h}</small>` : ''}</label>`).join('')}<div class="err"></div><button class="btn primary" type="submit">حفظ</button>${o.del ? '<button type="button" class="btn danger" data-del>حذف</button>' : ''}<button type="button" class="btn" data-x>إلغاء</button></form></div>`;
    sh.hidden = false; const fm = $('form', sh);
    fm.onchange = e => { if (e.target.matches('[data-re]')) { vals = { ...vals, ...readForm(fm, vis, true) }; draw(); } };
    fm.onclick = e => { if (e.target.matches('[data-x]')) closeSheet(); if (e.target.matches('[data-del]')) o.del(); };
    fm.onsubmit = async e => {
      e.preventDefault(); const b = $('[type=submit]', fm); if (b.disabled) return; b.disabled = true;
      try { const v = { ...vals, ...readForm(fm, vis, false) }; await o.onSave(v); closeSheet(); }
      catch (x) { $('.err', fm).textContent = x.message; b.disabled = false; }
    };
  };
  draw();
}
const showSheet = html => { const sh = $('#sheet'); sh.innerHTML = `<div class="sheet">${html}</div>`; sh.hidden = false; };

/* ---------- transactions ---------- */
async function saveTx(t, editing) {
  const e = validateTx(t); if (e) throw new Error(e);
  const fp = [t.date, t.type, t.amount, t.carId, t.category, t.source].join('|');
  if (!editing && fp === lastFp && Date.now() - lastT < 8000) throw new Error('تم تسجيل نفس الحركة للتو. انتظر قليلاً إن كانت حركة جديدة فعلاً.');
  const txs = editing ? S.txs.map(x => x.id === t.id ? t : x) : [...S.txs, t];
  await commit({ ...S, txs }); if (!editing) { lastFp = fp; lastT = Date.now(); } toast('تم الحفظ ✓');
}
function txForm(tx, type) {
  const ed = !!tx; const t = tx || { id: uid(), date: today(), type: type || 'collection', amount: 0, notes: '' };
  if (t.type === 'household') return houseForm(tx);
  if (t.type === 'income') return incomeForm(tx);
  openForm({
    title: ed ? 'تعديل حركة' : 'حركة مالية', init: t,
    fields: [
      { k: 'date', l: 'التاريخ', t: 'date' },
      { k: 'type', l: 'نوع الحركة', t: 'select', o: MAIN.map(k => [k, TL[k]]), re: true },
      { k: 'carId', l: 'السيارة', t: 'select', o: carOpts(), empty: true, show: v => Finance.CAR_TYPES.includes(v.type) },
      { k: 'category', l: 'الفئة', t: 'select', o: CATS.map(c => [c, c]), empty: true, show: v => v.type === 'prep' || v.type === 'expense' },
      { k: 'amount', l: 'المبلغ (ر.ع)', t: 'money' },
      { k: 'notes', l: 'ملاحظات (اختياري)', t: 'textarea' }],
    del: ed ? () => delTx(t.id) : null,
    onSave: v => { const n = { id: t.id, date: v.date, type: v.type, amount: v.amount, notes: v.notes || '' }; if (Finance.CAR_TYPES.includes(v.type)) n.carId = v.carId; if (v.type === 'prep' || v.type === 'expense') n.category = v.category || ''; return saveTx(n, ed); }
  });
}
function houseForm(tx) {
  const ed = !!tx, t = tx || { id: uid(), date: today(), type: 'household', source: 'personal', category: 'أكل وشرب', amount: 0, notes: '' };
  openForm({ title: ed ? 'تعديل مصروف بيت' : 'مصاريف البيت', init: t,
    fields: [{ k: 'date', l: 'التاريخ', t: 'date' }, { k: 'category', l: 'الفئة', t: 'select', o: HC.map(c => [c, c]) }, { k: 'amount', l: 'المبلغ (ر.ع)', t: 'money' },
      { k: 'source', l: 'مصدر التمويل', t: 'select', o: [['business', 'فلوس الشغل'], ['personal', 'فلوس شخصية']], h: 'الافتراضي: فلوس شخصية (لا تؤثر على الشغل). اختر "فلوس الشغل" فقط إن دُفع فعلاً من سيولة الشغل: تنقص السيولة وتزيد الدين الشخصي' }, { k: 'notes', l: 'ملاحظات', t: 'textarea' }],
    del: ed ? () => delTx(t.id) : null,
    onSave: v => saveTx({ id: t.id, date: v.date, type: 'household', source: v.source, category: v.category, amount: v.amount, notes: v.notes || '' }, ed) });
}
function incomeForm(tx) {
  const ed = !!tx, t = tx || { id: uid(), date: today(), type: 'income', amount: 0, notes: '' };
  openForm({ title: 'دخل شخصي', init: t, fields: [{ k: 'date', l: 'التاريخ', t: 'date' }, { k: 'amount', l: 'المبلغ (ر.ع)', t: 'money', h: 'لا يؤثر على سيولة الشغل' }, { k: 'notes', l: 'ملاحظات', t: 'textarea' }],
    del: ed ? () => delTx(t.id) : null, onSave: v => saveTx({ id: t.id, date: v.date, type: 'income', amount: v.amount, notes: v.notes || '' }, ed) });
}
async function delTx(id) {
  if (!confirm('حذف هذه الحركة نهائياً؟ سيتم إعادة حساب كل الأرصدة.')) return;
  try { await commit({ ...S, txs: S.txs.filter(x => x.id !== id) }); closeSheet(); toast('تم الحذف'); } catch (e) { toast(e.message); }
}
function txItem(t) {
  const out = ['purchase', 'prep', 'expense', 'debtpay'].includes(t.type) || (t.type === 'household' && t.source === 'business');
  const cls = INFLOW.includes(t.type) ? 'in' : out ? 'out' : 'neu';
  const extra = [t.carId ? carName(t.carId) : '', t.category, t.type === 'household' ? (t.source === 'business' ? 'فلوس الشغل' : 'فلوس شخصية') : ''].filter(Boolean).join(' · ');
  return `<div class="card tx"><div class="row"><b>${TL[t.type]}</b><span class="amt ${cls}">${INFLOW.includes(t.type) ? '+' : out ? '−' : ''}${fmt(t.amount)}</span></div><small>${t.date}${extra ? ' · ' + esc(extra) : ''}</small>${t.notes ? `<div class="note">${esc(t.notes)}</div>` : ''}<div class="acts"><button class="btn sm" data-a="etx" data-id="${esc(t.id)}">تعديل</button><button class="btn sm danger" data-a="dtx" data-id="${esc(t.id)}">حذف</button></div></div>`;
}

/* ---------- cars ---------- */
function carForm(car) {
  const ed = !!car, c = car ? { ...car, purchasePaidBefore: Finance.purchasePaidBefore(car) } : { id: uid(), name: '', model: '', vin: '', date: today(), purchaseCost: 0, purchasePaidBefore: 0, prePaid: 0, prepEst: 0, expectedSale: 0, actualSale: 0, prevColl: 0, status: ST[0], notes: '', paidNow: false };
  openForm({ title: ed ? 'تعديل سيارة' : 'إضافة سيارة', init: c,
    fields: [{ k: 'name', l: 'اسم السيارة', t: 'text' }, { k: 'model', l: 'الموديل', t: 'text' }, { k: 'vin', l: 'رقم الشاسيه (اختياري)', t: 'text' }, { k: 'date', l: 'تاريخ الشراء', t: 'date' },
      { k: 'purchaseCost', l: 'تكلفة الشراء الكاملة', t: 'money' },
      { k: 'purchasePaidBefore', l: 'المدفوع من ثمن الشراء قبل النظام', t: 'money', opt: 1, h: 'الباقي = التزام شراء غير مدفوع: يُخصم من السيولة المتوقعة وقرار الشراء حتى تسجّل حركات "شراء سيارة"' },
      { k: 'prePaid', l: 'تكاليف أخرى مدفوعة قبل بدء النظام', t: 'money', opt: 1 },
      { k: 'prepEst', l: 'تجهيز متوقع (المتبقي عند الإدخال)', t: 'money', opt: 1, h: 'أي دفعة تجهيز لاحقة تُسجَّل في الحركة وتُخصم منه' },
      { k: 'expectedSale', l: 'سعر البيع المتوقع', t: 'money', opt: 1 }, { k: 'actualSale', l: 'سعر البيع الفعلي (اختياري)', t: 'money', opt: 1, h: 'إن وُجد يُستخدم بدل المتوقع. لا يمكن أن يقل عن إجمالي التحصيل' },
      { k: 'prevColl', l: 'تحصيلات سابقة (قبل النظام)', t: 'money', opt: 1 }, { k: 'status', l: 'الحالة', t: 'select', o: ST.map(s => [s, s]) },
      { k: 'paidNow', l: 'دفعت باقي ثمن الشراء الآن من سيولة الشغل؟', t: 'yn', show: () => !ed, h: 'نعم = تُسجَّل حركة شراء واحدة بالمتبقي (دون تكرار التكلفة)' },
      { k: 'notes', l: 'ملاحظات', t: 'textarea' }],
    onSave: async v => {
      if (!String(v.name).trim()) throw new Error('أدخل اسم السيارة'); if (v.purchaseCost <= 0) throw new Error('تكلفة الشراء يجب أن تكون أكبر من صفر');
      if (v.purchasePaidBefore > v.purchaseCost) throw new Error('المدفوع قبل النظام أكبر من تكلفة الشراء');
      const n = { id: c.id, name: v.name.trim(), model: (v.model || '').trim(), vin: (v.vin || '').trim(), date: v.date, purchaseCost: v.purchaseCost, purchasePaidBefore: v.purchasePaidBefore, prePaid: v.prePaid, prepEst: v.prepEst, expectedSale: v.expectedSale, actualSale: v.actualSale, prevColl: v.prevColl, status: v.status, notes: v.notes || '' };
      const cars = ed ? S.cars.map(x => x.id === n.id ? n : x) : [...S.cars, n], rest = n.purchaseCost - n.purchasePaidBefore;
      const txs = !ed && v.paidNow && rest > 0 ? [...S.txs, { id: uid(), date: v.date, type: 'purchase', carId: n.id, amount: rest, notes: 'شراء ' + n.name }] : S.txs;
      await commit({ ...S, cars, txs }); toast('تم الحفظ ✓');
    } });
}
function carCard(c) {
  const s = carStats(c, S.txs);
  return `<div class="card car" data-a="car" data-id="${esc(c.id)}"><div class="row"><b>${esc(c.name)} ${esc(c.model)}</b><span class="badge">${esc(c.status)}</span></div><div class="grid" style="margin-top:8px">${kpi('إجمالي التكلفة', OMR(s.totalCost))}${kpi('تحصيل متبقٍ', OMR(s.collRemaining))}${kpi('تجهيز متبقٍ', OMR(s.prepRemaining))}${kpi(s.actual ? 'الربح/الخسارة الفعلي' : 'الربح المتوقع (تقديري)', OMR(s.profit), s.profit < 0 ? 'bad' : 'good')}</div></div>`;
}
function carDetail(id) {
  const c = S.cars.find(x => x.id === id); if (!c) return; const s = carStats(c, S.txs), mine = S.txs.filter(t => t.carId === id).sort((a, b) => b.date.localeCompare(a.date));
  showSheet(`<h2>${esc(c.name)} ${esc(c.model)}</h2><div class="note">#${esc(id.slice(-4))} · ${esc(c.status)} · شراء ${c.date}${c.vin ? ' · شاسيه ' + esc(c.vin) : ''}</div><div class="grid" style="margin-top:8px">
  ${kpi('تكلفة الشراء', OMR(c.purchaseCost))}${kpi('مدفوع قبل النظام', OMR(c.prePaid || 0))}${kpi('تجهيز متوقع', OMR(c.prepEst || 0))}${kpi('تجهيز مدفوع بالنظام', OMR(s.prepPaid))}${kpi('تجهيز متبقٍ', OMR(s.prepRemaining))}${kpi('ثمن شراء غير مدفوع', OMR(s.purchaseDue), s.purchaseDue ? 'bad' : 'good')}${kpi('إجمالي التكلفة', OMR(s.totalCost))}
  ${kpi(s.actual ? 'سعر البيع الفعلي' : 'سعر البيع المتوقع', OMR(s.saleAmount))}${kpi('تحصيلات سابقة', OMR(c.prevColl || 0))}${kpi('تحصيلات جديدة', OMR(s.newColl))}${kpi('تحصيل متبقٍ', OMR(s.collRemaining), s.collRemaining ? 'bad' : 'good')}
  ${kpi(s.actual ? 'الربح/الخسارة (على السعر الفعلي)' : 'الربح المتوقع — تقديري وليس محققاً', OMR(s.profit), s.profit < 0 ? 'bad wide' : 'good wide')}</div>${c.notes ? `<p class="note">${esc(c.notes)}</p>` : ''}
  <button class="btn primary" data-a="addtx" data-id="collection" data-car="${esc(id)}">+ تحصيل</button><button class="btn" data-a="addtx" data-id="prep" data-car="${esc(id)}">+ تجهيز</button><button class="btn" data-a="ecar" data-id="${esc(id)}">تعديل السيارة</button><button class="btn danger" data-a="dcar" data-id="${esc(id)}">حذف السيارة وحركاتها</button>
  <h2>سجل الحركة</h2>${mine.map(txItem).join('') || '<div class="empty">لا توجد حركات</div>'}<button class="btn" data-a="close">إغلاق</button>`);
}

/* ---------- views ---------- */
function vDash() {
  const c = compute(S), d = decision(c, S.settings, 0), days = S.settings.lastBackup ? Math.floor((Date.now() - new Date(S.settings.lastBackup)) / 864e5) : null;
  return `${days === null || days >= 7 ? `<div class="warn">⚠️ ${days === null ? 'لم تأخذ نسخة احتياطية بعد.' : 'آخر نسخة احتياطية قبل ' + days + ' يوم.'} <a href="#" data-a="nav" data-id="backup">خذ نسخة الآن</a></div>` : ''}
  <div class="quick"><button class="btn primary" data-a="addtx" data-id="collection">إضافة تحصيل</button><button class="btn primary" data-a="addtx" data-id="expense">إضافة مصروف</button><button class="btn" data-a="addcar">إضافة سيارة</button><button class="btn" data-a="addhouse">مصاريف البيت</button><button class="btn red" style="grid-column:1/-1" data-a="nav" data-id="deal">تقييم صفقة</button></div>
  <div class="banner ${d.ok ? 'ok' : 'no'}"><small>قرار الشراء</small><br><b>${d.ok ? 'مسموح مبدئياً' : 'توقف عن الشراء'}</b>${d.reasons.length ? `<ul>${d.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}<p>قرار استشاري وليس ضماناً. التحصيلات المتوقعة لا تُحسب سيولة متاحة.</p></div>
  <div class="grid">${kpi('رأس مال المستثمرين', OMR(c.capital), '', false)}${kpi('السيولة الفعلية', OMR(c.cash), c.cash < 0 ? 'bad' : '')}${kpi('التحصيلات المتبقية', OMR(c.remColl))}${kpi('تكاليف التجهيز المتبقية', OMR(c.remPrep))}${kpi('التزامات شراء غير مدفوعة', OMR(c.purchaseDue), c.purchaseDue ? 'bad' : '')}${kpi('ديون الشغل', OMR(c.businessDebt))}${kpi('الدين الشخصي المستحق للشغل', OMR(c.personalDebt))}${kpi('قيمة الأصول الأخرى', OMR(c.otherAssets), '', false)}${kpi('صافي السيولة المتوقعة', OMR(c.projNetCash))}${kpi('إجمالي الأصول والسيولة المتوقعة', OMR(c.projAssets), '', true).replace('kpi', 'kpi wide')}${kpi('العجز قبل رد الدين الشخصي', OMR(c.gap), c.gap ? 'bad' : 'good')}${kpi('العجز بعد رد الدين الشخصي', OMR(c.gapAfter), c.gapAfter ? 'bad' : 'good')}${kpi('نسبة التعافي', c.recovery.toFixed(1) + '%', c.recovery >= 100 ? 'good wide' : 'wide')}</div>
  <p class="note">الأرقام الملونة بالرمادي المنقّط محسوبة تلقائياً ولا تُعدَّل يدوياً. الأرقام المتوقعة تقديرية وليست أرباحاً محققة.</p>`;
}
const vCars = () => `<button class="btn primary" data-a="addcar">+ إضافة سيارة</button><div style="height:10px"></div>${S.cars.map(carCard).join('') || '<div class="empty">لا توجد سيارات بعد</div>'}`;
function vTx() {
  const list = S.txs.filter(t => (!flt.type || t.type === flt.type) && (!flt.car || t.carId === flt.car) && (!flt.month || t.date.startsWith(flt.month))).sort((a, b) => b.date.localeCompare(a.date) || 0);
  const sel = (k, o, ph) => `<select data-f="${k}"><option value="">${ph}</option>${o.map(([a, b]) => `<option value="${esc(a)}" ${flt[k] === a ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>`;
  return `<button class="btn primary" data-a="addtx" data-id="collection">+ حركة جديدة</button><h2>السجل (${list.length})</h2><div class="filters">${sel('type', Object.entries(TL), 'كل الأنواع')}${sel('car', carOpts(), 'كل السيارات')}<input type="month" data-f="month" value="${flt.month}" style="grid-column:1/-1"></div><div style="height:10px"></div>${list.map(txItem).join('') || '<div class="empty">لا توجد حركات</div>'}`;
}
function vHouse() {
  const m = today().slice(0, 7), hh = S.txs.filter(t => t.type === 'household' && t.date.startsWith(m)), spent = hh.reduce((s, t) => s + t.amount, 0), inc = S.txs.filter(t => t.type === 'income' && t.date.startsWith(m)).reduce((s, t) => s + t.amount, 0), b = S.settings.budget;
  return `<div class="grid">${kpi('الميزانية الشهرية', OMR(b), '', false)}${kpi('المصروف الفعلي', OMR(spent), spent > b ? 'bad' : '')}${kpi('المتبقي من الميزانية', OMR(b - spent), b - spent < 0 ? 'bad' : 'good')}${kpi('الدخل الشخصي', OMR(inc), '', false)}</div><button class="btn primary" data-a="addhouse">+ مصروف بيت</button><button class="btn" data-a="addinc">+ دخل شخصي</button><h2>حركات الشهر</h2>${S.txs.filter(t => (t.type === 'household' || t.type === 'income') && t.date.startsWith(m)).sort((a, b) => b.date.localeCompare(a.date)).map(txItem).join('') || '<div class="empty">لا توجد حركات هذا الشهر</div>'}`;
}
const vMore = () => `<div class="card"><button class="btn" data-a="nav" data-id="deal">🧮 تقييم الصفقة</button><button class="btn" data-a="nav" data-id="rec">📈 خطة التعافي</button><button class="btn" data-a="nav" data-id="debts">🧾 الديون</button><button class="btn" data-a="nav" data-id="backup">💾 النسخ الاحتياطي</button><button class="btn" data-a="nav" data-id="settings">⚙️ الإعدادات</button></div>`;
function vDebts() {
  const c = compute(S); const l = S.txs.filter(t => ['loan', 'debtpay', 'personalRepay', 'household'].includes(t.type) && (t.type !== 'household' || t.source === 'business')).sort((a, b) => b.date.localeCompare(a.date));
  return `<h2>أ) ديون الشغل للغير</h2>${kpi('المستحق حالياً', OMR(c.businessDebt), c.businessDebt ? 'bad' : 'good')}<button class="btn" data-a="addtx" data-id="loan">+ قرض شغل (التزام وليس ربحاً)</button><button class="btn" data-a="addtx" data-id="debtpay">سداد دين شغل</button><h2>ب) الدين الشخصي للشغل</h2>${kpi('المستحق حالياً', OMR(c.personalDebt), c.personalDebt ? 'bad' : 'good')}<button class="btn" data-a="addtx" data-id="personalRepay">رد دين شخصي</button><p class="note">الدين الشخصي ليس سيولة متاحة إلا بعد ردّه فعلياً. لا يمكن تسجيل سداد أكبر من الرصيد المستحق.</p><h2>الحركات</h2>${l.map(txItem).join('') || '<div class="empty">لا توجد</div>'}`;
}
function vDeal() {
  const f = (k, l, t = 'money') => `<label>${l}<input name="${k}" inputmode="${t === 'n' ? 'numeric' : 'decimal'}" value="${esc(dealIn[k] || '')}"></label>`;
  const yn = CHK.map((l, i) => `<label>${l}<select name="c${i}"><option value="0" ${dealIn['c' + i] === '1' ? '' : 'selected'}>لا</option><option value="1" ${dealIn['c' + i] === '1' ? 'selected' : ''}>نعم</option></select></label>`).join('');
  setTimeout(updDeal, 0);
  return `<form id="deal" class="card" onsubmit="return false">${f('price', 'سعر الشراء')}${f('prep', 'تكلفة التجهيز')}${f('reserve', 'احتياطي إضافي')}${f('sale', 'سعر البيع المتوقع')}${f('days', 'مدة التجهيز بالأيام', 'n')}<h2>قائمة الفحص</h2>${yn}</form><div id="dealRes"></div>`;
}
function updDeal() {
  const f = $('#deal'); if (!f) return; const g = k => f.elements[k].value, p = k => parseOMR(g(k)) || 0;
  ['price', 'prep', 'reserve', 'sale', 'days'].forEach(k => dealIn[k] = g(k)); CHK.forEach((_, i) => dealIn['c' + i] = g('c' + i));
  const r = dealEval({ price: p('price'), prep: p('prep'), reserve: p('reserve'), sale: p('sale'), days: parseInt(g('days'), 10) || 0, checks: CHK.map((_, i) => g('c' + i) === '1') }, S.settings, compute(S));
  $('#dealRes').innerHTML = `<div class="banner ${r.recommend ? 'ok' : 'no'}"><b>${r.recommend ? 'مسموح مبدئياً' : 'توقف عن الشراء'}</b>${r.reasons.length ? `<ul>${r.reasons.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}<p>توصية استشارية وليست ضماناً.</p></div><div class="grid">${kpi('إجمالي التكلفة', OMR(r.total))}${kpi('الربح المتوقع (تقديري)', OMR(r.profit), r.profit < S.settings.minProfit ? 'bad' : 'good')}${kpi('نسبة الربح على التكلفة', r.pct + '%')}${kpi('أقصى سعر شراء للربح المستهدف (' + fmt(S.settings.minProfit) + ')', OMR(r.maxPrice))}</div>`;
}
function vRec() {
  const r = S.settings.recovery || DEFAULTS.recovery; const f = (k, l, v) => `<label>${l}<input name="${k}" inputmode="decimal" value="${esc(v)}"></label>`;
  setTimeout(updRec, 0);
  return `<form id="rec" class="card" onsubmit="return false">${f('months', 'الأشهر المتبقية', r.months)}${f('avg', 'متوسط الربح لكل سيارة (ر.ع)', plain(r.avg))}${f('perMonth', 'عدد السيارات المباعة شهرياً', r.perMonth)}${f('share', 'نسبة حصتك من الأرباح الموزعة (%)', r.share)}</form><div id="recRes"></div><p class="note"><b>الافتراضات:</b> الأرباح المتوقعة = الأشهر × عدد السيارات × متوسط الربح. تُقسَّم بين حصتك والباقي. الباقي يعود لرأس المال. رد الدين الشخصي الافتراضي يُدفع من حصتك فقط (لا يُحسب مرتين) وبحد أقصى الدين المتبقي. ما رُدَّ فعلاً محسوب مسبقاً في الأصول والدين. كل الأرقام هنا توقعات وليست أرباحاً محققة، ولا يُستخدم رأس مال المستثمرين لمصاريف شخصية.</p>`;
}
function readRec() { const f = $('#rec'); return { months: parseInt(f.elements.months.value, 10) || 0, avg: parseOMR(f.elements.avg.value) || 0, perMonth: parseFloat(f.elements.perMonth.value) || 0, share: Math.min(100, Math.max(0, parseFloat(f.elements.share.value) || 0)) }; }
function updRec() {
  const f = $('#rec'); if (!f) return; const c = compute(S), rp = recoveryPlan(c, readRec());
  $('#recRes').innerHTML = `<div class="grid">${kpi('رأس المال المستهدف', OMR(c.capital), '', false)}${kpi('الأصول المتوقعة حالياً', OMR(c.projAssets))}${kpi('الدين الشخصي الحالي', OMR(c.personalDebt))}${kpi('فجوة التعافي الحالية', OMR(rp.gap), rp.gap ? 'bad' : 'good')}${kpi('ربح الشغل الموزع (توقع)', OMR(rp.profit))}${kpi('يبقى للمستثمرين/الشغل (توقع)', OMR(rp.retained))}${kpi('حصتك من الأرباح (توقع)', OMR(rp.userShare))}${kpi('منها: رد دين شخصي (افتراضي)', OMR(rp.repay))}${kpi('صافي حصتك بعد الرد', OMR(rp.operatorNet))}${kpi('يعود للشغل إجمالاً (توقع)', OMR(rp.toBusiness))}${kpi('الفجوة المتبقية بعد التوقع', OMR(rp.remaining), rp.remaining ? 'bad' : 'good')}${kpi('التقدم المتوقع للتعافي', rp.progress.toFixed(1) + '%')}</div>`;
}
function vBackup() {
  const lb = S.settings.lastBackup;
  return `<div class="card"><b>آخر نسخة احتياطية:</b> ${lb ? new Date(lb).toLocaleString('ar-OM', { timeZone: 'Asia/Muscat' }) : 'لم تؤخذ بعد'}</div><div class="warn">بياناتك محفوظة داخل متصفح الآيفون فقط. التخزين المحلي ليس مضموناً ضد الحذف أو فقدان/تلف الجهاز أو مسح بيانات Safari. خذ نسخة بانتظام واحفظها في iCloud أو أرسلها لنفسك.</div>
  <button class="btn primary" data-a="exp">تصدير نسخة JSON كاملة</button><label class="btn" style="text-align:center">استيراد نسخة JSON<input type="file" accept=".json,application/json" data-import hidden></label><button class="btn" data-a="csv">تصدير الحركات CSV</button><button class="btn danger" data-a="reset">مسح كل البيانات…</button>`;
}
function vSettings() { return `<div class="card"><p class="note">الأرصدة الافتتاحية تُدخل مرة واحدة عند بدء النظام.</p><button class="btn primary" data-a="setform">تعديل الإعدادات والأرصدة الافتتاحية</button></div>`; }
function setForm() {
  const m = (k, l, h) => ({ k, l, t: 'money', opt: 1, h }), s = S.settings;
  openForm({ title: 'الإعدادات', init: s, fields: [m('capital', 'رأس مال المستثمرين'), m('openingCash', 'السيولة الافتتاحية'), m('otherAssets', 'قيمة الأصول الأخرى'), m('openingBDebt', 'ديون الشغل الافتتاحية'), m('openingPDebt', 'الدين الشخصي الافتتاحي للشغل'), m('reserve', 'الحد الأدنى لاحتياطي السيولة', 'المقترح 3000'), m('minProfit', 'الحد الأدنى للربح المتوقع', 'المقترح 300'), { k: 'maxDays', l: 'أقصى مدة تجهيز (أيام)', t: 'number' }, m('budget', 'ميزانية البيت الشهرية', 'المقترح 400'),
    { k: 'approved', l: 'موافقة المستثمرين على الشراء', t: 'yn' }, { k: 'reconciled', l: 'الحسابات السابقة مطابقة', t: 'yn' }],
    onSave: async v => { await commit({ ...S, settings: { ...S.settings, ...v } }); toast('تم الحفظ ✓'); } });
}

/* ---------- backup ---------- */
function dl(name, type, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); }
async function exportJSON() {
  const now = new Date().toISOString(), settings = { ...S.settings, lastBackup: now };
  dl(`asia-cars-backup-${today()}.json`, 'application/json', JSON.stringify({ app: 'ASIA CARS Manager', version: 1, exportedAt: now, settings, cars: S.cars, txs: S.txs }, null, 1));
  await commit({ ...S, settings }); toast('تم تصدير النسخة ✓');
}
function exportCSV() {
  const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const rows = [['التاريخ', 'النوع', 'السيارة', 'الفئة', 'المبلغ (OMR)', 'المصدر', 'ملاحظات']].concat([...S.txs].sort((a, b) => a.date.localeCompare(b.date)).map(t => [t.date, TL[t.type], t.carId ? carName(t.carId) : '', t.category || '', plain(t.amount), t.source === 'business' ? 'شغل' : t.source === 'personal' ? 'شخصي' : '', t.notes || '']));
  dl(`asia-cars-transactions-${today()}.csv`, 'text/csv', '\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n'));
}
async function importJSON(file) {
  let d; try { d = JSON.parse(await file.text()); } catch { return toast('الملف ليس JSON صالحاً'); }
  const e = validateBackup(d); if (e) return toast(e);
  if (!confirm(`سيتم استبدال كل البيانات الحالية بالنسخة (${d.cars.length} سيارة، ${d.txs.length} حركة). متابعة؟`)) return;
  try { await commit({ settings: sanitizeSettings(d.settings), cars: d.cars, txs: d.txs }); toast('تمت الاستعادة ✓'); } catch (x) { toast(x.message); }
}
async function resetAll() {
  if (!confirm('تحذير: سيتم مسح كل البيانات نهائياً من هذا الجهاز. هل أخذت نسخة احتياطية؟')) return;
  if (prompt('للتأكيد اكتب كلمة: مسح') !== 'مسح') return toast('أُلغي المسح');
  await commit({ settings: { ...DEFAULTS }, cars: [], txs: [] }); toast('تم مسح البيانات');
}

/* ---------- router / events ---------- */
const VIEWS = { dash: ['لوحة القيادة', vDash], cars: ['السيارات', vCars], tx: ['الحركة المالية', vTx], house: ['مصاريف البيت', vHouse], more: ['المزيد', vMore], debts: ['الديون', vDebts], deal: ['تقييم الصفقة', vDeal], rec: ['خطة التعافي', vRec], backup: ['النسخ الاحتياطي', vBackup], settings: ['الإعدادات', vSettings] };
function render() {
  if (loadErr) { $('#app').innerHTML = `<div class="warn"><b>تعذر تحميل بياناتك المحفوظة.</b><br>${esc(loadErr)}<br>لن يحفظ التطبيق أي شيء حتى لا يستبدل بياناتك الموجودة. أغلق التطبيق وأعد فتحه. إن تكرر الخطأ فلا تستورد أو تمسح شيئاً قبل نسخ بياناتك.</div><button class="btn primary" data-a="retry">إعادة المحاولة</button>`; return; }
  const [t, fn] = VIEWS[view]; $('#sub').textContent = t; $('#app').innerHTML = (['debts', 'deal', 'rec', 'backup', 'settings'].includes(view) ? '<button class="btn sm" data-a="nav" data-id="more">‹ رجوع</button>' : '') + fn();
  const tab = ['dash', 'cars', 'tx', 'house'].includes(view) ? view : 'more'; document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.id === tab));
}
const ACT = {
  nav: id => { view = id; closeSheet(); render(); scrollTo(0, 0); },
  close: closeSheet, addcar: () => { closeSheet(); carForm(); }, ecar: id => carForm(S.cars.find(c => c.id === id)), car: carDetail,
  addtx: (id, b) => { closeSheet(); txForm(null, id); if (b.dataset.car) setTimeout(() => { const el = $('select[name=carId]'); if (el) el.value = b.dataset.car; }, 0); },
  etx: id => txForm(S.txs.find(t => t.id === id)), dtx: delTx, addhouse: () => houseForm(), addinc: () => incomeForm(),
  dcar: async id => { const e = canDeleteCar(id, S.txs); if (e) return toast(e); if (!confirm('حذف السيارة؟ لا يمكن التراجع.')) return; try { await commit({ ...S, cars: S.cars.filter(c => c.id !== id) }); closeSheet(); toast('تم الحذف'); } catch (x) { toast(x.message); } },
  reload: () => location.reload(), retry: () => location.reload(),
  exp: exportJSON, csv: exportCSV, reset: resetAll, setform: setForm
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (!b) return; e.preventDefault(); const f = ACT[b.dataset.a]; if (f) Promise.resolve(f(b.dataset.id, b)).catch(x => toast(x.message)); });
document.addEventListener('change', e => {
  const t = e.target; if (t.dataset.f) { flt[t.dataset.f] = t.value; render(); }
  if (t.matches('[data-import]') && t.files[0]) { importJSON(t.files[0]); t.value = ''; }
  if (t.closest('#rec')) { save({ ...S, settings: { ...S.settings, recovery: readRec() } }).catch(x => toast(x.message)); }
});
document.addEventListener('input', e => { if (e.target.closest('#deal')) updDeal(); if (e.target.closest('#rec')) updRec(); });

const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'db.js', 'finance.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];
let offlineState = ['… جارٍ تجهيز العمل بدون إنترنت', ''];
function paintNet() { const n = $('#net'); if (!n) return; const [t, c] = navigator.onLine ? offlineState : ['📴 غير متصل — يعمل من النسخة المحلية', '']; n.textContent = t; n.className = c; }
async function cacheReady() { try { const k = (await caches.keys()).filter(x => x.startsWith('asiacars-shell-')).sort().pop(); if (!k) return false; const c = await caches.open(k); return (await Promise.all(SHELL.map(u => c.match(u)))).every(Boolean); } catch { return false; } }
async function setupSW() {
  if (!('serviceWorker' in navigator)) { offlineState = ['⚠️ هذا المتصفح لا يدعم العمل بدون إنترنت', 'bad']; return paintNet(); }
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) { offlineState = ['🔄 إصدار جديد جاهز — اضغط هنا لإعادة التحميل', 'bad']; $('#net').dataset.a = 'reload'; paintNet(); } });
  try {
    await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
    const chk = async () => { if (offlineState[1] === 'bad') return; offlineState = (await cacheReady()) ? ['✓ جاهز للعمل بدون إنترنت', ''] : ['… جارٍ تجهيز العمل بدون إنترنت', '']; paintNet(); };
    await chk(); setTimeout(chk, 3000); setTimeout(chk, 10000);
  } catch (e) { offlineState = ['⚠️ فشل تفعيل العمل بدون إنترنت: ' + e.message, 'bad']; paintNet(); toast('فشل تفعيل Service Worker: ' + e.message); }
}
addEventListener('online', paintNet); addEventListener('offline', paintNet);
(async function init() {
  try { if (!window.indexedDB) throw new Error('IndexedDB غير متاح في هذا المتصفح (قد يكون التصفح الخاص مفعّلاً)'); const d = await DB.load(); S = { settings: sanitizeSettings(d.settings), cars: d.cars, txs: d.txs }; }
  catch (e) { loadErr = (e && e.message) || String(e); }
  render(); paintNet();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
  setupSW();
})();
