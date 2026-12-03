// Vision Board 2027 wall. Data lives in Supabase schema vb (supabase/visionboard.sql); this page only calls the vb_* functions.
const DEPTS = ["Marketing", "P&C", "L&D", "Operations", "Finance", "R&D", "อื่น ๆ"];
const CHIPC = { "Marketing": "var(--yellow)", "P&C": "var(--pink)", "L&D": "var(--mint)", "Operations": "var(--sky)", "Finance": "var(--peach)", "R&D": "var(--lilac)" };
const $ = (id) => document.getElementById(id);
// GitHub Pages lets browsers keep index.html for 10 minutes. If such an old page loaded this newer script,
// the styles and the code don't match: reload once at a fresh address to get the page that goes with it.
const BUILD = "2026120314"; // keep equal to wall.js?v= in index.html
(() => {
  const v = ((document.currentScript?.src || "").match(/[?&]v=(\d+)/) || [])[1];
  if (!v || v === BUILD) return;
  let tried = null; try { tried = sessionStorage.getItem("vb_build"); sessionStorage.setItem("vb_build", BUILD); } catch {}
  if (tried === BUILD) return;
  const u = new URL(location.href); u.searchParams.set("r", BUILD); location.replace(u.href);
  throw new Error("old page in cache, reloading");
})();
const CFG = window.MM_CONFIG || {};
const BUCKET = "visionboard";
const S = { boards: new Map(), filter: "ทั้งหมด", mode: "river", openId: null, loaded: false, siteMode: null, done: [], myDept: null, lockedNow: false, prIdx: 0 };
let sb = null, pickedFile = null, adminToken = null;
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---------- this device's key ---------- */
function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } }
let KEY = store("vb_key");
if (!KEY || !/^[0-9a-f-]{36}$/.test(KEY)) { KEY = crypto.randomUUID(); store("vb_key", KEY); }
try { adminToken = sessionStorage.getItem("vb_admin"); } catch {}
const imgUrl = (img) => img ? CFG.supabaseUrl + "/storage/v1/object/public/" + BUCKET + "/" + img : "";

/* ---------- chips & selects ---------- */
function buildChips() {
  const c = $("chips"); c.textContent = "";
  ["ทั้งหมด", ...DEPTS].forEach((d) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip"; b.textContent = d; b.style.setProperty("--c", CHIPC[d] || "var(--paper)");
    b.setAttribute("aria-pressed", String(S.filter === d));
    b.onclick = () => { S.filter = d; buildChips(); layout(); };
    c.append(b);
  });
  const sel = $("dept");
  if (!sel.options.length) {
    const o0 = new Option("เลือกแผนก", ""); o0.disabled = true; o0.selected = true; sel.add(o0);
    DEPTS.forEach((d) => sel.add(new Option(d, d)));
  }
}

/* ---------- stage ---------- */
let W = 0, H = 0;
function resize() { const r = $("boats").getBoundingClientRect(); W = r.width; H = r.height; layout(); }
const boatEls = new Map();
let placed = [];
function hash(s) { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.codePointAt(0), 16777619); return (h >>> 0) / 4294967295; }
function mine() { for (const b of S.boards.values()) if (b.mine) return b; return null; }
function visibleBoards() {
  return [...S.boards.values()].filter((b) => S.filter === "ทั้งหมด" || b.dept === S.filter).sort((a, b) => a.at - b.at);
}
function makeBoat(id) {
  const el = document.createElement("button");
  el.type = "button"; el.className = "boat";
  el.innerHTML = '<img class="pin" src="web-assets/pin.png" alt="" draggable="false"><div class="card"><img class="ph" alt="" draggable="false"><div class="cap"><b></b><i></i></div></div><span class="hearts" hidden></span>';
  el.onclick = () => openDetail(id);
  const img = el.querySelector(".ph");
  img.onerror = () => { img.removeAttribute("src"); };
  $("boats").append(el); boatEls.set(id, el); return el;
}
// each board keeps its photo's own shape (landscape or portrait), clamped so extremes still fit
const AR = new Map();
const clampAr = (r) => Math.min(1.9, Math.max(0.6, r || 4 / 3));
function fillBoat(el, b) {
  const img = el.querySelector(".ph"), src = imgUrl(b.img);
  if (!AR.has(b.id)) AR.set(b.id, clampAr(b.w / b.h));
  img.onload = () => { if (img.naturalWidth) { AR.set(b.id, clampAr(img.naturalWidth / img.naturalHeight)); img.style.aspectRatio = AR.get(b.id); } };
  img.style.aspectRatio = AR.get(b.id);
  if (src && img.getAttribute("src") !== src) img.src = src;
  el.querySelector(".cap b").textContent = b.name || "ไม่ระบุชื่อ";
  el.querySelector(".cap i").textContent = b.dept || "";
  el.setAttribute("aria-label", "เปิดบอร์ดของ " + (b.name || "") + " " + (b.dept || ""));
  el.classList.toggle("mine", !!b.mine);
  const h = el.querySelector(".hearts");
  h.hidden = !b.hearts; h.textContent = "♥ " + b.hearts;
}
function layout() {
  const list = visibleBoards();
  const ids = new Set(list.map((b) => b.id));
  for (const [id, el] of boatEls) if (!ids.has(id)) { el.remove(); boatEls.delete(id); }
  const n = list.length, lanes = Math.max(1, Math.min(S.ask ? 7 : 5, Math.ceil(n / (S.ask ? 4 : 3))));
  const perLane = Array.from({ length: lanes }, () => []);
  list.forEach((b, i) => perLane[i % lanes].push(b.id));
  placed = [];
  perLane.forEach((laneIds, li) => laneIds.forEach((id, k) => {
    placed.push({ id, depth: lanes === 1 ? 0.6 : li / (lanes - 1), off: k / laneIds.length + li * 0.37 + hash(id) * 0.1, ph: hash(id + "p") * 6.28 });
  }));
  const rings = Math.max(1, Math.ceil(n / 14));
  placed.forEach((p, i) => { p.oRing = i % rings; p.oRings = rings; });
  const ringCount = Array(rings).fill(0); placed.forEach((p) => ringCount[p.oRing]++);
  const seen = Array(rings).fill(0); placed.forEach((p) => { p.oA = seen[p.oRing]++ / ringCount[p.oRing]; });
  for (const b of list) fillBoat(boatEls.get(b.id) || makeBoat(b.id), b);
  if (S.siteMode !== "team") $("openUpload").textContent = mine() ? "แก้บอร์ดของฉัน" : "ปักบอร์ดของฉัน";
  $("count").textContent = S.boards.size ? "ปักแล้ว " + S.boards.size + " บอร์ด" : "Vision Board 2027";
  const empty = $("empty");
  if (!S.loaded) return;
  empty.hidden = n > 0;
  empty.textContent = S.boards.size ? "แผนกนี้ยังไม่มีบอร์ด"
    : S.ask ? "บอร์ดที่ทุกคนอัปโหลดจะลอยขึ้นตรงนี้ทันที\nสแกน QR ด้านขวาเพื่อปักบอร์ดของคุณ"
    : "ยังไม่มีบอร์ดบนกระดาน กด “ปักบอร์ดของฉัน” เพื่อเป็นคนแรก";
}
// spotlight: every few seconds one board glides to the middle at a size the whole room can read
const SPOT_MS = 6500, NEW_MS = 5000, SPOT_GROW = 700, spot = { i: -1, id: null, start: 0, isNew: false };
const spotQueue = []; // ids of boards that just arrived; the last one is the newest
const ease = (v) => v * v * (3 - 2 * v);
function tick(now) {
  // the more boards, the smaller each one, so 60+ boards still read as a wall instead of a pile
  const many = Math.max(1, placed.length), dens = S.ask ? Math.max(0.58, Math.min(1, Math.sqrt(22 / many))) : Math.max(0.65, Math.min(1, Math.sqrt(30 / many)));
  const t = reduce ? 0 : now / 1000, base = dens * (S.ask ? W * 0.11 : W * (W < 600 ? 0.22 : W < 900 ? 0.17 : 0.13));
  let k = 0;
  if (S.spotOn && placed.length) {
    while (spotQueue.length && !placed.some((p) => p.id === spotQueue[spotQueue.length - 1])) spotQueue.pop();
    // a newcomer cuts the regular round short: the current board shrinks back, then the new one comes up
    if (spotQueue.length && !spot.isNew && spot.id && now - spot.start >= SPOT_GROW && now - spot.start < SPOT_MS - SPOT_GROW) spot.start = now - (SPOT_MS - SPOT_GROW);
    if (!spot.id || now - spot.start > (spot.isNew ? NEW_MS : SPOT_MS) || !placed.some((p) => p.id === spot.id)) {
      const prev = boatEls.get(spot.id); if (prev) prev.classList.remove("isNew");
      if (spotQueue.length) { spot.id = spotQueue.pop(); spot.isNew = true; boatEls.get(spot.id)?.classList.add("isNew"); }
      else { spot.i = (spot.i + 1) % placed.length; spot.id = placed[spot.i].id; spot.isNew = false; }
      spot.start = now;
    }
    const e = now - spot.start;
    k = reduce ? 1 : ease(Math.max(0, Math.min(1, e / SPOT_GROW, ((spot.isNew ? NEW_MS : SPOT_MS) - e) / SPOT_GROW)));
  }
  for (const p of placed) {
    const el = boatEls.get(p.id); if (!el) continue;
    let x, y, sc, rot, z;
    if (S.mode === "river") {
      sc = 0.8 + p.depth * 0.3;
      const speed = 0.007 + p.depth * 0.006, L = 1.3, u = (((p.off + t * speed) % 1) + 1) % 1;
      // with the questions row on top, boards drift below it and stop short of the QR corner
      const AW = S.ask ? 0.86 * W : W;
      x = (u * L - 0.15) * AW;
      y = S.ask ? H * (S.navy ? 0.52 + p.depth * 0.24 : 0.47 + p.depth * 0.33) + Math.sin(t * 1.1 + p.ph) * H * 0.008
                : H * (0.36 + p.depth * 0.42) + Math.sin(t * 1.1 + p.ph) * H * 0.008;
      rot = Math.sin(t * 0.7 + p.ph) * 7;
      z = 10 + Math.round(p.depth * 100);
    } else {
      const ringR = 1 - p.oRing / (p.oRings + 0.5);
      const a = p.oA * 6.283 + t * (0.12 - p.oRing * 0.02) * (p.oRing % 2 ? -1 : 1);
      const d = (Math.sin(a) + 1) / 2;
      sc = 0.55 + d * 0.55;
      x = S.ask ? W * 0.42 + Math.cos(a) * W * 0.34 * ringR : W * 0.5 + Math.cos(a) * W * 0.4 * ringR;
      y = S.ask ? H * 0.64 + Math.sin(a) * H * 0.14 * ringR + Math.sin(t * 1.4 + p.ph) * H * 0.01
                : H * 0.58 + Math.sin(a) * H * 0.2 * ringR + H * 0.12 * (1 - ringR) + Math.sin(t * 1.4 + p.ph) * H * 0.01;
      rot = Math.sin(t * 0.9 + p.ph) * 8 + Math.cos(a) * 6;
      z = 10 + Math.round(d * 100);
    }
    let w = base * sc * Math.sqrt((AR.get(p.id) || 4 / 3) * 0.75);
    // with questions shown, fade boards out before they reach the QR in the bottom-right corner
    let op = S.ask ? Math.max(0, Math.min(1, (0.8 * W - (x + w / 2)) / (0.05 * W))) : 1;
    if (S.spotOn && p.id === spot.id && k > 0) {
      const perH = 0.88 / (AR.get(p.id) || 4 / 3) + 0.28;
      const A = S.ask ? (S.navy ? { cx: 0.44 * W, cy: 0.69 * H, mw: 0.34 * W, mh: 0.5 * H } : { cx: 0.42 * W, cy: 0.655 * H, mw: 0.34 * W, mh: 0.58 * H }) : { cx: 0.5 * W, cy: 0.54 * H, mw: 0.42 * W, mh: 0.8 * H };
      const tw = Math.min(A.mw, A.mh / perH);
      x += (A.cx - x) * k; y += (A.cy - y) * k; w += (tw - w) * k; rot *= 1 - k; op += (1 - op) * k; z = 200;
    }
    el.style.opacity = op.toFixed(3);
    // only touch size and stacking when they change: resizing 60+ boards every frame makes slow laptops stutter
    if (Math.abs(w - (p.lw || 0)) > 0.4) { p.lw = w; el.style.width = w + "px"; el.style.fontSize = Math.max(7, w * 0.085) + "px"; }
    if (p.lz !== z) { p.lz = z; el.style.zIndex = z; }
    const hEst = w * (0.88 / (AR.get(p.id) || 4 / 3) + 0.28); // photo + caption, so tall boards stay centred
    el.style.transform = `translate(${x - w / 2}px, ${y - hEst / 2}px) rotate(${rot}deg)`;
  }
  requestAnimationFrame(tick);
}

/* ---------- questions + QR layer (project the board alone, no slides needed) ---------- */
function drawQr() {
  const url = location.origin + location.pathname;
  try { const q = qrcode(0, "M"); q.addData(url); q.make(); $("qrBox").innerHTML = q.createSvgTag({ scalable: true, margin: 1 }); } catch {}
  $("qrUrl").textContent = url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}
function setAsk(on) {
  S.ask = on;
  $("ask").hidden = !on; $("stage").classList.toggle("withAsk", on);
  if (on && !$("qrBox").firstChild) drawQr();
  layout();
  $("askBtn").textContent = on ? "กลับไปกระดาน" : "คำถาม + QR";
}
$("askBtn").onclick = () => setAsk(!S.ask);
function setSpot(on) {
  S.spotOn = on; spot.id = null;
  $("spotBtn").textContent = "ซูมทีละบอร์ด: " + (on ? "เปิด" : "ปิด");
  $("spotBtn").setAttribute("aria-pressed", String(on));
}
$("spotBtn").onclick = () => setSpot(!S.spotOn);
setSpot(innerWidth >= 900 || matchMedia("(pointer: fine)").matches); // on for computers driving a projector, off on phones
addEventListener("keydown", (e) => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "");
  if ((e.key === "q" || e.key === "Q") && S.siteMode !== "team" && !typing) setAsk(!S.ask);
  if ((e.key === "z" || e.key === "Z") && S.siteMode !== "team" && !typing) setSpot(!S.spotOn);
});

/* ---------- mode, fullscreen, overlays ---------- */
$("mode").onclick = () => { S.mode = S.mode === "river" ? "orbit" : "river"; $("mode").textContent = "โหมด: " + (S.mode === "river" ? "ลอยไปมา" : "หมุนวน"); };
$("full").onclick = async () => {
  try { if (document.fullscreenElement) await document.exitFullscreen(); else await $("stage").requestFullscreen(); }
  catch { $("full").textContent = "เต็มจอใช้ไม่ได้ในเบราว์เซอร์นี้"; }
};
document.addEventListener("fullscreenchange", () => setTimeout(resize, 50));
addEventListener("keydown", (e) => {
  if (e.key === "Escape") { hide("upOv"); hide("dtOv"); hide("adOv"); hide("prOv"); }
  if (!$("prOv").hidden && (e.key === "ArrowRight" || e.key === "ArrowLeft")) { S.prIdx = (S.prIdx + (e.key === "ArrowRight" ? 1 : 5)) % 6; renderPresent(); }
  if ((e.key === "f" || e.key === "F") && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) $("full").click();
});
function show(ov) { $(ov).hidden = false; }
function hide(ov) { $(ov).hidden = true; if (ov === "dtOv") S.openId = null; }
document.querySelectorAll("[data-close]").forEach((b) => b.onclick = () => hide(b.closest(".overlay").id));
document.querySelectorAll(".overlay").forEach((o) => o.addEventListener("click", (e) => { if (e.target === o) hide(o.id); }));
function setMsg(id, text, err) { const m = $(id); m.textContent = text; m.classList.toggle("err", !!err); }

/* ---------- server ---------- */
async function rpc(fn, args) {
  if (!sb) throw new Error("offline");
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw error;
  if (data && data.error) { const e = new Error(data.error); e.user = true; throw e; }
  return data;
}
let loading = null, again = false;
async function refresh() {
  if (loading) { again = true; return loading; }
  loading = (async () => {
    try {
      const m = await rpc("vb_mode", {});
      S.done = m.done || [];
      const next = m.mode === "team" ? "team" : "personal";
      if (next !== S.siteMode) { S.siteMode = next; applyMode(); }
      S.deck = Array.isArray(m.deck) ? m.deck : [];
      if (S.siteMode === "personal" || S.deckOpen) {
        const data = await rpc("vb_list", { p_key: KEY });
        const fresh = new Map((data.boards || []).map((b) => [b.id, b]));
        // boards that arrived since the last look go to the front of the spotlight (newest first)
        if (S.boardsSeen) for (const id of fresh.keys()) if (!S.boards.has(id) && !spotQueue.includes(id)) spotQueue.push(id);
        S.boardsSeen = true; S.boards = fresh;
        S.loaded = true; layout(); if (S.openId) renderDetail();
      }
      S.loaded = true; $("note").hidden = true;
      if (S.siteMode === "team") { renderTeamChips(); if (S.lockedNow) loadMyPlan(); }
      if (adminToken && (S.siteMode === "team" || S.deckOpen)) refreshPlans();
      if (S.deckOpen) deckBar();
    } catch {
      $("note").hidden = false; $("note").textContent = "เชื่อมต่อไม่ได้ กำลังลองใหม่…";
      if (!S.loaded) $("empty").textContent = "เชื่อมต่อข้อมูลไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่";
    }
  })();
  await loading; loading = null;
  if (again) { again = false; refresh(); }
}
let rt = null;
function soon() { clearTimeout(rt); rt = setTimeout(refresh, 300); }

/* ---------- upload ---------- */
$("openUpload").onclick = () => {
  setMsg("upMsg", "");
  const m = mine();
  if (m) { $("name").value = m.name; $("dept").value = m.dept; $("word").value = m.word; $("goal").value = m.goal; }
  else { const n = store("vb_name"); if (n && !$("name").value) $("name").value = n; }
  $("delBtn").hidden = !m;
  show("upOv");
};
$("file").onchange = () => {
  const f = $("file").files[0]; if (!f) return;
  pickedFile = f;
  $("preview").src = URL.createObjectURL(f); $("preview").hidden = false; $("dropText").textContent = f.name;
};
async function shrink(file) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch {
    src = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(file); });
  }
  const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight;
  const s = Math.min(1, 1600 / Math.max(w0, h0));
  const c = document.createElement("canvas");
  c.width = Math.round(w0 * s); c.height = Math.round(h0 * s);
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85));
  if (!blob) throw new Error("encode");
  return { blob, w: c.width, h: c.height };
}
$("upForm").onsubmit = async (e) => {
  e.preventDefault();
  const name = $("name").value.trim(), dept = $("dept").value, m = mine();
  if (!name || !dept) return setMsg("upMsg", "ใส่ชื่อเล่นและเลือกแผนกก่อน", true);
  if (!pickedFile && !m) return setMsg("upMsg", "เลือกรูป Vision Board ก่อน", true);
  $("upBtn").disabled = true; setMsg("upMsg", "กำลังปักบอร์ด…");
  try {
    let img = m?.img, w = m?.w || 4, h = m?.h || 3;
    if (pickedFile) {
      let r;
      try { r = await shrink(pickedFile); } catch { throw Object.assign(new Error("ใช้รูปแบบ JPG หรือ PNG"), { user: true }); }
      const path = crypto.randomUUID() + ".jpg";
      const { error } = await sb.storage.from(BUCKET).upload(path, r.blob, { contentType: "image/jpeg", upsert: false });
      if (error) throw Object.assign(new Error("อัปโหลดรูปไม่สำเร็จ ลองใหม่อีกครั้ง"), { user: true });
      img = path; w = r.w; h = r.h;
    }
    await rpc("vb_save", { p_key: KEY, p_body: { name, dept, word: $("word").value.trim(), goal: $("goal").value.trim(), img, w, h } });
    store("vb_name", name);
    pickedFile = null; $("file").value = ""; $("preview").hidden = true; $("dropText").textContent = "แตะเพื่อเลือกรูป Vision Board (JPG / PNG)";
    setMsg("upMsg", "ปักบอร์ดของคุณแล้ว");
    await refresh();
    setTimeout(() => hide("upOv"), 800);
  } catch (err) {
    setMsg("upMsg", err.user ? err.message : "บันทึกไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่", true);
  } finally { $("upBtn").disabled = false; }
};
let delArmed = false;
$("delBtn").onclick = async () => {
  if (!delArmed) { delArmed = true; $("delBtn").textContent = "กดอีกครั้งเพื่อยืนยันการลบ"; setTimeout(() => { delArmed = false; $("delBtn").textContent = "ลบบอร์ดของฉัน"; }, 4000); return; }
  try { await rpc("vb_delete_mine", { p_key: KEY }); setMsg("upMsg", "ลบบอร์ดแล้ว"); await refresh(); setTimeout(() => hide("upOv"), 700); }
  catch { setMsg("upMsg", "ลบไม่สำเร็จ ลองใหม่อีกครั้ง", true); }
};

/* ---------- detail: hearts & comments ---------- */
function openDetail(id) { S.openId = id; setMsg("dtMsg", ""); renderDetail(); show("dtOv"); }
function renderDetail() {
  const b = S.boards.get(S.openId); if (!b) { hide("dtOv"); return; }
  const img = $("dtImg"), src = imgUrl(b.img);
  if (img.getAttribute("src") !== src) img.src = src;
  img.alt = "Vision Board ของ " + b.name;
  $("dtName").textContent = b.name; $("dtDept").textContent = b.dept;
  $("dtWord").textContent = b.word ? "One Word: " + b.word : "";
  $("dtGoal").textContent = b.goal || "";
  $("dtHeart").setAttribute("aria-pressed", String(!!b.liked));
  $("dtHeart").textContent = "♥ " + (b.liked ? "ส่งกำลังใจแล้ว" : "ส่งกำลังใจ") + (b.hearts ? " · " + b.hearts : "");
  $("cName").hidden = !!store("vb_name");
  $("dtAdmin").hidden = !adminToken;
  const box = $("dtComments"); box.textContent = "";
  if (!b.comments.length) { const p = document.createElement("p"); p.className = "hint"; p.textContent = "ยังไม่มีคอมเมนต์ เป็นคนแรกที่ส่งคำเชียร์"; box.append(p); }
  for (const c of b.comments) {
    const d = document.createElement("div"); d.className = "c";
    const a = document.createElement("div"); a.className = "a";
    const who = document.createElement("span"); who.textContent = c.name; a.append(who);
    if (c.mine || adminToken) {
      const del = document.createElement("button"); del.type = "button"; del.textContent = "ลบ";
      del.onclick = () => removeComment(c);
      a.append(del);
    }
    const t = document.createElement("p"); t.className = "t"; t.textContent = c.body;
    d.append(a, t); box.append(d);
  }
  box.scrollTop = box.scrollHeight;
}
$("dtHeart").onclick = async () => {
  const b = S.boards.get(S.openId); if (!b) return;
  b.liked = !b.liked; b.hearts += b.liked ? 1 : -1; renderDetail(); layout();
  try { await rpc("vb_heart", { p_key: KEY, p_board: b.id }); } catch { setMsg("dtMsg", "ส่งหัวใจไม่สำเร็จ", true); }
  soon();
};
$("cForm").onsubmit = async (e) => {
  e.preventDefault();
  const body = $("cText").value.trim(); if (!body) return;
  const name = store("vb_name") || $("cName").value.trim() || mine()?.name || "";
  if (!name) { $("cName").hidden = false; $("cName").focus(); return setMsg("dtMsg", "ใส่ชื่อเล่นก่อนส่งคอมเมนต์", true); }
  store("vb_name", name);
  $("cText").value = ""; setMsg("dtMsg", "");
  try { await rpc("vb_comment", { p_key: KEY, p_board: S.openId, p_name: name, p_body: body }); }
  catch (err) { $("cText").value = body; setMsg("dtMsg", err.user ? err.message : "ส่งคอมเมนต์ไม่สำเร็จ", true); }
  refresh();
};
async function removeComment(c) {
  try {
    if (c.mine) await rpc("vb_comment_delete", { p_key: KEY, p_id: c.id });
    else await rpc("vb_admin_delete", { p_token: adminToken, p_board: null, p_comment: c.id });
  } catch (err) { setMsg("dtMsg", err.user ? err.message : "ลบคอมเมนต์ไม่สำเร็จ", true); }
  refresh();
}

/* ---------- organiser (open the page with #admin) ---------- */
let adArmed = false;
$("dtAdmin").onclick = async () => {
  if (!adArmed) { adArmed = true; $("dtAdmin").textContent = "กดอีกครั้งเพื่อลบบอร์ดนี้"; setTimeout(() => { adArmed = false; $("dtAdmin").textContent = "แอดมิน: ลบบอร์ดนี้"; }, 4000); return; }
  try { await rpc("vb_admin_delete", { p_token: adminToken, p_board: S.openId, p_comment: null }); hide("dtOv"); }
  catch (err) { setMsg("dtMsg", err.user ? err.message : "ลบไม่สำเร็จ", true); }
  refresh();
};
$("adForm").onsubmit = async (e) => {
  e.preventDefault();
  try {
    const cred = { p_id: $("adId").value, p_password: $("adPw").value };
    // Vision Board's own admins first (vb.admins), then the game's admin (elle)
    let j = await sb.rpc("vb_login", cred);
    if (j.error || !j.data?.admin) j = await sb.rpc("mm_login", cred);
    if (j.error || !j.data?.admin) return setMsg("adMsg", j.data?.error || "ต้องใช้บัญชีแอดมิน", true);
    adminToken = j.data.token; try { sessionStorage.setItem("vb_admin", adminToken); } catch {}
    $("adPw").value = ""; setMsg("adMsg", j.data.claimed ? "ตั้งรหัสผ่านแล้ว ครั้งหน้าใช้รหัสนี้ล็อกอิน" : "เข้าโหมดแอดมินแล้ว");
    adminUI(); if (S.siteMode === "team") refreshPlans();
    setTimeout(() => hide("adOv"), j.data.claimed ? 2500 : 900);
  } catch { setMsg("adMsg", "ล็อกอินไม่สำเร็จ", true); }
};
$("adOpen").onclick = () => { setMsg("adMsg", ""); show("adOv"); setTimeout(() => $("adId").focus(), 50); };
function checkHash() { if (location.hash === "#admin" && !adminToken) show("adOv"); }
addEventListener("hashchange", checkHash);

/* ---------- site mode: personal wall or team worksheet ---------- */
const TEAM_DEPTS = DEPTS.slice(0, 6);
S.myDept = store("vb_dept");
function applyMode() {
  const team = S.siteMode === "team";
  $("stage").hidden = team && !S.deckOpen; $("bar").hidden = team; $("team").hidden = !team; $("openUpload").hidden = team;
  $("hMain").textContent = team ? "Team Vision Board" : "Vision Board";
  $("subT").textContent = team ? "ตัวแทนแต่ละแผนกเขียนสิ่งที่จะทำให้แผนกอื่น แผนกละ 1–3 ข้อ ไม่บังคับ"
    : "อัปโหลด Vision Board ของคุณ แล้วปักหมุดลอยไปกับเพื่อน ๆ ทุกแผนก";
  if (team) { hide("upOv"); hide("dtOv"); buildTeamUI(); } else { hide("prOv"); setTimeout(resize, 60); }
  adminUI();
}
function adminUI() {
  const team = S.siteMode === "team";
  $("adminBar").hidden = !adminToken; $("adOpen").hidden = !!adminToken;
  $("mdPersonal").setAttribute("aria-pressed", String(!team));
  $("mdTeam").setAttribute("aria-pressed", String(team));
  $("openPresent").hidden = !team || !adminToken;
  if (S.openId) renderDetail();
}
// Team worksheet: for each other department, 0-3 items (all optional, at least 1 item in total).
const ITEM_F = [
  ["resolution", "Resolution เราจะ...", "textarea", "เช่น ส่งสื่อรับสมัครงานให้ทุกเดือน", 240, true],
  ["result", "Result ที่วัดได้", "input", "เช่น ผู้สมัครเพิ่ม 30%", 200, true],
  ["pain", "Pain Point ที่เขาเจอ (เรื่อง process)", "textarea", "ไม่บังคับ เช่น ไม่มีสื่อดึงดูดผู้สมัคร", 200, false],
  ["by", "ภายใน (เดือน/ปี)", "input", "ไม่บังคับ เช่น มี.ค. 70", 40, false],
  ["owner", "Owner", "input", "ไม่บังคับ ชื่อหรือตำแหน่ง", 60, false]];
function buildTeamUI() { selectDept(S.myDept, false); }
function renderTeamChips() {
  const c = $("tDepts"); c.textContent = "";
  TEAM_DEPTS.forEach((d) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip"; b.style.setProperty("--c", CHIPC[d]);
    b.textContent = d + (S.done.includes(d) ? " ✓" : "");
    b.setAttribute("aria-pressed", String(S.myDept === d));
    b.onclick = () => selectDept(d, true);
    c.append(b);
  });
}
function itemFilled(it) { return [...it.querySelectorAll("[data-f]")].some((e) => e.value.trim()); }
function updateSection(sec) {
  const items = [...sec.querySelectorAll(".titem")];
  items.forEach((it, i) => { it.querySelector(".tin").textContent = "ข้อ " + (i + 1); });
  const n = items.filter(itemFilled).length;
  sec.querySelector(".tcount").textContent = n ? n + " ข้อ" : "ยังไม่มี";
  sec.querySelector(".tadd").hidden = items.length >= 3;
}
function addItem(sec, values) {
  const box = sec.querySelector(".titems");
  if (box.children.length >= 3) return null;
  const it = document.createElement("div"); it.className = "titem";
  it.innerHTML = '<div class="tih"><span class="tin"></span><button type="button" class="tdel">ลบข้อนี้</button></div><div class="tg">' +
    ITEM_F.map(([f, label, kind, ph, max, req]) =>
      '<label class="' + (kind === "textarea" || f === "result" ? "wide" : "") + '"><span>' + label + (req ? ' <em>*</em>' : '') + '</span>' +
      (kind === "textarea" ? '<textarea data-f="' + f + '" maxlength="' + max + '" placeholder="' + ph + '"></textarea>'
                           : '<input type="text" data-f="' + f + '" maxlength="' + max + '" placeholder="' + ph + '">') + '</label>').join("") + '</div>';
  if (values) ITEM_F.forEach(([f]) => { it.querySelector('[data-f="' + f + '"]').value = values[f] || ""; });
  it.querySelector(".tdel").onclick = () => { it.remove(); updateSection(sec); };
  it.addEventListener("input", () => updateSection(sec));
  box.append(it); updateSection(sec);
  return it;
}
function buildSections(rows) {
  const box = $("tRows"); box.textContent = "";
  TEAM_DEPTS.filter((d) => d !== S.myDept).forEach((d) => {
    const sec = document.createElement("details"); sec.className = "tsec"; sec.dataset.to = d; sec.style.setProperty("--c", CHIPC[d]);
    sec.innerHTML = '<summary><span class="tsn"></span><span class="tcount"></span></summary><div class="titems"></div>' +
      '<button type="button" class="btn tadd">+ เพิ่มข้อให้แผนกนี้</button>';
    sec.querySelector(".tsn").textContent = "ให้ " + d;
    sec.querySelector(".tadd").onclick = () => { const it = addItem(sec); if (it) it.querySelector("textarea").focus(); };
    sec.addEventListener("toggle", () => { if (sec.open && !sec.querySelector(".titem")) addItem(sec); });
    (rows || []).filter((r) => r.to === d).slice(0, 3).forEach((r) => addItem(sec, r));
    if (sec.querySelector(".titem")) sec.open = true;
    updateSection(sec); box.append(sec);
  });
}
function selectDept(d, click) {
  S.myDept = TEAM_DEPTS.includes(d) ? d : null;
  if (click && S.myDept) store("vb_dept", S.myDept);
  renderTeamChips();
  $("tForm").hidden = !S.myDept; $("tLock").textContent = ""; S.lockedNow = false;
  if (!S.myDept) return;
  $("tMine").textContent = S.myDept; buildSections(); setMsg("tMsg", "");
  loadMyPlan();
}
async function loadMyPlan() {
  const d = S.myDept; if (!d) return;
  let r; try { r = await rpc("vb_team_mine", { p_key: KEY, p_dept: d }); } catch { return; }
  if (S.myDept !== d) return;
  S.lockedNow = !!r.locked;
  const lock = $("tLock");
  lock.classList.remove("err");
  lock.textContent = r.locked ? "✓ " + d + " ส่งแล้วโดย " + r.rep + " ไม่ต้องกรอกซ้ำ รอดูบนจอตอนนำเสนอได้เลย ถ้าต้องแก้ ให้ " + r.rep + " แก้จากเครื่องเดิม หรือแจ้งแอดมิน"
    : r.mine ? "ส่งให้แอดมินแล้ว แก้ไขแล้วกดส่งใหม่ได้" : "";
  $("tForm").hidden = !!r.locked;
  if (r.mine) { $("tRep").value = r.rep; buildSections(r.rows); }
  else if (!r.locked && !$("tRep").value) $("tRep").value = store("vb_name") || "";
}
$("tForm").onsubmit = async (e) => {
  e.preventDefault();
  if (!S.myDept) return;
  const rep = $("tRep").value.trim();
  if (!rep) { $("tRep").focus(); return setMsg("tMsg", "ใส่ชื่อเล่นผู้กรอกก่อน", true); }
  const rows = [];
  for (const sec of $("tRows").querySelectorAll(".tsec")) {
    const items = [...sec.querySelectorAll(".titem")];
    for (let i = 0; i < items.length; i++) {
      const it = items[i]; if (!itemFilled(it)) continue;
      const o = { to: sec.dataset.to };
      for (const [f, label, , , , req] of ITEM_F) {
        o[f] = it.querySelector('[data-f="' + f + '"]').value.trim();
        if (req && !o[f]) { sec.open = true; it.querySelector('[data-f="' + f + '"]').focus(); return setMsg("tMsg", "ให้ " + sec.dataset.to + " ข้อ " + (i + 1) + ": ยังไม่ได้กรอก " + label, true); }
      }
      rows.push(o);
    }
  }
  if (!rows.length) return setMsg("tMsg", "ใส่อย่างน้อย 1 ข้อ ให้แผนกใดก็ได้ (แตะชื่อแผนกด้านบนเพื่อเปิด)", true);
  $("tBtn").disabled = true; setMsg("tMsg", "กำลังส่ง…");
  try {
    await rpc("vb_team_save", { p_key: KEY, p_body: { dept: S.myDept, rep, rows } });
    store("vb_name", rep);
    setMsg("tMsg", "ส่งให้แอดมินแล้ว " + rows.length + " ข้อ ขอบคุณค่ะ");
    await refresh(); loadMyPlan();
  } catch (err) { setMsg("tMsg", err.user ? err.message : "ส่งไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่", true); }
  finally { $("tBtn").disabled = false; }
};

/* ---------- admin: switch mode, present each department ---------- */
function adMsg(t) { $("abMsg").textContent = t || ""; }
function adminFail(err) {
  if (err.user && /แอดมิน/.test(err.message)) { adminToken = null; try { sessionStorage.removeItem("vb_admin"); } catch {} adminUI(); hide("prOv"); show("adOv"); setMsg("adMsg", "หมดเวลาแอดมิน ล็อกอินใหม่อีกครั้ง", true); }
  else adMsg(err.user ? err.message : "ทำไม่สำเร็จ ลองใหม่อีกครั้ง");
}
async function setSiteMode(m) {
  if (S.siteMode === m) return;
  adMsg("");
  try { await rpc("vb_set_mode", { p_token: adminToken, p_mode: m }); } catch (err) { return adminFail(err); }
  refresh();
}
$("mdPersonal").onclick = () => setSiteMode("personal");
$("mdTeam").onclick = () => setSiteMode("team");
$("adOut").onclick = () => { adminToken = null; try { sessionStorage.removeItem("vb_admin"); } catch {} hide("prOv"); adminUI(); };
let plans = [];
const planOf = (d) => plans.find((p) => p.dept === d);
async function refreshPlans() {
  if (!adminToken) return;
  try { const r = await rpc("vb_team_admin_list", { p_token: adminToken }); plans = r.plans || []; }
  catch (err) { return adminFail(err); }
  if (!$("prOv").hidden) renderPresent();
  if (S.deckOpen && deckSlides[S.di]?.t === "team") showSlide(S.di);
}
$("openPresent").onclick = async () => {
  await refreshPlans();
  const first = TEAM_DEPTS.findIndex((d) => planOf(d));
  S.prIdx = first < 0 ? 0 : first;
  show("prOv"); renderPresent();
};
function renderPresent() {
  const d = TEAM_DEPTS[S.prIdx], p = planOf(d);
  const tabs = $("prTabs"); tabs.textContent = "";
  TEAM_DEPTS.forEach((x, i) => {
    const b = document.createElement("button"); b.type = "button"; b.className = "chip"; b.style.setProperty("--c", CHIPC[x]);
    b.textContent = x + (planOf(x) ? " ✓" : "");
    b.setAttribute("aria-pressed", String(i === S.prIdx));
    b.onclick = () => { S.prIdx = i; renderPresent(); };
    tabs.append(b);
  });
  $("prTitle").textContent = "แผนก " + d + " จะทำอะไรให้แผนกอื่น";
  const body = $("prBody"); body.textContent = "";
  if (p) {
    p.rows.forEach((r, i) => {
      const tr = document.createElement("tr");
      [String(i + 1), r.to, r.pain, r.resolution, r.result, r.by, r.owner].forEach((t) => { const td = document.createElement("td"); td.textContent = t || "–"; tr.append(td); });
      body.append(tr);
    });
  } else {
    const tr = document.createElement("tr"), td = document.createElement("td");
    td.colSpan = 7; td.className = "noplan"; td.textContent = "แผนกนี้ยังไม่ได้ส่ง"; tr.append(td); body.append(tr);
  }
  $("prFoot").textContent = p ? "ตัวแทน: " + p.rep : "ใช้ ← → เพื่อเปลี่ยนแผนก";
  $("prDel").hidden = !p;
  fitPresent();
}
// long answers: shrink the table text until it fits the 16:9 slide
function fitPresent() {
  const table = document.querySelector(".prTable"), wrap = document.querySelector(".prWrap");
  let size = 2.05;
  table.style.fontSize = size + "cqw";
  while (size > 1.1 && table.offsetHeight > wrap.clientHeight + 1) { size -= 0.1; table.style.fontSize = size.toFixed(2) + "cqw"; }
}
addEventListener("resize", () => { if (!$("prOv").hidden) fitPresent(); });
document.addEventListener("fullscreenchange", () => { if (!$("prOv").hidden) setTimeout(fitPresent, 60); });
$("prClose").onclick = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); hide("prOv"); };
$("prFull").onclick = async () => {
  try { if (document.fullscreenElement) await document.exitFullscreen(); else await $("prOv").requestFullscreen(); } catch {}
};
let pdArmed = false;
$("prDel").onclick = async () => {
  if (!pdArmed) { pdArmed = true; $("prDel").textContent = "กดอีกครั้งเพื่อยืนยันการลบ"; setTimeout(() => { pdArmed = false; $("prDel").textContent = "ลบของแผนกนี้"; }, 4000); return; }
  pdArmed = false; $("prDel").textContent = "ลบของแผนกนี้";
  try { await rpc("vb_team_admin_delete", { p_token: adminToken, p_dept: TEAM_DEPTS[S.prIdx] }); } catch (err) { return adminFail(err); }
  await refresh(); refreshPlans();
};

/* ---------- presentation mode: the event deck in 16:9 with back/next, live slides built in ---------- */
// The deck list lives in Supabase (vb.settings 'deck'): image slides from the visionboard bucket, plus live slots:
// 'board' = questions + QR + floating boards (navy), 'team' = one results slide per department.
let deckSlides = [];
const stageHome = document.createComment("stage home");
$("stage").before(stageHome);
// one results slide: the organiser picks which department presents (tabs or keys 1-6);
// a department with many items is shown 3 at a time, and Next turns its pages before leaving the slide
const TEAM_PER_SLIDE = 3;
S.teamDept = null; S.teamPage = 0;
function buildDeck() { deckSlides = [...(S.deck || [])]; }
const teamPages = () => Math.max(1, Math.ceil((planOf(S.teamDept)?.rows?.length || 0) / TEAM_PER_SLIDE));
function pickTeam(d) { S.teamDept = d; S.teamPage = 0; showSlide(S.di); }
function deckStep(d) {
  if (deckSlides[S.di]?.t === "team") {
    const np = S.teamPage + d;
    if (np >= 0 && np < teamPages()) { S.teamPage = np; return showSlide(S.di); }
  }
  showSlide(S.di + d);
  if (deckSlides[S.di]?.t === "team" && d < 0) { S.teamPage = teamPages() - 1; showSlide(S.di); } // coming back: land on the last page
}
function stageOut() {
  const st = $("stage");
  if (st.parentNode !== stageHome.parentNode || st.previousSibling !== stageHome) stageHome.after(st);
  st.classList.remove("navy"); st.style.backgroundImage = ""; S.navy = false;
  st.hidden = S.siteMode === "team";
  if (S.ask) setAsk(false);
  setTimeout(resize, 50);
}
function showSlide(i) {
  if (!deckSlides.length) return;
  S.di = Math.max(0, Math.min(deckSlides.length - 1, i));
  const sl = deckSlides[S.di], box = $("deckSlide");
  if (sl.t !== "board" && $("stage").parentNode === box) stageOut();
  [...box.children].forEach((c) => { if (c.id !== "stage") c.remove(); });
  if (sl.t === "img") {
    const im = document.createElement("img"); im.className = "dImg"; im.alt = "สไลด์ " + (S.di + 1); im.src = imgUrl(sl.img); box.append(im);
  } else if (sl.t === "board") {
    const st = $("stage"); st.hidden = false; st.classList.add("navy"); S.navy = true;
    if (sl.bg) st.style.backgroundImage = 'url("' + imgUrl(sl.bg) + '")';
    box.append(st); if (!S.ask) setAsk(true); setTimeout(resize, 30);
  } else if (sl.t === "team") {
    const wrap = document.createElement("div"); wrap.className = "dTeam";
    if (sl.bg) wrap.style.backgroundImage = 'url("' + imgUrl(sl.bg) + '")';
    if (!TEAM_DEPTS.includes(S.teamDept)) S.teamDept = TEAM_DEPTS.find((d) => planOf(d)) || TEAM_DEPTS[0];
    const pages = teamPages(); S.teamPage = Math.max(0, Math.min(S.teamPage, pages - 1));
    const h = document.createElement("h2"); h.textContent = "แผนก " + S.teamDept + " จะทำอะไรให้แผนกอื่น";
    if (pages > 1) { const pg = document.createElement("span"); pg.className = "dPage"; pg.textContent = " หน้า " + (S.teamPage + 1) + "/" + pages; h.append(pg); }
    const tabs = document.createElement("div"); tabs.className = "dTabs"; tabs.setAttribute("role", "group"); tabs.setAttribute("aria-label", "เลือกแผนกที่จะนำเสนอ");
    TEAM_DEPTS.forEach((d, k) => {
      const b = document.createElement("button"); b.type = "button"; b.className = "dTab"; b.style.setProperty("--c", CHIPC[d]);
      b.textContent = (k + 1) + " · " + d + (planOf(d) ? " ✓" : ""); b.classList.toggle("none", !planOf(d));
      b.setAttribute("aria-pressed", String(d === S.teamDept));
      b.onclick = (e) => { e.stopPropagation(); pickTeam(d); };
      tabs.append(b);
    });
    const from = S.teamPage * TEAM_PER_SLIDE;
    const tw = document.createElement("div"); tw.className = "prWrap";
    const foot = document.createElement("p"); foot.className = "prFoot";
    const p = planOf(S.teamDept);
    if (!adminToken) { const m = document.createElement("p"); m.className = "dNote"; m.textContent = "ล็อกอินแอดมินเพื่อแสดงผลของแต่ละแผนก"; tw.append(m); }
    else if (!p) {
      const m = document.createElement("div"); m.className = "dEmpty";
      const b = document.createElement("b"); b.textContent = S.teamDept + " ยังไม่ได้ส่ง";
      const sm = document.createElement("span"); sm.textContent = "ผลจะขึ้นตรงนี้ทันทีที่ตัวแทนกดส่ง · หรือเลือกแผนกอื่นด้านบน";
      m.append(b, sm); tw.append(m);
      foot.textContent = "คลิกแผนกด้านบน หรือกดเลข 1–6 เพื่อเลือกแผนก";
    } else {
      const t = document.createElement("table"); t.className = "prTable";
      t.innerHTML = '<thead><tr><th>#</th><th>ให้แผนก</th><th>Pain Point ที่เขาเจอ<br>(เรื่อง process)</th><th>Resolution<br>เราจะ...</th><th>Result ที่วัดได้</th><th>ภายใน</th><th>Owner</th></tr></thead>';
      const body = document.createElement("tbody");
      p.rows.slice(from, from + TEAM_PER_SLIDE).forEach((r, k) => {
        const tr = document.createElement("tr");
        [String(from + k + 1), r.to, r.pain, r.resolution, r.result, r.by, r.owner].forEach((v) => { const td = document.createElement("td"); td.textContent = v || "–"; tr.append(td); });
        body.append(tr);
      });
      t.append(body); tw.append(t);
      foot.textContent = "ตัวแทน: " + p.rep + " · " + (S.teamPage < pages - 1 ? "กด ถัดไป เพื่อดูข้อต่อไปของแผนกนี้" : "คลิกแผนกด้านบน หรือกดเลข 1–6 เพื่อเลือกแผนกถัดไป");
    }
    wrap.append(h, tabs, tw, foot); box.append(wrap);
    if (adminToken && p) { // long answers shrink to fit the slide
      const t = wrap.querySelector(".prTable"); let size = 1.9; t.style.fontSize = size + "cqw";
      while (size > 1.05 && t.offsetHeight > tw.clientHeight + 1) { size -= 0.1; t.style.fontSize = size.toFixed(2) + "cqw"; }
    }
  }
  deckBar();
}
// the web's mode follows the activity: say when the page staff see doesn't match this slide
function deckBar() {
  if (!S.deckOpen) return;
  $("dCount").textContent = (S.di + 1) + " / " + deckSlides.length;
  $("dPrev").disabled = S.di <= 0; $("dNext").disabled = S.di >= deckSlides.length - 1;
  const want = deckSlides[S.di]?.want, now = S.siteMode, label = { personal: "Vision Board ส่วนตัว", team: "Team Vision Board" };
  const btn = $("dMode");
  btn.hidden = !want || want === now || !adminToken;
  btn.textContent = "มือถือพนักงานยังเป็น " + (label[now] || "") + " · กดเพื่อสลับเป็น " + (label[want] || "");
  btn.onclick = () => setSiteMode(want);
}
async function openDeck() {
  buildDeck();
  if (!deckSlides.length) { adMsg("ยังไม่มีสไลด์ในระบบ"); return; }
  S.deckOpen = true; $("deck").hidden = false; document.body.style.overflow = "hidden";
  deckSlides.forEach((d) => { if (d.t === "img") { const im = new Image(); im.src = imgUrl(d.img); } });
  if (adminToken) await refreshPlans();
  refresh(); showSlide(S.di || 0); deckIdle();
}
function closeDeck() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  S.deckOpen = false; stageOut(); $("deck").hidden = true; document.body.style.overflow = "";
  [...$("deckSlide").children].forEach((c) => c.remove());
  if (location.hash === "#present") history.replaceState(null, "", location.pathname);
}
$("dPrev").onclick = () => deckStep(-1);
$("dNext").onclick = () => deckStep(1);
$("dExit").onclick = closeDeck;
$("dFull").onclick = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await $("deck").requestFullscreen(); } catch {} };
$("openDeck").onclick = () => openDeck();
$("deckSlide").addEventListener("click", (e) => { if (e.target.classList.contains("dImg")) deckStep(1); });
let idleT = null;
function deckIdle() { $("deck").classList.remove("idle"); clearTimeout(idleT); idleT = setTimeout(() => { if (document.fullscreenElement) $("deck").classList.add("idle"); }, 2500); }
$("deck").addEventListener("mousemove", deckIdle);
document.addEventListener("fullscreenchange", () => { if (S.deckOpen) { setTimeout(resize, 60); deckIdle(); } });
addEventListener("keydown", (e) => {
  if (!S.deckOpen || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "") || !$("dtOv").hidden || !$("adOv").hidden) return;
  const k = e.key;
  if (["ArrowRight", "PageDown", " ", "Enter"].includes(k)) deckStep(1);
  else if (["ArrowLeft", "PageUp", "Backspace"].includes(k)) deckStep(-1);
  else if (/^[1-6]$/.test(k) && deckSlides[S.di]?.t === "team") pickTeam(TEAM_DEPTS[+k - 1]);
  else if (k === "Home") showSlide(0);
  else if (k === "End") showSlide(deckSlides.length - 1);
  else if (k === "f" || k === "F") $("dFull").click();
  else if (k === "Escape") { if (!document.fullscreenElement) closeDeck(); }
  else if (k === "z" || k === "Z") setSpot(!S.spotOn);
  else return;
  e.preventDefault(); e.stopImmediatePropagation(); deckIdle();
}, true);
S.di = 0;

/* ---------- start ---------- */
buildChips();
new ResizeObserver(resize).observe($("stage"));
resize();
requestAnimationFrame(tick);
if (window.supabase && CFG.supabaseUrl) {
  sb = window.supabase.createClient(CFG.supabaseUrl, CFG.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  sb.channel("vb-tick").on("postgres_changes", { event: "UPDATE", schema: "public", table: "vb_tick" }, soon).subscribe();
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 30000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  checkHash(); adminUI();
  if (location.hash === "#present") setTimeout(openDeck, 1500);
} else {
  $("empty").textContent = "โหลดระบบไม่สำเร็จ ลองเปิดหน้าใหม่";
}
