import { LS_KEYS } from "../config.js";
import { AppState } from "../state.js";
import { Storage } from "../storage.js";
import { apiGet } from "../api.js";
import { esc, formatNum, formatInt, parseStrictAmt, parseDateToTimestamp } from "../format.js";
import { showToast, svgIcon } from "../ui.js";

const CAT = {
  kart: { n: "Kart", c: "#38bdf8" },
  diger: { n: "Diğer", c: "#f59e0b" },
  tr: { n: "TR (€)", c: "#a855f7" }
};
const KEYS = ["kart", "diger", "tr"];
const SHORT = { kart: "Kart", diger: "Diğer", tr: "TR" };

let MONTHS = Storage.getJSON(LS_KEYS.GRAFIK_CACHE, []) || [];
let range = Storage.get(LS_KEYS.GRAFIK_RANGE, "all");
let selSheet = null;
let iso = null;
let itemSort = "date"; // "date" | "amount"
let loading = false;
let spinning = false;
let lastError = "";
let seq = 0;
const ITEMS = {};
let onCloseCallback = null;

export function setChartsCallbacks({ onClose }) {
  onCloseCallback = onClose;
}

const val = (m) => (iso ? m[iso] : m.kart + m.diger + m.tr);
const tot = (m) => m.kart + m.diger + m.tr;

function rangeOptions() {
  const o = [];
  [3, 6, 12].forEach((v) => { if (MONTHS.length > v) o.push(String(v)); });
  o.push("all");
  return o;
}

function visibleMonths() {
  const o = rangeOptions();
  if (!o.includes(range)) range = "all";
  return range === "all" ? MONTHS.slice() : MONTHS.slice(-parseInt(range, 10));
}

function chartSvg(vis, sel) {
  const n = vis.length;
  const W = 338;
  const base = 168;
  const top = 26;
  const slot = W / n;
  const bw = Math.min(46, slot * 0.62);
  const done = vis.filter((m) => !m.current);
  const avg = done.length ? done.reduce((s, m) => s + val(m), 0) / done.length : 0;
  let mx = Math.max(...vis.map(val), avg) * 1.15;
  if (!(mx > 0)) mx = 1;
  const Y = (v) => base - (v / mx) * (base - top);
  const step = Math.ceil(n / 8);

  let s = `<defs><pattern id="hatch${seq}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="3" height="7" fill="rgba(15,23,42,.6)"/></pattern></defs>`;
  if (avg > 0) {
    s += `<line x1="0" x2="${W}" y1="${Y(avg)}" y2="${Y(avg)}" stroke="#94a3b8" stroke-width="1" stroke-dasharray="4 4"/><text x="0" y="${Y(avg) - 6}" font-size="11" fill="#94a3b8">ORT. €${formatInt(avg)}</text>`;
  }

  vis.forEach((m, i) => {
    const on = m.sheet === sel.sheet;
    const x = i * slot + (slot - bw) / 2;
    const cid = `gc${seq}_${i}`;
    const parts = iso ? [[iso, m[iso]]] : KEYS.map((k) => [k, m[k]]);
    let yy = base;
    let segs = "";
    parts.forEach((p) => {
      const h = (Math.max(0, p[1]) / mx) * (base - top);
      yy -= h;
      segs += `<rect x="${x}" y="${yy}" width="${bw}" height="${h}" fill="${CAT[p[0]].c}"/>`;
    });
    const yt = Math.min(yy, base - 2);
    const hh = base - yt;

    s += `<g data-m="${esc(m.sheet)}" opacity="${on ? 1 : 0.42}" style="cursor:pointer;">
      <clipPath id="${cid}"><rect x="${x}" y="${yt}" width="${bw}" height="${hh}" rx="9"/></clipPath>
      <g clip-path="url(#${cid})">${segs}${m.current ? `<rect x="${x}" y="${yt}" width="${bw}" height="${hh}" fill="url(#hatch${seq})"/>` : ""}</g>
      ${m.current ? `<rect x="${x}" y="${yt}" width="${bw}" height="${hh}" rx="9" fill="none" stroke="#f8fafc" stroke-width="1" stroke-dasharray="3 3" opacity=".7"/>` : ""}
      <rect x="${i * slot}" y="${top - 12}" width="${slot}" height="${base - top + 38}" fill="transparent" rx="8"/>
    </g>`;

    if (on) {
      s += `<text x="${x + bw / 2}" y="${yt - 7}" font-size="12" font-weight="700" text-anchor="middle" fill="#f8fafc">€${formatInt(val(m))}</text>`;
    }
    if (i % step === 0 || i === n - 1 || on) {
      let lbl = m.short;
      if (n > 6 && (i === 0 || m.month === 0)) lbl += " ’" + String(m.year).slice(-2);
      s += `<text x="${x + bw / 2}" y="${base + 18}" font-size="12" text-anchor="middle" fill="${on ? "#f8fafc" : "#94a3b8"}" font-weight="${on ? 700 : 500}">${esc(lbl)}</text>`;
    }
  });

  return { svg: `<svg viewBox="0 0 338 196" width="100%" style="display:block;margin-top:10px;">${s}</svg>`, avg };
}

function ensureMonthItems(m) {
  const e = ITEMS[m.sheet];
  const fresh = e && e.state === "ok" && (Date.now() - e.at) < (m.current ? 60000 : 600000);
  if (e && (e.state === "loading" || e.state === "err" || fresh)) return;

  ITEMS[m.sheet] = { state: "loading", at: 0, data: e ? e.data : null };
  apiGet("getDashboardData", { sheet: m.sheet })
    .then((d) => { ITEMS[m.sheet] = { state: "ok", at: Date.now(), data: d }; })
    .catch(() => { ITEMS[m.sheet] = { state: "err", at: Date.now(), data: ITEMS[m.sheet]?.data || null }; })
    .finally(() => renderChartsView());
}

function pendTs(name) {
  const m = String(name || "").match(/\((\d{1,2})\.(\d{1,2})\)/);
  return m ? (+m[2]) * 100 + (+m[1]) : 99999;
}

function findLatestTrRate(trItems) {
  let bestRate = null;
  let bestTs = -1;
  let bestRow = -1;
  (trItems || []).forEach((x) => {
    const t = parseStrictAmt(x.amount);
    const e = parseStrictAmt(x.eurAmount);
    if (!(t > 0 && e > 0)) return;
    const ts = parseDateToTimestamp(String(x.date || "").trim(), false);
    const row = Number(x.rowIndex) || 0;
    if (ts > bestTs || (ts === bestTs && row >= bestRow)) {
      bestTs = ts;
      bestRow = row;
      bestRate = e / t;
    }
  });
  return bestRate;
}

function resolveTrRate(sel, d) {
  const curRate = findLatestTrRate(d?.trItems);
  if (curRate) return curRate;
  const idx = sel ? MONTHS.findIndex((x) => x.sheet === sel.sheet) : -1;
  for (let i = idx - 1; i >= 0; i--) {
    const pm = MONTHS[i];
    const pData = ITEMS[pm.sheet]?.data || AppState.memoryCache?.[pm.sheet];
    if (pData) {
      const pRate = findLatestTrRate(pData.trItems);
      if (pRate) return pRate;
    } else {
      ensureMonthItems(pm);
      break;
    }
  }
  return 1 / 55;
}

function buildItems(d, cat, sel = null) {
  const clean = (s) => String(s == null ? "" : s).trim();
  let rows = [];
  if (cat === "kart") {
    rows = (d.cardItems || []).map((x) => ({ date: clean(x.date), name: clean(x.merchant), sub: clean(x.card), eur: parseStrictAmt(x.amount) || 0, rowIndex: x.rowIndex }));
  } else if (cat === "diger") {
    rows = (d.manualItems || []).map((x) => ({ date: clean(x.date), name: clean(x.merchant), sub: clean(x.card), eur: parseStrictAmt(x.amount) || 0, rowIndex: x.rowIndex }));
  } else {
    const tr = d.trItems || [];
    const rate = resolveTrRate(sel, d);
    rows = tr.map((x) => {
      const t = parseStrictAmt(x.amount) || 0;
      const e = parseStrictAmt(x.eurAmount);
      const est = !(e > 0) && t > 0;
      return { date: clean(x.date), name: clean(x.merchant), sub: clean(x.rate) ? `Kur: ${clean(x.rate)}` : "", eur: est ? t * rate : (e || 0), est, tl: t, rowIndex: x.rowIndex };
    });
  }
  return rows
    .filter((r) => r.name || r.eur > 0)
    .map((r) => ({ ...r, pend: !r.date }))
    .sort((a, b) => {
      if (itemSort === "amount") return b.eur - a.eur || (b.rowIndex || 0) - (a.rowIndex || 0);
      if (a.pend && b.pend) return pendTs(a.name) - pendTs(b.name);
      if (a.pend !== b.pend) return a.pend ? -1 : 1;
      return parseDateToTimestamp(b.date, false) - parseDateToTimestamp(a.date, false) || (b.rowIndex || 0) - (a.rowIndex || 0);
    });
}

export async function loadChartsData(silent = false) {
  loading = true;
  if (!silent || !MONTHS.length) renderChartsView();
  try {
    const data = await apiGet("getMonthlyChartData", {}, "charts");
    if (!data || !Array.isArray(data.months)) throw new Error("Grafik verisi alınamadı.");
    MONTHS = data.months;
    lastError = "";
    Storage.setJSON(LS_KEYS.GRAFIK_CACHE, MONTHS);
    return true;
  } catch (err) {
    if (err.name === "AbortError") return false;
    lastError = silent && MONTHS.length ? "" : (err.message || "Bağlantı hatası.");
    return false;
  } finally {
    loading = false;
    renderChartsView();
  }
}

export function renderChartsView() {
  const root = document.getElementById("viewCharts");
  if (!root) return;

  let h = `
    <div style="display:flex;align-items:center;gap:12px;padding-top:6px;">
      <h2 style="flex:1;font-size:20px;font-weight:700;">Grafikler</h2>
      <button type="button" class="tb-icon-btn" id="gref" aria-label="Yenile">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="${spinning ? "animation:spin .8s linear infinite reverse" : ""}"><path d="M20 11a8.1 8.1 0 0 0-15.5-2m-.5-4v4h4"/><path d="M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4"/></svg>
      </button>
    </div>
  `;

  if (lastError) {
    h += `<div class="errbox">${esc(lastError)}<br><button type="button" class="chip" style="margin-top:8px;" data-gact="retry">Tekrar dene</button></div>`;
  }

  if (!MONTHS.length) {
    root.innerHTML = h + (loading ? `<div class="empty">Yükleniyor...</div>` : `<div class="empty">Grafik için henüz ay verisi yok.</div>`);
    bindChartEvents(root);
    return;
  }

  const vis = visibleMonths();
  let sel = MONTHS.find((m) => m.sheet === selSheet);
  if (!sel || !vis.includes(sel)) { sel = vis[vis.length - 1]; selSheet = sel.sheet; }
  seq++;
  const c = chartSvg(vis, sel);
  const opts = rangeOptions();

  if (opts.length > 1) {
    h += `<div class="chips" style="margin-top:14px;">${opts.map((o) => `<button type="button" class="chip${range === o ? " on" : ""}" data-gr="${o}">${o === "all" ? `Tümü • ${MONTHS.length} ay` : `${o} ay`}</button>`).join("")}</div>`;
  }

  h += `<div class="hero"><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;"><div><div class="summary-title">Aylık harcama • €</div><div style="font-size:14px;font-weight:600;margin-top:2px;">${iso ? `${CAT[iso].n} harcaması` : "Kart + Diğer + TR"}</div></div>${c.avg ? `<span style="font-size:11px;font-weight:600;color:var(--text-dim);border:1px dashed #64748b;border-radius:10px;padding:3px 10px;">Ort. €${formatInt(c.avg)}</span>` : ""}</div>${c.svg}<div class="chips" style="margin-top:10px;">${KEYS.map((k) => `<button type="button" class="chip${iso === k ? " on" : ""}" data-gi="${k}"><i style="width:8px;height:8px;border-radius:50%;background:${CAT[k].c};display:inline-block;"></i>${CAT[k].n}</button>`).join("")}</div></div>`;

  const t = tot(sel);
  const idx = MONTHS.findIndex((x) => x.sheet === sel.sheet);
  const prev = idx > 0 ? MONTHS[idx - 1] : null;
  let chip = "";
  if (prev && tot(prev) > 0) {
    const d = ((t - tot(prev)) / tot(prev)) * 100;
    const low = d <= 0;
    const pctStr = Math.abs(d).toFixed(1).replace(".", ",");
    chip = `<span style="display:inline-block;padding:4px 9px;border-radius:10px;font-size:11px;font-weight:700;background:${low ? "rgba(16,185,129,.18)" : "rgba(244,63,94,.18)"};color:${low ? "#10b981" : "#f43f5e"};white-space:nowrap;">${low ? "↓" : "↑"} %${pctStr} geçen aya göre</span>`;
  }

  h += `<div class="sh">Ay dağılımı</div><div class="hero"><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;"><div><div class="summary-title">${esc(sel.full)}</div><div style="font-size:24px;font-weight:700;margin:4px 0 6px;">€${formatNum(t)}</div></div>${chip}</div>`;
  KEYS.forEach((k) => {
    const v = sel[k];
    const sh = t > 0 ? (v / t) * 100 : 0;
    h += `<div style="margin-top:12px;"><div style="display:flex;justify-content:space-between;font-size:13px;font-weight:600;"><span style="display:inline-flex;align-items:center;"><i style="width:8px;height:8px;border-radius:50%;background:${CAT[k].c};display:inline-block;margin-right:8px;"></i>${CAT[k].n}</span><span>€${formatNum(v)} • %${Math.round(sh)}</span></div><div style="height:6px;border-radius:3px;background:#334155;margin-top:5px;overflow:hidden;"><div style="height:100%;width:${sh}%;background:${CAT[k].c};transition:width .35s ease;"></div></div></div>`;
  });
  h += `</div>`;

  if (iso === "kart" && sel.limit > 0) {
    const kv = sel.kart || 0;
    const over = kv > sel.limit;
    h += `<div style="font-size:12px;color:${over ? "var(--red)" : "var(--text-dim)"};margin:12px 4px 0;">Kart limiti: €${formatNum(kv)} / €${formatNum(sel.limit)} • ${over ? `limit €${formatNum(kv - sel.limit)} aşıldı` : `%${Math.round((kv / sel.limit) * 100)} kullanıldı`}</div>`;
  }

  if (iso) {
    ensureMonthItems(sel);
    const e = ITEMS[sel.sheet];
    h += `<div class="sh"><span>İşlemler (${SHORT[iso]})</span><button type="button" class="chip${itemSort === "amount" ? " on" : ""}" data-gsort style="padding:3px 9px;font-size:11px;">${itemSort === "amount" ? "Tutar ↓" : "Tarih ↓"}</button></div>`;
    if (!e || !e.data) {
      h += e && e.state === "err" ? `<div class="errbox">İşlemler alınamadı.<br><button type="button" class="chip" style="margin-top:8px;" data-gact="retryItems">Tekrar dene</button></div>` : `<div class="empty">Yükleniyor...</div>`;
    } else {
      const rows = buildItems(e.data, iso, sel);
      if (!rows.length) {
        h += `<div class="empty">${esc(sel.full)} ayında ${SHORT[iso]} işlemi yok.</div>`;
      } else {
        const total = rows.reduce((s, r) => s + r.eur, 0);
        h += `<div class="proje-tot"><span>${SHORT[iso]} • ${esc(sel.full)} • ${rows.length} işlem</span><b>-€${formatNum(total)}</b></div>`;
        rows.forEach((r) => {
          h += `<div class="item-card" style="margin-bottom:8px;"><div class="item-left"><div class="name">${esc(r.name || "Açıklamasız")}</div><div class="sub">${r.pend ? `<span class="badge-pending">${svgIcon("clock", "currentColor", 12)} Bekliyor</span>` : esc(r.date)}${r.sub ? " • " + esc(r.sub) : ""}</div></div><div class="item-right" style="color:var(--red);">${r.est ? "~" : ""}-€${formatNum(r.eur)}${iso === "tr" && r.tl > 0 ? `<div class="sub-eur">₺${formatNum(r.tl)}</div>` : ""}</div></div>`;
        });
      }
    }
  }

  root.innerHTML = h;
  bindChartEvents(root);
}

function bindChartEvents(root) {
  const ref = document.getElementById("gref");
  if (ref) {
    ref.onclick = async () => {
      if (loading) return;
      spinning = true;
      const refSvg = ref.querySelector("svg");
      if (refSvg) refSvg.style.animation = "spin .8s linear infinite reverse";
      Object.keys(ITEMS).forEach((k) => delete ITEMS[k]);
      try {
        const ok = await loadChartsData(true);
        showToast(ok ? "Veriler güncellendi" : "Güncellenemedi");
      } finally {
        spinning = false;
        const curSvg = document.querySelector("#gref svg");
        if (curSvg) curSvg.style.animation = "";
      }
    };
  }

  root.onclick = (e) => {
    const r = e.target.closest("[data-gr]");
    const i = e.target.closest("[data-gi]");
    const m = e.target.closest("[data-m]");
    const s = e.target.closest("[data-gsort]");
    const a = e.target.closest("[data-gact]");
    if (r) { range = r.getAttribute("data-gr"); Storage.set(LS_KEYS.GRAFIK_RANGE, range); renderChartsView(); }
    else if (i) { const k = i.getAttribute("data-gi"); iso = iso === k ? null : k; renderChartsView(); }
    else if (m) { selSheet = m.getAttribute("data-m"); renderChartsView(); }
    else if (s) { itemSort = itemSort === "date" ? "amount" : "date"; renderChartsView(); }
    else if (a && a.getAttribute("data-gact") === "retry") loadChartsData();
    else if (a && a.getAttribute("data-gact") === "retryItems") { delete ITEMS[selSheet]; renderChartsView(); }
  };
}
