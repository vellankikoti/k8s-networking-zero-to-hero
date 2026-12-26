/* Network Explorer: one cluster map, one story, step by step.
 *
 * A lesson is plain data (see lessons/request-journey.js):
 *   frames : boxes drawn behind everything  {x,y,w,h,title,sub,kind:"cluster"|"node"}
 *   things : the cast  id -> {x,y,label,sub, icon:"pod"|"svc"|... (official Kubernetes icons)
 *                              | chip:true (an interface or program) , cls:"ebpf"|"tunnel", virtual:true}
 *   edges  : [fromId, toId, {dash:true}]   the cables and paths
 *   steps  : {title, lead, body, focus:[x,y,w,h], hl:[ids], path:[ids], tag, tone:"bad"|"ok",
 *             cmd:[...], out:[...], real:[{kind,title,cmd,out,rows}], why, remember, go:{href,text}}
 * Words wrapped in <dfn data-g="key"> show the glossary entry on hover.
 */
(function () {
  const SVG = "http://www.w3.org/2000/svg";
  const $ = (s) => document.querySelector(s);
  const el = (tag, attrs = {}, parent) => {
    const n = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (parent) parent.appendChild(n);
    return n;
  };
  const lessons = [];
  let L = null, idx = -1, playing = false, speed = 1, timer = null, anim = null, view = [0, 0, 1200, 760], realI = 0;
  const things = {}, edges = [];

  // ------------------------------------------------------------ drawing
  function draw() {
    const stage = $("#stage");
    stage.innerHTML = "";
    const defs = el("defs", {}, stage);
    const m = el("marker", { id: "arrow", viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: "auto-start-reverse" }, defs);
    el("path", { d: "M0,0 L10,5 L0,10 z", fill: "#94a3b8" }, m);
    for (const f of L.frames) {
      el("rect", { class: "frame " + (f.kind || ""), x: f.x, y: f.y, width: f.w, height: f.h, rx: 22 }, stage);
      if (f.title) el("text", { class: "frameTitle", x: f.x + 20, y: f.y + 32, style: f.kind === "node" ? "font-size:16px;fill:var(--ink)" : "" }, stage).textContent = f.title;
      if (f.sub) el("text", { class: "frameSub", x: f.x + 20, y: f.y + (f.kind === "node" ? 52 : 54) }, stage).textContent = f.sub;
    }
    const eg = el("g", {}, stage);
    edges.length = 0;
    for (const [a, b, o = {}] of L.edges) {
      const A = L.things[a], B = L.things[b];
      const d = o.via ? `M${A.x},${A.y} ` + o.via.map((p) => `L${p[0]},${p[1]}`).join(" ") + ` L${B.x},${B.y}` : `M${A.x},${A.y} L${B.x},${B.y}`;
      edges.push({ a, b, o, node: el("path", { class: "edge" + (o.dash ? " dash" : ""), d }, eg) });
    }
    const tg = el("g", {}, stage);
    for (const [id, t] of Object.entries(L.things)) {
      const g = el("g", { class: "thing" + (t.chip ? " chip " + (t.cls || "") : "") + (t.virtual ? " virtual" : ""), "data-id": id }, tg);
      if (t.chip) {
        const w = Math.max(70, t.label.length * 8 + 22);
        el("rect", { x: t.x - w / 2, y: t.y - 15, width: w, height: 30, rx: 8 }, g);
        el("rect", { class: "ring", x: t.x - w / 2 - 5, y: t.y - 20, width: w + 10, height: 40, rx: 12 }, g);
        el("text", { x: t.x, y: t.y + 5 }, g).textContent = t.label;
        if (t.sub) el("text", { class: "sub", x: t.x, y: t.y + 32 }, g).textContent = t.sub;
      } else {
        const s = t.size || 54;
        if (t.virtual) {
          const w = Math.max(s + 28, Math.max(t.label.length, (t.sub || "").length) * 8.4 + 24);
          el("rect", { class: "vbox", x: t.x - w / 2, y: t.y - s / 2 - 10, width: w, height: s + 62, rx: 14 }, g);
        }
        el("circle", { class: "ring", cx: t.x, cy: t.y, r: s / 2 + 8 }, g);
        el("image", { href: "icons/" + t.icon + ".svg", x: t.x - s / 2, y: t.y - s / 2, width: s, height: s }, g);
        el("text", { x: t.x, y: t.y + s / 2 + 18 }, g).textContent = t.label;
        if (t.sub) el("text", { class: "sub", x: t.x, y: t.y + s / 2 + 34 }, g).textContent = t.sub;
      }
      things[id] = g;
    }
    el("g", { id: "pkts" }, stage);
  }

  // ------------------------------------------------------------ camera
  function camera(target, ms = 750) {
    const from = view.slice(), t0 = performance.now();
    const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
    cancelAnimationFrame(camera.raf);
    const tick = (now) => {
      const k = Math.min(1, (now - t0) / ms), e = ease(k);
      view = from.map((v, i) => v + (target[i] - v) * e);
      $("#stage").setAttribute("viewBox", view.join(" "));
      if (k < 1) camera.raf = requestAnimationFrame(tick);
    };
    camera.raf = requestAnimationFrame(tick);
  }

  // never zoom in so far that labels get huge: at least 840 x 540 of the map
  function fit([x, y, w, h]) {
    const W = Math.max(w, 840), H = Math.max(h, 540);
    return [x - (W - w) / 2, y - (H - h) / 2, W, H];
  }

  // ------------------------------------------------------------ the packet
  function findEdge(a, b) {
    return edges.find((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
  }
  function pointsFor(path) {
    const pts = [];
    for (let i = 0; i < path.length; i++) {
      const t = L.things[path[i]];
      if (i > 0) {
        const e = findEdge(path[i - 1], path[i]);
        if (e && e.o.via) {
          const via = e.a === path[i - 1] ? e.o.via : e.o.via.slice().reverse();
          via.forEach((p) => pts.push(p));
        }
      }
      pts.push([t.x, t.y]);
    }
    return pts;
  }
  function runPacket(step, done) {
    const layer = $("#pkts");
    layer.innerHTML = "";
    cancelAnimationFrame(anim);
    if (!step.path || step.path.length < 2) { done && done(); return; }
    for (let i = 1; i < step.path.length; i++) {
      const e = findEdge(step.path[i - 1], step.path[i]);
      if (e) { e.node.classList.add("on"); if (step.tone === "bad") e.node.classList.add("bad"); }
    }
    const pts = pointsFor(step.path);
    const segs = [];
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      segs.push(l); total += l;
    }
    const g = el("g", { class: "packet " + (step.tone || "") }, layer);
    el("circle", { r: 9 }, g);
    let label = null;
    if (step.tag) {
      const w = step.tag.length * 7.4 + 14;
      label = el("g", {}, g);
      el("rect", { x: 12, y: -30, width: w, height: 22, rx: 6 }, label);
      el("text", { x: 19, y: -15 }, label).textContent = step.tag;
    }
    const ms = Math.max(1400, total * 3.2) / speed, t0 = performance.now();
    const tick = (now) => {
      let k = Math.min(1, (now - t0) / ms), d = k * total, i = 0;
      while (i < segs.length - 1 && d > segs[i]) { d -= segs[i]; i++; }
      const f = segs[i] ? d / segs[i] : 1, a = pts[i], b = pts[i + 1] || a;
      g.setAttribute("transform", `translate(${a[0] + (b[0] - a[0]) * f},${a[1] + (b[1] - a[1]) * f})`);
      if (k < 1) anim = requestAnimationFrame(tick);
      else {
        if (step.tone === "bad") { const x = el("text", { class: "badge", x: -11, y: 11 }, g); x.textContent = "✋"; }
        done && done();
      }
    };
    anim = requestAnimationFrame(tick);
  }

  // ------------------------------------------------------------ terminal
  function typeTerm(cmd = [], out = []) {
    const pre = $("#termText");
    clearTimeout(typeTerm.t);
    pre.innerHTML = "";
    const lines = cmd.map((c) => ({ c, kind: "cmd" })).concat(out.map((o) => ({ c: o, kind: "out" })));
    if (!lines.length) { pre.innerHTML = '<span class="pr">$</span> <span class="cursor"></span>'; return; }
    let li = 0, ci = 0, html = "";
    const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const step = () => {
      if (li >= lines.length) { pre.innerHTML = html + '<span class="pr">$</span> <span class="cursor"></span>'; return; }
      const ln = lines[li];
      if (ln.kind === "out") { html += `<span class="out">${esc(ln.c)}</span>\n`; li++; pre.innerHTML = html; typeTerm.t = setTimeout(step, 90); return; }
      ci++;
      pre.innerHTML = html + `<span class="pr">$</span> ${esc(ln.c.slice(0, ci))}<span class="cursor"></span>`;
      if (ci >= ln.c.length) { html += `<span class="pr">$</span> ${esc(ln.c)}\n`; li++; ci = 0; typeTerm.t = setTimeout(step, 350); }
      else typeTerm.t = setTimeout(step, 22 / speed);
    };
    step();
  }

  // ------------------------------------------------------------ story
  function story() {
    const s = $("#story");
    s.scrollTop = 0;
    if (idx < 0) {
      s.innerHTML = `<div class="count">${L.level} · ${L.steps.length} STEPS · ${L.minutes} MIN</div><h1>${L.title}</h1>${L.intro}
        <p><button class="primary" id="startBtn">Start</button></p>`;
      $("#startBtn").onclick = () => go(0);
      return;
    }
    if (idx >= L.steps.length) {
      s.innerHTML = `<div class="count">DONE</div><h2>${L.end.title}</h2>${L.end.html}
        <p><button class="primary" id="againBtn">Watch it again</button></p>`;
      $("#againBtn").onclick = () => go(0);
      return;
    }
    const st = L.steps[idx];
    s.innerHTML = `<div class="count">${idx + 1} OF ${L.steps.length}</div><h2>${st.title}</h2>
      <p class="lead">${st.lead || ""}</p>${st.body || ""}
      <div class="more">${st.real ? '<button id="realBtn">See the real thing</button>' : ""}${st.why ? '<button id="whyBtn">Why?</button>' : ""}</div>
      <div class="why" id="whyBox" hidden>${st.why || ""}</div>
      ${st.remember ? `<div class="remember">🧠 ${st.remember}</div>` : ""}
      ${st.go ? `<a class="go" href="${st.go.href}">${st.go.text} →</a>` : ""}`;
    if (st.real) $("#realBtn").onclick = () => openReal(0);
    if (st.why) $("#whyBtn").onclick = () => { const w = $("#whyBox"); w.hidden = !w.hidden; };
  }

  // ------------------------------------------------------------ "see the real thing"
  function openReal(i) {
    const st = L.steps[idx];
    if (!st || !st.real) return;
    realI = (i + st.real.length) % st.real.length;
    const r = st.real[realI];
    const esc = (x) => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;");
    $("#realPos").textContent = `${realI + 1} of ${st.real.length}`;
    $("#drawerBody").innerHTML = `<div class="cap"><span class="kind">${r.kind}</span><span class="real">CAPTURED ON THE COURSE CLUSTER</span>
      <h4>${r.title}</h4>${r.cmd ? `<pre>$ ${esc(r.cmd)}</pre>` : ""}${r.out ? `<pre>${esc(r.out)}</pre>` : ""}
      ${r.img ? `<a href="${r.img}" target="_blank" rel="noopener" title="Open full size"><img class="shot" src="${r.img}" alt="${esc(r.title)}" loading="lazy"></a>` : ""}
      ${r.rows ? `<table>${r.rows.map((x) => `<tr><td>${esc(x[0])}</td><td>${x[1]}</td></tr>`).join("")}</table>` : ""}</div>`;
    $("#drawer").hidden = false;
  }

  // ------------------------------------------------------------ steps
  function paint() {
    for (const e of edges) e.node.classList.remove("on", "bad");
    const st = L.steps[idx];
    const hl = st ? new Set(st.hl || []) : null;
    for (const [id, g] of Object.entries(things)) {
      g.classList.toggle("dim", !!hl && hl.size > 0 && !hl.has(id));
      g.classList.toggle("hl", !!hl && hl.has(id));
    }
    $("#ticks").querySelectorAll("i").forEach((t, i) => { t.className = i < idx ? "done" : i === idx ? "now" : ""; });
  }
  function go(i, keepPlaying) {
    clearTimeout(timer);
    clearTimeout(go.pending);
    cancelAnimationFrame(anim);
    if (!keepPlaying) setPlaying(false);
    idx = Math.max(-1, Math.min(L.steps.length, i));
    history.replaceState(null, "", `?lesson=${L.id}${idx >= 0 ? "#" + (idx + 1) : ""}`);
    $("#drawer").hidden = true;
    paint();
    story();
    const st = L.steps[idx];
    camera(fit(st && st.focus ? st.focus : [0, 0, 1200, 760]));
    if (!st) { $("#pkts") && ($("#pkts").innerHTML = ""); typeTerm(idx < 0 ? [] : L.end.cmd || [], []); return; }
    typeTerm(st.cmd, st.out);
    clearTimeout(go.pending);
    go.pending = setTimeout(() => runPacket(st, () => {
      if (playing) {
        const read = Math.max(4500, ((st.lead || "") + (st.body || "")).replace(/<[^>]+>/g, "").length * 45) / speed;
        timer = setTimeout(() => go(idx + 1, true), read);
      }
    }), 650);
  }
  function setPlaying(p) {
    playing = p;
    $("#playBtn").textContent = p ? "❚❚" : "▶";
    $("#playBtn").setAttribute("aria-label", p ? "Pause" : "Play");
  }

  // ------------------------------------------------------------ glossary tooltips
  function glossary() {
    const tip = $("#tip");
    document.addEventListener("mouseover", (e) => {
      const d = e.target.closest("dfn[data-g]");
      if (!d) { tip.hidden = true; return; }
      const g = (L.glossary || {})[d.dataset.g];
      if (!g) return;
      tip.innerHTML = `<b>${g[0]}</b>${g[1]}`;
      tip.hidden = false;
      const r = d.getBoundingClientRect();
      tip.style.left = Math.min(window.innerWidth - 320, Math.max(8, r.left)) + "px";
      tip.style.top = r.bottom + 8 + "px";
    });
  }

  // ------------------------------------------------------------ boot
  function load(id) {
    L = lessons.find((x) => x.id === id) || lessons[0];
    document.title = L.title + " · Network Explorer";
    draw();
    $("#ticks").innerHTML = L.steps.map((s, i) => `<i title="${i + 1}. ${s.title.replace(/"/g, "")}" data-i="${i}"></i>`).join("");
    $("#ticks").querySelectorAll("i").forEach((t) => (t.onclick = () => go(+t.dataset.i)));
    const h = parseInt(location.hash.slice(1), 10);
    go(h > 0 ? h - 1 : -1);
  }
  window.Explorer = {
    lesson(def) { lessons.push(def); },
    boot() {
      const pick = $("#lessonPick");
      pick.innerHTML = lessons.map((l, i) => `<option value="${l.id}">${i + 1}. ${l.title}</option>`).join("");
      pick.onchange = () => { location.hash = ""; load(pick.value); };
      const want = new URLSearchParams(location.search).get("lesson");
      if (want) pick.value = want;
      $("#prevBtn").onclick = () => go(idx - 1);
      $("#nextBtn").onclick = () => go(idx + 1);
      $("#playBtn").onclick = () => { if (playing) { setPlaying(false); clearTimeout(timer); return; } setPlaying(true); go(idx < 0 || idx >= L.steps.length ? 0 : idx, true); };
      $("#speedBtn").onclick = () => { speed = speed === 1 ? 2 : speed === 2 ? 0.5 : 1; $("#speedBtn").textContent = speed + "×"; };
      $("#drawerClose").onclick = () => ($("#drawer").hidden = true);
      $("#realPrev").onclick = () => openReal(realI - 1);
      $("#realNext").onclick = () => openReal(realI + 1);
      $("#themeBtn").onclick = () => { document.body.classList.toggle("night"); $("#themeBtn").textContent = document.body.classList.contains("night") ? "☾" : "☀"; };
      document.addEventListener("keydown", (e) => {
        if (e.target.tagName === "SELECT") return;
        if (e.key === "ArrowRight") go(idx + 1);
        if (e.key === "ArrowLeft") go(idx - 1);
        if (e.key === " ") { e.preventDefault(); $("#playBtn").click(); }
        if (e.key === "Escape") $("#drawer").hidden = true;
      });
      glossary();
      load(pick.value);
    },
  };
})();
