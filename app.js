/* Stammbaum Familie Klein – Anwendung. Keine externen Bibliotheken.
   Alle Texte aus der Datenbank werden nur als Text eingesetzt (textContent), nie als HTML. */
(function () {
  "use strict";
  var CFG = window.STB_CONFIG || {};
  var S = { code: null, role: null, persons: {}, order: [], notes: [], photos: [], portraits: {}, kids: {}, placed: {}, view: "tree" };
  var SVGNS = "http://www.w3.org/2000/svg";
  var CERT = { b: "an Urkunde oder Kirchenbuch gelesen", i: "nur aus Index oder Datenbank", f: "Angabe aus der Familie", v: "Anschluss an die Familie vermutet" };
  var ERR = { code: "Der Code stimmt nicht.", eingabe: "Bitte Name und Text ausfüllen (höchstens 4000 Zeichen).", person: "Diese Person gibt es nicht mehr.", zuviele: "Im Moment gehen zu viele Einträge ein. Bitte später noch einmal versuchen.", bild: "Das Bild konnte nicht gelesen werden. Bitte ein Foto als JPG oder PNG wählen.", voll: "Der Speicher für Fotos ist voll. Bitte bei Frank melden.", netz: "Keine Verbindung zur Datenbank. Bitte später noch einmal versuchen." };

  function $(id) { return document.getElementById(id); }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag), k;
    if (attrs) for (k in attrs) {
      if (k === "text") n.textContent = attrs[k];
      else if (k === "class") n.className = attrs[k];
      else if (k === "on") { for (var ev in attrs.on) n.addEventListener(ev, attrs.on[ev]); }
      else n.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function sv(tag, attrs) { var n = document.createElementNS(SVGNS, tag); for (var k in attrs) n.setAttribute(k, attrs[k]); return n; }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function store(remember) { return remember ? window.localStorage : window.sessionStorage; }
  function safeGet(st, k) { try { return st.getItem(k); } catch (e) { return null; } }
  function safeSet(st, k, v) { try { st.setItem(k, v); } catch (e) { /* ohne Speicher weiter */ } }
  function safeDel(st, k) { try { st.removeItem(k); } catch (e) { /* egal */ } }

  // ---------- Datenbank ----------
  function rpc(fn, args) {
    if (CFG.demo) return CFG.demo(fn, args);
    return fetch(CFG.url + "/rest/v1/rpc/" + fn, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: CFG.key, Authorization: "Bearer " + CFG.key },
      body: JSON.stringify(args), cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer"
    }).then(function (r) { if (!r.ok) throw new Error("http"); return r.json(); })
      .catch(function () { return { ok: false, error: "netz" }; });
  }
  function msg(node, res, okText) {
    node.className = "msg" + (res.ok ? " ok" : "");
    node.textContent = res.ok ? okText : (ERR[res.error] || "Das hat nicht geklappt.");
  }

  // ---------- Daten aufbereiten ----------
  function year(s) { var m = /(\d{4})/.exec(s || ""); return m ? +m[1] : null; }
  function span(p) {
    var b = year(p.born), t = year(p.bapt), d = year(p.died);
    if (p.living) return b ? "geboren " + b : "";
    var a = b ? "" + b : (t ? "get. " + t : "");
    if (a && d) return a + "–" + d;
    if (a) return a;
    if (d) return "† " + d;
    return "";
  }
  function load(data) {
    S.persons = {}; S.kids = {};
    data.persons.forEach(function (p) {
      if (!p || typeof p.id !== "string" || typeof p.name !== "string") return;
      if (!Array.isArray(p.sources)) delete p.sources;
      if (!Array.isArray(p.spouses)) delete p.spouses;
      if (["b", "i", "f", "v"].indexOf(p.cert) < 0) p.cert = "f";
      S.persons[p.id] = p;
    });
    S.order = Object.keys(S.persons).sort(function (a, b) { return S.persons[a].name.localeCompare(S.persons[b].name, "de"); });
    S.order.forEach(function (id) {
      var p = S.persons[id];
      ["father", "mother"].forEach(function (k) { if (p[k] && S.persons[p[k]]) (S.kids[p[k]] = S.kids[p[k]] || []).push(id); });
    });
    for (var k in S.kids) {
      S.kids[k] = S.kids[k].filter(function (v, i, a) { return a.indexOf(v) === i; })
        .sort(function (a, b) { return (year(S.persons[a].born) || year(S.persons[a].bapt) || 9999) - (year(S.persons[b].born) || year(S.persons[b].bapt) || 9999); });
    }
    S.notes = data.notes || [];
    S.photos = Array.isArray(data.photos) ? data.photos : [];
    S.portraits = {};
    var po = data.portraits || {};
    Object.keys(po).forEach(function (k) { if (S.persons[k] && b64ok(po[k])) S.portraits[k] = po[k]; });
  }
  function spouses(p) { return (p.spouses || []).filter(function (s) { return S.persons[s.id]; }); }
  function notesFor(id) { return S.notes.filter(function (n) { return n.person_id === id; }); }
  function photosFor(id) { return S.photos.filter(function (n) { return n.person_id === id; }); }
  function countText(id) {
    var nn = notesFor(id).length, pn = photosFor(id).length, a = [];
    if (pn) a.push(pn + (pn === 1 ? " Foto" : " Fotos"));
    if (nn) a.push(nn + (nn === 1 ? " Notiz" : " Notizen"));
    return a.join(" · ");
  }

  // ---------- Bilder ----------
  // Bilddaten kommen als Base64 aus der Datenbank. Es wird nur dieses Zeichenmuster angenommen
  // und immer als JPEG-Bild eingesetzt, nie als HTML.
  function b64ok(s) { return typeof s === "string" && s.length > 100 && /^[A-Za-z0-9+\/]+={0,2}$/.test(s); }
  function jpg(s) { return "data:image/jpeg;base64," + s; }
  function decodeImage(file) {
    if (window.createImageBitmap) {
      return window.createImageBitmap(file, { imageOrientation: "from-image" }).catch(function () { return window.createImageBitmap(file); });
    }
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onerror = rej;
      fr.onload = function () { var im = new Image(); im.onload = function () { res(im); }; im.onerror = rej; im.src = fr.result; };
      fr.readAsDataURL(file);
    });
  }
  function shrink(img, sx, sy, sw, sh, w, h, q) {
    var c = document.createElement("canvas"); c.width = w; c.height = h;
    var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
    g.imageSmoothingQuality = "high"; g.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
    return c.toDataURL("image/jpeg", q).split(",")[1] || "";
  }
  // Verkleinert das Foto im Browser (größte Seite höchstens 1600 Punkte) und macht ein quadratisches
  // Vorschaubild. Durch das Neuzeichnen fallen Aufnahmeort und Gerätedaten aus der Datei heraus.
  function prepareImage(file) {
    if (!file || !/^image\//.test(file.type || "") || file.size > 40e6) return Promise.reject(new Error("bild"));
    return decodeImage(file).then(function (img) {
      var W = img.width, H = img.height; if (!W || !H) throw new Error("bild");
      var max = 1600, q = 0.82, data = "", tries = 0;
      do {
        var k = Math.min(1, max / Math.max(W, H));
        data = shrink(img, 0, 0, W, H, Math.max(1, Math.round(W * k)), Math.max(1, Math.round(H * k)), q);
        if (q > 0.6) q -= 0.1; else { max = Math.round(max * 0.8); q = 0.8; }
      } while (data.length > 760000 && ++tries < 12);
      var side = Math.min(W, H), thumb = shrink(img, (W - side) / 2, Math.max(0, (H - side) * 0.3), side, side, 160, 160, 0.72);
      if (img.close) img.close();
      if (!b64ok(data) || !b64ok(thumb) || data.length > 760000) throw new Error("bild");
      return { data: data, thumb: thumb };
    });
  }

  // ---------- Baum berechnen ----------
  var CW = 178, CH = 58, GX = 14, GY = 50, UNIT = CW + GX, ROW = CH + GY;
  function layout() {
    var nodes = [], links = [], placed = {};
    function put(id, x, y, cls) { if (placed[id]) return false; placed[id] = { x: x, y: y }; nodes.push({ id: id, x: x, y: y, cls: cls || "" }); return true; }
    function par(id, k) { var v = S.persons[id][k]; return v && S.persons[v] ? v : null; }
    var seenA = {};
    function mA(id) {
      if (seenA[id]) return UNIT; seenA[id] = 1;
      var f = par(id, "father"), m = par(id, "mother");
      var w = (f ? mA(f) : 0) + (m ? mA(m) : 0);
      delete seenA[id];
      return Math.max(UNIT, w);
    }
    function pA(id, x0, depth, cxFix) {
      var w = mA(id), f = par(id, "father"), m = par(id, "mother");
      var cx = typeof cxFix === "number" ? cxFix : x0 + w / 2, y = -depth * ROW;
      if (!put(id, cx - CW / 2, y)) return;
      var hyp = S.persons[id].parents_cert === "v";
      var wf = f ? mA(f) : 0, wm = m ? mA(m) : 0, off = (w - wf - wm) / 2, px = [];
      if (f && !placed[f]) { pA(f, x0 + off, depth + 1); px.push(placed[f].x + CW / 2); }
      if (m && !placed[m]) { pA(m, x0 + off + wf, depth + 1); px.push(placed[m].x + CW / 2); }
      if (px.length) {
        var yy = y - GY / 2, top = y - ROW + CH;
        if (px.length === 2) links.push({ d: "M" + px[0] + " " + (top - CH / 2) + "H" + px[1], cls: "m" });
        var mid = px.length === 2 ? (px[0] + px[1]) / 2 : px[0];
        var from = px.length === 2 ? top - CH / 2 : top;
        links.push({ d: "M" + mid + " " + from + "V" + yy + "H" + cx + "V" + y, cls: hyp ? "v" : "" });
      }
    }
    function sW(id) { return CW + spouses(S.persons[id]).length * (CW + 8); }
    var seenD = {};
    function mD(id) {
      if (seenD[id]) return sW(id) + GX; seenD[id] = 1;
      var w = 0; (S.kids[id] || []).forEach(function (c) { w += mD(c); });
      delete seenD[id];
      return Math.max(sW(id) + GX + 10, w);
    }
    function pD(id, x0, depth) {
      var w = mD(id), y = depth * ROW, gx = x0 + (w - sW(id)) / 2;
      if (!put(id, gx, y)) return;
      var sx = gx + CW + 8;
      spouses(S.persons[id]).forEach(function (s) {
        if (put(s.id, sx, y)) { links.push({ d: "M" + (sx - 8) + " " + (y + CH / 2) + "H" + sx, cls: "m" }); sx += CW + 8; }
      });
      kidsRow(S.kids[id] || [], x0, w, gx + CW / 2, y + CH, depth + 1);
    }
    function kidsRow(kids, x0, w, fromX, fromY, depth) {
      kids = kids.filter(function (c) { return !placed[c]; });
      if (!kids.length) return;
      var tw = 0; kids.forEach(function (c) { tw += mD(c); });
      var x = x0 + (w - tw) / 2, busY = depth * ROW - GY / 2;
      kids.forEach(function (c) {
        var cw = mD(c); pD(c, x, depth); x += cw;
        if (placed[c]) { var cx = placed[c].x + CW / 2; links.push({ d: "M" + fromX + " " + fromY + "V" + busY + "H" + cx + "V" + (depth * ROW), cls: "" }); }
      });
    }
    var F = (CFG.founders || []).filter(function (id) { return S.persons[id]; });
    if (!F.length && S.order.length) F = [S.order[0]];
    var x = 0;
    // Bei einem Gründerpaar stehen beide Karten nebeneinander in der Mitte;
    // seine Vorfahren fächern nach links oben auf, ihre nach rechts oben.
    F.forEach(function (id, i) {
      var w = mA(id), cx;
      if (F.length === 2) cx = i === 0 ? x + w - CW / 2 : x + CW / 2;
      pA(id, x, 0, cx); x += w + 24;
    });
    F.forEach(function (id) { nodes.forEach(function (n) { if (n.id === id) n.cls = "founder"; }); });
    if (F.length) {
      var a = placed[F[0]], b = placed[F[F.length - 1]];
      var mid = (a.x + b.x + CW) / 2;
      if (F.length > 1) links.push({ d: "M" + (a.x + CW) + " " + (CH / 2) + "H" + b.x, cls: "m" });
      var kids = [];
      F.forEach(function (id) { (S.kids[id] || []).forEach(function (c) { if (kids.indexOf(c) < 0) kids.push(c); }); });
      var tw = 0; kids.forEach(function (c) { tw += mD(c); });
      kidsRow(kids, mid - tw / 2, tw, mid, F.length > 1 ? CH / 2 : CH, 1);
    }
    S.placed = placed;
    return { nodes: nodes, links: links };
  }

  // ---------- Baum zeichnen, Zoom ----------
  var T = { x: 0, y: 0, k: 1 }, BB = null;
  function wrap(name, max) {
    max = max || 24;
    if (name.length <= max) return [name];
    var cut = name.lastIndexOf(" ", max); if (cut < 6) cut = max;
    var rest = name.slice(cut).trim();
    return [name.slice(0, cut), rest.length > max + 1 ? rest.slice(0, max) + "…" : rest];
  }
  function drawTree() {
    var L = layout(), gl = $("links"), gc = $("cards");
    clear(gl); clear(gc);
    var minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    L.links.forEach(function (l) { gl.appendChild(sv("path", { d: l.d, class: "link " + l.cls })); });
    L.nodes.forEach(function (n) {
      var p = S.persons[n.id], g = sv("g", { class: "card " + (p.cert || "b") + " " + n.cls, transform: "translate(" + n.x + "," + n.y + ")", tabindex: "0", role: "button", "data-id": n.id });
      g.setAttribute("aria-label", p.name + (span(p) ? ", " + span(p) : ""));
      g.appendChild(sv("rect", { width: CW, height: CH, rx: 6 }));
      var pic = S.portraits[n.id], tx0 = pic ? 60 : 10;
      if (pic) g.appendChild(sv("image", { x: 6, y: 6, width: 46, height: 46, preserveAspectRatio: "xMidYMid slice", href: jpg(pic) }));
      var lines = wrap(p.name, pic ? 16 : 24), y = lines.length > 1 ? 18 : 24;
      lines.forEach(function (t) { var tx = sv("text", { x: tx0, y: y }); tx.textContent = t; g.appendChild(tx); y += 15; });
      var sub = sv("text", { x: tx0, y: CH - 9, class: "sub" }); sub.textContent = span(p); g.appendChild(sub);
      var ct = pic ? "" : countText(n.id);
      if (ct) { var b = sv("text", { x: CW - 10, y: CH - 9, class: "nn", "text-anchor": "end" }); b.textContent = ct; g.appendChild(b); }
      gc.appendChild(g);
      minX = Math.min(minX, n.x); minY = Math.min(minY, n.y); maxX = Math.max(maxX, n.x + CW); maxY = Math.max(maxY, n.y + CH);
    });
    BB = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }
  function apply() { $("vp").setAttribute("transform", "translate(" + T.x + "," + T.y + ") scale(" + T.k + ")"); }
  function fit(box, maxK) {
    var st = $("stage"), W = st.clientWidth || 800, H = st.clientHeight || 500, pad = 30;
    var k = Math.min((W - pad * 2) / box.w, (H - pad * 2) / box.h, maxK || 1.2);
    T.k = Math.max(k, 0.05); T.x = W / 2 - (box.x + box.w / 2) * T.k; T.y = H / 2 - (box.y + box.h / 2) * T.k; apply();
  }
  function home() {
    var F = (CFG.founders || []).filter(function (id) { return S.placed[id]; });
    if (!F.length) return BB && fit(BB);
    var a = S.placed[F[0]], b = S.placed[F[F.length - 1]];
    var cx = (a.x + b.x + CW) / 2, st = $("stage"), narrow = (st.clientWidth || 800) < 700;
    var w = narrow ? 2 * CW + 60 : 1250;
    fit({ x: cx - w / 2, y: -ROW * (narrow ? 1.2 : 2.1), w: w, h: ROW * (narrow ? 3.6 : 5.2) }, 1);
  }
  function zoomAt(f, px, py) {
    var k = Math.min(3, Math.max(0.05, T.k * f)); f = k / T.k;
    T.x = px - (px - T.x) * f; T.y = py - (py - T.y) * f; T.k = k; apply();
  }
  function showInTree(id) {
    var pos = S.placed[id]; if (!pos) return;
    setView("tree");
    fit({ x: pos.x - 420, y: pos.y - 200, w: CW + 840, h: CH + 400 }, 1.1);
    var n = document.querySelector('.card[data-id="' + id.replace(/[^a-z0-9-]/g, "") + '"]');
    if (n) { n.classList.add("hit"); setTimeout(function () { n.classList.remove("hit"); }, 2500); }
  }
  function initStage() {
    var st = $("stage"), pts = {}, moved = 0, last = null, pinch = 0;
    function rel(e) { var r = st.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    st.addEventListener("wheel", function (e) { e.preventDefault(); var p = rel(e); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, p.x, p.y); }, { passive: false });
    st.addEventListener("pointerdown", function (e) { pts[e.pointerId] = rel(e); last = rel(e); moved = 0; pinch = 0; });
    st.addEventListener("pointermove", function (e) {
      if (!pts[e.pointerId]) return;
      var p = rel(e), ids = Object.keys(pts);
      if (ids.length === 2) {
        pts[e.pointerId] = p;
        var a = pts[ids[0]], b = pts[ids[1]], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) zoomAt(d / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2);
        pinch = d; moved = 99; return;
      }
      var dx = p.x - last.x, dy = p.y - last.y; moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 6) { st.classList.add("drag"); T.x += dx; T.y += dy; apply(); }
      last = p; pts[e.pointerId] = p;
    });
    function up(e) { delete pts[e.pointerId]; pinch = 0; st.classList.remove("drag"); }
    st.addEventListener("pointerup", up); st.addEventListener("pointercancel", up); st.addEventListener("pointerleave", up);
    st.addEventListener("click", function (e) {
      if (moved > 6) return;
      var g = e.target.closest && e.target.closest(".card"); if (g) openPerson(g.getAttribute("data-id"));
    });
    st.addEventListener("keydown", function (e) {
      if ((e.key === "Enter" || e.key === " ") && e.target.classList && e.target.classList.contains("card")) { e.preventDefault(); openPerson(e.target.getAttribute("data-id")); }
    });
    $("zoomIn").addEventListener("click", function () { zoomAt(1.3, st.clientWidth / 2, st.clientHeight / 2); });
    $("zoomOut").addEventListener("click", function () { zoomAt(1 / 1.3, st.clientWidth / 2, st.clientHeight / 2); });
    $("zoomHome").addEventListener("click", home);
    $("zoomAll").addEventListener("click", function () { if (BB) fit(BB); });
  }

  // ---------- Personenfenster ----------
  function pbtn(id, extra) {
    var p = S.persons[id]; if (!p) return null;
    return el("button", { type: "button", text: p.name + (extra ? " " + extra : ""), on: { click: function () { openPerson(id); } } });
  }
  function relRow(title, ids, extraFn) {
    ids = ids.filter(function (i) { return S.persons[i]; }); if (!ids.length) return null;
    return el("div", null, [el("div", { class: "muted", text: title }), el("div", { class: "rel" }, ids.map(function (i) { return pbtn(i, extraFn ? extraFn(i) : ""); }))]);
  }
  function fmtDate(s) { var d = new Date(s); return isNaN(d) ? "" : d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }); }
  function noteItem(n, withPerson) {
    var meta = [el("strong", { text: n.author }), el("span", { text: fmtDate(n.created_at) })];
    if (withPerson && S.persons[n.person_id]) meta.push(el("button", { type: "button", class: "quiet", text: "zu " + S.persons[n.person_id].name, on: { click: function () { openPerson(n.person_id); } } }));
    return el("li", null, [el("div", { class: "meta" }, meta), el("p", { class: "body", text: n.body })]);
  }
  function authorField(id) {
    var i = el("input", { id: id, maxlength: "60", required: "" }); i.value = safeGet(window.localStorage, "stb_name") || ""; return i;
  }
  function openPerson(id) {
    var p = S.persons[id]; if (!p) return;
    var body = $("dlgBody"); clear(body);
    body.appendChild(el("h2", { id: "dlgName", text: p.name }));
    if (span(p)) body.appendChild(el("div", { class: "muted", text: span(p) }));
    body.appendChild(el("div", { class: "badge " + (p.cert || "b"), text: CERT[p.cert || "b"] }));
    var facts = el("dl", { class: "facts" });
    [["Geboren", p.born], ["Getauft", p.bapt], ["Gestorben", p.died], ["Beruf", p.occ], ["Auch geschrieben", p.alias]].forEach(function (f) {
      if (f[1]) { facts.appendChild(el("dt", { text: f[0] })); facts.appendChild(el("dd", { text: f[1] })); }
    });
    if (facts.firstChild) body.appendChild(facts);
    if (p.living) body.appendChild(el("p", { class: "muted", text: "Lebende Personen stehen hier nur mit ihrem Namen." }));
    if (p.bio) body.appendChild(el("p", { text: p.bio }));

    body.appendChild(el("h3", { text: "Familie" }));
    var par = [p.father, p.mother].filter(Boolean);
    var fam = [relRow(p.parents_cert === "v" ? "Eltern (vermutet)" : "Eltern", par)];
    spouses(p).forEach(function (s) {
      fam.push(relRow("Verheiratet" + (s.date ? " " + s.date : "") + (s.place ? ", " + s.place : ""), [s.id]));
    });
    fam.push(relRow("Kinder", S.kids[id] || []));
    var sib = [];
    par.forEach(function (q) { (S.kids[q] || []).forEach(function (c) { if (c !== id && sib.indexOf(c) < 0) sib.push(c); }); });
    fam.push(relRow("Geschwister", sib));
    fam = fam.filter(Boolean);
    if (fam.length) fam.forEach(function (n) { body.appendChild(n); }); else body.appendChild(el("p", { class: "muted", text: "Noch keine Angehörigen erfasst." }));
    if (S.placed[id]) body.appendChild(el("button", { type: "button", class: "quiet", text: "Im Baum zeigen", on: { click: function () { $("dlg").close(); showInTree(id); } } }));

    if (p.sources && p.sources.length) {
      body.appendChild(el("h3", { text: "Quellen" }));
      body.appendChild(el("ul", { class: "sources" }, p.sources.map(function (s) { return el("li", { text: s }); })));
    }

    body.appendChild(el("h3", { text: "Fotos" }));
    body.appendChild(photoSection(id));

    body.appendChild(el("h3", { text: "Notizen und Anekdoten" }));
    var ns = notesFor(id), ul = el("ul", { class: "notes" }, ns.map(function (n) { return noteItem(n); }));
    body.appendChild(ns.length ? ul : el("p", { class: "muted", text: "Noch keine Notiz. Schreib die erste." }));
    var nMsg = el("p", { class: "msg", role: "status" }), nA = authorField("nAuthor"), nB = el("textarea", { id: "nBody", rows: "4", maxlength: "4000", required: "" });
    body.appendChild(el("form", { class: "form", on: { submit: function (e) {
      e.preventDefault(); var btn = e.target.querySelector("button"); btn.disabled = true;
      safeSet(window.localStorage, "stb_name", nA.value.trim());
      rpc("stb_add_note", { p_code: S.code, p_person: id, p_author: nA.value, p_body: nB.value }).then(function (r) {
        btn.disabled = false;
        if (r.ok) { S.notes.unshift({ id: r.id, person_id: id, author: nA.value.trim(), body: nB.value.trim(), created_at: new Date().toISOString() }); drawTree(); apply(); openPerson(id); }
        else msg(nMsg, r);
      });
    } } }, [el("label", { for: "nAuthor", text: "Dein Name" }), nA, el("label", { for: "nBody", text: "Deine Erinnerung, Geschichte oder dein Hinweis" }), nB, el("button", { type: "submit", text: "Notiz speichern" }), nMsg]));

    var sMsg = el("p", { class: "msg", role: "status" }), sA = authorField("sAuthor"), sB = el("textarea", { id: "sBody", rows: "4", maxlength: "4000", required: "" });
    body.appendChild(el("details", { class: "form" }, [el("summary", { text: "Korrektur oder Ergänzung zu den Daten vorschlagen" }),
      el("form", { on: { submit: function (e) {
        e.preventDefault(); var btn = e.target.querySelector("button"); btn.disabled = true;
        safeSet(window.localStorage, "stb_name", sA.value.trim());
        rpc("stb_suggest", { p_code: S.code, p_person: id, p_author: sA.value, p_body: sB.value }).then(function (r) {
          btn.disabled = false; msg(sMsg, r, "Danke! Der Vorschlag wird geprüft und dann in den Baum übernommen."); if (r.ok) sB.value = "";
        });
      } } }, [el("p", { class: "muted", text: "Zum Beispiel ein anderes Datum, ein fehlender Elternteil oder ein Kind. Bitte schreib dazu, woher du es weißt." }),
        el("label", { for: "sAuthor", text: "Dein Name" }), sA, el("label", { for: "sBody", text: "Was soll geändert oder ergänzt werden?" }), sB, el("button", { type: "submit", text: "Vorschlag senden" }), sMsg])]));
    var d = $("dlg"); if (!d.open) d.showModal(); d.scrollTop = 0;
  }

  // ---------- Fotos im Personenfenster ----------
  function photoSection(id) {
    var box = el("div"), big = el("div", { class: "bigphoto", hidden: "" }), grid = el("ul", { class: "photos" }), info = el("p", { class: "muted" });
    function show(ph) {
      clear(big); big.hidden = false; big.appendChild(el("p", { class: "muted", text: "Lade Foto …" }));
      rpc("stb_get_photo", { p_code: S.code, p_id: ph.id }).then(function (r) {
        clear(big);
        if (!r.ok || !b64ok(r.data)) { big.appendChild(el("p", { class: "msg", text: "Das Foto konnte nicht geladen werden." })); return; }
        big.appendChild(el("img", { src: jpg(r.data), alt: ph.caption || "Foto" }));
        if (ph.caption) big.appendChild(el("p", { class: "cap", text: ph.caption }));
        big.appendChild(el("div", { class: "meta" }, [el("span", { class: "muted", text: "von " + ph.author + ", " + fmtDate(ph.created_at) }),
          el("button", { type: "button", class: "quiet", text: "Schließen", on: { click: function () { big.hidden = true; clear(big); } } })]));
        big.scrollIntoView({ block: "nearest" });
      });
    }
    if (photosFor(id).length) {
      info.textContent = "Lade Fotos …";
      rpc("stb_get_photos", { p_code: S.code, p_person: id }).then(function (r) {
        var list = r.ok && Array.isArray(r.photos) ? r.photos.filter(function (ph) { return b64ok(ph.thumb); }) : [];
        info.textContent = list.length ? "Zum Vergrößern auf ein Bild klicken." : "Die Fotos konnten nicht geladen werden.";
        list.forEach(function (ph) {
          grid.appendChild(el("li", null, [el("button", { type: "button", "aria-label": "Foto vergrößern" + (ph.caption ? ": " + ph.caption : ""), on: { click: function () { show(ph); } } },
            [el("img", { src: jpg(ph.thumb), alt: ph.caption || "Foto", width: "110", height: "110" })]), el("small", { text: ph.caption || "" })]));
        });
      });
    } else info.textContent = "Noch kein Foto. Hast du eines? Dann lade es hier hoch.";
    box.appendChild(info); box.appendChild(grid); box.appendChild(big);

    var m = el("p", { class: "msg", role: "status" }), fA = authorField("fAuthor"), fC = el("input", { id: "fCap", maxlength: "300" });
    var fF = el("input", { id: "fFile", type: "file", accept: "image/*", required: "" });
    box.appendChild(el("details", { class: "form" }, [el("summary", { text: "Foto hinzufügen" }),
      el("form", { on: { submit: function (e) {
        e.preventDefault(); var btn = e.target.querySelector("button"); btn.disabled = true;
        m.className = "msg ok"; m.textContent = "Das Foto wird verkleinert und hochgeladen …";
        safeSet(window.localStorage, "stb_name", fA.value.trim());
        prepareImage(fF.files && fF.files[0]).then(function (im) {
          return rpc("stb_add_photo", { p_code: S.code, p_person: id, p_author: fA.value, p_caption: fC.value, p_data: im.data, p_thumb: im.thumb });
        }, function () { return { ok: false, error: "bild" }; }).then(function (r) {
          btn.disabled = false;
          if (!r.ok) { msg(m, r); return; }
          refresh().then(function () { openPerson(id); });
        });
      } } }, [el("p", { class: "muted", text: "Das Foto ist sofort für alle in der Familie sichtbar. Bitte nur Bilder hochladen, die du zeigen darfst, und bei lebenden Personen vorher fragen. Das Bild wird vor dem Hochladen automatisch verkleinert." }),
        el("label", { for: "fFile", text: "Foto auswählen" }), fF,
        el("label", { for: "fCap", text: "Wer oder was ist zu sehen? Wann ungefähr?" }), fC,
        el("label", { for: "fAuthor", text: "Dein Name" }), fA, el("button", { type: "submit", text: "Foto hochladen" }), m])]));
    return box;
  }

  // ---------- Liste, Neues ----------
  function drawList(q) {
    q = (q || "").toLowerCase().trim();
    var ul = $("list"); clear(ul); var n = 0;
    S.order.forEach(function (id) {
      var p = S.persons[id], hay = (p.name + " " + (p.alias || "") + " " + (p.occ || "")).toLowerCase();
      if (q && hay.indexOf(q) < 0) return; n++;
      var sub = [span(p), p.occ, countText(id)].filter(Boolean).join(" · ");
      ul.appendChild(el("li", null, [el("button", { type: "button", class: "plink " + (p.cert || "b"), on: { click: function () { openPerson(id); } } }, [p.name, el("small", { text: sub })])]));
    });
    $("listCount").textContent = q ? n + " Treffer für „" + q + "“" : S.order.length + " Personen";
  }
  function drawNews() {
    var ul = $("news"); clear(ul);
    var items = S.notes.map(function (n) { return { t: n.created_at, n: n }; }).concat(S.photos.map(function (f) { return { t: f.created_at, f: f }; }));
    items.sort(function (a, b) { return a.t < b.t ? 1 : (a.t > b.t ? -1 : 0); });
    if (!items.length) ul.appendChild(el("li", { class: "muted", text: "Noch keine Notizen oder Fotos. Klick im Baum auf eine Person und mach den Anfang." }));
    items.slice(0, 80).forEach(function (it) {
      if (it.n) { ul.appendChild(noteItem(it.n, true)); return; }
      var f = it.f, who = S.persons[f.person_id];
      ul.appendChild(el("li", null, [el("div", { class: "meta" }, [el("strong", { text: f.author }), el("span", { text: fmtDate(f.created_at) }),
        who ? el("button", { type: "button", class: "quiet", text: "zu " + who.name, on: { click: function () { openPerson(f.person_id); } } }) : null]),
        el("p", { class: "body", text: "Neues Foto" + (f.caption ? ": " + f.caption : "") })]));
    });
  }
  function setView(v) {
    S.view = v;
    ["tree", "list", "news", "help", "admin"].forEach(function (k) { $("view-" + k).hidden = k !== v; });
    Array.prototype.forEach.call(document.querySelectorAll(".tabs button"), function (b) { b.classList.toggle("on", b.getAttribute("data-view") === v); });
    if (v === "list") drawList($("search").value);
    if (v === "news") drawNews();
    if (v === "admin") drawAdmin();
  }

  // ---------- Verwaltung ----------
  function field(label, node) { return el("div", null, [el("label", { text: label }), node]); }
  function drawAdmin() {
    var root = $("view-admin"); clear(root); root.className = "view admin";
    root.appendChild(el("p", { class: "muted", text: "Lade …" }));
    rpc("stb_admin_list", { p_code: S.code }).then(function (r) {
      clear(root);
      if (!r.ok) { root.appendChild(el("p", { class: "msg", text: ERR[r.error] || "Kein Zugriff." })); return; }
      root.appendChild(el("h2", { text: "Vorschläge" }));
      var open = r.suggestions.filter(function (s) { return s.status === "offen"; });
      root.appendChild(el("p", { class: "muted", text: open.length + " offen, " + (r.suggestions.length - open.length) + " erledigt" }));
      root.appendChild(el("ul", { class: "notes" }, r.suggestions.map(function (s) {
        function setSt(st) { return function () { rpc("stb_admin_resolve", { p_code: S.code, p_id: s.id, p_status: st, p_note: null }).then(drawAdmin); }; }
        var who = s.person_id && S.persons[s.person_id] ? S.persons[s.person_id].name : "allgemein";
        return el("li", null, [el("div", { class: "meta" }, [el("strong", { text: s.author }), el("span", { text: fmtDate(s.created_at) }), el("span", { text: "zu: " + who }), el("span", { class: "pill", text: s.status })]),
          el("p", { class: "body", text: s.body }),
          el("div", { class: "acts" }, [
            s.person_id && S.persons[s.person_id] ? el("button", { type: "button", class: "quiet", text: "Person bearbeiten", on: { click: function () { editPerson(s.person_id); } } }) : null,
            el("button", { type: "button", text: "Übernommen", on: { click: setSt("uebernommen") } }),
            el("button", { type: "button", class: "quiet", text: "Abgelehnt", on: { click: setSt("abgelehnt") } }),
            s.status !== "offen" ? el("button", { type: "button", class: "quiet", text: "Wieder öffnen", on: { click: setSt("offen") } }) : null])]);
      })));

      root.appendChild(el("h2", { text: "Person anlegen oder bearbeiten" }));
      var sel = el("select", { id: "edSel" }, [el("option", { value: "", text: "– neue Person –" })].concat(S.order.map(function (id) { return el("option", { value: id, text: S.persons[id].name + (span(S.persons[id]) ? " (" + span(S.persons[id]) + ")" : "") }); })));
      sel.addEventListener("change", function () { editPerson(sel.value); });
      root.appendChild(sel); root.appendChild(el("div", { id: "edBox" })); editPerson("");

      root.appendChild(el("h2", { text: "Notizen" }));
      root.appendChild(el("ul", { class: "notes" }, r.notes.map(function (n) {
        return el("li", null, [el("div", { class: "meta" }, [el("strong", { text: n.author }), el("span", { text: fmtDate(n.created_at) }), el("span", { text: "zu: " + (S.persons[n.person_id] ? S.persons[n.person_id].name : n.person_id) }), n.hidden ? el("span", { class: "pill", text: "ausgeblendet" }) : null]),
          el("p", { class: "body", text: n.body }),
          el("div", { class: "acts" }, [el("button", { type: "button", class: "quiet", text: n.hidden ? "Wieder zeigen" : "Ausblenden", on: { click: function () { rpc("stb_admin_hide_note", { p_code: S.code, p_id: n.id, p_hidden: !n.hidden }).then(function () { return refresh(); }).then(drawAdmin); } } })])]);
      })));

      root.appendChild(el("h2", { text: "Fotos" }));
      var fl = Array.isArray(r.photos) ? r.photos : [];
      root.appendChild(el("p", { class: "muted", text: fl.length + " von höchstens 300 Fotos, " + (Math.round((r.photo_bytes || 0) / 1e5) / 10).toLocaleString("de-DE") + " von 100 MB belegt." }));
      root.appendChild(el("ul", { class: "notes adminphotos" }, fl.map(function (f) {
        function act(a) { return function () { rpc("stb_admin_photo", { p_code: S.code, p_id: f.id, p_action: a }).then(function () { return refresh(); }).then(drawAdmin); }; }
        return el("li", null, [b64ok(f.thumb) ? el("img", { src: jpg(f.thumb), alt: "", width: "70", height: "70" }) : null,
          el("div", null, [el("div", { class: "meta" }, [el("strong", { text: f.author }), el("span", { text: fmtDate(f.created_at) }), el("span", { text: "zu: " + (S.persons[f.person_id] ? S.persons[f.person_id].name : f.person_id) }),
            f.is_portrait ? el("span", { class: "pill", text: "Bild im Baum" }) : null, f.hidden ? el("span", { class: "pill", text: "ausgeblendet" }) : null]),
            el("p", { class: "body", text: f.caption || "(ohne Beschreibung)" }),
            el("div", { class: "acts" }, [
              f.is_portrait ? null : el("button", { type: "button", class: "quiet", text: "Als Bild im Baum", on: { click: act("portrait") } }),
              el("button", { type: "button", class: "quiet", text: f.hidden ? "Wieder zeigen" : "Ausblenden", on: { click: act(f.hidden ? "show" : "hide") } }),
              el("button", { type: "button", class: "quiet", text: "Löschen", on: { click: function () { if (window.confirm("Dieses Foto endgültig löschen? Das lässt sich nicht rückgängig machen.")) act("delete")(); } } })])])]);
      })));

      root.appendChild(el("h2", { text: "Sicherung und Zugangscodes" }));
      root.appendChild(el("p", { class: "muted", text: "Die Sicherung enthält Personen, Notizen und Vorschläge. Fotos sind nicht enthalten; bitte hebt die Originale selbst auf." }));
      root.appendChild(el("button", { type: "button", text: "Sicherung herunterladen (JSON)", on: { click: function () {
        var data = JSON.stringify({ stand: new Date().toISOString(), persons: S.order.map(function (i) { return S.persons[i]; }), notes: r.notes, suggestions: r.suggestions }, null, 1);
        var a = el("a", { href: URL.createObjectURL(new Blob([data], { type: "application/json" })), download: "stammbaum-sicherung-" + new Date().toISOString().slice(0, 10) + ".json" });
        document.body.appendChild(a); a.click(); a.remove();
      } } }));
      var cw = el("select", null, [el("option", { value: "family", text: "Familien-Code" }), el("option", { value: "admin", text: "Verwaltungs-Code" })]);
      var cn = el("input", { type: "password", minlength: "16", maxlength: "100", autocomplete: "new-password", required: "" }), cm = el("p", { class: "msg", role: "status" });
      root.appendChild(el("p", { class: "muted", text: "Fehlversuche bei der Code-Eingabe in den letzten 24 Stunden: " + (r.failed_24h || 0) }));
      root.appendChild(el("form", { class: "form", on: { submit: function (e) {
        e.preventDefault();
        rpc("stb_admin_set_code", { p_code: S.code, p_which: cw.value, p_new: cn.value }).then(function (x) {
          msg(cm, x, "Code geändert. Bitte allen Bescheid geben."); if (x.ok && cw.value === "admin") { S.code = cn.value; } cn.value = "";
        });
      } } }, [el("h3", { text: "Code ändern" }), field("Welcher Code", cw), field("Neuer Code (mindestens 16 Zeichen, am besten mehrere zufällige Wörter)", cn), el("button", { type: "submit", text: "Ändern" }), cm]));
    });
  }
  function editPerson(id) {
    var box = $("edBox"); if (!box) { setView("admin"); return; }
    clear(box); var sel = $("edSel"); if (sel) sel.value = id;
    var p = S.persons[id] || { cert: "f" }, F = {};
    function inp(k, v, attrs) { F[k] = el("input", attrs || {}); F[k].value = v || ""; return F[k]; }
    function ta(k, v, rows) { F[k] = el("textarea", { rows: rows || 3 }); F[k].value = v || ""; return F[k]; }
    function pick(k, v, opts) { F[k] = el("select", null, opts.map(function (o) { return el("option", { value: o[0], text: o[1] }); })); F[k].value = v || opts[0][0]; return F[k]; }
    var people = [["", "–"]].concat(S.order.map(function (i) { return [i, S.persons[i].name + (span(S.persons[i]) ? " (" + span(S.persons[i]) + ")" : "")]; }));
    var m = el("p", { class: "msg", role: "status" });
    var form = el("form", { class: "form", on: { submit: function (e) {
      e.preventDefault();
      var pid = (F.id.value || "").trim().toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
      var d = { name: F.name.value.trim(), sex: F.sex.value, cert: F.cert.value };
      ["born", "bapt", "died", "occ", "alias", "bio", "father", "mother"].forEach(function (k) { var v = F[k].value.trim(); if (v) d[k] = v; });
      if (F.pc.value) d.parents_cert = F.pc.value;
      if (F.living.checked) d.living = true;
      var src = F.sources.value.split("\n").map(function (x) { return x.trim(); }).filter(Boolean); if (src.length) d.sources = src;
      var sp = F.spouses.value.split("\n").map(function (line) {
        var a = line.split("|").map(function (x) { return x.trim(); }); if (!a[0]) return null;
        var o = { id: a[0] }; if (a[1]) o.date = a[1]; if (a[2]) o.place = a[2]; return o;
      }).filter(Boolean); if (sp.length) d.spouses = sp;
      var bad = sp.filter(function (s) { return !S.persons[s.id] && s.id !== pid; });
      if (bad.length) { m.className = "msg"; m.textContent = "Unbekanntes Kürzel bei den Ehen: " + bad[0].id; return; }
      rpc("stb_admin_save_person", { p_code: S.code, p_id: pid, p_data: d }).then(function (r) {
        msg(m, r, "Gespeichert."); if (r.ok) refresh().then(function () { drawAdmin(); });
      });
    } } }, [
      el("div", { class: "row" }, [field("Name", inp("name", p.name, { required: "", maxlength: "120" })), field("Kürzel (nur bei neuer Person, z. B. anna-klein-1850)", inp("id", id, id ? { readonly: "" } : { required: "", maxlength: "60" }))]),
      el("div", { class: "row" }, [field("Geschlecht", pick("sex", p.sex, [["m", "männlich"], ["f", "weiblich"]])), field("Wie sicher?", pick("cert", p.cert, [["b", CERT.b], ["i", CERT.i], ["f", CERT.f], ["v", CERT.v]]))]),
      el("div", { class: "row" }, [field("Geboren (Datum, Ort)", inp("born", p.born)), field("Getauft", inp("bapt", p.bapt))]),
      el("div", { class: "row" }, [field("Gestorben", inp("died", p.died)), field("Beruf", inp("occ", p.occ))]),
      el("div", { class: "row" }, [field("Vater", pick("father", p.father, people)), field("Mutter", pick("mother", p.mother, people))]),
      el("div", { class: "row" }, [field("Eltern-Zuordnung", pick("pc", p.parents_cert, [["", "gesichert"], ["i", "nur Datenbank"], ["v", "vermutet"]])), field("Auch geschrieben", inp("alias", p.alias))]),
      field("Ehen: je Zeile Kürzel | Datum | Ort", ta("spouses", (p.spouses || []).map(function (s) { return [s.id, s.date || "", s.place || ""].join(" | "); }).join("\n"), 2)),
      field("Kurztext", ta("bio", p.bio, 5)),
      field("Quellen: je Zeile eine", ta("sources", (p.sources || []).join("\n"), 3)),
      el("label", { class: "check" }, [(function () { F.living = el("input", { type: "checkbox" }); F.living.checked = !!p.living; return F.living; })(), "lebt (nur der Name wird gezeigt)"]),
      el("div", { class: "acts" }, [el("button", { type: "submit", text: "Speichern" }),
        id ? el("button", { type: "button", class: "quiet", text: "Person löschen", on: { click: function () {
          if (!window.confirm("„" + p.name + "“ wirklich löschen? Das lässt sich nicht rückgängig machen.")) return;
          rpc("stb_admin_delete_person", { p_code: S.code, p_id: id }).then(function () { return refresh(); }).then(drawAdmin);
        } } }) : null]), m]);
    box.appendChild(form);
    if (id) box.scrollIntoView({ block: "nearest" });
  }

  // ---------- Anmeldung ----------
  function refresh() {
    return rpc("stb_get_tree", { p_code: S.code }).then(function (r) { if (r.ok) { load(r); drawTree(); apply(); } return r; });
  }
  function start(code, remember, silent) {
    S.code = code;
    return rpc("stb_get_tree", { p_code: code }).then(function (r) {
      if (!r.ok) { S.code = null; if (!silent) msg($("loginMsg"), r); else { safeDel(window.localStorage, "stb_code"); safeDel(window.sessionStorage, "stb_code"); } return; }
      S.role = r.role; load(r);
      safeSet(store(remember), "stb_code", code);
      $("login").hidden = true; $("app").hidden = false; $("adminTab").hidden = r.role !== "admin";
      $("gAuthor").value = safeGet(window.localStorage, "stb_name") || "";
      drawTree(); setView(window.innerWidth < 700 ? "list" : "tree"); home();
    });
  }
  function init() {
    // Nicht in fremden Seiten eingebettet laufen (Schutz vor untergeschobenen Klicks).
    if (window.top !== window.self) { document.body.textContent = "Bitte die Seite direkt öffnen."; return; }
    initStage();
    $("loginForm").addEventListener("submit", function (e) {
      e.preventDefault(); var b = e.target.querySelector("button"); b.disabled = true; $("loginMsg").textContent = "";
      start($("code").value.trim(), $("remember").checked).then(function () { b.disabled = false; $("code").value = ""; });
    });
    $("logout").addEventListener("click", function () { safeDel(window.localStorage, "stb_code"); safeDel(window.sessionStorage, "stb_code"); window.location.reload(); });
    Array.prototype.forEach.call(document.querySelectorAll(".tabs button"), function (b) { b.addEventListener("click", function () { setView(b.getAttribute("data-view")); if (b.getAttribute("data-view") === "tree") home(); }); });
    $("search").addEventListener("input", function () { if (S.view !== "list") setView("list"); else drawList($("search").value); });
    $("dlgClose").addEventListener("click", function () { $("dlg").close(); });
    $("dlg").addEventListener("click", function (e) { if (e.target === $("dlg")) $("dlg").close(); });
    $("generalForm").addEventListener("submit", function (e) {
      e.preventDefault(); safeSet(window.localStorage, "stb_name", $("gAuthor").value.trim());
      rpc("stb_suggest", { p_code: S.code, p_person: null, p_author: $("gAuthor").value, p_body: $("gBody").value }).then(function (r) {
        msg($("gMsg"), r, "Danke! Dein Hinweis ist angekommen."); if (r.ok) $("gBody").value = "";
      });
    });
    window.addEventListener("resize", function () { if (S.view === "tree" && S.code) apply(); });
    var saved = safeGet(window.sessionStorage, "stb_code") || safeGet(window.localStorage, "stb_code");
    if (saved) start(saved, !!safeGet(window.localStorage, "stb_code"), true);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
