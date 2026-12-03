// V1.0.1 regression tests. Run: node tests/regression.test.js (synthetic data only)
const assert = require('assert'); const F = require('../finance.js');
const O = x => Math.round(x * 1000); let n = 0; const t = (name, fn) => { fn(); n++; console.log('✓', name); };
const car = (o) => Object.assign({ id: 'c1', name: 'Car', model: '2020', date: '2026-01-01', status: 'تحت التجهيز', purchaseCost: O(8000), prePaid: 0, prepEst: O(1000), expectedSale: O(10000), actualSale: 0, prevColl: O(1000) }, o);
const base = () => ({ settings: { capital: O(10000), openingCash: O(100), otherAssets: O(500), openingBDebt: O(500), openingPDebt: O(600) }, cars: [car()], txs: [] });
const tx = o => Object.assign({ id: 't' + Math.random().toString(36).slice(2), date: '2026-01-01' }, o);
const bk = (o) => Object.assign({ app: 'ASIA CARS Manager', version: 1, settings: { capital: O(10000) }, cars: [car()], txs: [] }, o);

t('#1 recovery: investor retained / operator share / repayment separated, no double count', () => {
  const c = F.compute(base()), r = F.recoveryPlan(c, { months: 1, avg: O(400), perMonth: 2, share: 50 });
  assert.deepStrictEqual([r.profit, r.userShare, r.retained, r.repay, r.operatorNet, r.toBusiness], [O(800), O(400), O(400), O(400), 0, O(800)]);
  assert.strictEqual(r.remaining, O(1900) - O(800)); assert.strictEqual(r.progress, 89.0);
  assert.strictEqual(r.retained + r.userShare, r.profit);            // profit fully allocated once
  assert.strictEqual(r.operatorNet + r.repay, r.userShare);          // repayment comes out of the share, not on top
  const s = base(); s.txs.push(tx({ type: 'personalRepay', amount: O(500) }));  // actual repayment already in assets/debt
  const c2 = F.compute(s), r2 = F.recoveryPlan(c2, { months: 12, avg: O(1000), perMonth: 5, share: 100 });
  assert.strictEqual(c2.personalDebt, O(100)); assert.strictEqual(r2.repay, O(100)); assert.strictEqual(r2.retained, 0);
  assert.strictEqual(r2.toBusiness, O(100)); assert.strictEqual(r2.debtAfter, 0);
});
t('#9 recovery defaults: 3 months, 300 OMR per car', () => { assert.strictEqual(F.DEFAULTS.recovery.months, 3); assert.strictEqual(F.DEFAULTS.recovery.avg, O(300)); });
t('#8 recovery percentage has one decimal', () => { const s = base(); s.settings.openingCash = O(620); assert.strictEqual(F.compute(s).projAssets, O(8620)); assert.strictEqual(F.compute(s).recovery, 86.2); assert.strictEqual(F.compute(s).recovery.toFixed(1), '86.2'); });

t('#2 purchase commitments tracked separately and counted once', () => {
  const s = base(); s.cars[0].purchaseCost = O(5000); s.cars[0].purchasePaidBefore = O(2000); s.cars[0].prepEst = 0; s.cars[0].expectedSale = O(6000); s.cars[0].prevColl = 0;
  let c = F.compute(s); assert.strictEqual(c.purchaseDue, O(3000)); const net0 = c.projNetCash;
  assert.strictEqual(net0, O(100) + O(6000) - O(500) - O(3000));
  s.txs.push(tx({ type: 'purchase', carId: 'c1', amount: O(1000) })); c = F.compute(s);
  assert.deepStrictEqual([c.purchaseDue, c.cash, c.projNetCash], [O(2000), O(-900), net0]);   // paying commitment: net unchanged
  assert.strictEqual(F.carStats(s.cars[0], s.txs).totalCost, O(5000));                          // cost not doubled
  assert.strictEqual(F.checkTxs(s.settings, s.cars, s.txs), null);
  s.txs.push(tx({ type: 'purchase', carId: 'c1', amount: O(2001) })); assert.ok(F.checkTxs(s.settings, s.cars, s.txs));
});
t('#2 legacy cars (no purchasePaidBefore) are treated as fully paid; commitments reduce purchase decision', () => {
  const s = base(); assert.strictEqual(F.compute(s).purchaseDue, 0);
  s.settings.openingCash = O(6000); s.settings.approved = s.settings.reconciled = true; assert.ok(F.decision(F.compute(s), s.settings, 0).ok);
  s.cars.push(car({ id: 'c2', purchaseCost: O(2000), purchasePaidBefore: 0, prepEst: 0, expectedSale: 0, prevColl: 0 }));
  const d = F.decision(F.compute(s), s.settings, 0); assert.ok(!d.ok); assert.ok(d.reasons[0].includes('التزامات الشراء'));
});

t('#3 backup validation rejects invalid data', () => {
  assert.strictEqual(F.validateBackup(bk()), null);
  const bad = {
    'version 2': bk({ version: 2 }), 'version 0': bk({ version: 0 }), 'no version': bk({ version: undefined }), 'wrong app': bk({ app: 'x' }),
    'negative money': bk({ cars: [car({ purchaseCost: -1 })] }), 'float money': bk({ cars: [car({ prevColl: 1.5 })] }), 'string money': bk({ cars: [car({ prepEst: '100' })] }),
    'NaN money': bk({ cars: [car({ expectedSale: NaN })] }), 'unsafe int': bk({ cars: [car({ expectedSale: 2 ** 60 })] }),
    'dup car id': bk({ cars: [car(), car()] }), 'dup tx id': bk({ txs: [tx({ id: 'x', type: 'expense', amount: 5 }), tx({ id: 'x', type: 'expense', amount: 6 })] }),
    'bad car date': bk({ cars: [car({ date: '2026-02-30' })] }), 'bad tx date': bk({ txs: [tx({ type: 'expense', amount: 5, date: '2026-13-01' })] }),
    'tx unknown car': bk({ txs: [tx({ type: 'collection', carId: 'nope', amount: 5 })] }), 'carId on non-car tx': bk({ txs: [tx({ type: 'expense', carId: 'c1', amount: 5 })] }),
    'zero tx': bk({ txs: [tx({ type: 'expense', amount: 0 })] }), 'bad status': bk({ cars: [car({ status: 'x' })] }),
    'unsafe id (HTML)': bk({ cars: [car({ id: '"><img src=x onerror=alert(1)>' })] }),
    'bad settings money': bk({ settings: { reserve: -5 } }), 'bad maxDays': bk({ settings: { maxDays: -1 } }), 'bad bool': bk({ settings: { approved: 'yes' } }), 'bad lastBackup': bk({ settings: { lastBackup: 'zzz' } }),
    'bad recovery': bk({ settings: { recovery: { months: 3, avg: 1, perMonth: 2, share: 150 } } }),
    'paidBefore > cost': bk({ cars: [car({ purchasePaidBefore: O(9000) })] }),
    'over-collected': bk({ cars: [car({ prevColl: O(20000) })] }), 'repay > debt': bk({ txs: [tx({ type: 'personalRepay', amount: O(1) })] }),
    'household w/o source': bk({ txs: [tx({ type: 'household', category: 'x', amount: 5 })] }), 'not object': null, 'txs not array': bk({ txs: {} })
  };
  for (const [k, v] of Object.entries(bad)) assert.ok(F.validateBackup(v), 'should reject: ' + k);
  const s = F.sanitizeSettings({ capital: 5, evil: 1, __proto__x: 2 }); assert.ok(!('evil' in s)); assert.strictEqual(s.recovery.months, 3);
});

t('#4 date: Asia/Muscat YYYY-MM-DD via formatToParts', () => {
  assert.strictEqual(F.todayMuscat(new Date('2026-12-03T21:00:00Z')), '2026-12-04');   // UTC+4 crosses midnight
  assert.strictEqual(F.todayMuscat(new Date('2026-12-03T19:59:00Z')), '2026-12-03');
  assert.strictEqual(F.todayMuscat(new Date('2026-01-01T00:00:00Z')), '2026-01-01');
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(F.todayMuscat()));
});

t('#5 collections beyond agreed price are explicit errors', () => {
  const s = base(); s.txs.push(tx({ type: 'collection', carId: 'c1', amount: O(9000) })); assert.strictEqual(F.checkTxs(s.settings, s.cars, s.txs), null); // exactly equal
  s.txs.push(tx({ type: 'collection', carId: 'c1', amount: 1 })); assert.ok(/يتجاوز سعر البيع/.test(F.checkTxs(s.settings, s.cars, s.txs)));
  const e = base(); e.txs.push(tx({ type: 'collection', carId: 'c1', amount: O(4000) }));
  e.cars[0].actualSale = O(4500); assert.ok(F.checkTxs(e.settings, e.cars, e.txs));          // lowering sale below collected
  e.cars[0].actualSale = O(5000); assert.strictEqual(F.checkTxs(e.settings, e.cars, e.txs), null);
  e.cars[0].prevColl = O(1500); assert.ok(F.checkTxs(e.settings, e.cars, e.txs));            // raising historical collections
  assert.strictEqual(F.carStats(e.cars[0], e.txs).overCollected, O(500));
});
t('#5 car with linked transactions cannot be deleted silently', () => {
  const s = base(); s.txs.push(tx({ type: 'prep', carId: 'c1', category: 'تصليح', amount: O(10) }));
  assert.ok(F.canDeleteCar('c1', s.txs)); assert.strictEqual(F.canDeleteCar('c1', []), null);
  assert.ok(F.checkTxs(s.settings, [], s.txs));                                               // orphaned txs rejected too
});
t('#10 escaping + parse limits', () => {
  assert.strictEqual(F.escapeHtml('"><img onerror=\'x\'>`'), '&quot;&gt;&lt;img onerror=&#39;x&#39;&gt;&#96;');
  assert.strictEqual(F.parseOMR('99999999999999999'), null); assert.strictEqual(F.parseOMR('1000000000'), 1e12 - 0 === 1e12 ? 1e12 : null);
});
console.log('\nAll ' + n + ' regression groups passed');
