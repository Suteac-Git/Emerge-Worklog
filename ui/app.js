"use strict";

/* ================================================================ basics */
const S = {
  settings: null, locations: [], month: "", today: "", view: "entry", mv: null,
  form: null, editingId: null, touched: {}, overridden: { out: false, ret: false },
  chained: false, remember: { out: false, ret: false }, preview: null,
  draft: null, dirty: false,
};
const TIME_FIELDS = ["dep_time", "arr_time", "begin", "end", "ret_dep", "ret_arr"];
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clone = (o) => JSON.parse(JSON.stringify(o));
const IS_MAC = /Mac/.test(navigator.platform || navigator.userAgent);
const SAVE_KEY = IS_MAC ? "⌘S" : "Ctrl+S";
const money = (n) => "$" + Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const ICON = {
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0ZM12 9v4m0 4h.01"/></svg>',
  ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M20 6 9 17l-5-5"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>',
  xl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6M9 13l4 5m0-5-4 5"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 15V3m0 0L8 7m4-4 4 4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>',
};

async function call(name, ...args) {
  const res = await window.pywebview.api[name](...args);
  if (res && typeof res === "object" && !Array.isArray(res) && res.error) throw new Error(res.error);
  return res;
}

function fmtTime(m) {
  if (m === null || m === undefined || m === "") return "";
  const h = Math.floor(m / 60), mm = m % 60;
  return `${h % 12 || 12}:${String(mm).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
function fmtShort(m) { return m == null ? "—" : fmtTime(m).replace(" AM", "a").replace(" PM", "p"); }
function fmtDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return `${m}/${d}/${y}`;
}
function fmtDay(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}
function monthTitle(month) {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}
function shiftMonth(month, by) {
  let [y, m] = month.split("-").map(Number);
  m += by; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; }
  return `${y}-${String(m).padStart(2, "0")}`;
}
function inMonth(iso, month) { return !!iso && iso.slice(0, 7) === month; }
function home() { return S.settings.home_location; }
function schoolLoc(name) { return (S.settings.schools.find((s) => s.name === name) || {}).location || ""; }
function schoolAt(loc) { return (S.settings.schools.find((s) => s.location === loc) || {}).name || ""; }
function lookupMiles(a, b) {
  if (!a || !b) return null;
  if (a === b) return 0;
  const d = S.settings.distances.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
  return d ? Math.ceil(Number(d.miles) - 1e-9) : null;
}
function emp() { return S.settings.employees.find((e) => e.id === S.settings.active_employee) || S.settings.employees[0]; }

/* ================================================================ toasts & modals */
function toast(msg, { err = false, actions = [], ms = 5000 } = {}) {
  const el = document.createElement("div");
  el.className = "toast" + (err ? " err" : "");
  el.innerHTML = `<div class="msg">${esc(msg)}</div>`;
  actions.forEach((a) => {
    const b = document.createElement("button");
    b.className = "btn sm"; b.textContent = a.label;
    b.onclick = () => { a.fn(); el.remove(); };
    el.appendChild(b);
  });
  const close = document.createElement("button");
  close.className = "toast-x"; close.title = "Dismiss"; close.textContent = "×";
  close.onclick = () => el.remove();
  el.appendChild(close);
  $("#toasts").appendChild(el);
  // Long messages stay up long enough to read.
  const readMs = Math.max(ms, String(msg).length * 70);
  setTimeout(() => el.remove(), actions.length ? Math.max(readMs, ms * 2) : readMs);
}
function fail(e) { toast(e.message || String(e), { err: true, ms: 8000 }); }

function dialog({ title, body = "", buttons = [{ key: "ok", label: "OK", kind: "primary" }], wide = false }) {
  return new Promise((resolve) => {
    const back = document.createElement("div");
    back.className = "modal-back";
    back.innerHTML = `<div class="modal ${wide ? "wide" : ""}" role="dialog"><div class="modal-body"><h3>${esc(title)}</h3>${body}</div>
      <div class="modal-foot">${buttons.map((b) => `<button class="btn ${b.kind || ""}" data-k="${b.key}" ${b.disabled ? "disabled" : ""}>${esc(b.label)}</button>`).join("")}</div></div>`;
    const done = (k) => { back.remove(); document.removeEventListener("keydown", onKey); resolve(k); };
    const onKey = (ev) => { if (ev.key === "Escape") done("cancel"); };
    back.addEventListener("click", (ev) => { if (ev.target === back) done("cancel"); const k = ev.target.closest("[data-k]"); if (k) done(k.dataset.k); });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(back);
    const primary = back.querySelector(".btn.primary, .btn.danger");
    if (primary) primary.focus();
  });
}
const warnList = (items) => `<ul class="warnings">${items.map((w) =>
  `<li class="${w.level === "block" ? "block" : ""}">${ICON.warn}<span>${esc(w.text ?? w)}</span></li>`).join("")}</ul>`;

/* ================================================================ data loading */
async function loadMonth() {
  S.mv = await call("month_view", S.month);
  renderChrome();
}

function renderChrome() {
  $("#month-title").textContent = monthTitle(S.month);
  const t = S.mv.totals;
  $("#stats").innerHTML = [
    ["Rows", `${S.mv.rows.length}`], ["Miles", t.miles.toLocaleString()], ["Dollars", money(t.dollars)],
    ["Travel", t.travel], ["Work", t.work], ["Total", t.grand],
  ].map(([k, v]) => `<div class="stat"><span class="k">${k}</span><span class="v">${esc(v)}</span></div>`).join("");
  const nw = $("#nav-warn");
  nw.textContent = S.mv.warning_count;
  nw.classList.toggle("hidden", !S.mv.warning_count);
  const e = emp();
  $("#person-name").textContent = `${e.first || ""} ${e.last || ""}`.trim() || "Set your name";
  $("#avatar").textContent = ((e.first || "")[0] || "") + ((e.last || "")[0] || "") || "?";
  $("#company-name").textContent = S.settings.company;
}

function setView(v) {
  if (S.view === "settings" && v !== "settings" && S.dirty) {
    dialog({ title: "Discard settings changes?", body: "<p>You have unsaved changes in Settings.</p>",
      buttons: [{ key: "cancel", label: "Keep editing" }, { key: "ok", label: "Discard", kind: "danger" }] })
      .then((k) => { if (k === "ok") { S.dirty = false; setView(v); } });
    return;
  }
  S.view = v;
  $$("#nav button").forEach((b) => b.classList.toggle("active", b.dataset.view === v));
  render();
}

function render() {
  closePicker();
  const fn = { entry: renderEntry, log: renderLog, sheet: renderSheet, settings: renderSettings }[S.view];
  fn();
  $("#view").scrollTop = 0;
}

/* ================================================================ entry form */
function defaultDate() {
  if (inMonth(S.today, S.month)) return S.today;
  return `${S.month}-01`;
}

function blankForm(dateIso) {
  return {
    id: "", date: dateIso || defaultDate(), school: "", dep_time: null, dep_from: home(),
    arr_time: null, arr_where: "", miles_out: null, begin: null, activities: "", end: null,
    ret_dep: null, ret_from: "", ret_arr: null, ret_where: home(), miles_ret: null, no_travel: false,
    wfh: false, next_wfh: false,
  };
}

// A leg that doesn't go anywhere (home to home) has no miles.
function samePlace(a, b) { return !!a && a === b; }

function newForm(dateIso) {
  badTimes.clear();
  S.form = blankForm(dateIso);
  S.formHome = home();   // the home this form was filled in with (see renderEntry)
  S.editingId = null; S.touched = {}; S.overridden = { out: false, ret: false };
  S.chained = false; S.remember = { out: false, ret: false }; S.preview = null;
}

// Has the Daily Entry form got typing that hasn't been saved?
function formHasChanges() {
  const f = S.form;
  if (!f) return false;
  if (S.editingId) {
    const row = S.mv && S.mv.rows.find((r) => r.entry.id === S.editingId);
    if (!row) return false;
    const keys = ["date", "school", ...TIME_FIELDS, "activities", "miles_out", "miles_ret", "dep_from", "ret_where"];
    return keys.some((k) => String(f[k] ?? "") !== String(row.entry[k] ?? ""));
  }
  return !!(f.school || TIME_FIELDS.some((k) => f[k] != null) || (f.activities || "").trim());
}

// Ask before throwing away an unsaved entry. Resolves true to go ahead.
async function okToDiscardForm() {
  if (!formHasChanges()) return true;
  const k = await dialog({ title: S.editingId ? "Discard your changes to this entry?" : "Discard the entry you started?",
    body: "<p>It hasn't been saved yet.</p>",
    buttons: [{ key: "cancel", label: "Keep editing" }, { key: "ok", label: "Discard", kind: "danger" }] });
  return k === "ok";
}

function loadDraft(d) {
  badTimes.clear();
  S.form = Object.assign(blankForm(d.date), d);
  S.formHome = home();
  S.editingId = null;
  S.touched = { dep_time: true, arr_time: true, begin: true };
  S.overridden = { out: false, ret: false };
  S.chained = !!d.chained; S.remember = { out: false, ret: false };
  recalcMiles();
}

function loadEntry(e) {
  badTimes.clear();
  S.form = Object.assign(blankForm(e.date), clone(e));
  S.form.wfh = !!e.wfh || e.arr_where === home();
  S.form.next_wfh = false;
  S.editingId = e.id;
  S.touched = Object.fromEntries(TIME_FIELDS.map((f) => [f, true]));
  S.chained = e.miles_out == null && e.dep_from && e.dep_from !== home();
  const autoOut = S.chained || samePlace(e.dep_from, e.arr_where) ? null : lookupMiles(e.dep_from, e.arr_where);
  const autoRet = samePlace(e.ret_from || e.arr_where, e.ret_where) ? null : lookupMiles(e.ret_from || e.arr_where, e.ret_where);
  S.overridden = { out: !S.chained && e.miles_out !== autoOut, ret: e.miles_ret !== "N/A" && e.miles_ret !== autoRet };
  S.remember = { out: false, ret: false };
}

// Start a new entry from a recent day: same school, places, times and miles;
// keeps the form's date, leaves activities for today.
function loadTemplate(t) {
  const date = S.form ? S.form.date : defaultDate();
  badTimes.clear();
  const { last_date: _unused, ...fields } = clone(t);
  S.form = Object.assign(blankForm(date), fields, { activities: "", next_wfh: false });
  S.formHome = home();
  S.editingId = null; S.chained = false;
  // Times that matched their partner (began = arrived, left = ended) keep
  // following it when you change it, like on a blank form.
  S.touched = Object.fromEntries(TIME_FIELDS.map((f) => [f, true]));
  if (t.begin === t.arr_time) S.touched.begin = false;
  if (t.ret_dep === t.end) S.touched.ret_dep = false;
  const autoOut = samePlace(t.dep_from, t.arr_where) ? null : lookupMiles(t.dep_from, t.arr_where);
  const autoRet = samePlace(t.ret_from || t.arr_where, t.ret_where) ? null : lookupMiles(t.ret_from || t.arr_where, t.ret_where);
  S.overridden = { out: t.miles_out !== autoOut, ret: t.miles_ret !== "N/A" && t.miles_ret !== autoRet };
  S.remember = { out: false, ret: false };
}

function recentList() {
  return (S.mv.recent || []).filter((t) => S.settings.schools.some((s) => s.name === t.school));
}

function recentHtml() {
  const list = recentList();
  if (!list.length) return "";
  return `<div class="recent"><span class="recent-label">Start from a recent day</span>
    ${list.map((t, i) => `<button type="button" class="recent-chip" data-recent="${i}" title="Last used ${esc(fmtDay(t.last_date))}. Fills in the school, places, times and miles; you add today's activities.">
      <b>${esc(t.school)}</b><span>${t.wfh ? "from home · " : ""}${fmtShort(t.begin)}–${fmtShort(t.end)}${t.ret_where && t.ret_where !== home() ? ` → ${esc(schoolAt(t.ret_where) || t.ret_where)}` : ""}</span></button>`).join("")}</div>`;
}

function recalcMiles() {
  const f = S.form;
  f.arr_where = f.wfh ? home() : (schoolLoc(f.school) || f.arr_where);
  f.ret_from = f.arr_where;
  if (f.wfh) f.next_wfh = false;
  if (!S.overridden.out) f.miles_out = S.chained || samePlace(f.dep_from, f.arr_where) ? null : lookupMiles(f.dep_from, f.arr_where);
  if (f.no_travel) { f.miles_ret = "N/A"; return; }
  if (f.miles_ret === "N/A") f.miles_ret = null;
  if (!S.overridden.ret) f.miles_ret = samePlace(f.ret_from, f.ret_where) ? null : lookupMiles(f.ret_from, f.ret_where);
}

function prevMinutes(field) {
  const i = TIME_FIELDS.indexOf(field);
  for (let j = i - 1; j >= 0; j--) if (S.form[TIME_FIELDS[j]] != null) return S.form[TIME_FIELDS[j]];
  return null;
}

function timeInput(field, label) {
  const v = S.form[field];
  return `<div class="field"><label for="f-${field}">${label}</label>
    <div class="tp">
      <button type="button" class="tp-step" data-step="${field}" data-by="-15" title="15 minutes earlier" aria-label="15 minutes earlier">−</button>
      <button type="button" class="tp-display ${v == null ? "empty" : ""}" id="f-${field}" data-time="${field}">${v == null ? "Set time" : esc(fmtTime(v))}</button>
      <button type="button" class="tp-step" data-step="${field}" data-by="15" title="15 minutes later" aria-label="15 minutes later">+</button>
    </div>
    <div class="help" id="h-${field}"></div></div>`;
}

/* ---------------------------------------------------------- time picker */
const TP_HOURS = [6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5];
let tp = null; // { field, el }

function guessMinutes(field, hour12, minute) {
  // Pick AM/PM so the time lands after the previous time of the day.
  const prev = prevMinutes(field);
  const am = (hour12 % 12) * 60 + minute, pm = am + 720;
  if (prev != null) return am >= prev ? am : pm;
  return hour12 >= 6 && hour12 <= 11 ? am : pm;
}

function openPicker(field, anchor, typed = "") {
  closePicker();
  const el = document.createElement("div");
  el.className = "tp-pop";
  el.setAttribute("role", "dialog");
  document.body.appendChild(el);
  tp = { field, el, anchor };
  drawPicker();
  const box = el.querySelector(".tp-type");
  if (box) { box.value = typed; box.focus(); box.setSelectionRange(typed.length, typed.length); }
  const r = anchor.getBoundingClientRect();
  const w = el.offsetWidth, h = el.offsetHeight;
  let left = Math.min(r.left, window.innerWidth - w - 12);
  let top = r.bottom + 6;
  if (top + h > window.innerHeight - 12) top = Math.max(12, r.top - h - 6);
  el.style.left = Math.max(12, left) + "px";
  el.style.top = top + "px";
  anchor.classList.add("open");
}

function drawPicker() {
  const { field, el } = tp;
  const v = S.form[field];
  const h24 = v == null ? null : Math.floor(v / 60), mm = v == null ? null : v % 60;
  const h12 = h24 == null ? null : (h24 % 12 || 12);
  const pm = h24 != null && h24 >= 12;
  const label = ({ dep_time: "Time departed", arr_time: "Time arrived", begin: "Began work", end: "Ended work", ret_dep: "Departed (return)", ret_arr: "Arrived (return)" })[field];
  el.innerHTML = `
    <div class="tp-head"><span>${esc(label)}</span><b>${v == null ? "—" : esc(fmtTime(v))}</b></div>
    <input class="input tp-type" placeholder="Type it: 8:15a, 815, 3p" aria-label="Type a time" autocomplete="off" spellcheck="false">
    <div class="tp-label">Hour</div>
    <div class="tp-hours">${TP_HOURS.map((h) => `<button type="button" class="${h === h12 ? "on" : ""}" data-h="${h}">${h}</button>`).join("")}</div>
    <div class="tp-label">Minutes</div>
    <div class="tp-mins">${[0, 15, 30, 45].map((m) => `<button type="button" class="${m === mm ? "on" : ""}" data-m="${m}" ${v == null ? "disabled" : ""}>:${String(m).padStart(2, "0")}</button>`).join("")}</div>
    <div class="tp-ampm">
      <button type="button" class="${v != null && !pm ? "on" : ""}" data-ap="am" ${v == null ? "disabled" : ""}>AM</button>
      <button type="button" class="${v != null && pm ? "on" : ""}" data-ap="pm" ${v == null ? "disabled" : ""}>PM</button>
    </div>
    <div class="tp-foot">
      <button type="button" class="btn sm ghost" data-act="clear">Clear</button>
      ${prevMinutes(field) != null && v == null ? `<button type="button" class="btn sm" data-act="same">Same as previous (${esc(fmtTime(prevMinutes(field)))})</button>` : ""}
      <div style="flex:1"></div>
      <button type="button" class="btn sm primary" data-act="done">Done</button>
    </div>`;
  const box = el.querySelector(".tp-type");
  box.addEventListener("keydown", async (ev) => {
    if (ev.key !== "Enter" && ev.key !== "Tab") return;
    const text = box.value.trim();
    if (!text) { if (ev.key === "Enter") { ev.preventDefault(); ev.stopPropagation(); closePicker(); } return; }
    ev.preventDefault(); ev.stopPropagation();
    try {
      const r = await call("parse_time", text, prevMinutes(field));
      setTime(field, r.minutes, true);
      closePicker();
      // Straight on to the next time on the form, ready to type.
      const next = TIME_FIELDS.slice(TIME_FIELDS.indexOf(field) + 1).map((f) => $(`#f-${f}`)).find((b) => b && b.offsetParent);
      if (next && !ev.shiftKey) next.focus();
    } catch (e) {
      box.classList.add("invalid");
      let err = el.querySelector(".tp-err");
      if (!err) { err = document.createElement("div"); err.className = "tp-err"; box.after(err); }
      err.textContent = e.message;
    }
  });
  el.onclick = (ev) => {
    ev.stopPropagation();
    const b = ev.target.closest("button");
    if (!b || b.disabled) return;
    const cur = S.form[field];
    if (b.dataset.h) {
      const minute = cur == null ? 0 : cur % 60;
      setTime(field, guessMinutes(field, +b.dataset.h, minute), true);
    } else if (b.dataset.m) {
      setTime(field, Math.floor(cur / 60) * 60 + +b.dataset.m, true);
    } else if (b.dataset.ap) {
      const h = Math.floor(cur / 60), m = cur % 60;
      const want = b.dataset.ap === "pm" ? (h % 12) + 12 : h % 12;
      setTime(field, want * 60 + m, true);
    } else if (b.dataset.act === "clear") {
      setTime(field, null, true); closePicker(); return;
    } else if (b.dataset.act === "same") {
      setTime(field, prevMinutes(field), true);
    } else if (b.dataset.act === "done") {
      closePicker(); return;
    }
    if (tp) drawPicker();
  };
}

function closePicker() {
  if (!tp) return;
  tp.el.remove();
  tp.anchor.classList.remove("open");
  tp = null;
}
document.addEventListener("mousedown", (ev) => {
  if (tp && !tp.el.contains(ev.target) && ev.target !== tp.anchor) closePicker();
});
document.addEventListener("keydown", (ev) => { if (tp && (ev.key === "Escape" || ev.key === "Enter")) { ev.preventDefault(); closePicker(); } });
window.addEventListener("resize", closePicker);

function milesHelp(which) {
  const f = S.form;
  if (which === "out") {
    if (S.chained) return `<span>Counted on the previous row</span>`;
    if (samePlace(f.dep_from, f.arr_where)) return "<span>Same place, so no miles</span>";
    const auto = lookupMiles(f.dep_from, f.arr_where);
    if (S.overridden.out) return `<span>Edited</span> <button class="linkbtn" data-reset="out">Use ${auto ?? "table"}</button>`;
    if (!f.arr_where) return "<span>Pick a school</span>";
    if (auto == null) return `<label class="check help warn"><input type="checkbox" data-remember="out" ${S.remember.out ? "checked" : ""}> Not in table. Save to table</label>`;
    return "<span>From mileage table</span>";
  }
  if (f.no_travel) return "<span>No travel</span>";
  if (samePlace(f.ret_from, f.ret_where)) return "<span>Same place, so no miles</span>";
  const auto = lookupMiles(f.ret_from, f.ret_where);
  if (S.overridden.ret) return `<span>Edited</span> <button class="linkbtn" data-reset="ret">Use ${auto ?? "table"}</button>`;
  if (!f.ret_from) return "<span>Pick a school</span>";
  if (auto == null) return `<label class="check help warn"><input type="checkbox" data-remember="ret" ${S.remember.ret ? "checked" : ""}> Not in table. Save to table</label>`;
  return "<span>From mileage table</span>";
}

function needsSetup() {
  const e = emp();
  return !(e.first && e.last && S.settings.schools.length);
}

function setupCard() {
  return `<div class="card card-pad" style="margin-bottom:20px;border-color:var(--accent-line);background:var(--accent-soft)">
    <h2>Welcome. Set up the app first.</h2>
    <p class="sub" style="margin:4px 0 0;color:var(--ink-2)">Enter <b>your name</b> and your <b>schools</b> exactly as they're coded for payroll.
    Add the one-way miles you know to the mileage table. Unknown legs can be saved to the table later, while you enter a day. Then click <b>Save settings</b>.</p>
    <p class="sub" style="margin:10px 0 0;color:var(--ink-2)"><b>Have a past worklog?</b> Import it and the app offers to fill in your name, schools and mileage from it.</p>
    <div style="margin-top:12px"><button class="btn primary" data-setup-import>${ICON.upload} Import a worklog (.xlsx)</button></div></div>`;
}

function renderEntry() {
  closePicker();
  if (!S.settings.schools.length) {
    $("#view").innerHTML = `<div class="view-head"><div><h1>Daily entry</h1></div></div>
      <div class="card"><div class="empty-state"><h3>Add your schools first</h3>
      <p>Your schools and your name go in Settings. Or import a past worklog and the app fills them in for you.</p>
      <div style="margin-top:14px;display:flex;gap:10px;justify-content:center"><button class="btn" data-setup-import>${ICON.upload} Import a worklog (.xlsx)</button>
      <button class="btn primary" id="go-setup">Open Settings</button></div></div></div>`;
    $("#go-setup").onclick = () => setView("settings");
    $$("[data-setup-import]").forEach((b) => { b.onclick = importFlow; });
    return;
  }
  if (!S.form) newForm();
  const f = S.form;
  // If the home location changed in Settings (or a settings import) after this
  // unsaved form was started, move the form to the new home.
  if (!S.editingId && S.formHome && S.formHome !== home()) {
    for (const k of ["dep_from", "arr_where", "ret_from", "ret_where"]) if (f[k] === S.formHome) f[k] = home();
    recalcMiles();
  }
  S.formHome = home();
  // Never leave the start or next stop empty: default both to home.
  if (!f.dep_from) f.dep_from = home();
  if (!f.ret_where && !f.no_travel) { f.ret_where = home(); recalcMiles(); }
  const editing = !!S.editingId;
  const schools = S.settings.schools;
  const nextIsSchool = f.ret_where && f.ret_where !== home() && !f.no_travel;
  const nextName = schoolAt(f.ret_where) || f.ret_where;
  const nextWfh = !nextIsSchool && f.next_wfh && !f.wfh && !f.no_travel;
  const nextLabel = nextIsSchool ? nextName : (nextWfh ? "work-from-home" : "");
  const outSame = samePlace(f.dep_from, f.arr_where), retSame = samePlace(f.ret_from, f.ret_where);
  const locOpts = (sel) => S.locations.map((l) => `<option ${l === sel ? "selected" : ""}>${esc(l)}</option>`).join("")
    + (sel && !S.locations.includes(sel) ? `<option selected>${esc(sel)}</option>` : "");

  $("#view").innerHTML = `
  <div class="view-head"><div><h1>${editing ? "Edit entry" : "Daily entry"}</h1>
    <p>Click a time to pick it, or use − and + to move it 15 minutes. Miles come from your mileage table.</p></div></div>
  <div class="entry-layout">
    <div class="card" id="entry-card">
      ${editing ? `<div class="edit-banner">${ICON.edit}<span>Editing ${esc(fmtDay(f.date))} · ${esc(f.school || "row")}</span><div class="spacer"></div>
        <button class="btn sm" id="cancel-edit">Cancel edit</button></div>` : recentHtml()}

      <div class="step">
        <div class="step-dot">1</div>
        <div>
          <div class="step-title">Start <span class="hint">Where you left from</span>
            ${f.no_travel ? `<label class="check right" title="This row came in with N/A travel. Untick to add travel."><input type="checkbox" id="f-no_travel" checked> No travel (N/A)</label>` : ""}</div>
          <div class="grid g4">
            <div class="field"><label for="f-date">Date</label><input type="date" class="input" id="f-date" value="${esc(f.date)}">
              <div class="help ${inMonth(f.date, S.month) ? "" : "warn"}" id="h-date">${inMonth(f.date, S.month) ? "" : "Outside " + esc(monthTitle(S.month))}</div></div>
            <div class="${f.no_travel ? "hidden" : ""}">${timeInput("dep_time", "Time departed")}</div>
            <div class="field ${f.no_travel ? "hidden" : ""}" style="grid-column: span 2"><label for="f-dep_from">Departed from</label>
              <select class="select input" id="f-dep_from">${locOpts(f.dep_from)}</select>
              <div class="help">${f.dep_from !== home() ? `<label class="check"><input type="checkbox" id="f-chained" ${S.chained ? "checked" : ""}> Leg already counted on an earlier row</label>` : ""}</div></div>
          </div>
        </div>
      </div>

      <div class="step">
        <div class="step-dot">2</div>
        <div>
          <div class="step-title">School <span class="hint">${f.wfh ? "→ " + esc(home()) + " (working from home)" : f.arr_where ? "→ " + esc(f.arr_where) : "Exact name as coded for payroll"}</span>
            <label class="check right ${f.no_travel ? "hidden" : ""}" title="The school is who you worked for. The place is your home."><input type="checkbox" id="f-wfh" ${f.wfh ? "checked" : ""}> Work from home</label></div>
          <div class="pills" id="school-pills">${schools.map((s) => `<button class="pill ${s.name === f.school ? "active" : ""}" data-school="${esc(s.name)}">${esc(s.name)}</button>`).join("")}</div>
          <div class="grid g4 ${f.no_travel ? "hidden" : ""}" style="margin-top:14px">
            ${timeInput("arr_time", "Time arrived")}
            <div class="field"><label for="f-miles_out">Miles traveled</label>
              <input class="input" id="f-miles_out" inputmode="decimal" value="${esc(f.miles_out ?? "")}" ${S.chained || outSame ? "disabled" : ""} placeholder="${S.chained || outSame ? "—" : "0"}">
              <div class="help" id="mh-out">${milesHelp("out")}</div></div>
          </div>
        </div>
      </div>

      <div class="step">
        <div class="step-dot">3</div>
        <div>
          <div class="step-title">Work</div>
          <div class="grid g4">
            ${timeInput("begin", "Began work")}
            ${timeInput("end", "Ended work")}
          </div>
          <div class="field" style="margin-top:8px"><label for="f-activities">Activities</label>
            <textarea class="input" id="f-activities" placeholder="e.g. Fixed projector, Organized Chromebooks, Troubleshot printer">${esc(f.activities)}</textarea>
            <div class="help" id="h-activities"></div></div>
        </div>
      </div>

      <div class="step ${f.no_travel ? "hidden" : ""}">
        <div class="step-dot">4</div>
        <div>
          <div class="step-title">Next stop <span class="hint">Home, or another school on a multi-school day</span></div>
          <div class="pills" id="next-pills">
            <button class="pill home ${f.ret_where === home() && !nextWfh ? "active" : ""}" data-next="${esc(home())}">Home</button>
            ${f.wfh ? "" : `<button class="pill home ${nextWfh ? "active" : ""}" data-next-wfh title="Head home and keep working from there">Work from home</button>`}
            ${schools.filter((s) => f.wfh || s.name !== f.school).map((s) => `<button class="pill ${s.location === f.ret_where ? "active" : ""}" data-next="${esc(s.location)}">${esc(s.name)}</button>`).join("")}
          </div>
          <div class="grid g4" style="margin-top:14px">
            ${timeInput("ret_dep", "Departed (return)")}
            ${timeInput("ret_arr", nextIsSchool ? `Arrived at ${esc(nextName)}` : "Arrived home")}
            <div class="field"><label for="f-miles_ret">Miles traveled</label>
              <input class="input" id="f-miles_ret" inputmode="decimal" value="${esc(f.miles_ret === "N/A" ? "" : f.miles_ret ?? "")}" ${retSame ? 'disabled placeholder="—"' : 'placeholder="0"'}>
              <div class="help" id="mh-ret">${milesHelp("ret")}</div></div>
            <div class="field"><label>Arrived where</label><div class="readonly-pill" title="${esc(f.ret_where)}">${esc(f.ret_where)}</div><div class="help"></div></div>
          </div>
        </div>
      </div>

      <div class="form-foot">
        ${editing ? `<button class="btn danger" id="delete-entry">${ICON.trash} Delete</button>` : `<button class="btn ghost" id="clear-form">Clear</button>`}
        <span class="help" style="color:var(--muted);font-size:12px">${SAVE_KEY} to save</span>
        <div class="spacer"></div>
        ${nextLabel
          ? `<button class="btn" id="save-only">${editing ? "Update only" : "Save only"}</button>
             <button class="btn primary" id="save-next">${editing ? "Update" : "Save"} &amp; start ${esc(nextLabel)} row ${ICON.next}</button>`
          : `<button class="btn primary" id="save-entry">${ICON.ok} ${editing ? "Update entry" : "Save entry"}</button>`}
      </div>
    </div>

    <div class="side-stack">
      <div class="card">
        <div class="card-title">This row <span class="right" id="row-no"></span></div>
        <div class="summary">
          <div class="cell"><div class="k">Travel hours</div><div class="v" id="sum-travel">0:00</div></div>
          <div class="cell"><div class="k">Work hours</div><div class="v" id="sum-work">0:00</div></div>
          <div class="cell"><div class="k">Miles</div><div class="v" id="sum-miles">0</div></div>
          <div class="cell"><div class="k">Mileage pay</div><div class="v" id="sum-dollars">$0.00</div></div>
        </div>
      </div>
      <div class="card"><div class="card-title">Checks</div><div id="checks"></div></div>
      <div class="card"><div class="card-title" id="day-title">Same day</div><div id="day-list"></div></div>
    </div>
  </div>`;

  bindEntry();
  renderDayList();
  schedulePreview(0);
}

function bindEntry() {
  const f = S.form;
  const nudge = (field, by) => {
    const cur = f[field];
    if (cur == null) setTime(field, prevMinutes(field) ?? 8 * 60, true);
    else setTime(field, (cur + by + 1440) % 1440, true);
    if (tp && tp.field === field) drawPicker();
  };
  $$("[data-time]").forEach((btn) => {
    const field = btn.dataset.time;
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (tp && tp.field === field) closePicker(); else openPicker(field, btn);
    });
    btn.addEventListener("keydown", (ev) => {
      if (ev.key === "ArrowUp" || ev.key === "ArrowDown") { ev.preventDefault(); nudge(field, ev.key === "ArrowUp" ? 15 : -15); }
      else if (/^[0-9]$/.test(ev.key) && !ev.ctrlKey && !ev.metaKey && !ev.altKey) { ev.preventDefault(); openPicker(field, btn, ev.key); }
    });
  });
  $$("[data-step]").forEach((b) => b.addEventListener("click", () => nudge(b.dataset.step, +b.dataset.by)));
  $("#view").onscroll = closePicker;

  $("#f-date").addEventListener("change", (ev) => {
    f.date = ev.target.value;
    const ok = inMonth(f.date, S.month);
    const h = $("#h-date"); h.className = "help" + (ok ? "" : " warn");
    h.textContent = ok ? "" : "Outside " + monthTitle(S.month);
    renderDayList(); schedulePreview();
  });
  const depFrom = $("#f-dep_from");
  if (depFrom) depFrom.addEventListener("change", (ev) => {
    f.dep_from = ev.target.value;
    if (f.dep_from === home()) S.chained = false;
    S.overridden.out = false; recalcMiles(); renderEntryKeepScroll();
  });
  const ch = $("#f-chained");
  if (ch) ch.addEventListener("change", (ev) => { S.chained = ev.target.checked; S.overridden.out = false; recalcMiles(); renderEntryKeepScroll(); });
  const nt = $("#f-no_travel");
  if (nt) nt.addEventListener("change", (ev) => {
    f.no_travel = ev.target.checked;
    if (f.no_travel) { f.wfh = false; f.next_wfh = false; }
    if (!f.no_travel && f.miles_ret === "N/A") f.miles_ret = null;
    S.overridden.ret = false; recalcMiles(); renderEntryKeepScroll();
  });

  $$("[data-school]").forEach((b) => b.addEventListener("click", () => {
    f.school = b.dataset.school;
    if (!f.wfh && f.ret_where === schoolLoc(f.school)) f.ret_where = home();
    S.overridden = { out: false, ret: false }; recalcMiles(); renderEntryKeepScroll();
  }));
  $$("[data-next]").forEach((b) => b.addEventListener("click", () => {
    f.ret_where = b.dataset.next; f.next_wfh = false; S.overridden.ret = false; recalcMiles(); renderEntryKeepScroll();
  }));
  const nw = $("[data-next-wfh]");
  if (nw) nw.addEventListener("click", () => {
    f.ret_where = home(); f.next_wfh = true; S.overridden.ret = false; recalcMiles(); renderEntryKeepScroll();
  });
  $("#f-wfh").addEventListener("change", (ev) => {
    f.wfh = ev.target.checked;
    if (f.wfh) { f.no_travel = false; f.next_wfh = false; }
    S.overridden = { out: false, ret: false }; recalcMiles(); renderEntryKeepScroll();
  });

  const milesInput = (id, key, which) => {
    const el = $(id);
    if (!el) return;
    el.addEventListener("input", () => {
      const v = el.value.trim();
      f[key] = v === "" ? null : v;
      S.overridden[which] = true;
      $(which === "out" ? "#mh-out" : "#mh-ret").innerHTML = milesHelp(which);
      schedulePreview();
    });
    el.addEventListener("blur", () => {
      if (f[key] == null || f[key] === "N/A") return;
      const n = Number(f[key]);
      if (!isNaN(n) && n >= 0) { f[key] = Math.ceil(n - 1e-9); el.value = f[key]; el.classList.remove("invalid"); }
      else el.classList.add("invalid");
      schedulePreview();
    });
  };
  milesInput("#f-miles_out", "miles_out", "out");
  milesInput("#f-miles_ret", "miles_ret", "ret");

  $("#entry-card").addEventListener("click", (ev) => {
    const r = ev.target.closest("[data-reset]");
    if (r) { S.overridden[r.dataset.reset] = false; recalcMiles(); renderEntryKeepScroll(); }
  });
  $("#entry-card").addEventListener("change", (ev) => {
    const r = ev.target.closest("[data-remember]");
    if (r) S.remember[r.dataset.remember] = r.checked;
  });

  const act = $("#f-activities");
  const lines = () => { const n = wrapLines(act.value); $("#h-activities").textContent = act.value ? `${n} line${n > 1 ? "s" : ""} in the sheet` : ""; };
  act.addEventListener("input", () => { f.activities = act.value; lines(); schedulePreview(); });
  lines();

  $$("[data-recent]").forEach((b) => b.addEventListener("click", async () => {
    const t = recentList()[+b.dataset.recent];
    if (!t || !(await okToDiscardForm())) return;
    loadTemplate(t); renderEntryKeepScroll();
    const act = $("#f-activities"); if (act) act.focus();
  }));

  const on = (id, fn) => { const el = $(id); if (el) el.addEventListener("click", fn); };
  on("#save-entry", () => save(false));
  on("#save-only", () => save(false));
  on("#save-next", () => save(true));
  on("#clear-form", () => { newForm(f.date); renderEntry(); });
  on("#cancel-edit", () => { newForm(); renderEntry(); });
  on("#delete-entry", () => deleteEntry(S.form));
}

function wrapLines(text) {
  // Mirrors the export: column J wraps at ~60 characters.
  const words = (text || "").split(/\s+/).filter(Boolean);
  let lines = 0, cur = 0;
  for (const w of words) {
    if (cur === 0) { cur = w.length; lines++; }
    else if (cur + 1 + w.length <= 60) cur += 1 + w.length;
    else { lines++; cur = w.length; }
    while (cur > 60) { lines++; cur -= 60; }
  }
  return Math.max(1, lines);
}

function renderEntryKeepScroll() {
  const top = $("#view").scrollTop;
  const active = document.activeElement && document.activeElement.id;
  renderEntry();
  $("#view").scrollTop = top;
  if (active && $("#" + active)) $("#" + active).focus();
}

const pendingTimes = new Set();
const badTimes = new Set();

function commitTime(field, text) {
  const p = doCommitTime(field, text);
  pendingTimes.add(p);
  p.finally(() => pendingTimes.delete(p));
  return p;
}

async function doCommitTime(field, text) {
  if (!text.trim()) { badTimes.delete(field); setTime(field, null, true); return; }
  try {
    const r = await call("parse_time", text, prevMinutes(field));
    badTimes.delete(field);
    setTime(field, r.minutes, true);
  } catch (e) {
    badTimes.add(field);
    const inp = $(`#f-${field}`), help = $(`#h-${field}`);
    if (inp) inp.classList.add("invalid");
    if (help) { help.className = "help warn"; help.textContent = e.message; }
  }
}

function setTime(field, minutes, userEdited) {
  const f = S.form;
  f[field] = minutes;
  const inp = $(`#f-${field}`), help = $(`#h-${field}`);
  if (inp) { inp.textContent = minutes == null ? "Set time" : fmtTime(minutes); inp.classList.toggle("empty", minutes == null); }
  if (help) { help.className = "help"; help.textContent = ""; }
  if (userEdited) S.touched[field] = true;
  // Fill what can be filled.
  if (field === "arr_time" && !S.touched.begin && minutes != null) setTime("begin", minutes, false);
  if (field === "end" && !S.touched.ret_dep && minutes != null) setTime("ret_dep", minutes, false);
  schedulePreview();
}

let previewTimer = null;
function schedulePreview(ms = 150) {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(runPreview, ms);
}
async function runPreview() {
  if (S.view !== "entry") return;
  try {
    const p = await call("preview_entry", collect(), S.month);
    S.preview = p;
    $("#sum-travel").textContent = p.travel;
    $("#sum-work").textContent = p.work;
    $("#sum-miles").textContent = p.miles;
    $("#sum-dollars").textContent = money(p.dollars);
    const started = S.form.school || TIME_FIELDS.some((k) => S.form[k] != null) || S.form.activities;
    $("#checks").innerHTML = !started ? `<div class="idle-note">Pick a school and enter times to check this row.</div>`
      : p.warnings.length ? warnList(p.warnings)
      : `<div class="all-good">${ICON.ok} All checks passed</div>`;
    const idx = S.editingId ? S.mv.rows.findIndex((r) => r.entry.id === S.editingId) : -1;
    $("#row-no").textContent = idx >= 0 ? `Sheet row ${S.mv.rows[idx].sheet_row}` : `New row · sheet row ${S.mv.rows.length + 7}`;
  } catch (e) {
    $("#checks").innerHTML = warnList([e.message]);
  }
}

function collect() {
  const f = S.form;
  const raw = clone(f);
  raw.id = S.editingId || "";
  raw.no_travel = !!f.no_travel;
  if (f.no_travel) { raw.miles_ret = "N/A"; }
  if (S.chained || samePlace(f.dep_from, f.arr_where)) raw.miles_out = null;
  if (!f.no_travel && samePlace(f.ret_from, f.ret_where)) raw.miles_ret = null;
  raw.wfh = !!f.wfh;
  raw.next_wfh = !!f.next_wfh && !f.wfh;
  delete raw.chained;
  return raw;
}

function renderDayList() {
  const f = S.form;
  const same = S.mv.rows.filter((r) => r.entry.date === f.date);
  $("#day-title").innerHTML = `Same day <span class="right">${esc(fmtDay(f.date))}</span>`;
  if (!same.length) { $("#day-list").innerHTML = `<div class="empty-note">No other rows on this date.</div>`; return; }
  $("#day-list").innerHTML = `<div class="day-list">${same.map((r) => {
    const e = r.entry;
    const open = e.ret_where && e.ret_where !== home() && !same.some((o) => o.entry.dep_from === e.ret_from && o.entry.arr_where === e.ret_where);
    return `<div class="day-item"><div style="flex:1;min-width:0"><div class="school">${esc(e.school)}</div>
      <div class="route">${e.wfh ? "From home, " : ""}${fmtShort(e.begin)}–${fmtShort(e.end)}, then ${esc(schoolAt(e.ret_where) || "Home")}</div></div>
      ${open ? `<button class="btn sm" data-continue="${e.id}">Start ${esc(schoolAt(e.ret_where))} row</button>` : ""}
      ${e.id !== S.editingId ? `<button class="btn sm ghost icon" title="Edit" data-edit="${e.id}">${ICON.edit}</button>` : ""}</div>`;
  }).join("")}</div>`;
  $$("[data-continue]", $("#day-list")).forEach((b) => b.addEventListener("click", async () => {
    const e = S.mv.rows.find((r) => r.entry.id === b.dataset.continue).entry;
    loadDraft(await call("draft_next", e)); renderEntry();
  }));
  $$("[data-edit]", $("#day-list")).forEach((b) => b.addEventListener("click", () => {
    loadEntry(S.mv.rows.find((r) => r.entry.id === b.dataset.edit).entry); renderEntry();
  }));
}

async function save(startNext) {
  // Commit any time field that still has focus.
  closePicker();
  await Promise.all([...pendingTimes]);
  const f = S.form;
  if (badTimes.size) { toast("Fix the time marked in red first.", { err: true }); return; }
  if (!f.school) { toast("Pick a school first.", { err: true }); return; }
  if (!inMonth(f.date, S.month)) {
    const k = await dialog({ title: "Date is outside this month",
      body: `<p>${esc(fmtDate(f.date))} isn't in ${esc(monthTitle(S.month))}. It will still be added to the ${esc(monthTitle(S.month))} sheet.</p>`,
      buttons: [{ key: "cancel", label: "Go back" }, { key: "ok", label: "Save anyway", kind: "primary" }] });
    if (k !== "ok") return;
  }
  try {
    const res = await call("save_entry", collect(), S.month, S.remember.out, S.remember.ret);
    if (S.remember.out || S.remember.ret) { const b = await call("bootstrap"); S.settings = b.settings; S.locations = b.locations; }
    S.mv = res.view; renderChrome();
    toast(`${S.editingId ? "Updated" : "Saved"} ${fmtDate(res.entry.date)} · ${res.entry.school}`);
    if (startNext && res.next) loadDraft(res.next);
    else newForm(res.entry.date);
    renderEntry();
  } catch (e) { fail(e); }
}

async function deleteEntry(e) {
  const k = await dialog({ title: "Delete this entry?",
    body: `<p><b>${esc(fmtDay(e.date))} · ${esc(e.school)}</b><br>${esc(e.activities || "No activities")}</p><p>This can't be undone.</p>`,
    buttons: [{ key: "cancel", label: "Cancel" }, { key: "ok", label: "Delete", kind: "danger" }] });
  if (k !== "ok") return;
  try {
    S.mv = await call("delete_entry", e.id, S.month); renderChrome();
    if (S.editingId === e.id) newForm();
    toast("Entry deleted");
    render();
  } catch (err) { fail(err); }
}

/* ================================================================ month log */
function renderLog() {
  const rows = S.mv.rows;
 $("#view").innerHTML = `
  <div class="view-head"><div><h1>Month log</h1><p>Every row for ${esc(monthTitle(S.month))}, in sheet order. Click a row to edit it.</p></div>
    <div class="spacer"></div>
    <div class="capacity">${rows.length} row${rows.length === 1 ? "" : "s"}</div>
    <button class="btn" id="import-btn">${ICON.upload} Import .xlsx</button>
    <button class="btn primary" id="new-entry">${ICON.plus} New entry</button></div>
  ${S.mv.sheet_warnings.length ? `<div class="card" style="margin-bottom:16px">${warnList(S.mv.sheet_warnings)}</div>` : ""}
  ${calendarHtml()}
  <div class="card">
  ${rows.length ? `<table class="table"><thead><tr>
      <th style="width:44px">Row</th><th>Date</th><th>School</th><th>Route</th><th>Times</th><th>Activities</th>
      <th class="num">Miles</th><th class="num">Travel</th><th class="num">Work</th><th></th></tr></thead><tbody>
    ${rows.map((r, i) => {
      const e = r.entry, newDay = i > 0 && rows[i - 1].entry.date !== e.date;
      const miles = [e.miles_out, e.miles_ret].filter((m) => typeof m === "number").reduce((a, b) => a + b, 0);
      const route = e.no_travel ? `<span class="muted">No travel</span>`
        : `${esc(shortLoc(e.dep_from))}<span class="arrow">→</span>${esc(e.school)}${e.wfh ? ` <span class="muted">(from home)</span>` : ""}<span class="arrow">→</span>${esc(shortLoc(e.ret_where))}`;
      return `<tr class="${newDay ? "new-day" : ""}" data-row="${e.id}" style="cursor:pointer">
        <td class="sheet-row-no">${r.sheet_row}</td>
        <td><b style="white-space:nowrap">${esc(fmtDay(e.date))}</b>${r.warnings.length ? r.warnings.map((w) => `<div class="row-warn">${ICON.warn}<span>${esc(w)}</span></div>`).join("") : ""}</td>
        <td>${esc(e.school)}</td>
        <td class="route">${route}</td>
        <td class="muted" style="white-space:nowrap">${fmtShort(e.begin)}–${fmtShort(e.end)}</td>
        <td><div class="activities">${esc(e.activities)}</div></td>
        <td class="num">${e.miles_out == null && !e.no_travel && e.dep_from !== home() ? `<span class="muted" title="Outbound already counted">${miles}</span>` : miles}</td>
        <td class="num">${esc(r.travel)}</td><td class="num">${esc(r.work)}</td>
        <td class="acts"><button class="btn sm ghost icon" title="Edit" data-edit="${e.id}">${ICON.edit}</button>
          <button class="btn sm ghost icon danger" title="Delete" data-del="${e.id}">${ICON.trash}</button></td></tr>`;
    }).join("")}</tbody></table>`
    : `<div class="empty-state"><h3>No entries for ${esc(monthTitle(S.month))} yet</h3><p>Add your first day, or import an existing worklog.</p>
       <div style="display:flex;gap:10px;justify-content:center;margin-top:14px"><button class="btn" id="import-btn2">${ICON.upload} Import .xlsx</button>
       <button class="btn primary" id="new-entry2">${ICON.plus} New entry</button></div></div>`}
  </div>`;
  const find = (id) => S.mv.rows.find((r) => r.entry.id === id).entry;
  $$("[data-row]").forEach((tr) => tr.addEventListener("click", (ev) => {
    const del = ev.target.closest("[data-del]");
    if (del) { deleteEntry(find(del.dataset.del)); return; }
    const e = find(tr.dataset.row);
    if (e.id === S.editingId) { setView("entry"); return; }
    okToDiscardForm().then((ok) => { if (ok) { loadEntry(e); setView("entry"); } });
  }));
  $$("[data-day]").forEach((b) => b.addEventListener("click", async () => {
    const iso = b.dataset.day;
    const first = S.mv.rows.find((r) => r.entry.date === iso);
    if (first && first.entry.id === S.editingId) { setView("entry"); return; }
    if (!(await okToDiscardForm())) return;
    if (first) loadEntry(first.entry); else newForm(iso);
    setView("entry");
  }));
  const onNew = async () => { if (await okToDiscardForm()) { newForm(); setView("entry"); } };
  ["#new-entry", "#new-entry2"].forEach((id) => { const b = $(id); if (b) b.onclick = onNew; });
  ["#import-btn", "#import-btn2"].forEach((id) => { const b = $(id); if (b) b.onclick = importFlow; });
}
// One button per day of the month: which days have rows, which need a look,
// and which weekdays have nothing yet. Click a day to open or start it.
function calendarHtml() {
  const [y, m] = S.month.split("-").map(Number);
  const days = new Date(y, m, 0).getDate();
  let logged = 0, empty = 0;
  const cells = [];
  for (let d = 1; d <= days; d++) {
    const iso = `${S.month}-${String(d).padStart(2, "0")}`;
    const dow = new Date(y, m - 1, d).getDay();
    const rows = S.mv.rows.filter((r) => r.entry.date === iso);
    let cls, tip;
    if (rows.length) {
      logged++;
      const warn = rows.some((r) => r.warnings.length);
      cls = warn ? "warn" : "done";
      tip = `${rows.map((r) => r.entry.school).join(", ")}${warn ? " (needs a look)" : ""}`;
    } else if (dow === 0 || dow === 6) { cls = "weekend"; tip = "Weekend"; }
    else if (S.today && iso <= S.today) { cls = "empty"; tip = "No entry. Click to add one"; empty++; }
    else { cls = "future"; tip = "Click to add an entry"; }
    if (iso === S.today) cls += " today";
    cells.push(`<button type="button" class="cal-day ${cls}" data-day="${iso}" title="${esc(fmtDay(iso))}: ${esc(tip)}">
      <span class="dow">${"SMTWTFS"[dow]}</span><span class="num">${d}</span></button>`);
  }
  return `<div class="card cal"><div class="cal-days">${cells.join("")}</div>
    <div class="cal-legend"><span><i class="done"></i>${plural(logged, "day")} logged</span>
      <span><i class="warn"></i>needs a look</span>
      ${empty ? `<span><i class="empty"></i>${plural(empty, "weekday")} so far with no entry</span>` : ""}</div></div>`;
}

function shortLoc(loc) { return loc === home() ? "Home" : (schoolAt(loc) || loc || "—"); }

const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + "s")}`;

function issueList(items, cls) {
  return `<ul class="warnings imp-list">${items.map((i) =>
    `<li class="${cls}">${cls === "info" ? ICON.ok : ICON.warn}<span>${esc(i.text)}</span></li>`).join("")}</ul>`;
}

async function importFlow() {
  // Step 1: pick and check the file. Nothing is saved yet.
  let p;
  try {
    p = await call("import_preview", S.month);
  } catch (e) {
    await dialog({ title: "Couldn't import that file", body: `<p>${esc(e.message)}</p>` });
    return;
  }
  if (p.cancelled) return;
  await reviewImport(p);
}

function suggestionsHtml(sg, fixedRows, fixedHome = 0) {
  const item = (key, label, detail = "") => `<label class="sugg"><input type="checkbox" data-sugg="${key}" checked>
    <span><b>${label}</b>${detail ? `<span class="sugg-detail">${detail}</span>` : ""}</span></label>`;
  const parts = [];
  if (sg.name) parts.push(item("name", `Set your name to ${esc(sg.name.first)} ${esc(sg.name.last)}`,
    `From the sheet's title. The Personel column will say "${esc(sg.name.short)}".`));
  if (sg.schools.length) parts.push(item("schools", `Add ${plural(sg.schools.length, "school")}`,
    esc(sg.schools.map((s) => `${s.name} (${s.location})`).join(", "))
    + (fixedRows ? `. Fixes ${plural(fixedRows, "flagged row")}.` : "")));
  if (sg.home) parts.push(item("home", `Use "${esc(sg.home.to)}" as your home location`,
    `Your home is "${esc(sg.home.from)}" now. Your mileage table moves to the new name.`
    + (fixedHome ? ` Fixes ${plural(fixedHome, "flagged row")}.` : "")));
  if (sg.legs.length) parts.push(item("legs", `Add ${plural(sg.legs.length, "mileage leg")}`,
    esc(sg.legs.map((d) => `${d.a} to ${d.b}: ${d.miles} mi`).join("; "))));
  if (sg.places.length) parts.push(item("places", `Add ${plural(sg.places.length, "location")}`, esc(sg.places.join(", "))));
  if (!parts.length) return "";
  const notes = sg.notes.length
    ? `<ul class="warnings imp-list">${sg.notes.map((t) => `<li>${ICON.warn}<span>${esc(t)}</span></li>`).join("")}</ul>` : "";
  return `<div class="imp-head" style="color:var(--ink);margin-top:4px">Add to your settings from this sheet</div>
    <p class="note" style="margin:0 0 8px">Untick anything you don't want. Exact names are copied as they appear in the sheet.</p>
    <div class="sugg-list">${parts.join("")}</div>${notes}`;
}

async function reviewImport(p) {
  const sg = p.suggestions || { schools: [], legs: [], places: [], notes: [] };
  const suggested = new Set(sg.schools.map((s) => s.name));
  const errs = p.issues.filter((i) => i.level === "error");
  // Rows flagged only because their school is new are fixed by adding it below.
  const fixed = p.issues.filter((i) => i.level === "warn"
    && ((i.school && suggested.has(i.school)) || (i.home && sg.home && i.home === sg.home.to)));
  const warns = p.issues.filter((i) => i.level === "warn" && !fixed.includes(i));
  const infos = p.issues.filter((i) => i.level === "info");
  const fresh = p.rows.length - p.duplicates;
  const otherMonth = p.month !== S.month;

  let body = `<p><b>${plural(p.rows.length, "row")}</b> found in <b>${esc(p.file)}</b> for <b>${esc(p.title)}</b>.`
    + (otherMonth ? ` They'll go into ${esc(p.title)}, not ${esc(monthTitle(S.month))}.` : "") + `</p>`;
  if (p.existing) {
    body += `<p>${esc(p.title)} already has ${plural(p.existing, "row")}.`
      + (p.duplicates ? ` ${plural(p.duplicates, "row")} in the file ${p.duplicates === 1 ? "matches" : "match"} rows you already have. <b>Add</b> skips ${p.duplicates === 1 ? "it" : "them"}.` : "")
      + ` <b>Replace</b> swaps out all ${plural(p.existing, "existing row")}.</p>`;
  }
  body += suggestionsHtml(sg, fixed.filter((i) => i.school).length, fixed.filter((i) => i.home).length);
  if (errs.length) body += `<div class="imp-head bad">${plural(errs.length, "value")} couldn't be read and ${errs.length === 1 ? "was" : "were"} left blank</div>${issueList(errs, "block")}`;
  if (warns.length) body += `<div class="imp-head">${plural(warns.length, "thing")} to check after importing</div>${issueList(warns, "")}`;
  if (infos.length) body += `<details class="imp-more"><summary>${plural(infos.length, "automatic fix", "automatic fixes")}</summary>${issueList(infos, "info")}</details>`;
  if (!errs.length && !warns.length) body += `<div class="all-good" style="padding:4px 0 12px">${ICON.ok} Everything in the file looks right.</div>`;
  body += `<p class="note">Nothing is saved until you choose below, and you can undo the import afterwards.</p>`;

  const buttons = [{ key: "cancel", label: "Cancel" }];
  if (p.existing) {
    buttons.push({ key: "replace", label: `Replace ${plural(p.existing, "row")}`, kind: "" });
    buttons.push({ key: "add", label: fresh ? `Add ${plural(fresh, "new row")}` : "Nothing new to add", kind: "primary", disabled: !fresh });
  } else {
    buttons.push({ key: "add", label: `Import ${plural(p.rows.length, "row")}`, kind: "primary" });
  }
  const pending = dialog({ title: `Import ${p.file}`, body, buttons, wide: true });
  // Read the ticks while the dialog is open (it's removed when closed).
  const apply = {};
  $$(".modal [data-sugg]").forEach((cb) => {
    apply[cb.dataset.sugg] = cb.checked;
    cb.addEventListener("change", () => { apply[cb.dataset.sugg] = cb.checked; });
  });
  const k = await pending;
  if (k !== "add" && k !== "replace") return;

  // Step 2: save, with undo.
  const applySettings = (r) => {
    if (r.settings) { S.settings = r.settings; S.locations = r.locations; S.draft = null; S.dirty = false; }
  };
  try {
    const r = await call("import_commit", p.token, k, apply);
    applySettings(r);
    S.month = r.month; await loadMonth();
    if (!S.editingId) newForm();
    if (S.view !== "log") setView("log"); else render();
    let msg = `Imported ${plural(r.added, "row")} into ${monthTitle(r.month)}.`;
    if (r.replaced) msg += ` Replaced ${plural(r.replaced, "earlier row")}.`;
    if (r.skipped) msg += ` Skipped ${plural(r.skipped, "row")} you already had.`;
    if (r.settings_changed) msg += " Your settings were updated from the sheet.";
    if (errs.length || warns.length) msg += " Flagged rows are marked in the log.";
    toast(msg, { ms: 15000, actions: [{ label: "Undo", fn: async () => {
      try {
        const u = await call("import_undo", r.undo);
        applySettings(u); await loadMonth(); if (!S.editingId) newForm(); render();
        toast(r.settings_changed ? "Import undone. Your rows and settings are back as they were." : "Import undone. Your rows are back as they were.");
      } catch (e) { fail(e); }
    } }] });
  } catch (e) {
    await dialog({ title: "Couldn't save the import", body: `<p>${esc(e.message)}</p><p>Your existing rows weren't changed.</p>` });
  }
}

/* ================================================================ sheet preview */
const COL_W = [12.29, 8.86, 9.86, 9.43, 31.43, 10.14, 31.43, 8.71, 9.0, 55.71, 9.71, 9.71, 25.29, 10.29, 31.43, 8.71, 7.43, 7.43];

function renderSheet() {
  const g = S.mv.preview, L = S.mv.layout;
  const letters = "ABCDEFGHIJKLMNOPQR".split("");
  const filled = new Set(S.mv.rows.map((r) => r.sheet_row));
  const cellCls = (r, c) => {
    const k = [];
    if (r === 5 || r === 6) { k.push("hdr", "c"); if (r === 5) k.push("hdr-top"); if (r === 6) k.push("hdr-bot"); }
    if (r >= 7 && r <= L.last_data) { k.push("data"); if (filled.has(r)) k.push("filled"); if (c === 9) k.push("wrap"); if ([7, 15, 16, 17].includes(c)) k.push("r"); }
    if (r >= 5 && r <= L.last_data) { if (c === 0) k.push("edge-l"); if (c === 17) k.push("edge-r"); }
    if (r <= 3 && c === 13) k.push("b", "r");
    if (r <= 3 && c === 14) k.push("b");
    if (r >= L.totals && c === 4) k.push("r");
    if (r >= L.totals && c >= 15) k.push("b", "r");
    return k.join(" ");
  };
  const tableW = 38 + COL_W.reduce((a, w) => a + Math.round(w * 7 + 5), 0);
  let html = `<table class="xl" style="width:${tableW}px"><colgroup><col style="width:38px">${COL_W.map((w) => `<col style="width:${Math.round(w * 7 + 5)}px">`).join("")}</colgroup>
    <tr><td class="ch corner"></td>${letters.map((l) => `<td class="ch">${l}</td>`).join("")}</tr>`;
  for (let r = 1; r <= g.length; r++) {
    const row = g[r - 1];
    html += `<tr><td class="rh">${r}</td>`;
    for (let c = 0; c < 18; c++) {
      const v = row[c];
      if (r <= 2 && c === 0) { html += `<td colspan="5" class="${r === 1 ? "t1" : "t2"}">${esc(v)}</td>`; c = 4; continue; }
      if (r === 5 && c === 16) { html += `<td colspan="2" class="${cellCls(r, c)}">${esc(v)}</td>`; c = 17; continue; }
      if ((r === L.grand || r === L.avg) && c === 15) { html += `<td colspan="2" class="b r">${esc(row[16])}</td>`; c = 16; continue; }
      html += `<td class="${cellCls(r, c)}">${esc(v)}</td>`;
    }
    html += "</tr>";
  }
  html += "</table>";

  $("#view").innerHTML = `
  <div class="view-head"><div><h1>Sheet preview</h1><p>This is what your CEO will see. Totals are live Excel formulas in the exported file.</p></div></div>
  ${S.mv.sheet_warnings.length || S.mv.warning_count ? `<div class="card" style="margin-bottom:16px">
     <div class="card-title">${ICON.warn} ${S.mv.warning_count} thing${S.mv.warning_count === 1 ? "" : "s"} to check <span class="right"><button class="linkbtn" id="to-log">Open month log</button></span></div>
     ${S.mv.sheet_warnings.length ? warnList(S.mv.sheet_warnings) : ""}</div>` : ""}
  <div class="card">
    <div class="sheet-toolbar">
      <div class="file-chip"><div class="file-icon">${ICON.xl}</div><div style="min-width:0"><div class="file-name">${esc(S.mv.filename)}</div>
        <div class="file-path" title="${esc(S.mv.export_dir)}">${esc(S.mv.export_dir)}</div></div></div>
      <div class="spacer" style="flex:1"></div>
      <span class="muted" style="font-size:12px;color:var(--muted)">Rate $${esc(S.mv.totals.rate)}/mi</span>
      <button class="btn" id="change-folder">${ICON.folder} Change folder</button>
      <button class="btn primary" id="export-2">${ICON.download} Export .xlsx</button>
    </div>
    <div class="sheet-wrap">${html}</div>
  </div>`;
  $("#export-2").onclick = exportFlow;
  $("#change-folder").onclick = chooseFolder;
  const tl = $("#to-log"); if (tl) tl.onclick = () => setView("log");
}

async function chooseFolder() {
  try {
    const r = await call("choose_folder");
    if (!r.path) return;
    const s = clone(S.settings); s.export_dir = r.path;
    const res = await call("save_settings", s);
    S.settings = res.settings; S.locations = res.locations;
    await loadMonth(); render();
  } catch (e) { fail(e); }
}

async function exportFlow() {
  try {
    await loadMonth();
    const block = S.mv.sheet_warnings.filter((w) => w.level === "block");
    if (block.length) { await dialog({ title: "Can't export yet", body: warnList(block) }); return; }
    if (!S.mv.rows.length) { toast("There are no entries for this month yet.", { err: true }); return; }
    const all = [...S.mv.sheet_warnings, ...S.mv.rows.flatMap((r) => r.warnings.map((w) => ({ text: `Row ${r.sheet_row} (${fmtDate(r.entry.date)} ${r.entry.school}): ${w}` })))];
    if (all.length) {
      const k = await dialog({ title: `${all.length} thing${all.length === 1 ? "" : "s"} to check`, body: `<p>These won't stop the export, but your CEO will see them.</p>${warnList(all)}`,
        buttons: [{ key: "log", label: "Review rows" }, { key: "ok", label: "Export anyway", kind: "primary" }] });
      if (k === "log") { setView("log"); return; }
      if (k !== "ok") return;
    }
    const info = await call("export_info", S.month);
    if (info.exists) {
      const k = await dialog({ title: "Replace the existing file?", body: `<p><b>${esc(S.mv.filename)}</b> already exists in<br>${esc(S.mv.export_dir)}</p>`,
        buttons: [{ key: "cancel", label: "Cancel" }, { key: "ok", label: "Replace", kind: "primary" }] });
      if (k !== "ok") return;
    }
    const r = await call("export", S.month);
    toast(`Exported ${S.mv.filename}`, { actions: [
      { label: "Open", fn: () => call("open_path", r.path).catch(fail) },
      { label: "Show in folder", fn: () => call("open_path", r.path, true).catch(fail) },
    ] });
  } catch (e) { fail(e); }
}

/* ================================================================ settings */
function renderSettings() {
  if (!S.draft || !S.dirty) S.draft = clone(S.settings);
  const d = S.draft;
  const locs = [...new Set([d.home_location, ...d.schools.map((s) => s.location), ...d.extra_locations].filter(Boolean))];
  const opt = (sel) => locs.map((l) => `<option ${l === sel ? "selected" : ""}>${esc(l)}</option>`).join("") + (sel && !locs.includes(sel) ? `<option selected>${esc(sel)}</option>` : "");

  $("#view").innerHTML = `
  <div class="view-head"><div><h1>Settings</h1><p>Changes apply to the preview straight away and to every export after you save.</p></div></div>
  ${needsSetup() ? setupCard() : ""}
  <div class="settings-grid">
    <div class="card card-pad">
      <h2>Federal mileage rate</h2><p class="sub">Used in the sheet's Dollars formula.</p>
      <div class="rate-input"><span style="font-size:18px">$</span><input class="input" id="s-rate" inputmode="decimal" value="${esc(d.rate)}"><span>per mile</span></div>
      <div class="note">Export writes <code>=ROUND(F32*${esc(d.rate)},2)</code> into F33.</div>
    </div>

    <div class="card card-pad">
      <h2>Sheet</h2><p class="sub">Company title and where exports are saved.</p>
      <div class="grid"><div class="field"><label>Company (cell A1)</label><input class="input" data-k="company" value="${esc(d.company)}"></div>
      <div class="field"><label>Export folder</label><div style="display:flex;gap:8px"><input class="input" data-k="export_dir" value="${esc(d.export_dir)}">
        <button class="btn" id="s-browse">${ICON.folder} Browse</button></div></div></div>
    </div>

    <div class="card card-pad span2">
      ${d.employees.length === 1 ? `
      <h2>Your name</h2><p class="sub">Goes in the sheet's title, the file name and the Personel column.</p>
      <div class="grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">
        <div class="field"><label>First name</label><input class="input" data-emp="0" data-f="first" value="${esc(d.employees[0].first)}"></div>
        <div class="field"><label>Last name</label><input class="input" data-emp="0" data-f="last" value="${esc(d.employees[0].last)}"></div>
        <div class="field"><label>Personel column</label><input class="input" data-emp="0" data-f="short" value="${esc(d.employees[0].short)}"></div>
      </div>
      <button class="btn sm ghost" id="s-add-emp" style="margin-top:8px">${ICON.plus} Add another person (sharing this computer)</button>` : `
      <h2>People</h2><p class="sub">The active person's name goes in the title, file name and the Personel column.</p>
      <table class="edit-table"><thead><tr><th style="width:60px">Active</th><th>First name</th><th>Last name</th><th>Personel column</th><th></th></tr></thead><tbody>
      ${d.employees.map((e, i) => `<tr><td><input type="radio" name="active-emp" data-emp-active="${i}" ${e.id === d.active_employee ? "checked" : ""} style="accent-color:var(--accent);width:16px;height:16px"></td>
        <td><input class="input" data-emp="${i}" data-f="first" value="${esc(e.first)}"></td>
        <td><input class="input" data-emp="${i}" data-f="last" value="${esc(e.last)}"></td>
        <td><input class="input" data-emp="${i}" data-f="short" value="${esc(e.short)}"></td>
        <td><button class="btn sm ghost icon danger" data-emp-del="${i}" ${d.employees.length < 2 ? "disabled" : ""}>${ICON.trash}</button></td></tr>`).join("")}
      </tbody></table>
      <button class="btn sm" id="s-add-emp" style="margin-top:8px">${ICON.plus} Add person</button>`}
      <div class="note">File name: <b>Work Log ${esc((d.employees.find((e) => e.id === d.active_employee) || d.employees[0]).first)} ${esc((d.employees.find((e) => e.id === d.active_employee) || d.employees[0]).last)} ${esc(monthTitle(S.month))}.xlsx</b></div>
    </div>

    <div class="card card-pad">
      <h2>Schools</h2><p class="sub">Names go to payroll exactly as typed. Don't change existing names.</p>
      <table class="edit-table"><thead><tr><th>School name</th><th>Location</th><th></th></tr></thead><tbody>
      ${d.schools.map((s, i) => `<tr><td><input class="input" data-school-i="${i}" data-f="name" value="${esc(s.name)}"></td>
        <td><input class="input" data-school-i="${i}" data-f="location" value="${esc(s.location)}"></td>
        <td><button class="btn sm ghost icon danger" data-school-del="${i}">${ICON.trash}</button></td></tr>`).join("")}
      </tbody></table>
      <button class="btn sm" id="s-add-school" style="margin-top:8px">${ICON.plus} Add school</button>
    </div>

    <div class="card card-pad">
      <h2>Locations</h2><p class="sub">Your home base, plus any other places that aren't schools.</p>
      <div class="field"><label>Home location</label><input class="input" data-k="home_location" value="${esc(d.home_location)}"></div>
      <table class="edit-table" style="margin-top:12px"><thead><tr><th>Other locations</th><th></th></tr></thead><tbody>
      ${d.extra_locations.map((l, i) => `<tr><td><input class="input" data-extra="${i}" value="${esc(l)}"></td>
        <td><button class="btn sm ghost icon danger" data-extra-del="${i}">${ICON.trash}</button></td></tr>`).join("") || `<tr><td class="muted" style="color:var(--muted);font-size:13px">None</td><td></td></tr>`}
      </tbody></table>
      <button class="btn sm" id="s-add-loc" style="margin-top:8px">${ICON.plus} Add location</button>
    </div>

    <div class="card card-pad span2">
      <h2>Mileage table</h2><p class="sub">One-way miles between two places. Works in either direction, and decimals round up.</p>
      <table class="edit-table"><thead><tr><th>From</th><th>To</th><th style="width:120px">Miles</th><th></th></tr></thead><tbody>
      ${d.distances.map((x, i) => `<tr><td><select class="select input" data-dist="${i}" data-f="a">${opt(x.a)}</select></td>
        <td><select class="select input" data-dist="${i}" data-f="b">${opt(x.b)}</select></td>
        <td><input class="input" data-dist="${i}" data-f="miles" inputmode="decimal" value="${esc(x.miles)}"></td>
        <td><button class="btn sm ghost icon danger" data-dist-del="${i}">${ICON.trash}</button></td></tr>`).join("")}
      </tbody></table>
      <button class="btn sm" id="s-add-dist" style="margin-top:8px">${ICON.plus} Add leg</button>
    </div>

    <div class="card card-pad span2">
      <h2>Backup &amp; sharing</h2>
      <p class="sub">Save your settings to a file, to move them to a new PC or share your school list and mileage with a coworker.
        The file holds your name, schools, locations, mileage table and rate. It doesn't include your worklog entries.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn" id="s-export">${ICON.download} Export settings</button>
        <button class="btn" id="s-import">${ICON.upload} Import settings</button>
      </div>
    </div>
  </div>
  <div class="savebar ${S.dirty ? "" : "hidden"}" id="savebar"><span>You have unsaved changes.</span><div class="spacer"></div>
    <button class="btn" id="s-discard">Discard</button><button class="btn primary" id="s-save">${ICON.ok} Save settings</button></div>`;

  bindSettings();
}

async function exportSettingsFlow() {
  if (S.dirty) {
    await dialog({ title: "Save your changes first", body: "<p>You have unsaved changes in Settings. Click <b>Save settings</b> or <b>Discard</b>, then export.</p>" });
    return;
  }
  try {
    const r = await call("export_settings");
    if (r.cancelled) return;
    toast(`Settings saved to ${r.path}`, { actions: [{ label: "Show in folder", fn: () => call("open_path", r.path, true).catch(fail) }] });
  } catch (e) {
    await dialog({ title: "Couldn't export settings", body: `<p>${esc(e.message)}</p>` });
  }
}

async function importSettingsFlow() {
  if (S.dirty) {
    await dialog({ title: "Save your changes first", body: "<p>You have unsaved changes in Settings. Click <b>Save settings</b> or <b>Discard</b>, then import.</p>" });
    return;
  }
  let p;
  try {
    p = await call("settings_import_preview");
  } catch (e) {
    await dialog({ title: "Couldn't import that file", body: `<p>${esc(e.message)}</p>` });
    return;
  }
  if (p.cancelled) return;
  await reviewSettingsImport(p);
}

async function reviewSettingsImport(p) {
  const lines = (items) => items.length
    ? `<ul class="warnings imp-list">${items.map((t) => `<li class="info">${ICON.ok}<span>${esc(t)}</span></li>`).join("")}</ul>`
    : `<p class="note" style="margin:0 0 10px">No changes. It matches what you have.</p>`;
  const notes = p.merge_notes.length
    ? `<ul class="warnings imp-list">${p.merge_notes.map((t) => `<li>${ICON.warn}<span>${esc(t)}</span></li>`).join("")}</ul>` : "";
  const body = `<p><b>${esc(p.file)}</b> has settings for <b>${esc(p.from || "no name")}</b>: ${plural(p.schools, "school")} and ${plural(p.legs, "mileage leg")}.</p>
    <div class="imp-head" style="color:var(--ink)">Add schools &amp; mileage <span style="font-weight:400;color:var(--muted)">(for sharing with a coworker)</span></div>
    <p class="note" style="margin:0 0 6px">Keeps your name, rate, home and every value you already have.</p>
    ${lines(p.merge)}${notes}
    <div class="imp-head" style="color:var(--ink);margin-top:14px">Replace all settings <span style="font-weight:400;color:var(--muted)">(for moving to a new PC)</span></div>
    <p class="note" style="margin:0 0 6px">Your settings become the file's. Your export folder stays the same.</p>
    ${lines(p.replace)}
    <p class="note">A backup of your current settings is saved first, and you can undo afterwards.</p>`;
  const k = await dialog({ title: `Import ${p.file}`, wide: true, body, buttons: [
    { key: "cancel", label: "Cancel" },
    { key: "replace", label: "Replace all settings", disabled: !p.replace.length },
    { key: "merge", label: "Add schools & mileage", kind: "primary", disabled: !p.merge.length },
  ] });
  if (k !== "merge" && k !== "replace") return;
  try {
    const r = await call("settings_import_commit", p.token, k);
    S.settings = r.settings; S.locations = r.locations; S.draft = null; S.dirty = false;
    await loadMonth();
    if (!S.editingId) newForm();
    renderSettings();
    toast(k === "merge" ? "Added the file's schools and mileage." : "Settings replaced with the file's.", { ms: 15000, actions: [{ label: "Undo", fn: async () => {
      try {
        const u = await call("settings_import_undo", r.undo);
        S.settings = u.settings; S.locations = u.locations; S.draft = null;
        await loadMonth(); if (!S.editingId) newForm(); render();
        toast("Settings import undone.");
      } catch (e) { fail(e); }
    } }] });
  } catch (e) {
    await dialog({ title: "Couldn't import settings", body: `<p>${esc(e.message)}</p>` });
  }
}

function markDirty() { S.dirty = true; $("#savebar").classList.remove("hidden"); }
function rerenderSettings() { const top = $("#view").scrollTop; renderSettings(); $("#view").scrollTop = top; }

function renameLocation(oldLoc, newLoc) {
  if (!oldLoc || oldLoc === newLoc) return;
  S.draft.distances.forEach((x) => { if (x.a === oldLoc) x.a = newLoc; if (x.b === oldLoc) x.b = newLoc; });
}

function bindSettings() {
  const d = S.draft;
  $("#s-rate").addEventListener("input", (ev) => { d.rate = ev.target.value; markDirty(); });
  $$("[data-k]").forEach((el) => {
    let before = el.value;
    el.addEventListener("input", () => { d[el.dataset.k] = el.value; markDirty(); });
    if (el.dataset.k === "home_location") el.addEventListener("change", () => { renameLocation(before, el.value); before = el.value; rerenderSettings(); });
  });
  $$("[data-emp]").forEach((el) => el.addEventListener("input", () => { d.employees[+el.dataset.emp][el.dataset.f] = el.value; markDirty(); }));
  $$("[data-emp-active]").forEach((el) => el.addEventListener("change", () => { d.active_employee = d.employees[+el.dataset.empActive].id; markDirty(); rerenderSettings(); }));
  $$("[data-emp-del]").forEach((el) => el.addEventListener("click", () => { d.employees.splice(+el.dataset.empDel, 1); markDirty(); rerenderSettings(); }));
  $("#s-add-emp").onclick = () => { d.employees.push({ id: "", first: "", last: "", short: "" }); markDirty(); rerenderSettings(); };

  $$("[data-school-i]").forEach((el) => {
    let before = el.value;
    el.addEventListener("input", () => { d.schools[+el.dataset.schoolI][el.dataset.f] = el.value; markDirty(); });
    if (el.dataset.f === "location") el.addEventListener("change", () => { renameLocation(before, el.value); before = el.value; rerenderSettings(); });
  });
  $$("[data-school-del]").forEach((el) => el.addEventListener("click", async () => {
    const s = d.schools[+el.dataset.schoolDel];
    const k = await dialog({ title: `Remove ${s.name || "this school"}?`, body: "<p>Past entries keep their school name. You just won't be able to pick it for new entries.</p>",
      buttons: [{ key: "cancel", label: "Cancel" }, { key: "ok", label: "Remove", kind: "danger" }] });
    if (k === "ok") { d.schools.splice(+el.dataset.schoolDel, 1); markDirty(); rerenderSettings(); }
  }));
  $("#s-add-school").onclick = () => { d.schools.push({ name: "", location: "" }); markDirty(); rerenderSettings(); };

  $$("[data-extra]").forEach((el) => {
    let before = el.value;
    el.addEventListener("input", () => { d.extra_locations[+el.dataset.extra] = el.value; markDirty(); });
    el.addEventListener("change", () => { renameLocation(before, el.value); before = el.value; rerenderSettings(); });
  });
  $$("[data-extra-del]").forEach((el) => el.addEventListener("click", () => { d.extra_locations.splice(+el.dataset.extraDel, 1); markDirty(); rerenderSettings(); }));
  $("#s-add-loc").onclick = () => { d.extra_locations.push(""); markDirty(); rerenderSettings(); };

  $$("[data-dist]").forEach((el) => el.addEventListener(el.tagName === "SELECT" ? "change" : "input", () => {
    d.distances[+el.dataset.dist][el.dataset.f] = el.value; markDirty();
  }));
  $$("[data-dist-del]").forEach((el) => el.addEventListener("click", () => { d.distances.splice(+el.dataset.distDel, 1); markDirty(); rerenderSettings(); }));
  $("#s-add-dist").onclick = () => { d.distances.push({ a: d.home_location, b: d.schools[0]?.location || "", miles: "" }); markDirty(); rerenderSettings(); };

  $("#s-browse").onclick = async () => {
    try { const r = await call("choose_folder"); if (r.path) { d.export_dir = r.path; markDirty(); rerenderSettings(); } } catch (e) { fail(e); }
  };
  $$("[data-setup-import]").forEach((b) => { b.onclick = () => (S.dirty
    ? dialog({ title: "Save your changes first", body: "<p>You have unsaved changes in Settings. Click <b>Save settings</b> or <b>Discard</b>, then import.</p>" })
    : importFlow()); });
  $("#s-export").onclick = exportSettingsFlow;
  $("#s-import").onclick = importSettingsFlow;
  $("#s-discard").onclick = () => { S.dirty = false; S.draft = null; renderSettings(); };
  $("#s-save").onclick = async () => {
    try {
      const res = await call("save_settings", S.draft);
      S.settings = res.settings; S.locations = res.locations; S.dirty = false; S.draft = null;
      await loadMonth();
      if (S.form && !S.editingId) recalcMiles();
      toast("Settings saved");
      renderSettings();
    } catch (e) { fail(e); }
  };
}

/* ================================================================ startup */
async function start() {
  try {
    const b = await call("bootstrap");
    S.settings = b.settings; S.locations = b.locations; S.today = b.today; S.month = b.month;
    await loadMonth();
    newForm();
    $("#loading").classList.add("hidden");
    $("#app").classList.remove("hidden");
    $$("#nav button").forEach((btn) => btn.addEventListener("click", () => setView(btn.dataset.view)));
    $("#export-btn").onclick = exportFlow;
    const go = async (by) => {
      if (S.dirty) { toast("Save or discard your settings first.", { err: true }); return; }
      if (!(await okToDiscardForm())) return;
      S.month = shiftMonth(S.month, by); await loadMonth();
      newForm();
      render();
    };
    $("#prev-month").onclick = () => go(-1).catch(fail);
    $("#next-month").onclick = () => go(1).catch(fail);
    document.addEventListener("keydown", (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "s") {
        ev.preventDefault();
        if (S.view === "entry") save(false);
        else if (S.view === "settings" && S.dirty) $("#s-save").click();
      }
    });
    if (b.needs_setup) setView("settings"); else render();
  } catch (e) {
    $("#loading").textContent = "Couldn't start: " + e.message;
  }
}

if (window.pywebview && window.pywebview.api) start();
else window.addEventListener("pywebviewready", start);
