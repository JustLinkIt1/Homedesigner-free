// Test only: our server's answers for the AI bar, inside the page. Nothing leaves it.
(function () {
  var real = window.fetch.bind(window), points = 400;
  window.__ai = []; window.__ev = []; window.__aiWait = 300; window.__aiFail = false;
  window.__setPoints = function (n) { points = n; };
  var json = function (o, s) { return new Response(JSON.stringify(o), { status: s || 200, headers: { 'Content-Type': 'application/json' } }); };
  var state = function () { return { balance: points, features: { plan_chat: { points: 100 }, plan_design: { points: 300 } }, packs: [{ id: 'p', points: 2000, playProductId: 'points_2000' }], cardCheckout: false, lifetime: { granted: 400, purchased: 0, spent: 400 - points }, available: { plan_chat: true, plan_assist: true, plan_design: true }, proBundle: { points: 3000, approxPlans: 10, approxEdits: 30 } }; };
  window.fetch = function (u, o) {
    var url = String((u && u.url) || u); if (!/sync\.example\.test/.test(url)) return real(u, o);
    var body = {}; try { body = JSON.parse((o && o.body) || '{}'); } catch (e) { /* */ }
    if (/\/v1\/events/.test(url)) { (body.events || []).forEach(function (e) { window.__ev.push(e.event + ':' + (e.detail || '')); }); return Promise.resolve(new Response('{}', { status: 202 })); }
    if (/capabilities/.test(url)) return Promise.resolve(json({ plan_assist: true, plan_chat: true, plan_design: true }));
    if (/\/v1\/points$/.test(url)) return Promise.resolve(json(state()));
    if (/\/v1\/ai\/assistant/.test(url)) {
      window.__ai.push(body); if (body.giveBack) { points += 100; return Promise.resolve(json(state())); }
      var room = (window.useDesign.getState().rooms[0] || {}).name;
      return new Promise(function (ok) { setTimeout(function () {
        if (window.__aiFail) { ok(json({ error: 'The assistant did not answer. Please try again.' }, 503)); return; }
        var w = body.request || '', a = { kind: 'change', reply: 'Done: ' + w, choices: [], ops: [], storeys: [], charged: 100 };
        if (/storey/i.test(w)) a.ops = [{ op: 'copy_storey', where: 'above', name: 'Test storey' }];
        else if (/extra room/i.test(w)) a.ops = window.useDesign.getState().rooms.flatMap(function (r) { return ['north','south','east','west'].map(function (d) { return { op: 'add_room', room: r.name, name: 'Extra', side: d }; }); }).slice(0, 40);
        else if (/style/i.test(w)) a.ops = [{ op: 'home_style', style: 'art-deco' }];
        else if (/\?$/.test(w)) { a.kind = 'ask'; a.charged = 0; a.reply = 'Which room do you mean?'; a.choices = ['The first one', 'All of them']; }
        else a.ops = [{ op: 'set_floor', room: room, material: 'concrete' }];
        if (a.kind === 'change') points -= 100; a.balance = points; ok(json(a));
      }, window.__aiWait); });
    }
    return Promise.resolve(json({ error: 'test' }, 503));
  };
})();
