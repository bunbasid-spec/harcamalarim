import { TR_MONTH_NAMES } from "../config.js";
import { apiGet } from "../api.js";
import { AppState } from "../state.js";
import { esc, parseAmountToNum, formatNum, formatAmount } from "../format.js";

const TR_DAY_NAMES = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];

const FILTER_METADATA = {
  sparkasse: "Sparkasse",
  n26: "N26",
  c24: "C24",
  nakit: "Nakit",
  tr: "TR",
  card: "Kart",
  income: "Gelir",
  other: "Diğer"
};

let tlShowPaid = false;
let tlShowPast = false;
let tlShowNext = false;
let tlShellMounted = false;

export function extractDayAndDateInfo(item, defaultMonthTag = "cur") {
  const rawDate = String(item.date || "").trim();
  let dayNum = 0;
  let monthIndex = -1;
  let year = new Date().getFullYear();
  let dateObj = null;

  if (rawDate) {
    const p = rawDate.split(".");
    if (p.length === 3) {
      dayNum = parseInt(p[0], 10);
      monthIndex = parseInt(p[1], 10) - 1;
      year = parseInt(p[2], 10);
      dateObj = new Date(year, monthIndex, dayNum);
    }
  }

  if (!dateObj) {
    const match = String(item.merchant || "").match(/\((\d{1,2})\.(\d{1,2})\)/);
    if (match) {
      dayNum = parseInt(match[1], 10);
      monthIndex = parseInt(match[2], 10) - 1;
      if (defaultMonthTag === "next") {
        const now = new Date();
        if (now.getMonth() === 11 && monthIndex === 0) year = now.getFullYear() + 1;
      }
      dateObj = new Date(year, monthIndex, dayNum);
    }
  }

  if (!dateObj) return null;

  return {
    dayNum,
    dayStr: String(dayNum).padStart(2, "0"),
    dayName: TR_DAY_NAMES[dateObj.getDay()],
    monthName: TR_MONTH_NAMES[dateObj.getMonth()],
    monthIndex,
    year,
    timestamp: dateObj.getTime(),
    dateObj
  };
}

function updateToggleAllButtonState(container, btn) {
  if (!container || !btn) return;
  const bodies = container.querySelectorAll(".calendar-day-body");
  if (!bodies.length) return;
  const anyOpen = Array.from(bodies).some((b) => b.classList.contains("open"));
  btn.textContent = anyOpen ? "Tümünü Kapat ▲" : "Tümünü Aç ▼";
}

function toggleAllBodies(container, btn) {
  if (!container) return;
  const bodies = container.querySelectorAll(".calendar-day-body");
  if (!bodies.length) return;
  const anyOpen = Array.from(bodies).some((b) => b.classList.contains("open"));
  bodies.forEach((b) => b.classList.toggle("open", !anyOpen));
  if (btn) btn.textContent = anyOpen ? "Tümünü Aç ▼" : "Tümünü Kapat ▲";
}

/* =========================================================
   RAPORLAR SEKMESİ İÇİN ORTAK AJANDA GÖRÜNÜMÜ
   ========================================================= */
function bindFilterChipBar(bar, attrName, filterSet, onRender) {
  if (!bar) return;
  let lpTimer = null;
  let lpFired = false;
  let startX = 0;
  let startY = 0;
  const sel = `[${attrName}]`;

  bar.addEventListener("pointerdown", (e) => {
    const ch = e.target.closest(sel);
    if (!ch) return;
    const targetKey = ch.getAttribute(attrName);
    lpFired = false;
    clearTimeout(lpTimer);
    if (!targetKey || targetKey === "ALL" || filterSet.size !== 0) return;

    startX = e.clientX;
    startY = e.clientY;
    lpTimer = setTimeout(() => {
      const allKeys = Array.from(bar.querySelectorAll(sel))
        .map((el) => el.getAttribute(attrName))
        .filter((k) => k && k !== "ALL");
      if (allKeys.length <= 1 || filterSet.size !== 0) return;
      lpFired = true;
      if (navigator.vibrate) navigator.vibrate(40);
      filterSet.clear();
      allKeys.forEach((k) => { if (k !== targetKey) filterSet.add(k); });
      onRender();
    }, 450);
  });

  bar.addEventListener("pointermove", (e) => {
    if (!lpTimer) return;
    if (Math.abs(e.clientX - startX) > 10 || Math.abs(e.clientY - startY) > 10) {
      clearTimeout(lpTimer);
      lpTimer = null;
    }
  });

  const cancel = () => {
    clearTimeout(lpTimer);
    lpTimer = null;
  };
  bar.addEventListener("pointerup", cancel);
  bar.addEventListener("pointercancel", cancel);
  bar.addEventListener("contextmenu", (e) => {
    if (e.target.closest(sel)) e.preventDefault();
  });

  bar.addEventListener("click", (e) => {
    if (lpFired) {
      e.preventDefault();
      e.stopPropagation();
      lpFired = false;
      return;
    }
    const ch = e.target.closest(sel);
    if (!ch) return;
    const k = ch.getAttribute(attrName);
    if (k === "ALL") filterSet.clear();
    else if (filterSet.has(k)) filterSet.delete(k);
    else filterSet.add(k);
    onRender();
  });
}

export function renderGenericCalendarView(container, data, moduleType, filterSet, opts = {}) {
  const { onlyPending = false, flowTitle = "Gün bazında ödeme akışı:" } = opts;
  if (!container || !data) return;

  const items = [];
  if (!onlyPending) {
    (data.cardItems || []).forEach((it) => {
      items.push({ ...it, srcType: "card", typeTag: "KART", isIncome: false, filterAccount: "card" });
    });
  }
  (data.manualItems || []).forEach((it) => {
    const isPend = !it.date || String(it.date).trim() === "";
    if (onlyPending && !isPend) return;
    const acc = String(it.card || "").toLowerCase();
    let fAcc = "other";
    if (acc.includes("sparkasse")) fAcc = "sparkasse";
    else if (acc.includes("n26")) fAcc = "n26";
    else if (acc.includes("c24")) fAcc = "c24";
    else if (acc.includes("nakit") || acc.includes("bar")) fAcc = "nakit";
    items.push({ ...it, srcType: "manual", typeTag: "HESAP", isIncome: false, filterAccount: fAcc });
  });
  (data.trItems || []).forEach((it) => {
    const isPend = !it.date || String(it.date).trim() === "";
    if (onlyPending && !isPend) return;
    items.push({
      ...it,
      srcType: "tr",
      typeTag: "TR KART",
      isIncome: false,
      eurVal: parseAmountToNum(it.eurAmount || 0),
      tryVal: parseAmountToNum(it.amount || 0),
      filterAccount: "tr"
    });
  });
  (data.incomeItems || []).forEach((it) => {
    const isPend = !it.date || String(it.date).trim() === "";
    if (onlyPending && !isPend) return;
    items.push({ ...it, srcType: "income", typeTag: "GELİR", isIncome: true, filterAccount: "income" });
  });

  const activeKeys = new Set(items.map((x) => x.filterAccount));
  let chipsHtml = `<div class="filter-chip-bar" data-rep-chips="${esc(moduleType)}">`;
  chipsHtml += `<div class="filter-chip ${filterSet.size === 0 ? "active" : ""}" data-rchip="ALL">Tümü</div>`;
  Object.keys(FILTER_METADATA).forEach((k) => {
    if (activeKeys.has(k)) {
      chipsHtml += `<div class="filter-chip ${filterSet.has(k) ? "active" : ""}" data-rchip="${k}">${FILTER_METADATA[k]}</div>`;
    }
  });
  chipsHtml += `</div>`;

  const filtered = items.filter((it) => filterSet.size === 0 || filterSet.has(it.filterAccount));
  const groups = {};
  filtered.forEach((it) => {
    const dInfo = extractDayAndDateInfo(it, "cur");
    if (!dInfo) return;
    const key = dInfo.timestamp;
    if (!groups[key]) {
      groups[key] = { ...dInfo, netEur: 0, hasExpense: false, items: [] };
    }
    const numAmt = it.srcType === "tr" ? (it.eurVal || 0) : parseAmountToNum(it.amount);
    if (it.isIncome) groups[key].netEur += numAmt;
    else { groups[key].netEur -= numAmt; groups[key].hasExpense = true; }
    groups[key].items.push({ ...it, calculatedEur: numAmt });
  });

  const sorted = Object.values(groups).sort((a, b) => a.timestamp - b.timestamp);
  let html = `<div style="font-size:12px; color:var(--text-dim); margin-bottom:6px;">${esc(flowTitle)}</div>${chipsHtml}`;

  if (!sorted.length) {
    html += `<div class="empty">Gösterilecek kayıt bulunamadı.</div>`;
  } else {
    sorted.forEach((grp) => {
      const isPos = grp.netEur > 0 || (grp.netEur === 0 && !grp.hasExpense);
      html += `
        <div class="calendar-timeline-card">
          <div class="calendar-day-header" data-cal-hdr>
            <div class="calendar-day-badge">
              <span class="calendar-day-num">${grp.dayStr}</span>
              <span class="calendar-day-name">(${grp.dayName})</span>
            </div>
            <div class="calendar-day-total" style="color:${isPos ? "var(--green)" : "var(--red)"};">
              <span>${isPos ? "+" : "-"}€${formatNum(Math.abs(grp.netEur))}</span>
              <span style="font-size:10px; color:var(--text-dim);">▼</span>
            </div>
          </div>
          <div class="calendar-day-body">
            ${grp.items.map((it) => {
              const color = it.isIncome ? "var(--green)" : "var(--red)";
              const sign = it.isIncome ? "+" : "-";
              const amtHtml = it.srcType === "tr"
                ? `<div class="cal-item-primary-amt" style="color:${color}">${sign}€${formatNum(it.calculatedEur)}</div><div class="cal-item-secondary-amt">(-${esc(formatAmount(it.amount))})</div>`
                : `<div class="cal-item-primary-amt" style="color:${color}">${sign}${esc(formatAmount(it.amount))}</div>`;
              return `
                <div class="cal-item-row">
                  <div class="cal-item-left">
                    <div class="cal-item-tag-box"><span class="template-tag tag-${it.srcType}">${it.typeTag}</span></div>
                    <div class="cal-item-col">
                      <div class="cal-item-desc">${esc(it.merchant || "Açıklamasız")}</div>
                      <div class="cal-item-sub">${esc(it.card || (it.srcType === "tr" ? "TR Ödeme" : it.isIncome ? "Gelir" : "Diğer Gider"))}</div>
                    </div>
                  </div>
                  <div class="cal-item-right">${amtHtml}</div>
                </div>
              `;
            }).join("")}
          </div>
        </div>
      `;
    });
  }

  container.innerHTML = html;
  container.querySelectorAll("[data-cal-hdr]").forEach((h) => {
    h.onclick = () => h.nextElementSibling?.classList.toggle("open");
  });

  const bar = container.querySelector(`[data-rep-chips="${moduleType}"]`);
  bindFilterChipBar(bar, "data-rchip", filterSet, () => {
    renderGenericCalendarView(container, data, moduleType, filterSet, opts);
  });
}

/* =========================================================
   ANA AJANDA MODÜLÜ (#viewTimeline — 2.html İLE BİREBİR)
   ========================================================= */
function mountTimelineShell() {
  const root = document.getElementById("viewTimeline");
  if (!root || tlShellMounted) return;
  tlShellMounted = true;

  root.innerHTML = `
    <div style="background:var(--bg); padding-bottom:6px;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
        <div style="display:flex; align-items:center; gap:12px;">
          <label style="display:inline-flex; align-items:center; gap:5px; font-size:12px; font-weight:600; color:var(--text-dim); cursor:pointer;">
            <input type="checkbox" id="chkTimelineShowPaid" style="accent-color:var(--purple); width:15px; height:15px; cursor:pointer;">
            Ödenmişler
          </label>
          <label style="display:inline-flex; align-items:center; gap:5px; font-size:12px; font-weight:600; color:var(--text-dim); cursor:pointer;">
            <input type="checkbox" id="chkTimelineShowPast" style="accent-color:var(--purple); width:15px; height:15px; cursor:pointer;">
            Geçmiş
          </label>
          <label style="display:inline-flex; align-items:center; gap:5px; font-size:12px; font-weight:600; color:var(--text-dim); cursor:pointer;">
            <input type="checkbox" id="chkTimelineShowNext" style="accent-color:var(--purple); width:15px; height:15px; cursor:pointer;">
            Gelecek
          </label>
        </div>
        <button type="button" id="timeline-btn-toggle-all" style="background:transparent; border:none; color:var(--accent); font-size:12px; font-weight:700; cursor:pointer; padding:2px 0;">Tümünü Aç ▼</button>
      </div>
      <div class="filter-chip-bar" id="timelineFilterChipBar" style="margin-bottom:0; padding-bottom:4px;"></div>
    </div>
    <div id="timelineListContainer" style="overflow-y:auto; max-height:calc(100dvh - 155px - var(--sat) - var(--nav-h)); padding-top:6px; padding-bottom:28px; -webkit-overflow-scrolling:touch;"></div>
  `;

  document.getElementById("chkTimelineShowPaid").onchange = (e) => { tlShowPaid = e.target.checked; renderMainTimelineView(); };
  document.getElementById("chkTimelineShowPast").onchange = (e) => { tlShowPast = e.target.checked; renderMainTimelineView(); };
  document.getElementById("chkTimelineShowNext").onchange = (e) => { tlShowNext = e.target.checked; renderMainTimelineView(); };

  document.getElementById("timeline-btn-toggle-all").onclick = () => {
    toggleAllBodies(
      document.getElementById("timelineListContainer"),
      document.getElementById("timeline-btn-toggle-all")
    );
  };

  // Chip bar: tek dokunuş seç/kaldır, Tümü seçiliyken basılı tutunca (450ms) diğerlerini seç (hariç tut)
  bindFilterChipBar(
    document.getElementById("timelineFilterChipBar"),
    "data-tlchip",
    AppState.selectedFiltersTimeline,
    renderMainTimelineView
  );
}

export async function renderTimelineView(forceReload = false) {
  mountTimelineShell();
  document.getElementById("chkTimelineShowPaid").checked = tlShowPaid;
  document.getElementById("chkTimelineShowPast").checked = tlShowPast;
  document.getElementById("chkTimelineShowNext").checked = tlShowNext;

  const container = document.getElementById("timelineListContainer");
  if (forceReload) delete AppState.memoryCache["Mevcut Ay"];

  if (!AppState.memoryCache["Mevcut Ay"]) {
    container.innerHTML = `<div class="empty">Ajanda hazırlanıyor...</div>`;
    try {
      const d = await apiGet("getDashboardData", { sheet: "Mevcut Ay" });
      if (d) AppState.memoryCache["Mevcut Ay"] = d;
    } catch {
      container.innerHTML = `<div class="errbox">Mevcut ay verisi alınamadı.</div>`;
      return;
    }
  }

  renderMainTimelineView();

  // Arka planda Gelecek Ay ve en son Geçmiş Ay'ı sessizce önbelleğe al (2.html gibi)
  setTimeout(() => {
    if (!AppState.memoryCache["Gelecek Ay"]) {
      apiGet("getDashboardData", { sheet: "Gelecek Ay" })
        .then((d) => { if (d) AppState.memoryCache["Gelecek Ay"] = d; })
        .catch(() => {});
    }
    const pastMonths = (AppState.availableSheets || []).filter((s) => s !== "Mevcut Ay" && s !== "Gelecek Ay");
    const latestPast = pastMonths[0];
    if (latestPast && !AppState.memoryCache[latestPast]) {
      apiGet("getDashboardData", { sheet: latestPast })
        .then((d) => { if (d) AppState.memoryCache[latestPast] = d; })
        .catch(() => {});
    }
  }, 50);
}

function renderMainTimelineView() {
  const container = document.getElementById("timelineListContainer");
  const chipBar = document.getElementById("timelineFilterChipBar");
  const toggleBtn = document.getElementById("timeline-btn-toggle-all");
  if (!container || !chipBar) return;

  const curData = AppState.memoryCache["Mevcut Ay"];
  const nextData = AppState.memoryCache["Gelecek Ay"];
  const pastMonths = (AppState.availableSheets || []).filter((s) => s !== "Mevcut Ay" && s !== "Gelecek Ay");
  const latestPastSheet = pastMonths[0] || null;
  const pastData = tlShowPast && latestPastSheet ? AppState.memoryCache[latestPastSheet] : null;

  if (tlShowPast && latestPastSheet && !AppState.memoryCache[latestPastSheet]) {
    apiGet("getDashboardData", { sheet: latestPastSheet })
      .then((d) => { if (d) { AppState.memoryCache[latestPastSheet] = d; renderMainTimelineView(); } })
      .catch(() => {});
  }
  if (tlShowNext && !AppState.memoryCache["Gelecek Ay"]) {
    apiGet("getDashboardData", { sheet: "Gelecek Ay" })
      .then((d) => { if (d) { AppState.memoryCache["Gelecek Ay"] = d; renderMainTimelineView(); } })
      .catch(() => {});
  }

  if (!curData) {
    container.innerHTML = `<div class="empty" style="color:var(--red);">Mevcut ay verisi bulunamadı.</div>`;
    return;
  }

  const now = new Date();
  const currentMonthLabel = `${now.getFullYear()} ${TR_MONTH_NAMES[now.getMonth()]}`;
  const nextMonthDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const nextMonthLabel = `${nextMonthDate.getFullYear()} ${TR_MONTH_NAMES[nextMonthDate.getMonth()]}`;

  function collectItems(dataObj, tag) {
    const items = [];
    if (!dataObj) return items;

    if (tlShowPaid) {
      (dataObj.cardItems || []).forEach((it) => {
        items.push({ ...it, srcType: "card", typeTag: "KART", isIncome: false, filterCategory: "card", filterAccount: "card", monthTag: tag });
      });
    }
    (dataObj.manualItems || []).forEach((it) => {
      const isPending = !it.date || String(it.date).trim() === "";
      if (!tlShowPaid && !isPending) return;
      const acc = String(it.card || "").toLowerCase().trim();
      let filterAcc = "other";
      if (acc.includes("sparkasse")) filterAcc = "sparkasse";
      else if (acc.includes("n26")) filterAcc = "n26";
      else if (acc.includes("c24")) filterAcc = "c24";
      else if (acc.includes("nakit") || acc.includes("bar")) filterAcc = "nakit";
      items.push({ ...it, srcType: "manual", typeTag: "HESAP", isIncome: false, filterCategory: "manual", filterAccount: filterAcc, monthTag: tag });
    });
    (dataObj.trItems || []).forEach((it) => {
      const isPending = !it.date || String(it.date).trim() === "";
      if (!tlShowPaid && !isPending) return;
      items.push({
        ...it,
        srcType: "tr",
        typeTag: "TR KART",
        isIncome: false,
        eurVal: parseAmountToNum(it.eurAmount || 0),
        tryVal: parseAmountToNum(it.amount || 0),
        filterCategory: "tr",
        filterAccount: "tr",
        monthTag: tag
      });
    });
    (dataObj.incomeItems || []).forEach((it) => {
      const isPending = !it.date || String(it.date).trim() === "";
      if (!tlShowPaid && !isPending) return;
      items.push({ ...it, srcType: "income", typeTag: "GELİR", isIncome: true, filterCategory: "income", filterAccount: "income", monthTag: tag });
    });
    return items;
  }

  const allRaw = [
    ...(tlShowPast ? collectItems(pastData, "past") : []),
    ...collectItems(curData, "cur"),
    ...(tlShowNext ? collectItems(nextData, "next") : [])
  ];

  const activeKeys = new Set(allRaw.map((it) => it.filterAccount));
  let chipsHtml = `<div class="filter-chip ${AppState.selectedFiltersTimeline.size === 0 ? "active" : ""}" data-tlchip="ALL">Tümü</div>`;
  Object.keys(FILTER_METADATA).forEach((k) => {
    if (activeKeys.has(k)) {
      const isAct = AppState.selectedFiltersTimeline.has(k);
      chipsHtml += `<div class="filter-chip ${isAct ? "active" : ""}" data-tlchip="${k}">${FILTER_METADATA[k]}</div>`;
    }
  });
  chipBar.innerHTML = chipsHtml;

  const filtered = allRaw.filter((it) => {
    if (AppState.selectedFiltersTimeline.size === 0) return true;
    return AppState.selectedFiltersTimeline.has(it.filterAccount) || AppState.selectedFiltersTimeline.has(it.filterCategory);
  });

  const initStats = () => ({
    totalExpenseEUR: 0,
    totalIncomeEUR: 0,
    hasExpenses: false,
    accounts: { sparkasse: 0, n26: 0, c24: 0, nakit: 0, trEUR: 0, trTRY: 0, card: 0, income: 0, other: 0 }
  });

  const pastGroups = {};
  const curGroups = {};
  const nextGroups = {};
  const statsPast = initStats();
  const statsCur = initStats();
  const statsNext = initStats();

  filtered.forEach((it) => {
    const dInfo = extractDayAndDateInfo(it, it.monthTag);
    if (!dInfo) return;
    const targetDict = it.monthTag === "past" ? pastGroups : it.monthTag === "next" ? nextGroups : curGroups;
    const targetStats = it.monthTag === "past" ? statsPast : it.monthTag === "next" ? statsNext : statsCur;
    const dayKey = dInfo.timestamp;

    if (!targetDict[dayKey]) {
      targetDict[dayKey] = {
        timestamp: dInfo.timestamp,
        dayNum: dInfo.dayNum,
        dayStr: dInfo.dayStr,
        dayName: dInfo.dayName,
        monthName: dInfo.monthName,
        netEur: 0,
        hasExpense: false,
        items: []
      };
    }

    const numAmt = it.srcType === "tr" ? (it.eurVal || 0) : parseAmountToNum(it.amount);
    if (it.isIncome) {
      targetDict[dayKey].netEur += numAmt;
      targetStats.totalIncomeEUR += numAmt;
      targetStats.accounts.income += numAmt;
    } else {
      targetDict[dayKey].netEur -= numAmt;
      targetDict[dayKey].hasExpense = true;
      targetStats.hasExpenses = true;
      targetStats.totalExpenseEUR += numAmt;
      if (it.filterAccount === "sparkasse") targetStats.accounts.sparkasse += numAmt;
      else if (it.filterAccount === "n26") targetStats.accounts.n26 += numAmt;
      else if (it.filterAccount === "c24") targetStats.accounts.c24 += numAmt;
      else if (it.filterAccount === "nakit") targetStats.accounts.nakit += numAmt;
      else if (it.filterAccount === "tr") {
        targetStats.accounts.trEUR += numAmt;
        targetStats.accounts.trTRY += (it.tryVal || parseAmountToNum(it.amount));
      } else if (it.filterAccount === "card") targetStats.accounts.card += numAmt;
      else targetStats.accounts.other += numAmt;
    }
    targetDict[dayKey].items.push({ ...it, calculatedEur: numAmt });
  });

  const isOnlyTR = AppState.selectedFiltersTimeline.size === 1 && AppState.selectedFiltersTimeline.has("tr");

  function renderGroupList(groupsDict, prefix) {
    const sorted = Object.values(groupsDict).sort((a, b) => a.timestamp - b.timestamp);
    let out = "";
    sorted.forEach((grp, idx) => {
      const bodyId = `main-timeline-cal-day-body-${prefix}-${idx}`;
      const isNetPos = grp.netEur > 0 || (grp.netEur === 0 && !grp.hasExpense);
      const sign = isNetPos ? "+" : "-";
      const formattedTot = `€${formatNum(Math.abs(grp.netEur))}`;
      const color = isNetPos ? "var(--green)" : "var(--red)";

      let hasCard = false, hasManual = false, hasTR = false, hasIncome = false, dayTrTryTotal = 0;
      grp.items.forEach((it) => {
        if (it.srcType === "card") hasCard = true;
        else if (it.srcType === "manual") hasManual = true;
        else if (it.srcType === "tr") {
          hasTR = true;
          if (isOnlyTR) dayTrTryTotal += (it.tryVal || parseAmountToNum(it.amount));
        } else if (it.srcType === "income") hasIncome = true;
      });

      const dayTrSubHtml = (isOnlyTR && dayTrTryTotal > 0)
        ? `<span style="font-size:11px; font-weight:normal; color:var(--text-dim); margin-right:5px;">(-₺${formatNum(dayTrTryTotal)})</span>`
        : "";

      const verticalDotsHtml = `
        <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; gap:2.5px; width:7px; margin-right:8px; opacity:0.7;">
          <span style="width:5px; height:5px; border-radius:50%; background:var(--accent); ${hasCard ? "" : "visibility:hidden;"}"></span>
          <span style="width:5px; height:5px; border-radius:50%; background:var(--orange); ${hasManual ? "" : "visibility:hidden;"}"></span>
          <span style="width:5px; height:5px; border-radius:50%; background:var(--purple); ${hasTR ? "" : "visibility:hidden;"}"></span>
          <span style="width:5px; height:5px; border-radius:50%; background:var(--green); ${hasIncome ? "" : "visibility:hidden;"}"></span>
        </div>
      `;

      out += `
        <div class="calendar-timeline-card">
          <div class="calendar-day-header" data-day-toggle="${bodyId}">
            <div class="calendar-day-badge" style="display:flex; align-items:center;">
              ${verticalDotsHtml}
              <span class="calendar-day-num">${grp.dayStr}</span>
              <span class="calendar-day-name">(${grp.dayName})</span>
            </div>
            <div class="calendar-day-total" style="color:${color}; display:flex; align-items:center;">
              ${dayTrSubHtml}
              <span>${sign}${formattedTot}</span>
              <span style="font-size:10px; color:var(--text-dim); margin-left:4px;">▼</span>
            </div>
          </div>
          <div class="calendar-day-body" id="${bodyId}">
            ${grp.items.map((it) => {
              const itemColor = it.isIncome ? "var(--green)" : "var(--red)";
              const itemSign = it.isIncome ? "+" : "-";
              const itemAccount = it.card || (it.srcType === "tr" ? "TR Ödeme" : it.isIncome ? "Gelir" : "Diğer Gider");
              const amountsHtml = it.srcType === "tr"
                ? `<div class="cal-item-primary-amt" style="color:${itemColor}">${itemSign}€${formatNum(it.calculatedEur)}</div><div class="cal-item-secondary-amt">(-${esc(formatAmount(it.amount))})</div>`
                : `<div class="cal-item-primary-amt" style="color:${itemColor}">${itemSign}${esc(formatAmount(it.amount))}</div>`;
              return `
                <div class="cal-item-row">
                  <div class="cal-item-left">
                    <div class="cal-item-tag-box"><span class="template-tag tag-${it.srcType}">${it.typeTag}</span></div>
                    <div class="cal-item-col">
                      <div class="cal-item-desc">${esc(it.merchant || "Açıklamasız")}</div>
                      <div class="cal-item-sub">${esc(itemAccount)}</div>
                    </div>
                  </div>
                  <div class="cal-item-right">${amountsHtml}</div>
                </div>
              `;
            }).join("")}
          </div>
        </div>
      `;
    });
    return out;
  }

  function generateMonthSummaryCard(title, stats) {
    const net = stats.totalIncomeEUR - stats.totalExpenseEUR;
    const isNetPos = net > 0 || (net === 0 && !stats.hasExpenses);
    const netSign = isNetPos ? "+" : "-";
    const netColor = isNetPos ? "var(--green)" : "var(--red)";
    const acc = stats.accounts;

    const addLine = (name, eurVal, tryVal = 0, isInc = false) => {
      const eurFormatted = tryVal > 0
        ? (eurVal > 0 ? `-€${formatNum(eurVal)}` : `-€0,00`)
        : (isInc ? `+€${formatNum(eurVal)}` : `-€${formatNum(eurVal)}`);
      const color = isInc ? "var(--green)" : "var(--red)";
      const labelHtml = tryVal > 0
        ? `<div style="display:flex; align-items:center; gap:4px; white-space:nowrap;"><span style="color:var(--text-dim);">${name}:</span><span style="color:var(--text-dim); font-size:10px; font-weight:normal;">(-₺${formatNum(tryVal)})</span></div>`
        : `<span style="color:var(--text-dim); white-space:nowrap;">${name}:</span>`;
      return `<div style="display:flex; justify-content:space-between; align-items:center; font-size:11px; margin-top:3px; gap:16px;">${labelHtml}<b style="color:${color}; font-variant-numeric:tabular-nums; text-align:right;">${eurFormatted}</b></div>`;
    };

    let lines = "";
    if (acc.sparkasse > 0) lines += addLine("Sparkasse", acc.sparkasse);
    if (acc.n26 > 0) lines += addLine("N26", acc.n26);
    if (acc.c24 > 0) lines += addLine("C24", acc.c24);
    if (acc.nakit > 0) lines += addLine("Nakit", acc.nakit);
    if (acc.trTRY > 0 || acc.trEUR > 0) lines += addLine("TR", acc.trEUR, acc.trTRY);
    if (acc.card > 0) lines += addLine("Kart", acc.card);
    if (acc.income > 0) lines += addLine("Gelir", acc.income, 0, true);
    if (acc.other > 0) lines += addLine("Diğer", acc.other);

    return `
      <div class="calendar-summary-bottom-card" style="display:flex; flex-direction:column; margin-top:10px; margin-bottom:14px; padding:12px 14px;">
        <div style="display:flex; justify-content:space-between; align-items:center; width:100%;">
          <span style="font-size:13px; color:var(--accent); font-weight:700;">${esc(title)}</span>
          <span style="font-size:16px; font-weight:800; color:${netColor}; font-variant-numeric:tabular-nums;">${netSign}€${formatNum(Math.abs(net))}</span>
        </div>
        <div style="align-self:flex-end; min-width:180px; margin-top:6px;">
          ${lines || `<span style="font-size:11px; color:var(--text-dim); display:block; text-align:right;">Kayıt bulunamadı</span>`}
        </div>
      </div>
    `;
  }

  const divider = (label) => `
    <div style="display:flex; align-items:center; justify-content:center; gap:10px; margin:14px 0 18px 0; padding:4px 0;">
      <div style="flex:1; height:1px; background:var(--border);"></div>
      <span style="font-size:15px; font-weight:700; color:var(--border); letter-spacing:0.5px; white-space:nowrap; text-transform:uppercase;">${esc(label)}</span>
      <div style="flex:1; height:1px; background:var(--border);"></div>
    </div>
  `;

  let html = "";
  const pastHtml = tlShowPast && pastData ? renderGroupList(pastGroups, "past") : "";
  const curHtml = renderGroupList(curGroups, "cur");
  const nextHtml = tlShowNext && nextData ? renderGroupList(nextGroups, "next") : "";

  if (!pastHtml && !curHtml && !nextHtml) {
    html = `<div class="empty">Filtreye uygun kayıt bulunamadı.</div>`;
  } else {
    if (tlShowPast && pastHtml) {
      html += divider(`Geçmiş Ay (${latestPastSheet})`);
      html += pastHtml;
      html += generateMonthSummaryCard("Geçmiş Ay Toplamı:", statsPast);
    }
    html += `<div id="timelineCurrentMonthAnchor"></div>`;
    if (tlShowPast && pastHtml && curHtml) {
      html += divider(`Mevcut Ay (${currentMonthLabel})`);
    }
    if (curHtml) {
      html += curHtml;
      html += generateMonthSummaryCard("Mevcut Ay Toplamı:", statsCur);
    }
    if (tlShowNext && nextHtml) {
      html += divider(`Gelecek Ay (${nextMonthLabel})`);
      html += nextHtml;
      html += generateMonthSummaryCard("Gelecek Ay Toplamı:", statsNext);
    }
  }

  container.innerHTML = html;
  updateToggleAllButtonState(container, toggleBtn);

  container.querySelectorAll("[data-day-toggle]").forEach((hdr) => {
    hdr.onclick = () => {
      const body = document.getElementById(hdr.getAttribute("data-day-toggle"));
      if (body) body.classList.toggle("open");
      updateToggleAllButtonState(container, toggleBtn);
    };
  });

  if (tlShowPast && pastHtml) {
    setTimeout(() => {
      const anchor = document.getElementById("timelineCurrentMonthAnchor");
      if (anchor && container) {
        container.scrollTop = anchor.offsetTop - container.offsetTop;
      }
    }, 30);
  }
}
