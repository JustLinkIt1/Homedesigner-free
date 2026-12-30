// Test only: stands in for Google Play's answers. Everything else is the real app.
(function () {
  var C = window.Capacitor; if (!C || !C.nativePromise) { console.error('no bridge'); return; }
  var real = C.nativePromise.bind(C), LS = localStorage;
  var note = function (w, d) { var l = JSON.parse(LS.getItem('fake.log') || '[]'); l.push({ t: Date.now(), w: w, d: d || '', v: document.visibilityState, f: document.hasFocus() }); LS.setItem('fake.log', JSON.stringify(l)); };
  var fail = function (m, c) { var e = new C.Exception(m, c); e.code = c; e.message = m; return Promise.reject(e); };
  var later = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var up = function () { return navigator.onLine && LS.getItem('fake.store') !== 'down' && Date.now() >= Number(LS.getItem('fake.upAt') || 0); };
  var P = { pro_monthly: ['€2.99', 2990000, 'P1M', 'monthly'], pro_yearly: ['€7.99', 7990000, 'P1Y', 'yearly'], pro_lifetime: ['€14.99', 14990000, null, null] };
  var open = false;
  C.nativePromise = function (plugin, method, o) {
    if (plugin !== 'PlayBilling') return real(plugin, method, o);
    if (method === 'connect' || method === 'reconnect') return later(200).then(function () { return { ready: true }; });
    if (method === 'getPurchases') return later(100).then(function () { return { purchases: LS.getItem('fake.owned') ? [{ products: ['pro_lifetime'], purchaseToken: 'test', purchaseState: 1, acknowledged: true, purchaseTime: Date.now() }] : [] }; });
    if (method === 'getProduct') return later(400).then(function () { if (!up()) return fail('Product query failed (Play 12: test)', '12'); var p = P[o.productId]; return { product: { identifier: o.productId, title: 'Pro', description: 'Pro', priceString: p[0], priceAmountMicros: p[1], currencyCode: 'EUR', offerToken: p[2] ? 'x' : undefined, basePlanId: p[3] || undefined, billingPeriod: p[2] || undefined } }; });
    if (method === 'purchase') {
      if (open) { note('refused'); return fail('Another purchase is already in progress', 'PURCHASE_IN_PROGRESS'); }
      if (!up()) { note('failed', o.productId); return later(300).then(function () { return fail('Purchase launch failed (Play 12: test)', '12'); }); }
      open = true; note('window', o.productId); LS.removeItem('fake.close');
      return new Promise(function (res, rej) { var i = setInterval(function () { if (!LS.getItem('fake.close')) return; clearInterval(i); open = false; note('closed'); fail('Purchase cancelled.', 'USER_CANCELED').catch(rej); }, 200); });
    }
    return Promise.resolve({});
  };
  document.addEventListener('visibilitychange', function () { note('now-' + document.visibilityState); });
  note('start');
})();
