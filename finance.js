/* ASIA CARS Manager - finance engine. All money = integer baisa (1 OMR = 1000). Pure functions, no DOM. */
(function (root) {
  'use strict';
  const MAXB = 1e12;
  const DEFAULTS = { capital: 0, openingCash: 0, otherAssets: 0, openingBDebt: 0, openingPDebt: 0,
    reserve: 3000000, minProfit: 300000, maxDays: 10, budget: 400000, approved: false, reconciled: false,
    lastBackup: null, recovery: { months: 3, avg: 300000, perMonth: 2, share: 50 } };
  const STATUSES = ['تحت التجهيز', 'جاهزة للبيع', 'معروضة للبيع', 'محجوزة', 'مباعة'];
  const MONEY_KEYS = ['capital', 'openingCash', 'otherAssets', 'openingBDebt', 'openingPDebt', 'reserve', 'minProfit', 'budget'];
  const isMoney = n => Number.isSafeInteger(n) && n >= 0 && n <= MAXB;
  const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  const isDate = s => { if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false; const d = new Date(s + 'T00:00:00Z'); const y = +s.slice(0, 4); return !isNaN(d) && d.toISOString().slice(0, 10) === s && y >= 2000 && y <= 2100; };
  const escapeHtml = s => String(s == null ? '' : s).replace(/[&<>"'`]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' }[c]));
  function todayMuscat(d) {
    const p = {}; new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Muscat', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d || new Date()).forEach(x => { if (x.type !== 'literal') p[x.type] = x.value; });
    return p.year + '-' + p.month + '-' + p.day;
  }
  const purchasePaidBefore = c => c.purchasePaidBefore == null ? c.purchaseCost : c.purchasePaidBefore; // legacy cars = fully paid
  const TYPES = ['collection', 'purchase', 'prep', 'expense', 'loan', 'debtpay', 'personalRepay', 'household', 'income'];
  const CAR_TYPES = ['collection', 'purchase', 'prep'];

  function parseOMR(s) {
    s = String(s == null ? '' : s).trim().replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/٫/g, '.').replace(/[,٬\s]/g, '');
    if (!/^\d+(\.\d{1,3})?$/.test(s)) return null;
    const p = s.split('.');
    const v = parseInt(p[0], 10) * 1000 + parseInt(((p[1] || '') + '00').slice(0, 3), 10);
    return Number.isSafeInteger(v) && v <= MAXB ? v : null;
  }
  function fmt(b) {
    const v = Math.abs(b);
    return (b < 0 ? '-' : '') + Math.floor(v / 1000).toString().replace(/\B(?=(\d{3})+$)/g, ',') + '.' + String(v % 1000).padStart(3, '0');
  }
  const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);

  function carStats(car, txs) {
    const m = txs.filter(t => t.carId === car.id);
    const by = ty => sum(m.filter(t => t.type === ty), t => t.amount);
    const prepPaid = by('prep'), newColl = by('collection'), purchasePaid = by('purchase');
    const prepRemaining = Math.max(0, (car.prepEst || 0) - prepPaid);
    const actual = (car.actualSale || 0) > 0;
    const saleAmount = actual ? car.actualSale : (car.expectedSale || 0);
    const collected = (car.prevColl || 0) + newColl;
    const collRemaining = Math.max(0, saleAmount - collected), overCollected = Math.max(0, collected - saleAmount);
    const purchaseDue = Math.max(0, (car.purchaseCost || 0) - purchasePaidBefore(car) - purchasePaid);
    const totalCost = (car.purchaseCost || 0) + (car.prePaid || 0) + prepPaid + prepRemaining; // purchase cost counted once
    return { prepPaid, newColl, purchasePaid, prepRemaining, saleAmount, collected, collRemaining, overCollected, purchaseDue, totalCost, actual, profit: saleAmount - totalCost };
  }

  function compute(st) {
    const s = Object.assign({}, DEFAULTS, st.settings), cars = st.cars, txs = st.txs;
    const by = (ty, f) => sum(txs.filter(t => t.type === ty && (!f || f(t))), t => t.amount);
    const hhBiz = by('household', t => t.source === 'business');
    const loans = by('loan'), debtpay = by('debtpay'), prepay = by('personalRepay');
    const cash = s.openingCash + by('collection') + loans + prepay - by('purchase') - by('prep') - by('expense') - debtpay - hhBiz;
    const stats = cars.map(c => carStats(c, txs));
    const remColl = sum(stats, x => x.collRemaining), remPrep = sum(stats, x => x.prepRemaining), purchaseDue = sum(stats, x => x.purchaseDue);
    const businessDebt = s.openingBDebt + loans - debtpay;
    const personalDebt = s.openingPDebt + hhBiz - prepay;
    const projNetCash = cash + remColl - remPrep - businessDebt - purchaseDue;
    const projAssets = projNetCash + s.otherAssets;
    return { cash, remColl, remPrep, purchaseDue, businessDebt, personalDebt, otherAssets: s.otherAssets, capital: s.capital,
      projNetCash, projAssets, gap: Math.max(0, s.capital - projAssets),
      gapAfter: Math.max(0, s.capital - projAssets - personalDebt),
      recovery: s.capital > 0 ? Math.round(projAssets * 1000 / s.capital) / 10 : 0 };
  }

  // Advisory only. Future collections are NOT counted as available cash.
  function decision(c, settings, dealCost) {
    const s = Object.assign({}, DEFAULTS, settings), reasons = [];
    const free = c.cash - s.reserve - c.remPrep - c.businessDebt - (c.purchaseDue || 0) - (dealCost || 0);
    if (free < 0) reasons.push('السيولة الفعلية لا تغطي الاحتياطي + التجهيز المتبقي + الديون + التزامات الشراء غير المدفوعة' + (dealCost ? ' + تكلفة الصفقة' : '') + ' (النقص ' + fmt(-free) + ')');
    if (!s.approved) reasons.push('لا توجد موافقة مستثمرين مسجلة');
    if (!s.reconciled) reasons.push('الحسابات السابقة غير مطابقة بعد');
    return { ok: reasons.length === 0, free, reasons };
  }

  function validateTx(t) {
    if (!TYPES.includes(t.type)) return 'نوع الحركة غير صحيح';
    if (!isMoney(t.amount) || t.amount <= 0) return 'المبلغ يجب أن يكون أكبر من صفر';
    if (!isDate(t.date)) return 'التاريخ غير صحيح';
    if (CAR_TYPES.includes(t.type) && !t.carId) return 'اختر السيارة';
    if (t.type === 'prep' && !t.category) return 'اختر فئة المصروف';
    if (t.type === 'household' && (!t.category || !['business', 'personal'].includes(t.source))) return 'أكمل بيانات مصروف البيت';
    return null;
  }

  // Integrity of the whole ledger after a hypothetical change (add / edit / delete).
  function checkTxs(settings, cars, txs) {
    const ids = new Set(), tids = new Set();
    for (const c of cars) { if (ids.has(c.id)) return 'معرّف سيارة مكرر'; ids.add(c.id); }
    for (const t of txs) { if (tids.has(t.id)) return 'معرّف حركة مكرر'; tids.add(t.id); }
    const c = compute({ settings, cars, txs });
    if (c.businessDebt < 0) return 'العملية تجعل دين الشغل سالباً (سداد أكبر من الدين المستحق)';
    if (c.personalDebt < 0) return 'العملية تجعل الدين الشخصي سالباً (رد أكبر من الدين المستحق)';
    for (const car of cars) {
      const k = carStats(car, txs), pb = purchasePaidBefore(car);
      if (pb > car.purchaseCost) return 'المدفوع قبل النظام أكبر من تكلفة شراء السيارة: ' + car.name;
      if (k.purchasePaid > car.purchaseCost - pb) return 'مدفوعات الشراء تتجاوز المستحق من ثمن شراء: ' + car.name;
      if (k.overCollected > 0) return 'إجمالي التحصيل (' + fmt(k.collected) + ') يتجاوز سعر البيع المتفق عليه (' + fmt(k.saleAmount) + ') للسيارة: ' + car.name + ' — عدّل سعر البيع أولاً أو صحّح التحصيل';
    }
    for (const t of txs) if (CAR_TYPES.includes(t.type) && !ids.has(t.carId)) return 'توجد حركة مرتبطة بسيارة غير موجودة';
    return null;
  }

  function canDeleteCar(id, txs) {
    const n = txs.filter(t => t.carId === id).length;
    return n ? 'لا يمكن حذف سيارة لها ' + n + ' حركة مالية. احذف الحركات المرتبطة واحدة واحدة أولاً (حتى لا تضيع سجلات مالية بصمت).' : null;
  }

  function dealEval(i, settings, c) {
    const s = Object.assign({}, DEFAULTS, settings);
    const total = i.price + i.prep + i.reserve, profit = i.sale - total;
    const pct = total > 0 ? Math.round(profit * 1000 / total) / 10 : 0;
    const maxPrice = i.sale - i.prep - i.reserve - s.minProfit;
    const checksOk = i.checks.every(Boolean), daysOk = i.days > 0 && i.days <= s.maxDays, profitOk = profit >= s.minProfit;
    const dec = decision(c, s, total), reasons = [];
    if (!profitOk) reasons.push('الربح المتوقع أقل من الحد الأدنى');
    if (!daysOk) reasons.push('مدة التجهيز غير محددة أو أطول من الحد الأقصى');
    if (!checksOk) reasons.push('قائمة الفحص غير مكتملة');
    reasons.push.apply(reasons, dec.reasons);
    return { total, profit, pct, maxPrice, checksOk, daysOk, profitOk, dec, recommend: reasons.length === 0, reasons };
  }

  // Forecast only. Assumptions: operator share is paid out of distributable profit; the part of it used to repay
  // personal debt returns to the business; the rest of the profit is retained for investor capital. Repayments
  // already made are in projAssets/personalDebt, so the hypothetical repayment is capped by the remaining debt.
  function recoveryPlan(c, r) {
    const gap = Math.max(0, c.capital - c.projAssets);
    const profit = Math.round(r.months * r.perMonth * r.avg);
    const userShare = Math.round(profit * r.share / 100);
    const retained = profit - userShare;
    const repay = Math.min(userShare, c.personalDebt);
    const toBusiness = retained + repay, operatorNet = userShare - repay;
    const remaining = Math.max(0, gap - toBusiness);
    const progress = c.capital > 0 ? Math.min(1000, Math.round((c.projAssets + toBusiness) * 1000 / c.capital)) / 10 : 0;
    return { gap, profit, userShare, retained, repay, operatorNet, toBusiness, remaining, progress, debtAfter: c.personalDebt - repay };
  }

  function validateSettings(s) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return 'الإعدادات غير صحيحة';
    for (const k of MONEY_KEYS) if (s[k] !== undefined && !isMoney(s[k])) return 'قيمة غير صحيحة في الإعدادات: ' + k;
    if (s.maxDays !== undefined && !(Number.isInteger(s.maxDays) && s.maxDays >= 0 && s.maxDays <= 365)) return 'مدة التجهيز في الإعدادات غير صحيحة';
    for (const k of ['approved', 'reconciled']) if (s[k] !== undefined && typeof s[k] !== 'boolean') return 'إعداد غير صحيح: ' + k;
    if (s.lastBackup != null && (typeof s.lastBackup !== 'string' || isNaN(Date.parse(s.lastBackup)))) return 'تاريخ آخر نسخة غير صحيح';
    const r = s.recovery;
    if (r !== undefined && (!r || !Number.isInteger(r.months) || r.months < 0 || r.months > 600 || !isMoney(r.avg) || !(Number.isFinite(r.perMonth) && r.perMonth >= 0 && r.perMonth <= 1000) || !(Number.isFinite(r.share) && r.share >= 0 && r.share <= 100))) return 'إعدادات خطة التعافي غير صحيحة';
    return null;
  }
  function sanitizeSettings(s) {
    const o = Object.assign({}, DEFAULTS); s = s || {};
    Object.keys(DEFAULTS).forEach(k => { if (s[k] !== undefined) o[k] = s[k]; });
    o.recovery = Object.assign({}, DEFAULTS.recovery, s.recovery); return o;
  }

  function validateBackup(d) {
    if (!d || typeof d !== 'object' || d.app !== 'ASIA CARS Manager') return 'الملف ليس نسخة احتياطية من ASIA CARS Manager';
    if (d.version !== 1) return 'إصدار النسخة غير مدعوم';
    if (!Array.isArray(d.cars) || !Array.isArray(d.txs)) return 'بنية النسخة غير مكتملة';
    const se = validateSettings(d.settings); if (se) return se;
    const ids = new Set(), tids = new Set();
    for (const c of d.cars) {
      if (!c || typeof c !== 'object' || !ID_RE.test(c.id || '')) return 'معرّف سيارة غير صالح';
      if (ids.has(c.id)) return 'معرّف سيارة مكرر'; ids.add(c.id);
      if (typeof c.name !== 'string' || !c.name.trim() || c.name.length > 120) return 'اسم سيارة غير صالح';
      for (const k of ['model', 'vin', 'notes']) if (c[k] != null && (typeof c[k] !== 'string' || c[k].length > 2000)) return 'نص غير صالح في سيارة';
      if (c.date != null && !isDate(c.date)) return 'تاريخ شراء غير صالح';
      if (c.status != null && !STATUSES.includes(c.status)) return 'حالة سيارة غير صالحة';
      if (!isMoney(c.purchaseCost)) return 'تكلفة شراء غير صالحة';
      for (const k of ['prePaid', 'prepEst', 'expectedSale', 'actualSale', 'prevColl', 'purchasePaidBefore']) if (c[k] != null && !isMoney(c[k])) return 'مبلغ غير صالح في سيارة: ' + k;
    }
    for (const t of d.txs) {
      if (!t || typeof t !== 'object' || !ID_RE.test(t.id || '')) return 'معرّف حركة غير صالح';
      if (tids.has(t.id)) return 'معرّف حركة مكرر'; tids.add(t.id);
      const e = validateTx(t); if (e) return 'حركة تالفة: ' + e;
      if (CAR_TYPES.includes(t.type) ? !ids.has(t.carId) : t.carId != null) return 'علاقة حركة بسيارة غير صالحة';
      for (const k of ['notes', 'category']) if (t[k] != null && (typeof t[k] !== 'string' || t[k].length > 2000)) return 'نص غير صالح في حركة';
    }
    const e = checkTxs(sanitizeSettings(d.settings), d.cars, d.txs);
    return e ? 'النسخة غير متسقة: ' + e : null;
  }

  const api = { DEFAULTS, TYPES, CAR_TYPES, STATUSES, MAXB, isMoney, isDate, escapeHtml, todayMuscat, purchasePaidBefore, parseOMR, fmt, carStats, compute, decision, validateTx, checkTxs, canDeleteCar, dealEval, recoveryPlan, validateSettings, sanitizeSettings, validateBackup };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Finance = api;
})(typeof self !== 'undefined' ? self : this);
