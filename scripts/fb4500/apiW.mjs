// FB4500 section W (ERP-USDWALLET-OBS O1, batch 1347): the key that ties an Apply from Wallet tick to its order (shared/walletView.js
// walletRateKey, read by the Receive Payment window). Runs against the app tree's own module (APP_DIR); the private server is not used.
// One PASS / FAIL line per check (step id first).
const m = await import(process.env.APP_DIR + '/shared/walletView.js');
const check = (sid, name, cond, info = '') => console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 400)));
const k = (o, p = '') => m.walletRateKey(o, p);
const le = { id: 'o1', currency: 'L.E.', customerName: 'Old Co' };
check('FB4550', 'L.E. order stored without a rate, then given rate 1 by the server on another edit: the tick key is unchanged (the tick stays; was cleared)', k(le) === k({ ...le, conversionRate: 1 }), [k(le), k({ ...le, conversionRate: 1 })]);
check('FB4551', 'L.E. order: a rate 0, 50 or text stored on it does not change the key either (an L.E. order uses no rate)', [0, 50, 'x'].every(r => k({ ...le, conversionRate: r }) === k(le)));
const usd = { id: 'o2', currency: 'USD', conversionRate: 50, customerName: 'Dollar Co' };
check('FB4552', 'neighbour: USD order rate 50 -> 40, or cleared: the key changes (the tick is cleared, as before)', k(usd) !== k({ ...usd, conversionRate: 40 }) && k(usd) !== k({ ...usd, conversionRate: undefined }));
check('FB4553', 'neighbour: L.E. order switched to USD (rate 1 or 50): the key changes', k(le) !== k({ ...le, currency: 'USD', conversionRate: 1 }) && k(le) !== k({ ...le, currency: 'USD', conversionRate: 50 }));
check('FB4554', 'neighbour: customer or project changed on an L.E. order: the key changes', k(le) !== k({ ...le, customerName: 'Other Co' }) && k(le, 'P1') !== k(le, 'P2'));
