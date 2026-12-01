import { apiGet } from "../api.js";
import { AppState } from "../state.js";
import { esc, parseAmountToNum, formatNum, formatCurrency } from "../format.js";

let tlShowPaid = false;
let tlShowPast = false;
let tlShowNext = false;
let tlLoaded = false;

export function extractDayAndDateInfo(item, defaultMonthTag = "cur") {
  let day = 99;
  let monthTag = defaultMonthTag;
  const merch = String(item.merchant || "");
  const isEH = /\-\s*E[HG]/i.test(merch);

  if (item.date && String(item.date).trim() !== "") {
    const p = String(item.date).trim().split(".");
    if (p.length >= 2) {
      day = parseInt(p[0], 10) || 99;
    }
  } else {
    const m = merch.match(/\((\d{1,2})\.(\d{1,2})\)/);
    if (m) {
      day = parseInt(m[1], 10) || 99;
    }
  }

  return { day, monthTag, isEH };
}

/**
 * Ortak Ajanda / Takvim görünümü (OLD\2\2.html'deki filtre chipleri,
 * basılı tutarak hariç tutma, TR kur tahmini ve özet kartı dahil).
 */
export function renderGenericCalendarView(container, data, moduleType, filterSet, opts = {}) {
  const { onlyPending = false, flowTitle = "Gün bazında ödeme akışı:" } = opts;
  if (!container || !data) return;

  const trList = data.trItems || [];
  let sumTRY = 0;
  let sumEUR = 0;
  trList.forEach((x) => {
    const t = parseAmountToNum(x.amount);
    const e = parseAmountToNum(x.eurAmount);
    if (t > 0 && e > 0) { sumTRY += t; sumEUR += e; }
  });
  const trRate = (sumTRY > 0 && sumEUR > 0) ? (sumEUR / sumTRY) : (1 / 38);

  const items = [];
  const pushItems = (arr, kind, isIncome = false) => {
    (arr || []).forEach((it) => {
      const isPending = !it.date || String(it.date).trim() === "";
      if (onlyPending && !isPending) return;
      const info = extractDayAndDateInfo(it, it._monthTag || "cur");
      let eur = 0;
      let tl = 0;
      let est = false;
      if (kind === "tr") {
        tl = parseAmountToNum(it.amount);
        const e = parseAmountToNum(it.eurAmount);
        if (e > 0) eur = e;
        else if (tl > 0) { eur = tl * trRate; est = true; }
      } else {
        eur = parseAmountToNum(it.amount);
      }
      const key = `${kind}:${it.card || it.merchant || "Diğer"}`;
      items.push({
        day: info.day,
        monthTag: info.monthTag,
        isPending,
        kind,
        isIncome,
        merchant: it.merchant || "Açıklamasız",
        sub: it.card || (kind === "tr" ? "TR" : kind === "income" ? "Gelir" : "Diğer"),
        date: it.date || "",
        eur,
        tl,
        est,
        key
      });
    });
  };

  pushItems(data.manualItems, "manual", false);
  pushItems(data.trItems, "tr", false);
  pushItems(data.incomeItems, "income", true);
  if (opts.includeCard) pushItems(data.cardItems, "card", false);

  // Filtre chipleri oluştur
  const chipCounts = new Map();
  items.forEach((x) => {
    const label = x.kind === "tr" ? "TR" : (x.isIncome ? "Gelir" : x.sub);
    if (!chipCounts.has(label)) chipCounts.set(label, { label, count: 0 });
    chipCounts.get(label).count++;
  });

  // Hariç tutulanları (excluded:) ve aktif filtreleri uygula
  const excluded = new Set();
  const included = new Set();
  filterSet.forEach((k) => {
    if (k.startsWith("excl:")) excluded.add(k.slice(5));
    else included.add(k);
  });

  const filtered = items.filter((x) => {
    const label = x.kind === "tr" ? "TR" : (x.isIncome ? "Gelir" : x.sub);
    if (excluded.has(label)) return false;
    if (included.size > 0 && !included.has(label)) return false;
    return true;
  });

  // Günlere göre grupla
  const groups = new Map();
  filtered.forEach((x) => {
    const gKey = `${x.monthTag}_${x.day}`;
    if (!groups.has(gKey)) groups.set(gKey, { day: x.day, monthTag: x.monthTag, rows: [] });
    groups.get(gKey).rows.push(x);
  });

  const sortedGroups = Array.from(groups.values()).sort((a, b) => {
    const mOrd = { past: 0, cur: 1, next: 2 };
    const ma = mOrd[a.monthTag] ?? 1;
    const mb = mOrd[b.monthTag] ?? 1;
    if (ma !== mb) return ma - mb;
    return a.day - b.day;
  });

  let chipsHtml = "";
  if (chipCounts.size > 0) {
    chipsHtml = `<div class="chips" style="margin-bottom:12px;" data-cal-chips="${esc(moduleType)}">`;
    chipCounts.forEach(({ label, count }) => {
      const isExcl = excluded.has(label);
      const isOn = included.has(label);
      chipsHtml += `<button type="button" class="chip${isOn ? " on" : ""}${isExcl ? " excluded" : ""}" data-cal-chip="${esc(label)}">${esc(label)} (${count})</button>`;
    });
    chipsHtml += `</div>`;
  }

  let totalIn = 0;
  let totalOut = 0;
  filtered.forEach((x) => {
    if (x.isIncome) totalIn += x.eur;
    else totalOut += x.eur;
  });

  let listHtml = "";
  if (!sortedGroups.length) {
    listHtml = `<div class="empty">Gösterilecek kayıt bulunamadı.</div>`;
  } else {
    sortedGroups.forEach((g) => {
      const dayLabel = g.day === 99 ? "Tarihsiz" : `${String(g.day).padStart(2, "0")}. Gün`;
      const tagBadge = g.monthTag === "past" ? " (Geçmiş)" : g.monthTag === "next" ? " (Gelecek)" : "";
      let dayNet = 0;
      g.rows.forEach((r) => { dayNet += r.isIncome ? r.eur : -r.eur; });

      listHtml += `
        <div class="cal-day-card">
          <div class="cal-day-header" data-cal-toggle>
            <span style="font-size:13px; font-weight:700;">${esc(dayLabel + tagBadge)} <span style="color:var(--text-dim);font-weight:500;">(${g.rows.length})</span></span>
            <span style="font-size:13px; font-weight:700; color:${dayNet >= 0 ? "var(--green)" : "var(--red)"};">${dayNet >= 0 ? "+" : "-"}€${formatNum(Math.abs(dayNet))}</span>
          </div>
          <div class="cal-day-body">
            ${g.rows.map((r) => `
              <div class="cal-item-row">
                <div style="min-width:0; flex:1;">
                  <div style="font-size:13px; font-weight:600;">${esc(r.merchant)}</div>
                  <div style="font-size:11px; color:var(--text-dim);">
                    ${r.isPending ? `<span class="badge-pending">⏳ Bekliyor</span>` : esc(r.date)} • ${esc(r.sub)}
                  </div>
                </div>
                <div style="text-align:right; white-space:nowrap;">
                  <div style="font-size:13px; font-weight:700; color:${r.isIncome ? "var(--green)" : "var(--red)"};">
                    ${r.est ? "~" : ""}${r.isIncome ? "+" : "-"}€${formatNum(r.eur)}
                  </div>
                  ${r.tl > 0 ? `<div style="font-size:11px; color:var(--text-dim);">₺${formatNum(r.tl)}</div>` : ""}
                </div>
              </div>
            `).join("")}
          </div>
        </div>
      `;
    });
  }

  const net = totalIn - totalOut;
  const summaryHtml = `
    <div class="hero" style="margin-top:12px;">
      <div style="display:flex; justify-content:space-between; font-size:12px; margin-bottom:6px;">
        <span style="color:var(--text-dim);">Seçili Gelirler</span>
        <strong style="color:var(--green);">+€${formatNum(totalIn)}</strong>
      </div>
      <div style="display:flex; justify-content:space-between; font-size:12px; margin-bottom:8px;">
        <span style="color:var(--text-dim);">Seçili Giderler</span>
        <strong style="color:var(--red);">-€${formatNum(totalOut)}</strong>
      </div>
      <div style="display:flex; justify-content:space-between; font-size:14px; border-top:1px solid var(--border); padding-top:8px;">
        <span style="font-weight:700;">Net Akış</span>
        <strong style="color:${net >= 0 ? "var(--green)" : "var(--red)"};">${net >= 0 ? "+" : "-"}€${formatNum(Math.abs(net))}</strong>
      </div>
    </div>
  `;

  container.innerHTML = `
    <div style="font-size:12px; color:var(--text-dim); margin-bottom:8px;">${esc(flowTitle)} <span style="opacity:0.7;">(Basılı tut: hariç tut)</span></div>
    ${chipsHtml}
    ${listHtml}
    ${summaryHtml}
  `;

  // Gün aç/kapa
  container.querySelectorAll("[data-cal-toggle]").forEach((hdr) => {
    hdr.onclick = () => {
      const body = hdr.nextElementSibling;
      if (body) body.classList.toggle("collapsed");
    };
  });

  // Chip tıklama ve basılı tutarak hariç tutma
  const chipsWrap = container.querySelector(`[data-cal-chips="${moduleType}"]`);
  if (chipsWrap) {
    let chipTimer = null;
    let chipLong = false;

    chipsWrap.addEventListener("pointerdown", (e) => {
      const ch = e.target.closest("[data-cal-chip]");
      if (!ch) return;
      chipLong = false;
      clearTimeout(chipTimer);
      const label = ch.getAttribute("data-cal-chip");
      chipTimer = setTimeout(() => {
        chipLong = true;
        if (navigator.vibrate) navigator.vibrate(35);
        filterSet.delete(label);
        const exKey = `excl:${label}`;
        if (filterSet.has(exKey)) filterSet.delete(exKey);
        else filterSet.add(exKey);
        renderGenericCalendarView(container, data, moduleType, filterSet, opts);
      }, 450);
    });

    const cancel = () => clearTimeout(chipTimer);
    chipsWrap.addEventListener("pointermove", cancel);
    chipsWrap.addEventListener("pointercancel", cancel);
    chipsWrap.addEventListener("pointerup", (e) => {
      clearTimeout(chipTimer);
      if (chipLong) { chipLong = false; return; }
      const ch = e.target.closest("[data-cal-chip]");
      if (!ch) return;
      const label = ch.getAttribute("data-cal-chip");
      const exKey = `excl:${label}`;
      if (filterSet.has(exKey)) filterSet.delete(exKey);
      else if (filterSet.has(label)) filterSet.delete(label);
      else filterSet.add(label);
      renderGenericCalendarView(container, data, moduleType, filterSet, opts);
    });
  }
}

export async function renderTimelineView(forceReload = false) {
  const root = document.getElementById("viewTimeline");
  if (!root) return;

  root.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
      <div class="chips">
        <label class="chip${tlShowPaid ? " on" : ""}" style="cursor:pointer;">
          <input type="checkbox" id="chkTlPaid" ${tlShowPaid ? "checked" : ""} style="display:none;"> Ödenenler Dahil
        </label>
        <label class="chip${tlShowPast ? " on" : ""}" style="cursor:pointer;">
          <input type="checkbox" id="chkTlPast" ${tlShowPast ? "checked" : ""} style="display:none;"> Geçmiş Ay
        </label>
        <label class="chip${tlShowNext ? " on" : ""}" style="cursor:pointer;">
          <input type="checkbox" id="chkTlNext" ${tlShowNext ? "checked" : ""} style="display:none;"> Gelecek Ay
        </label>
      </div>
    </div>
    <div id="timelineCalendarContent"><div class="empty">Yükleniyor...</div></div>
  `;

  document.getElementById("chkTlPaid").onchange = (e) => { tlShowPaid = e.target.checked; renderTimelineView(); };
  document.getElementById("chkTlPast").onchange = (e) => { tlShowPast = e.target.checked; renderTimelineView(true); };
  document.getElementById("chkTlNext").onchange = (e) => { tlShowNext = e.target.checked; renderTimelineView(true); };

  const targetEl = document.getElementById("timelineCalendarContent");

  try {
    const curData = (!forceReload && AppState.memoryCache["Mevcut Ay"])
      ? AppState.memoryCache["Mevcut Ay"]
      : await apiGet("getDashboardData", { sheet: "Mevcut Ay" });
    AppState.memoryCache["Mevcut Ay"] = curData;

    const merged = {
      manualItems: (curData.manualItems || []).map((x) => ({ ...x, _monthTag: "cur" })),
      trItems: (curData.trItems || []).map((x) => ({ ...x, _monthTag: "cur" })),
      incomeItems: (curData.incomeItems || []).map((x) => ({ ...x, _monthTag: "cur" }))
    };

    if (tlShowNext) {
      const nextData = (!forceReload && AppState.memoryCache["Gelecek Ay"])
        ? AppState.memoryCache["Gelecek Ay"]
        : await apiGet("getDashboardData", { sheet: "Gelecek Ay" });
      AppState.memoryCache["Gelecek Ay"] = nextData;
      (nextData.manualItems || []).forEach((x) => merged.manualItems.push({ ...x, _monthTag: "next" }));
      (nextData.trItems || []).forEach((x) => merged.trItems.push({ ...x, _monthTag: "next" }));
      (nextData.incomeItems || []).forEach((x) => merged.incomeItems.push({ ...x, _monthTag: "next" }));
    }

    if (tlShowPast) {
      const pastSheets = (AppState.availableSheets || []).filter((s) => s !== "Mevcut Ay" && s !== "Gelecek Ay");
      if (pastSheets.length) {
        const lastPast = pastSheets[0];
        const pastData = (!forceReload && AppState.memoryCache[lastPast])
          ? AppState.memoryCache[lastPast]
          : await apiGet("getDashboardData", { sheet: lastPast });
        AppState.memoryCache[lastPast] = pastData;
        (pastData.manualItems || []).forEach((x) => merged.manualItems.push({ ...x, _monthTag: "past" }));
        (pastData.trItems || []).forEach((x) => merged.trItems.push({ ...x, _monthTag: "past" }));
        (pastData.incomeItems || []).forEach((x) => merged.incomeItems.push({ ...x, _monthTag: "past" }));
      }
    }

    tlLoaded = true;
    renderGenericCalendarView(targetEl, merged, "timeline", AppState.selectedFiltersTimeline, {
      onlyPending: !tlShowPaid,
      flowTitle: tlShowPaid ? "Tüm ödeme akışı:" : "Bekleyen ödeme akışı:"
    });
  } catch (err) {
    targetEl.innerHTML = `<div class="errbox">${esc(err.message || "Ajanda yüklenemedi.")}</div>`;
  }
}

export function isTimelineLoaded() {
  return tlLoaded;
}
