// Run: node tests/finance.test.js   (synthetic data only)
const assert = require('assert'); const F = require('../finance.js');
const O = x => Math.round(x * 1000); let n = 0;
const t = (name, fn) => { fn(); n++; console.log('✓', name); };
const base = () => ({
  settings: { capital: O(10000), openingCash: O(100), otherAssets: O(500), openingBDebt: O(500), openingPDebt: O(600) },
  cars: [{ id: 'c1', name: 'Car', model: '2020', purchaseCost: O(8000), prePaid: 0, prepEst: O(1000), expectedSale: O(10000), actualSale: 0, prevColl: O(1000) }],
  txs: [] });
const tx = (o, i) => Object.assign({ id: 't' + Math.random(), date: '2026-01-01' }, o);
t('parse/format', () => { assert.strictEqual(F.parseOMR('12.5'), 12500); assert.strictEqual(F.parseOMR('١٢٫٣٤٥'), 12345); assert.strictEqual(F.parseOMR('1.2345'), null); assert.strictEqual(F.fmt(1234567), '1,234.567'); assert.strictEqual(F.fmt(-50), '-0.050'); });
t('initial scenario', () => { const c = F.compute(base()); assert.deepStrictEqual([c.cash, c.projNetCash, c.projAssets, c.gap, c.gapAfter, c.recovery], [O(100), O(7600), O(8100), O(1900), O(1300), 81]); assert.strictEqual(c.remColl, O(9000)); });
t('A,B,C,D sequence', () => {
  const s = base();
  s.txs.push(tx({ type: 'collection', carId: 'c1', amount: O(1000) })); let c = F.compute(s);
  assert.deepStrictEqual([c.cash, c.remColl, c.projAssets], [O(1100), O(8000), O(8100)]);
  s.txs.push(tx({ type: 'prep', carId: 'c1', amount: O(200), category: 'قطع غيار' })); c = F.compute(s);
  assert.deepStrictEqual([c.cash, c.remPrep, c.projAssets], [O(900), O(800), O(8100)]);
  s.txs.push(tx({ type: 'household', source: 'business', category: 'إيجار', amount: O(50) })); c = F.compute(s);
  assert.deepStrictEqual([c.cash, c.personalDebt, c.projAssets], [O(850), O(650), O(8050)]);
  s.txs.push(tx({ type: 'personalRepay', amount: O(100) })); c = F.compute(s);
  assert.deepStrictEqual([c.cash, c.personalDebt, c.projAssets], [O(950), O(550), O(8150)]);
});
t('household funded by personal money has no business effect', () => { const s = base(); const a = F.compute(s); s.txs.push(tx({ type: 'household', source: 'personal', category: 'أكل وشرب', amount: O(30) }), tx({ type: 'income', amount: O(500) })); assert.deepStrictEqual(F.compute(s), a); });
t('edit and delete recompute', () => { const s = base(); const x = tx({ type: 'collection', carId: 'c1', amount: O(1000) }); s.txs.push(x); x.amount = O(400); assert.strictEqual(F.compute(s).cash, O(500)); s.txs = []; assert.deepStrictEqual(F.compute(s), F.compute(base())); });
t('duplicate models stay separate', () => { const s = base(); s.cars.push(Object.assign({}, s.cars[0], { id: 'c2', prevColl: 0 })); s.txs.push(tx({ type: 'collection', carId: 'c2', amount: O(500) })); assert.strictEqual(F.carStats(s.cars[0], s.txs).collRemaining, O(9000)); assert.strictEqual(F.carStats(s.cars[1], s.txs).collRemaining, O(9500)); });
t('partial collections & actual sale price', () => { const s = base(); s.txs.push(tx({ type: 'collection', carId: 'c1', amount: O(2000) })); s.cars[0].actualSale = O(9000); const k = F.carStats(s.cars[0], s.txs); assert.strictEqual(k.collRemaining, O(6000)); assert.strictEqual(k.profit, O(9000) - O(9000)); assert.ok(k.actual); });
t('sold car not treated as collected', () => { const s = base(); s.cars[0].status = 'مباعة'; assert.strictEqual(F.carStats(s.cars[0], s.txs).collRemaining, O(9000)); });
t('prep overrun: remaining floors at 0, cost includes overrun', () => { const s = base(); s.txs.push(tx({ type: 'prep', carId: 'c1', amount: O(1200), category: 'تصليح' })); const k = F.carStats(s.cars[0], s.txs); assert.strictEqual(k.prepRemaining, 0); assert.strictEqual(k.totalCost, O(8000) + O(1200)); });
t('new car purchase: cash out once, cost counted from car only', () => { const s = base(); s.cars.push({ id: 'c3', name: 'N', model: '', purchaseCost: O(2000), purchasePaidBefore: 0, prePaid: 0, prepEst: 0, expectedSale: O(3000), prevColl: 0 }); s.txs.push(tx({ type: 'purchase', carId: 'c3', amount: O(2000) })); assert.strictEqual(F.compute(s).cash, O(100) - O(2000)); assert.strictEqual(F.carStats(s.cars[1], s.txs).totalCost, O(2000)); assert.strictEqual(F.checkTxs(s.settings, s.cars, s.txs), null); s.txs.push(tx({ type: 'purchase', carId: 'c3', amount: O(1) })); assert.ok(F.checkTxs(s.settings, s.cars, s.txs)); });
t('business loans are liabilities; repayments limited', () => { const s = base(); s.txs.push(tx({ type: 'loan', amount: O(1000) })); let c = F.compute(s); assert.deepStrictEqual([c.cash, c.businessDebt, c.projAssets], [O(1100), O(1500), O(8100)]); s.txs.push(tx({ type: 'debtpay', amount: O(1500) })); assert.strictEqual(F.checkTxs(s.settings, s.cars, s.txs), null); s.txs.push(tx({ type: 'debtpay', amount: O(1) })); assert.ok(F.checkTxs(s.settings, s.cars, s.txs)); });
t('deleting a loan that was repaid is rejected', () => { const s = base(); const l = tx({ type: 'loan', amount: O(1000) }); s.txs.push(l, tx({ type: 'debtpay', amount: O(1400) })); assert.ok(F.checkTxs(s.settings, s.cars, s.txs.filter(x => x !== l))); });
t('personal repay cannot exceed personal debt', () => { const s = base(); s.txs.push(tx({ type: 'personalRepay', amount: O(601) })); assert.ok(F.checkTxs(s.settings, s.cars, s.txs)); });
t('tx validation', () => { assert.ok(F.validateTx({ type: 'collection', amount: 0, date: '2026-01-01', carId: 'c1' })); assert.ok(F.validateTx({ type: 'collection', amount: -5, date: '2026-01-01', carId: 'c1' })); assert.ok(F.validateTx({ type: 'collection', amount: 5, date: '2026-01-01' })); assert.ok(F.validateTx({ type: 'prep', amount: 5, date: '2026-01-01', carId: 'c1' })); assert.strictEqual(F.validateTx({ type: 'expense', amount: 5, date: '2026-01-01' }), null); });
t('purchase decision (future collections not cash)', () => { const s = base(); s.settings.approved = true; s.settings.reconciled = true; let d = F.decision(F.compute(s), s.settings, 0); assert.ok(!d.ok); s.settings.openingCash = O(6000); d = F.decision(F.compute(s), s.settings, 0); assert.ok(d.ok); assert.ok(!F.decision(F.compute(s), s.settings, O(3000)).ok); s.settings.approved = false; assert.ok(!F.decision(F.compute(s), s.settings, 0).ok); });
t('deal evaluation', () => { const s = base(); s.settings.openingCash = O(20000); s.settings.approved = s.settings.reconciled = true; const c = F.compute(s); const i = { price: O(2000), prep: O(300), reserve: O(100), sale: O(3000), days: 7, checks: Array(9).fill(true) }; let r = F.dealEval(i, s.settings, c); assert.strictEqual(r.profit, O(600)); assert.strictEqual(r.maxPrice, O(2300)); assert.ok(r.recommend); i.checks[3] = false; assert.ok(!F.dealEval(i, s.settings, c).recommend); });
t('recovery plan', () => { const c = F.compute(base()); const r = F.recoveryPlan(c, { months: 6, avg: O(400), perMonth: 2, share: 50 }); assert.strictEqual(r.profit, O(4800)); assert.strictEqual(r.userShare, O(2400)); assert.strictEqual(r.repay, O(600)); assert.strictEqual(r.remaining, O(0)); });
t('backup validation', () => { const s = base(); const ok = { app: 'ASIA CARS Manager', version: 1, settings: s.settings, cars: s.cars, txs: [] }; assert.strictEqual(F.validateBackup(ok), null); assert.ok(F.validateBackup({ app: 'x' })); assert.ok(F.validateBackup(Object.assign({}, ok, { version: 9 }))); assert.ok(F.validateBackup(Object.assign({}, ok, { txs: [{ id: 'z', type: 'collection', amount: 0 }] }))); });
console.log('\nAll ' + n + ' test groups passed');
