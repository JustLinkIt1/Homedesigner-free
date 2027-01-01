(() => {
  // ../_tmp/t34/flow-sim.mjs
  function flow({ page, check, snap, sleep, tapAt }) {
    const P = () => page();
    const until = async (what, fn, ms = 6e4) => {
      const end = Date.now() + ms;
      for (; ; ) {
        try {
          if (await fn()) return true;
        } catch {
        }
        if (Date.now() > end) {
          console.log("timeout:", what);
          return false;
        }
        await sleep(250);
      }
    };
    const has = (s) => P().evaluate((q) => {
      const e = document.querySelector(q);
      return !!e && e.getBoundingClientRect().width > 0;
    }, s);
    const click = async (s, text) => {
      const ok = await P().evaluate(([q, t]) => {
        const b = [...document.querySelectorAll(q)].find((e) => (!t || `${e.getAttribute("aria-label") ?? ""}|${e.textContent}`.includes(t)) && e.getBoundingClientRect().width > 0);
        if (!b) return false;
        b.click();
        return true;
      }, [s, text ?? ""]);
      if (!ok) console.log("nothing to tap:", s, text ?? "");
      return ok;
    };
    const st = (f, a) => P().evaluate(([src, x]) => (0, eval)(`(${src})`)(window.useDesign.getState(), x), [f.toString(), a ?? null]);
    const toast = () => P().evaluate(() => [...document.querySelectorAll(".toast")].map((x) => x.textContent).join(" / "));
    const calm = async () => {
      for (const [s, t] of [[".coach button", "Skip"], [".pro-later", ""], ["button", "No thanks"]]) if (await has(s) && s !== "button") await click(s, t);
    };
    const home = async () => {
      if (await has(".ps-nav")) return;
      await click(".brand");
      if (!await until("home", () => has(".ps-nav"), 8e3)) {
        await click("button", "My projects");
        await until("home", () => has(".ps-nav"), 8e3);
      }
    };
    const tab = async (name) => {
      await home();
      await click(".ps-nav button", name);
      await sleep(900);
    };
    const ready3d = async (t0) => {
      await until("3D cover", async () => await has(".stage-loading") || Date.now() - t0 > 3e3, 5e3);
      const ok = await until("3D ready", async () => await has(".stage-wrap canvas, .stage canvas, canvas") && !await has(".stage-loading"), 24e4);
      let free = 0;
      while (free < 4) {
        const a = Date.now();
        await P().evaluate(() => new Promise((r) => requestAnimationFrame(() => r(1))));
        free = Date.now() - a < 400 ? free + 1 : 0;
        if (Date.now() - t0 > 3e5) break;
      }
      return { ok, ms: Date.now() - t0 };
    };
    async function showcase(name) {
      await tab("Templates");
      await click(".hs-show-card", name);
      await until("detail", () => has(".hs-td"), 1e4);
      await sleep(1500);
      const t0 = Date.now();
      await click(".hs-td .hs-btn.is-primary");
      await until("editor", () => has(".view-toggle"), 3e4);
      await sleep(200);
      if (await st((s) => s.view) !== "3d") await click(".view-toggle button", "3D");
      const r = await ready3d(t0);
      await sleep(1500);
      const n = await st((s) => ({ f: s.furniture.length, w: s.walls.length, v: s.view, name: s.projectName }));
      snap(`home-${name.split(" ")[0]}`);
      console.log(`TIME 3D ${name}: ${r.ms} ms`, JSON.stringify(n));
      check(`${name}: opens in 3D`, r.ok && n.w > 3 && n.f > 10, JSON.stringify(n));
      return r.ms;
    }
    async function pdf(set) {
      await tab("Projects");
      if (!await click("button", "Import a 2D plan")) await click(".ps-hero-new");
      await until("import window", () => has(".modal-body"), 15e3);
      await sleep(800);
      await set();
      const seen = await until("walls", () => P().evaluate(() => /Trace \d+ walls/.test(document.querySelector(".import-foot .btn.primary")?.textContent ?? "")), 12e4);
      await snap("pdf-walls");
      const t0 = Date.now();
      await click(".import-foot .btn.primary");
      await sleep(300);
      if (await st((s) => s.view) !== "3d") await click(".view-toggle button", "3D");
      const r = await ready3d(t0);
      const n = await st((s) => ({ w: s.walls.length, r: s.rooms.length, v: s.view }));
      await snap("pdf-3d");
      console.log(`TIME 3D imported plan: ${r.ms} ms`, JSON.stringify(n));
      check("PDF: walls, then 3D", seen && r.ok && n.w >= 6, JSON.stringify(n));
      return r.ms;
    }
    const to2d = async () => {
      await click(".view-toggle button", "2D");
      await sleep(2500);
    };
    const to3d = async () => {
      const t0 = Date.now();
      await click(".view-toggle button", "3D");
      return ready3d(t0);
    };
    const pickOne = (re, k = 1) => st((s, [src, n]) => {
      const m = s.furniture.filter((f) => new RegExp(src).test(f.type)).slice(0, n);
      return m.map((f) => ({ id: f.id, type: f.type }));
    }, [re, k]);
    const select = (id) => st((s, i) => {
      s.select({ kind: "furniture", id: i });
    }, id);
    const typeOf = (id) => st((s, i) => s.furniture.find((f) => f.id === i)?.type, id);
    const wall = () => has(".pro-upsell");
    async function swap(where) {
      const [one] = await pickOne("sofa");
      if (!one) {
        check(`swap in ${where}: a sofa to swap`, false);
        return;
      }
      await select(one.id);
      await sleep(1800);
      const btn = await until("Swap button", () => click(".sel-ring button, .sel-row button, .swap-open", "Swap"), 8e3);
      check(`swap in ${where}: the button is there`, btn);
      if (!await until("row", () => has(".swap-tile"), 1e4)) {
        snap("no-swap");
        check(`swap in ${where}: the row opens`, false);
        return;
      }
      await sleep(1500);
      await snap(`swap-${where}`);
      const seen = /* @__PURE__ */ new Set();
      let locked = 0;
      const N = await P().evaluate(() => document.querySelectorAll(".swap-tile").length);
      for (let i = 0; i < N && seen.size < 3; i++) {
        const on = await P().evaluate((k) => {
          const t = document.querySelectorAll(".swap-tile")[k];
          if (t.getAttribute("aria-pressed") === "true") return null;
          t.click();
          return t.dataset.type;
        }, i);
        if (!on) continue;
        await sleep(1500);
        if (await wall()) {
          locked++;
          await click(".pro-later");
          await sleep(900);
          if (locked > 2) break;
          continue;
        }
        seen.add(await typeOf(one.id));
      }
      snap(`swap-${where}-after`);
      check(`swap in ${where}: the piece becomes what was tapped`, seen.size >= 1 && !seen.has(one.type), `${one.type} -> ${[...seen]} (${N} choices, ${locked} locked)`);
      if (await has(".swap-back")) {
        await click(".swap-back");
        await sleep(900);
        check(`swap in ${where}: Original brings it back`, await typeOf(one.id) === one.type);
      }
      await click(".swap-tile:not(.on)");
      await sleep(900);
      if (await wall()) {
        await click(".pro-later");
        await sleep(700);
      }
      if (await has(".swap-done")) await click(".swap-done");
      await sleep(700);
      check(`swap in ${where}: Done closes the row`, !await has(".swap-picker"));
      await st((s) => s.clearSelection());
      await sleep(500);
    }
    async function several() {
      const two = await pickOne("chair", 3);
      const at0 = await st((s, ids) => ids.map((i) => s.furniture.find((f) => f.id === i).position), two.map((x) => x.id));
      await select(two[0].id);
      await sleep(1500);
      const more = await click(".sel-ring button, .sel-row button", "Select");
      await sleep(700);
      await st((s, ids) => {
        for (const i of ids) if (!s.selectedIds.includes(i)) s.toggleSelected(i);
      }, two.map((x) => x.id));
      await sleep(1500);
      await snap("several");
      const n = await st((s) => s.selectedIds.length);
      check("select several: the button and the marks", more && n >= 3, `button ${more}, marked ${n}`);
      await st((s) => s.clearSelection());
      await sleep(500);
    }
    async function styles(where, each) {
      const before = await st((s) => JSON.stringify([s.furniture.map((f) => f.type), s.rooms.map((r) => r.floorMaterial), s.walls.map((w) => w.color)]));
      if (!await click(".style-launch")) {
        snap("no-style");
        check(`styles in ${where}: the button`, false);
        return;
      }
      await until("styles", () => has(".style-tile"), 8e3);
      await sleep(1500);
      const N = await P().evaluate(() => document.querySelectorAll(".style-tile").length);
      const t = [];
      for (let i = 0; i < N; i++) {
        const a = Date.now();
        await P().evaluate((k) => document.querySelectorAll(".style-tile")[k].click(), i);
        await sleep(300);
        await until("style on", () => st((s) => !!s.styleTry), 2e4);
        await P().evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))));
        t.push(Date.now() - a);
        await sleep(2500);
        each?.();
        if (i === 0 || i === N - 1) await snap(`style-${where}-${i + 1}`);
      }
      console.log(`TIME styles in ${where}: ${t.join(", ")} ms`);
      const during = await st((s) => JSON.stringify([s.furniture.map((f) => f.type), s.rooms.map((r) => r.floorMaterial), s.walls.map((w) => w.color)]));
      check(`styles in ${where}: six, and the home changes`, N === 6 && during !== before, `${N}`);
      await click(".style-picker .swap-done");
      await sleep(1800);
      const walls = await P().evaluate(() => document.querySelectorAll(".pro-upsell").length);
      await snap(`style-${where}-pro`);
      check(`styles in ${where}: "Keep this style" opens the Pro screen once`, walls === 1, `${walls}`);
      await click(".pro-later");
      await sleep(1500);
      check(`styles in ${where}: the Pro screen closes and stays closed`, !await wall());
      await click(".style-close");
      await sleep(1500);
      const after = await st((s) => JSON.stringify([s.furniture.map((f) => f.type), s.rooms.map((r) => r.floorMaterial), s.walls.map((w) => w.color)]));
      check(`styles in ${where}: closed without keeping, the home is as before`, after === before && !await has(".style-picker"));
    }
    async function door() {
      try {
        await door1();
      } finally {
        if (await has(".walk-exit")) {
          await click(".walk-exit");
          await sleep(2500);
        }
      }
    }
    async function door1() {
      if (!await click(".walk-start, button", "Walk through")) {
        snap("no-walk");
        check("door: the walk starts", false);
        return;
      }
      await until("walk", () => has(".walk-look, .walk-exit"), 2e4);
      await sleep(5e3);
      await snap("walk");
      const near = () => has(".walk-door");
      const k = (key, down) => P().evaluate(([c, d]) => {
        const e = new KeyboardEvent(d ? "keydown" : "keyup", { code: c, key: c.slice(-1).toLowerCase(), bubbles: true });
        (document.activeElement ?? document.body).dispatchEvent(e);
        window.dispatchEvent(new KeyboardEvent(d ? "keydown" : "keyup", { code: c, key: c.slice(-1).toLowerCase() }));
      }, [key, down]);
      const rooms = async () => {
        if (!await has(".walk-places")) {
          await click(".walk-room");
          await sleep(500);
        }
        return P().evaluate(() => [...document.querySelectorAll(".walk-places button")].map((b, i) => ({ i, n: b.textContent, a: parseFloat(b.querySelector("small")?.textContent) || 99 })).sort((a, b) => a.a - b.a));
      };
      const list = await rooms();
      let said1 = "";
      for (const r of list.slice(0, 9)) {
        if (await near()) break;
        await rooms();
        await P().evaluate((k2) => document.querySelectorAll(".walk-places button")[k2].click(), r.i);
        await sleep(1300);
        said1 = r.n;
        for (let i = 0; i < 9 && !await near(); i++) {
          const q = await P().evaluate(() => {
            const b = (document.querySelector(".walk-look") ?? document.querySelector("canvas")).getBoundingClientRect();
            return { x: b.left + b.width * 0.75, y: b.top + b.height * 0.35, w: b.width };
          });
          const m = P().mouse;
          await m.move(q.x, q.y);
          await m.down();
          await m.move(q.x - Math.min(80, q.w * 0.45), q.y, { steps: 5 });
          await sleep(320);
          await m.up();
          await sleep(300);
          if (await near()) break;
          if (i % 3 === 2) {
            await k("KeyW", true);
            await sleep(350);
            await k("KeyW", false);
            await sleep(250);
          }
        }
      }
      console.log("door: looked in", said1);
      if (!await near()) {
        snap("no-door");
        check("door: one came within reach", false);
        await click(".walk-exit");
        await sleep(2e3);
        return;
      }
      await sleep(600);
      const said = [];
      for (let i = 0; i < 2; i++) {
        said.push(await P().evaluate(() => document.querySelector(".walk-door")?.innerText.split("\n")[0]));
        await snap(`door-${i}`);
        await click(".walk-door");
        await sleep(2500);
        if (!await near()) break;
      }
      said.push(await P().evaluate(() => document.querySelector(".walk-door")?.innerText.split("\n")[0] ?? "(away)"));
      check("door: a tap opens or closes it", said[0] !== said[1] && !!said[1], said.join(" > "));
      await click(".walk-exit");
      await sleep(2e3);
      check("door: the walk ends", !await has(".walk-exit"));
    }
    async function leak() {
      const list = () => st((s) => s.furniture.map((f) => f.type));
      const own = new Set(await list());
      for (const [name, act] of [["Chairs", (s) => {
        for (const f of s.furniture.filter((x) => /table/.test(x.type))) if (s.setChairs(f.id, 4) >= 4) break;
      }], ["Duplicate", (s) => {
        s.select({ kind: "furniture", id: s.furniture.find((f) => /sofa/.test(f.type)).id });
      }]]) {
        await click(".style-launch");
        await until("styles", () => has(".style-tile"), 8e3);
        await P().evaluate(() => document.querySelectorAll(".style-tile")[1].click());
        await until("on", () => st((s) => !!s.styleTry), 2e4);
        await sleep(2e3);
        const strange = (await list()).filter((x) => !own.has(x)).length;
        await st(act);
        if (name === "Duplicate") await st((s) => s.duplicateSelection());
        await sleep(1500);
        const left = (await list()).filter((x) => !own.has(x));
        console.log(`${name}: not in the home before:`, [...new Set(left)].join() || "nothing");
        check(`${name} during a try keeps nothing of the style`, strange > 0 && (left.length === 0 || name === "Chairs" && left.length <= 4 && new Set(left).size === 1) && !await st((s) => !!s.styleTry), `${strange} tried pieces, ${left.length} left`);
        await st((s) => s.undo());
        await sleep(800);
      }
    }
    async function never10() {
      const r = await P().evaluate(() => ({ text: /Free changes left|Saving it needs Pro|it locks/.test(document.body.innerText), bar: !!document.querySelector(".keep-bar"), held: Object.keys(localStorage).filter((k) => /held/i.test(k) && !/^(\{\}|\[\]|null)?$/.test(localStorage.getItem(k) ?? "")) }));
      check('no "10 free changes" in the app', !r.text && !r.bar && r.held.length === 0, JSON.stringify(r));
    }
    return { until, has, click, st, toast, calm, home, tab, showcase, pdf, to2d, to3d, swap, several, styles, door, leak, never10, select, pickOne, typeOf };
  }

  // ../_tmp/t34/sim39.mjs
  (function() {
    const SRV = "http://127.0.0.1:8765", MODE = window.T_MODE || "full";
    for (const [k, v] of Object.entries({ "hd-intro-enabled": "0", "hd-intro-first-played": "1", "homedesigner.tour.v1": "done", "homedesigner.tips.v1": "dismissed", "homedesigner.seen3d.v1": "1", "homedesigner.lang.v1": "en", "homedesigner.review.v2": JSON.stringify({ askedAt: Date.now(), requestedAt: Date.now() }) })) localStorage.setItem(k, v);
    sessionStorage.setItem("hd-intro-seen", "1");
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const beacon = (path) => new Promise((res) => {
      const i = new Image(), t = setTimeout(res, 2e4);
      i.onload = i.onerror = () => {
        clearTimeout(t);
        res();
      };
      i.src = `${SRV}${path}${path.includes("?") ? "&" : "?"}t=${Date.now()}`;
    });
    const log = (...m) => beacon(`/log?m=${encodeURIComponent(m.join(" ").slice(0, 600))}`);
    const say = console.log.bind(console);
    console.log = (...m) => {
      say(...m);
      if (/^(TIME|timeout|nothing|door|Chairs|Duplicate)/.test(String(m[0]))) log(...m);
    };
    const mem = (m) => beacon(`/mem?m=${encodeURIComponent(m)}`);
    let n = 0;
    const snap = (k) => beacon(`/shot?name=${MODE}-${String(++n).padStart(2, "0")}-${k.replace(/\W+/g, "-")}`);
    const real = window.fetch.bind(window);
    window.fetch = (u, o) => {
      const url = String(u && u.url || u);
      if (/workers\.dev|sync\.example/.test(url)) return Promise.resolve(new Response("{}", { status: /events/.test(url) ? 202 : 503 }));
      return real(u, o);
    };
    navigator.sendBeacon = () => true;
    window.addEventListener("error", (e) => log("PAGE ERROR", e.message));
    let bad = 0;
    const check = (name, ok, more = "") => {
      if (!ok) bad++;
      log(`${ok ? "PASS" : "FAIL"}  [${MODE}] ${name}${more ? ` -- ${more}` : ""}`);
      if (!ok) snap("fail");
    };
    const note = (name, ok, more) => log(`NOTE  [${MODE}] ${name}: ${ok ? "yes" : "NO"} -- ${more}`);
    let at = { x: 0, y: 0 }, on = null;
    const ev = (t, el) => el && el.dispatchEvent(new PointerEvent(t, { pointerId: 9, pointerType: "touch", isPrimary: true, bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, buttons: t === "pointerup" ? 0 : 1 }));
    const mouse = {
      move: async (x, y, o) => {
        const from = { ...at }, k = o && o.steps || 1;
        for (let i = 1; i <= k; i++) {
          at = { x: from.x + (x - from.x) * i / k, y: from.y + (y - from.y) * i / k };
          if (on) {
            ev("pointermove", on);
            await sleep(30);
          }
        }
      },
      down: async () => {
        on = document.elementFromPoint(at.x, at.y);
        ev("pointerdown", on);
      },
      up: async () => {
        ev("pointerup", on);
        on = null;
      }
    };
    const page = { evaluate: async (f2, a) => f2(a), mouse }, f = flow({ page: () => page, check, snap, sleep }), $ = (q) => document.querySelector(q), S = () => window.useDesign.getState();
    const hook = () => {
      const C = window.Capacitor;
      if (!C || !C.nativePromise || C.__t) return;
      C.__t = 1;
      const p = C.nativePromise.bind(C);
      C.nativePromise = (plugin, m, o) => plugin === "AppReview" ? Promise.resolve({}) : p(plugin, m, o);
    };
    const give = async () => {
      const r = await real("./sample-floor-plan.pdf"), d = new DataTransfer();
      d.items.add(new File([await r.blob()], "plan.pdf", { type: "application/pdf" }));
      const i = $(".modal-body input[type=file]");
      i.files = d.files;
      i.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const saved = () => JSON.parse(localStorage.getItem("homedesigner.projects.index.v1") || "[]").map((p) => {
      const d = JSON.parse(localStorage.getItem(`homedesigner.project.${p.id}`) || "null");
      const k = (x) => d ? Object.values(d.floorGeom || {}).reduce((s, g) => s + (g[x] || []).length, 0) : -1;
      return `${p.name}: walls ${k("walls")} rooms ${k("rooms")} furniture ${k("furniture")} openings ${k("openings")}`;
    }).sort().join(" / ");
    const pic = () => {
      const a = (window.Konva && window.Konva.stages || []).flatMap((s) => s.find("Image").map((i) => ({ r: i.getClientRect(), w: s.width(), h: s.height() }))).sort((p, q) => q.r.width - p.r.width)[0];
      return a ? { on: a.r.x >= -1 && a.r.y >= -1 && a.r.x + a.r.width <= a.w + 1 && a.r.y + a.r.height <= a.h + 1, at: `x ${Math.round(a.r.x)}..${Math.round(a.r.x + a.r.width)} of ${a.w}, y ${Math.round(a.r.y)}..${Math.round(a.r.y + a.r.height)} of ${a.h}` } : { on: false, at: "no picture" };
    };
    async function self() {
      await f.tab("Projects");
      if (!await f.click("button", "Import a 2D plan")) await f.click(".ps-hero-new");
      if (!await f.until("import window", () => f.has(".modal-body"), 6e3)) {
        await f.click(".import-btn");
        await f.until("import window", () => f.has(".modal-body"), 15e3);
      }
      await sleep(800);
      await give();
      await f.until("walls", async () => /\d/.test($(".import-foot .btn.primary")?.textContent ?? ""), 12e4);
      await sleep(800);
      await snap("walls-step");
      const all = [...document.querySelectorAll(".import-foot button")], isBtn = (b) => /\bbtn\b/.test(b.className) && !/cancel/.test(b.className), foot = all.map((b) => `${b.textContent.trim()}${isBtn(b) ? " [button]" : " [link]"}`).join(" | ");
      all.find((b) => !b.matches(".primary, .import-cancel")).click();
      await sleep(3e3);
      await snap("picture");
      const a = pic();
      await f.click("button", "Fit to view");
      await sleep(1200);
      const z = pic();
      await snap("picture-fit");
      const phone = innerWidth < 600, want = phone && MODE !== "old" ? 1 : 2;
      (MODE === "old" ? note : check)(want === 1 ? "walls step: one button and a link" : "walls step: two buttons", all.filter(isBtn).length === want, foot);
      (MODE === "old" || !phone ? note : check)("the picture is on the screen", a.on && z.on, `${a.at}; after Fit to view ${z.at}`);
    }
    async function names(what) {
      if (S().view !== "2d") {
        S().setView("2d");
        await sleep(2500);
      }
      S().requestFit();
      await sleep(1200);
      await snap("names-" + what);
      const z0 = S().zoom, cut = {};
      let n2 = 0, c = 0;
      for (let i = 0; i < 24; i++) {
        const all = S().rooms.flatMap((r) => r.points), x = all.map((q) => q.x), y = all.map((q) => q.y), z = z0 * 0.6 * 1.055 ** i;
        S().setViewport({ x: innerWidth / 2 - (Math.min(...x) + Math.max(...x)) / 2 * z, y: innerHeight / 2 - (Math.min(...y) + Math.max(...y)) / 2 * z }, z);
        await sleep(180);
        for (const st of window.Konva.stages) for (const t of st.find("Text")) {
          if (!t.ellipsis()) continue;
          n2++;
          const shown = t.textArr.map((q) => q.text).join(" ");
          if (shown !== t.text()) {
            c++;
            cut[t.text() + " -> " + shown] = (cut[t.text() + " -> " + shown] || 0) + 1;
          }
        }
      }
      const more = c + " of " + n2 + " cut " + JSON.stringify(Object.entries(cut).sort((p, q) => q[1] - p[1]).slice(0, 6));
      (MODE === "old" ? note : check)("room names in full, " + what, c === 0 && n2 > 50, more);
      S().requestFit();
      await sleep(800);
    }
    const step = async (name, fn) => {
      try {
        await fn();
      } catch (e) {
        check(name, false, String(e && e.stack || e).slice(0, 400));
      }
    };
    async function run() {
      hook();
      await f.until("home", async () => !!window.useDesign && !!$(".ps-nav"), 12e4);
      await sleep(2500);
      await log(`START ${MODE} ${innerWidth}x${innerHeight} ${document.documentElement.className} ${navigator.userAgent.match(/OS [\d_]+/) || ""} saved: ${saved()}`);
      if (MODE === "after") {
        await f.tab("Projects");
        await f.click("button", "Continue");
        await f.until("editor", () => f.has(".view-toggle"), 2e4);
        await sleep(4e3);
        await snap("updated");
        await log(`OPENED walls ${S().walls.length} furniture ${S().furniture.length} turned ${S().furniture.some((q) => (q.rotation || 0) % 5 !== 0)}`);
        return;
      }
      await step("walls step", self);
      await step("PDF", () => f.pdf(give));
      await step("names", () => names("traced plan"));
      await step("home", () => f.showcase("Spanish courtyard"));
      await mem(`${MODE}: home in 3D`);
      if (MODE === "old") {
        const x = S().furniture.find((q) => /sofa/.test(q.type));
        S().updateFurniture(x.id, { rotation: (x.rotation || 0) + 7 });
        await sleep(5e3);
        await mem("old: a little later");
        await log(`SAVED ${saved()}`);
        return;
      }
      await step("swap 3D", () => f.swap("3D"));
      await mem("after swapping");
      await step("styles 3D", () => f.styles("3D", () => mem("a style on")));
      await mem("after six styles");
      await step("leak", () => f.leak());
      await step("door", () => f.door());
      await step("2D", async () => {
        await f.to2d();
        await names("courtyard home");
        await f.swap("2D");
        await f.several();
        await f.styles("2D");
      });
      for (const h of ["Nordic", "Japandi"]) await step(h, async () => {
        await f.showcase(h);
        check(`${h}: it is that home`, S().projectName.startsWith(h));
      });
      await step("never", () => f.never10());
      await mem("at the end");
    }
    const start = () => run().catch((e) => log("ERROR", e && e.stack)).then(() => log(bad ? `${MODE}: ${bad} FAILED` : `${MODE}: ALL PASSED`)).then(() => sleep(6e3)).then(() => beacon("/done"));
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();
  })();
})();
