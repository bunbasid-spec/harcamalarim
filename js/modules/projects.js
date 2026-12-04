import { LS_KEYS } from "../config.js";
import { Storage } from "../storage.js";
import { apiGet, apiPost } from "../api.js";
import {
  esc,
  formatNum,
  parseStrictAmt,
  parseDateToTimestamp,
  getYearFromDMY,
  getLocalTodayISO,
  dmyToISO
} from "../format.js";
import { showToast, openModal, closeModal, openCenterModal, closeCenterModal, closeAllSwipes } from "../ui.js";

const P_ICONS = {
  back: '<path d="M5 12h14M5 12l6 6M5 12l6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  up: '<path d="M6 15l6-6 6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  right: '<path d="M9 6l6 6-6 6"/>',
  min: '<path d="M5 9h4V5M3 3l6 6M5 15h4v4M3 21l6-6M19 9h-4V5M15 9l6-6M19 15h-4v4M15 15l6 6"/>',
  shield: '<path d="M11.46 20.846a12 12 0 0 1-7.96-14.846a12 12 0 0 0 8.5-3a12 12 0 0 0 8.5 3a12 12 0 0 1-.09 7.06"/><path d="M15 19l2 2l4-4"/>',
  tool: '<path d="M7 10h3v-3l-3.5-3.5a6 6 0 0 1 8 8l6 6a2 2 0 0 1-3 3l-6-6a6 6 0 0 1-8-8l3.5 3.5"/>',
  cert: '<path d="M15 15m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0"/><path d="M13 17.5v4.5l2-1.5l2 1.5v-4.5"/><path d="M10 19h-5a2 2 0 0 1-2-2v-10c0-1.1.9-2 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-1 1.73"/><path d="M6 9h12M6 12h3M6 15h2"/>',
  tax: '<path d="M5 21v-16a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16l-3-2l-2 2l-2-2l-2 2l-2-2l-3 2"/><path d="M14.5 8.5l-5 5"/><path d="M9.5 8.5h.01"/><path d="M14.5 13.5h.01"/>',
  bank: '<path d="M3 21h18"/><path d="M3 10h18"/><path d="M5 6l7-3l7 3"/><path d="M4 10v11"/><path d="M20 10v11"/><path d="M8 14v3"/><path d="M12 14v3"/><path d="M16 14v3"/>',
  tag: '<path d="M7.5 7.5m-1 0a1 1 0 1 0 2 0a1 1 0 1 0-2 0"/><path d="M3 6v5.172a2 2 0 0 0 .586 1.414l7.71 7.71a2.41 2.41 0 0 0 3.408 0l5.592-5.592a2.41 2.41 0 0 0 0-3.408l-7.71-7.71a2 2 0 0 0-1.414-.586h-5.172a3 3 0 0 0-3 3z"/>',
  car: '<path d="M5 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0"/><path d="M15 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0"/><path d="M5 17h-2v-6l2-5h9l4 5h1a2 2 0 0 1 2 2v4h-2m-4 0h-6m-6-6h15m-6 0v-5"/>',
  folder: '<path d="M5 4h4l3 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-14a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2"/>'
};

function ic(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P_ICONS[name] || P_ICONS.tag}</svg>`;
}

const CAT_RULES = [
  { re: /versich|sigorta/i, col: "#38bdf8", ic: "shield" },
  { re: /wartung|bak[ıi]m|servis/i, col: "#f59e0b", ic: "tool" },
  { re: /t[uü]v|muayene/i, col: "#a855f7", ic: "cert" },
  { re: /steuer|vergi/i, col: "#10b981", ic: "tax" },
  { re: /taksit|kredit|finanz|kredi/i, col: "#f43f5e", ic: "bank" }
];
const EXTRA_COLS = ["#2563eb", "#14b8a6", "#eab308", "#ec4899"];
const PROJ_COLS = ["#38bdf8", "#f59e0b", "#a855f7", "#10b981", "#f43f5e", "#14b8a6"];

function catLook(c) {
  for (const r of CAT_RULES) if (r.re.test(c)) return r;
  let h = 0;
  for (let i = 0; i < c.length; i++) h += c.charCodeAt(i);
  return { col: EXTRA_COLS[h % EXTRA_COLS.length], ic: "tag" };
}

let PROJECTS = Storage.getJSON(LS_KEYS.PROJE_CACHE, []) || [];
let backendOk = false;
let loading = true;
let lastError = "";
let view = "list"; // list | det
let pid = null;
let yf = "all";
let cf = null;
let itemSort = "date"; // "date" | "amount"
let openNoteKey = null;

let chartDefault = Storage.get(LS_KEYS.PROJE_CHART_DEF, "L");
if (!["R", "M", "L"].includes(chartDefault)) chartDefault = "L";
let catDefault = Storage.get(LS_KEYS.PROJE_CAT_DEF, "open");
if (catDefault !== "open" && catDefault !== "closed") catDefault = "open";

let cm = chartDefault;
let catOpen = catDefault === "open";
let busy = false;

function sumItems(list) {
  return (list || []).reduce((acc, x) => acc + (Number(x.amount) || 0), 0);
}

function projCol(p) {
  const i = PROJECTS.indexOf(p);
  return PROJ_COLS[(i < 0 ? 0 : i) % PROJ_COLS.length];
}

function donutSvg(segs, total, size) {
  const r = 80;
  const C = 2 * Math.PI * r;
  let off = 0;
  let h = `<svg viewBox="0 0 200 200" width="${size}" height="${size}" aria-hidden="true" style="display:block"><g transform="rotate(-90 100 100)" fill="none" stroke-width="30"><circle cx="100" cy="100" r="80" stroke="#334155"/>`;
  if (total > 0) {
    const gap = segs.length > 1 ? 3 : 0;
    segs.forEach((s) => {
      const len = (s.val / total) * C;
      const dl = Math.max(0, len - gap);
      const dim = cf && view === "det" && cf !== s.k ? 0.3 : 1;
      h += `<circle cx="100" cy="100" r="80" stroke="${s.col}" stroke-dasharray="${dl} ${C - dl}" stroke-dashoffset="${-off}" opacity="${dim}"/>`;
      off += len;
    });
  }
  return h + "</g></svg>";
}

function heroCard(segs, total, label, sub, pill) {
  const nx = cm === "L" ? ["min", "Grafiği küçült"] : (cm === "M" ? ["up", "Grafiği tek satıra kapat"] : ["down", "Grafiği büyüt"]);
  const hint = `${nx[1]}. Basılı tutunca varsayılan görünümü seçersin.`;
  const btn = `<button type="button" class="proje-hbt" data-pact="cm" data-plp="chart" aria-label="${hint}" title="${hint}">${ic(nx[0])}</button>`;

  if (cm === "R") {
    return `<div class="hero" style="margin-top:0;"><div style="display:flex;align-items:center;justify-content:space-between;gap:10px;"><div style="min-width:0;"><div class="summary-title">${label} • toplam harcama</div><div style="font-size:20px;font-weight:700;margin-top:2px;">€${formatNum(total)}</div></div>${btn}</div></div>`;
  }

  const legend = `<div style="display:flex;flex-wrap:wrap;gap:6px 14px;justify-content:center;margin-top:12px;font-size:11px;color:var(--text-dim);">${segs.map((s) => `<span style="display:flex;align-items:center;gap:6px;"><i style="width:8px;height:8px;border-radius:50%;background:${s.col};display:inline-block;"></i>${esc(s.label)}</span>`).join("")}</div>`;
  const pillHtml = pill ? `<span style="display:inline-flex;align-items:center;font-size:12px;font-weight:700;color:var(--green);background:rgba(16,185,129,.14);border:1px solid rgba(16,185,129,.35);padding:5px 14px;border-radius:14px;">${pill}</span>` : "";

  let inner = `<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;"><div style="min-width:0;"><div class="summary-title">${esc(sub)}</div><div style="font-size:14px;font-weight:600;margin-top:2px;">${label}</div></div>${btn}</div>`;
  if (cm === "M") {
    inner += `<div style="display:flex;align-items:center;gap:14px;margin-top:8px;"><div style="flex-shrink:0;">${donutSvg(segs, total, 96)}</div><div style="min-width:0;"><div class="summary-title">Toplam harcama</div><div style="font-size:20px;font-weight:700;margin-top:2px;">€${formatNum(total)}</div>${pillHtml ? `<div style="margin-top:8px;">${pillHtml}</div>` : ""}</div></div>${legend}`;
  } else {
    inner += `<div style="position:relative;margin:6px auto 0;width:200px;height:200px;">${donutSvg(segs, total, 200)}<div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none;"><div class="summary-title">Toplam harcama</div><div style="font-size:24px;font-weight:700;margin-top:2px;">€${formatNum(total)}</div></div></div>${legend}${pillHtml ? `<div style="text-align:center;margin-top:12px;">${pillHtml}</div>` : ""}`;
  }
  return `<div class="hero" style="margin-top:0;">${inner}</div>`;
}

export async function loadProjectsData(silent = false) {
  try {
    const data = await apiGet("getProjectsData", {}, "projects");
    if (!data || !Array.isArray(data.projects)) throw new Error("Proje verisi alınamadı.");
    PROJECTS = data.projects;
    backendOk = true;
    lastError = "";
    Storage.setJSON(LS_KEYS.PROJE_CACHE, PROJECTS);
    if (view === "det" && !PROJECTS.find((x) => x.id === pid)) {
      view = "list";
      pid = null;
    }
  } catch (err) {
    if (err.name === "AbortError") return;
    backendOk = false;
    lastError = silent && PROJECTS.length ? "" : (err.message || "Bağlantı hatası.");
  } finally {
    loading = false;
    renderProjectsView();
  }
}

export function handleProjectsPopState() {
  if (view === "det") {
    view = "list";
    pid = null;
    yf = "all";
    cf = null;
    openNoteKey = null;
    renderProjectsView();
    return true;
  }
  return false;
}

export function openProjectsAddAction() {
  if (!backendOk) {
    showToast("Önce bağlantı kurulmalı");
    return;
  }
  if (view === "det") openTxForm(null);
  else openProjectForm(null);
}

function openProjectForm(proj) {
  const isEdit = !!proj;
  const content = document.getElementById("modalDynamicContent");
  content.innerHTML = `
    <h3 class="modal-title">${isEdit ? "Projeyi Düzenle" : "Yeni Proje"}</h3>
    <div class="form-group">
      <label for="pfName">Proje adı</label>
      <input type="text" id="pfName" class="form-input" placeholder="örn: Araba, Bisiklet" autocomplete="off" value="${isEdit ? esc(proj.name) : ""}">
    </div>
    <div id="pfErr" style="font-size:12px; color:var(--red); min-height:18px;"></div>
    <div class="modal-actions">
      <button type="button" class="btn-submit" id="pfSave">${isEdit ? "Güncelle" : "Kaydet"}</button>
      <button type="button" class="btn-cancel" id="pfCancel">Kapat</button>
    </div>
  `;
  openModal("modalDynamic");
  setTimeout(() => document.getElementById("pfName")?.focus(), 80);

  document.getElementById("pfName").addEventListener("input", () => {
    document.getElementById("pfErr").textContent = "";
  });
  document.getElementById("pfCancel").onclick = () => closeModal("modalDynamic");
  document.getElementById("pfSave").onclick = async () => {
    if (busy) return;
    const name = document.getElementById("pfName").value.trim();
    if (!name) { document.getElementById("pfErr").textContent = "Proje adı girin."; return; }
    const dup = PROJECTS.some((p) => (!isEdit || p.id !== proj.id) && p.name.toLowerCase() === name.toLowerCase());
    if (dup) { document.getElementById("pfErr").textContent = "Bu isimde bir proje zaten var."; return; }

    busy = true;
    const btn = document.getElementById("pfSave");
    btn.disabled = true;
    btn.textContent = "Kaydediliyor...";
    try {
      await apiPost(isEdit
        ? { action: "editProject", payload: { projectId: proj.id, name } }
        : { action: "addProject", payload: { name } });
      closeModal("modalDynamic");
      showToast(isEdit ? "Güncellendi" : "Kaydedildi");
      await loadProjectsData(true);
    } catch (err) {
      document.getElementById("pfErr").textContent = err.message || "Kaydedilemedi.";
      btn.disabled = false;
      btn.textContent = isEdit ? "Güncelle" : "Kaydet";
    } finally {
      busy = false;
    }
  };
}

function openTxForm(item) {
  const p = PROJECTS.find((x) => x.id === pid);
  if (!p) return;
  const isEdit = !!item;
  const cats = [];
  p.items.forEach((x) => { if (x.category && !cats.includes(x.category)) cats.push(x.category); });
  ["Wartung", "Versicherung", "TUV", "Steuer", "Taksit"].forEach((c) => { if (!cats.includes(c)) cats.push(c); });

  const content = document.getElementById("modalDynamicContent");
  content.innerHTML = `
    <h3 class="modal-title">${isEdit ? "İşlemi Düzenle" : "İşlem Ekle"} • ${esc(p.name)}</h3>
    <div class="form-group">
      <label for="ptxDate">Tarih</label>
      <input type="date" id="ptxDate" class="form-input" value="${isEdit ? esc(dmyToISO(item.date) || getLocalTodayISO()) : getLocalTodayISO()}">
    </div>
    <div class="form-group">
      <label for="ptxAmt">Tutar (€)</label>
      <input type="text" id="ptxAmt" class="form-input" inputmode="decimal" placeholder="örn: 120,00 €" autocomplete="off" value="${isEdit ? esc(formatNum(item.amount)) : ""}">
    </div>
    <div class="form-group">
      <label for="ptxName">Nereye harcandı</label>
      <input type="text" id="ptxName" class="form-input" placeholder="örn: ATU, Allianz" autocomplete="off" value="${isEdit ? esc(item.name) : ""}">
    </div>
    <div class="form-group">
      <label for="ptxCat">Kategori</label>
      <div class="combobox-container">
        <input type="text" id="ptxCat" class="form-input" placeholder="örn: Wartung" autocomplete="off" value="${isEdit ? esc(item.category || "") : ""}" style="padding-right:38px;">
        <button type="button" class="combobox-toggle" id="btnPtxCatDropdown" aria-label="Kategorileri aç">▼</button>
        <div class="combobox-dropdown open-up" id="ptxCatDropdown"></div>
      </div>
    </div>
    <div class="form-group">
      <label for="ptxNote">Not (isteğe bağlı)</label>
      <input type="text" id="ptxNote" class="form-input" placeholder="örn: 111150 km - Yağ değişimi" autocomplete="off" value="${isEdit ? esc(item.note || "") : ""}">
    </div>
    <div id="ptxErr" style="font-size:12px; color:var(--red); min-height:18px;"></div>
    <div class="modal-actions">
      <button type="button" class="btn-submit" id="ptxSave">${isEdit ? "Güncelle" : "Kaydet"}</button>
      <button type="button" class="btn-cancel" id="ptxCancel">Kapat</button>
    </div>
  `;
  openModal("modalDynamic");

  const catInput = document.getElementById("ptxCat");
  const catDd = document.getElementById("ptxCatDropdown");
  const catToggle = document.getElementById("btnPtxCatDropdown");

  const renderCatOptions = (filterText = "") => {
    const q = filterText.trim().toLowerCase();
    const list = cats.filter((c) => c.toLowerCase().includes(q));
    if (!list.length) {
      catDd.innerHTML = `<div style="padding:10px 12px; font-size:12px; color:var(--text-dim);">Yeni kategori olarak kaydedilecek</div>`;
    } else {
      catDd.innerHTML = list.map((c) => `<div class="combobox-item" data-pick-cat="${esc(c)}">${esc(c)}</div>`).join("");
    }
  };

  catToggle.onclick = (e) => {
    e.stopPropagation();
    const isOpen = catDd.classList.contains("open");
    if (isOpen) catDd.classList.remove("open");
    else {
      renderCatOptions(catInput.value);
      catDd.classList.add("open");
    }
  };

  catInput.addEventListener("input", () => {
    document.getElementById("ptxErr").textContent = "";
    renderCatOptions(catInput.value);
    catDd.classList.add("open");
  });

  catDd.addEventListener("click", (e) => {
    const it = e.target.closest("[data-pick-cat]");
    if (!it) return;
    catInput.value = it.getAttribute("data-pick-cat");
    catDd.classList.remove("open");
  });

  content.querySelectorAll(".form-input").forEach((el) => {
    el.addEventListener("input", () => { document.getElementById("ptxErr").textContent = ""; });
  });

  document.getElementById("ptxCancel").onclick = () => closeModal("modalDynamic");
  document.getElementById("ptxSave").onclick = async () => {
    if (busy) return;
    const d = document.getElementById("ptxDate").value;
    const a = parseStrictAmt(document.getElementById("ptxAmt").value);
    const n = document.getElementById("ptxName").value.trim();
    const c = catInput.value.trim() || "Diğer";
    const t = document.getElementById("ptxNote").value.trim();
    const errEl = document.getElementById("ptxErr");

    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { errEl.textContent = "Geçerli bir tarih seçin."; return; }
    if (!(a > 0)) { errEl.textContent = "Geçerli bir tutar girin."; return; }
    if (!n) { errEl.textContent = "Nereye harcandığını yazın."; return; }

    busy = true;
    const btn = document.getElementById("ptxSave");
    btn.disabled = true;
    btn.textContent = "Kaydediliyor...";
    try {
      const payload = { projectId: p.id, date: d, amount: a, name: n, category: c, note: t };
      if (isEdit) payload.rowIndex = item.rowIndex;
      await apiPost({ action: isEdit ? "editProjectItem" : "addProjectItem", payload });
      closeModal("modalDynamic");
      showToast(isEdit ? "Güncellendi" : "Kaydedildi");
      await loadProjectsData(true);
    } catch (err) {
      errEl.textContent = err.message || "Kaydedilemedi.";
      btn.disabled = false;
      btn.textContent = isEdit ? "Güncelle" : "Kaydet";
    } finally {
      busy = false;
    }
  };
}

export function renderProjectsView() {
  const root = document.getElementById("viewProjects");
  if (!root) return;

  const isDet = view === "det";
  const curProj = isDet ? PROJECTS.find((x) => x.id === pid) : null;
  const nowY = new Date().getFullYear();

  let html = `
    <div class="proje-head">
      ${isDet ? `<button type="button" class="tb-icon-btn" data-pact="back" aria-label="Projelere dön">${ic("back")}</button>` : ""}
      <h2 class="proje-title">${isDet && curProj ? esc(curProj.name) : "Projeler"}</h2>
    </div>
  `;

  if (lastError) {
    html += `<div class="errbox">${esc(lastError)}<br><button type="button" class="chip" style="margin-top:8px;" data-pact="retry">Tekrar dene</button></div>`;
  }

  if (loading && !PROJECTS.length) {
    root.innerHTML = html + `<div class="empty">Yükleniyor...</div>`;
    bindProjectEvents(root);
    return;
  }

  if (!isDet) {
    const segs = [];
    let tot = 0;
    let yTot = 0;
    PROJECTS.forEach((p) => {
      const s = sumItems(p.items);
      tot += s;
      p.items.forEach((x) => { if (getYearFromDMY(x.date) === nowY) yTot += x.amount; });
      if (s > 0) segs.push({ k: p.id, label: p.name, val: s, col: projCol(p) });
    });

    html += heroCard(segs, tot, "Tüm projeler", `${PROJECTS.length} proje`, `Bu yıl (${nowY}): €${formatNum(yTot)}`);
    html += `<div class="sh"><span>Projeler</span></div>`;
    if (!PROJECTS.length && !lastError) html += `<div class="empty">Henüz proje yok.</div>`;

    PROJECTS.forEach((p) => {
      const s = sumItems(p.items);
      const col = projCol(p);
      const last = p.items.slice().sort((a, b) => parseDateToTimestamp(b.date, false) - parseDateToTimestamp(a.date, false))[0];
      const iconName = /araba|oto|car|auto|bmw/i.test(p.name) ? "car" : "folder";
      html += `
        <div class="swipe-container">
          <div class="swipe-actions" style="width:150px;">
            <button type="button" class="swipe-btn edit" data-pact="ep:${esc(p.id)}">Düzenle</button>
            <button type="button" class="swipe-btn delete" data-pact="dp:${esc(p.id)}">Sil</button>
          </div>
          <div class="proje-card2" data-pact="open:${esc(p.id)}" role="button" tabindex="0">
            <span class="proje-ico" style="background:${col}26;color:${col};">${ic(iconName)}</span>
            <div class="item-left">
              <div class="name">${esc(p.name)}</div>
              <div class="sub">${p.items.length} işlem</div>
            </div>
            <div class="item-right">
              €${formatNum(s)}
              <div class="sub-eur">${last && last.date ? "Son: " + esc(last.date) : "Henüz işlem yok"}</div>
            </div>
            <span class="proje-chev">${ic("right")}</span>
          </div>
        </div>
      `;
    });
  } else if (curProj) {
    const ys = [];
    curProj.items.forEach((x) => { const y = getYearFromDMY(x.date); if (y && !ys.includes(y)) ys.push(y); });
    ys.sort((a, b) => b - a);
    if (yf !== "all" && !ys.includes(+yf)) yf = "all";

    const base = curProj.items.filter((x) => yf === "all" || getYearFromDMY(x.date) === +yf);
    const groups = {};
    base.forEach((x) => {
      const k = x.category || "Diğer";
      if (!groups[k]) groups[k] = { k, v: 0, n: 0 };
      groups[k].v += x.amount;
      groups[k].n++;
    });
    const cs = Object.values(groups).sort((a, b) => b.v - a.v);
    if (cf && !groups[cf]) cf = null;

    const total = sumItems(base);
    const segs = cs.map((c) => ({ k: c.k, label: c.k, val: c.v, col: catLook(c.k).col }));
    const pill = cf ? `${esc(cf)}: €${formatNum(groups[cf].v)}` : `${base.length} işlem`;

    html += heroCard(segs, total, esc(curProj.name), yf === "all" ? "Tüm zamanlar" : String(yf), pill);
    html += `<div class="chips" style="margin-top:14px;"><button type="button" class="chip${yf === "all" ? " on" : ""}" data-pact="yr:all">Tümü</button>`;
    ys.forEach((y) => {
      html += `<button type="button" class="chip${String(yf) === String(y) ? " on" : ""}" data-pact="yr:${y}">${y}</button>`;
    });
    html += `</div>`;

    const tHint = `${catOpen ? "Kategorileri gizle" : "Kategorileri göster"}. Basılı tutunca varsayılanı seçersin.`;
    html += `<div class="sh"><span>Kategoriler</span><span style="display:flex;align-items:center;gap:10px;">${cf ? `<button type="button" class="proje-lnk" data-pact="cat:">Filtreyi temizle</button>` : ""}<button type="button" class="proje-hbt" data-pact="cato" data-plp="cat" aria-label="${tHint}" title="${tHint}">${ic(catOpen ? "up" : "down")}</button></span></div>`;

    if (catOpen) {
      if (!cs.length) html += `<div class="empty">Henüz işlem yok.</div>`;
      cs.forEach((c) => {
        const lk = catLook(c.k);
        html += `
          <button type="button" class="proje-card2${cf === c.k ? " selc" : ""}" data-pact="cat:${esc(c.k)}">
            <span class="proje-ico" style="background:${lk.col}26;color:${lk.col};">${ic(lk.ic)}</span>
            <div class="item-left"><div class="name">${esc(c.k)}</div><div class="sub">${c.n} işlem</div></div>
            <div class="item-right">€${formatNum(c.v)}<div class="sub-eur">%${total > 0 ? Math.round((c.v / total) * 100) : 0}</div></div>
          </button>
        `;
      });
    }

    const list = base
      .filter((x) => !cf || (x.category || "Diğer") === cf)
      .sort((a, b) => itemSort === "amount"
        ? ((parseStrictAmt(b.amount) || 0) - (parseStrictAmt(a.amount) || 0) || b.rowIndex - a.rowIndex)
        : (parseDateToTimestamp(b.date, false) - parseDateToTimestamp(a.date, false) || b.rowIndex - a.rowIndex));

    html += `<div class="sh"><span>İşlemler</span><button type="button" class="chip${itemSort === "amount" ? " on" : ""}" data-pact="sort" style="padding:3px 9px;font-size:11px;">${itemSort === "amount" ? "Tutar ↓" : "Tarih ↓"}</button></div>`;
    if (base.length) {
      html += `<div class="proje-tot"><span>${cf ? esc(cf) : "Tüm kategoriler"} • ${yf === "all" ? "tüm zamanlar" : yf} • ${list.length} işlem</span><b>-€${formatNum(sumItems(list))}</b></div>`;
    }
    if (!list.length) html += `<div class="empty">İşlem bulunamadı.</div>`;

    list.forEach((x) => {
      const key = `r${x.rowIndex}`;
      const hasNote = !!(x.note && String(x.note).trim());
      const open = hasNote && openNoteKey === key;
      html += `
        <div class="swipe-container${open ? " open" : ""}">
          <div class="swipe-actions" style="width:150px;">
            <button type="button" class="swipe-btn edit" data-pact="etx:${x.rowIndex}">Düzenle</button>
            <button type="button" class="swipe-btn delete" data-pact="dtx:${x.rowIndex}">Sil</button>
          </div>
          <div class="item-card swcard"${hasNote ? ` data-pact="tx:${key}"` : ""}>
            <div class="item-left">
              <div class="name">${hasNote ? '<span style="font-size:10px;color:var(--text-dim);margin-right:4px;">▼</span>' : ""}${esc(x.name)}</div>
              <div class="sub">${esc(x.date || "Tarihsiz")} • ${esc(x.category || "Diğer")}</div>
            </div>
            <div class="item-right" style="color:var(--red);">-€${formatNum(x.amount)}</div>
          </div>
          ${hasNote ? `<div class="accordion-body${open ? " open" : ""}"><div class="proje-acc-note">${esc(x.note)}</div></div>` : ""}
        </div>
      `;
    });
  }

  root.innerHTML = html;
  bindProjectEvents(root);
}

function bindProjectEvents(root) {
  let lpTimer = null;
  let lpFired = false;

  root.querySelectorAll("[data-plp]").forEach((btn) => {
    btn.addEventListener("pointerdown", () => {
      lpFired = false;
      clearTimeout(lpTimer);
      const kind = btn.getAttribute("data-plp");
      lpTimer = setTimeout(() => {
        lpFired = true;
        if (navigator.vibrate) navigator.vibrate(40);
        openProjectDefaultModal(kind);
      }, 500);
    });
    const cancel = () => clearTimeout(lpTimer);
    btn.addEventListener("pointermove", cancel);
    btn.addEventListener("pointercancel", cancel);
    btn.addEventListener("pointerup", cancel);
  });

  root.onclick = (e) => {
    if (lpFired) { lpFired = false; return; }
    const t = e.target.closest("[data-pact]");
    if (!t) return;
    const swc = t.closest(".swipe-container");
    if (swc && (swc.dataset.justSwiped || swc.classList.contains("swiped")) && !t.classList.contains("swipe-btn")) return;

    const act = t.getAttribute("data-pact");
    const colon = act.indexOf(":");
    const k = colon < 0 ? act : act.slice(0, colon);
    const v = colon < 0 ? "" : act.slice(colon + 1);

    if (k === "back") {
      if (window.history.state && window.history.state.projeDet) window.history.back();
      else handleProjectsPopState();
    } else if (k === "cm") {
      cm = cm === "L" ? "M" : (cm === "M" ? "R" : "L");
      renderProjectsView();
    } else if (k === "cato") {
      catOpen = !catOpen;
      renderProjectsView();
    } else if (k === "open") {
      pid = v;
      view = "det";
      yf = "all";
      cf = null;
      openNoteKey = null;
      catOpen = catDefault === "open";
      window.history.pushState({ projeDet: true }, "");
      renderProjectsView();
    } else if (k === "newp") {
      if (!backendOk) { showToast("Önce bağlantı kurulmalı"); return; }
      openProjectForm(null);
    } else if (k === "yr") {
      yf = v;
      openNoteKey = null;
      renderProjectsView();
    } else if (k === "cat") {
      cf = (v === "" || cf === v) ? null : v;
      openNoteKey = null;
      renderProjectsView();
    } else if (k === "sort") {
      itemSort = itemSort === "date" ? "amount" : "date";
      renderProjectsView();
    } else if (k === "tx") {
      openNoteKey = openNoteKey === v ? null : v;
      renderProjectsView();
    } else if (k === "ep") {
      closeAllSwipes();
      const p = PROJECTS.find((x) => x.id === v);
      if (p) openProjectForm(p);
    } else if (k === "dp") {
      const p = PROJECTS.find((x) => x.id === v);
      if (p) askDeleteProject(p);
    } else if (k === "etx") {
      closeAllSwipes();
      const p = PROJECTS.find((x) => x.id === pid);
      const it = p ? p.items.find((x) => x.rowIndex === +v) : null;
      if (it) openTxForm(it);
    } else if (k === "dtx") {
      const p = PROJECTS.find((x) => x.id === pid);
      const it = p ? p.items.find((x) => x.rowIndex === +v) : null;
      if (p && it) askDeleteTx(p, it);
    } else if (k === "retry") {
      loading = true;
      lastError = "";
      renderProjectsView();
      loadProjectsData();
    }
  };
}

function openProjectDefaultModal(kind) {
  if (kind === "chart") {
    openCenterModal(`
      <h3>Grafik varsayılanı</h3>
      <p>Projeler sayfaları bu görünümle açılsın.</p>
      <div class="copts">
        <button type="button" class="copt${chartDefault === "R" ? " cur" : ""}" data-def="R">${chartDefault === "R" ? "✓ " : ""}Tek satır</button>
        <button type="button" class="copt${chartDefault === "M" ? " cur" : ""}" data-def="M">${chartDefault === "M" ? "✓ " : ""}Orta</button>
        <button type="button" class="copt${chartDefault === "L" ? " cur" : ""}" data-def="L">${chartDefault === "L" ? "✓ " : ""}Büyük</button>
      </div>
      <button type="button" class="cclose" id="pDefX">Vazgeç</button>
    `);
    document.getElementById("pDefX").onclick = closeCenterModal;
    document.getElementById("centerModalBox").querySelectorAll("[data-def]").forEach((b) => {
      b.onclick = () => {
        chartDefault = b.getAttribute("data-def");
        Storage.set(LS_KEYS.PROJE_CHART_DEF, chartDefault);
        cm = chartDefault;
        closeCenterModal();
        renderProjectsView();
        showToast("Varsayılan grafik görünümü kaydedildi");
      };
    });
  } else {
    openCenterModal(`
      <h3>Kategoriler varsayılanı</h3>
      <p>Proje detayı kategoriler nasıl başlasın?</p>
      <div class="copts">
        <button type="button" class="copt${catDefault === "open" ? " cur" : ""}" data-cdef="open">${catDefault === "open" ? "✓ " : ""}Açık başlasın</button>
        <button type="button" class="copt${catDefault === "closed" ? " cur" : ""}" data-cdef="closed">${catDefault === "closed" ? "✓ " : ""}Kapalı başlasın</button>
      </div>
      <button type="button" class="cclose" id="pCDefX">Vazgeç</button>
    `);
    document.getElementById("pCDefX").onclick = closeCenterModal;
    document.getElementById("centerModalBox").querySelectorAll("[data-cdef]").forEach((b) => {
      b.onclick = () => {
        catDefault = b.getAttribute("data-cdef");
        Storage.set(LS_KEYS.PROJE_CAT_DEF, catDefault);
        catOpen = catDefault === "open";
        closeCenterModal();
        renderProjectsView();
        showToast("Varsayılan kategori görünümü kaydedildi");
      };
    });
  }
}

function askDeleteProject(p) {
  openCenterModal(`
    <h3>Proje silinsin mi?</h3>
    <p>${esc(p.name)} projesi ve içindeki ${p.items.length} işlem kalıcı olarak silinecek. Bu işlem geri alınamaz.</p>
    <div class="copts"><button type="button" class="copt danger" id="dpYes">Projeyi sil</button></div>
    <button type="button" class="cclose" id="dpNo">Vazgeç</button>
  `);
  document.getElementById("dpNo").onclick = () => { closeCenterModal(); closeAllSwipes(); };
  document.getElementById("dpYes").onclick = async () => {
    closeCenterModal();
    try {
      await apiPost({ action: "deleteProject", payload: { projectId: p.id } });
      showToast("Proje silindi");
      await loadProjectsData(true);
    } catch (err) {
      showToast(err.message || "Silinemedi.");
    }
  };
}

function askDeleteTx(p, it) {
  openCenterModal(`
    <h3>İşlem silinsin mi?</h3>
    <p>${esc(it.name)} • €${formatNum(it.amount)}${it.date ? " (" + esc(it.date) + ")" : ""} kalıcı olarak silinecek.</p>
    <div class="copts"><button type="button" class="copt danger" id="dtxYes">Sil</button></div>
    <button type="button" class="cclose" id="dtxNo">Vazgeç</button>
  `);
  document.getElementById("dtxNo").onclick = () => { closeCenterModal(); closeAllSwipes(); };
  document.getElementById("dtxYes").onclick = async () => {
    closeCenterModal();
    try {
      await apiPost({ action: "deleteProjectItem", payload: { projectId: p.id, rowIndex: it.rowIndex } });
      showToast("Silindi");
      await loadProjectsData(true);
    } catch (err) {
      showToast(err.message || "Silinemedi.");
    }
  };
}
