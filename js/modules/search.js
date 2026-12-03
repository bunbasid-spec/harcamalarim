import { apiGet } from "../api.js";
import { AppState } from "../state.js";
import { esc, parseAmountToNum, formatNum, formatAmount, parseDateToTimestamp } from "../format.js";
import { openModal, closeModal } from "../ui.js";
import { getMonthInfo, getOrderedSheets } from "./budget.js";

let activeCatFilter = "all"; // all | card | manual | tr | income
let searchQuery = "";
let isIndexing = false;
let indexedCount = 0;
let totalSheetsCount = 0;
let onJumpCallback = null;

export function setSearchCallbacks({ onJump }) {
  onJumpCallback = onJump;
}

async function ensureAllSheetsLoaded() {
  if (isIndexing) return;
  const sheets = getOrderedSheets();
  totalSheetsCount = sheets.length;
  const missing = sheets.filter((s) => !AppState.memoryCache[s]);
  indexedCount = sheets.length - missing.length;
  updateSearchStatus();

  if (!missing.length) return;
  isIndexing = true;
  updateSearchStatus();

  try {
    const BATCH = 3;
    for (let i = 0; i < missing.length; i += BATCH) {
      if (!document.getElementById("modalGlobalSearch")?.classList.contains("open")) {
        break;
      }
      const chunk = missing.slice(i, i + BATCH);
      await Promise.all(
        chunk.map((sheet) =>
          apiGet("getDashboardData", { sheet })
            .then((d) => {
              if (d) AppState.memoryCache[sheet] = d;
            })
            .catch(() => {})
            .finally(() => {
              indexedCount++;
              updateSearchStatus();
            })
        )
      );
      if (searchQuery.trim().length > 0) renderSearchResults();
    }
  } finally {
    isIndexing = false;
    updateSearchStatus();
    if (searchQuery.trim().length > 0) renderSearchResults();
  }
}

function updateSearchStatus() {
  const el = document.getElementById("gsStatusText");
  if (!el) return;
  if (isIndexing) {
    el.textContent = `Aylar taranıyor (${indexedCount}/${totalSheetsCount})...`;
  } else {
    el.textContent = `${indexedCount}/${totalSheetsCount} ay hazır`;
  }
}

function collectMatches(q) {
  const sheets = getOrderedSheets();
  const matches = [];
  const lowerQ = q.toLocaleLowerCase("tr-TR");

  const typeMeta = [
    { key: "cardItems", type: "card", tag: "KART", tagCls: "tag-card", isInc: false },
    { key: "manualItems", type: "manual", tag: "HESAP", tagCls: "tag-manual", isInc: false },
    { key: "trItems", type: "tr", tag: "TR KART", tagCls: "tag-tr", isInc: false },
    { key: "incomeItems", type: "income", tag: "GELİR", tagCls: "tag-income", isInc: true }
  ];

  sheets.forEach((sheet) => {
    const d = AppState.memoryCache[sheet];
    if (!d) return;
    const mLabel = getMonthInfo(sheet).label;

    typeMeta.forEach((meta) => {
      (d[meta.key] || []).forEach((it) => {
        const hay = `${it.merchant || ""} ${it.card || ""} ${it.amount || ""} ${it.eurAmount || ""} ${it.date || ""} ${it.rate || ""}`
          .toLocaleLowerCase("tr-TR");
        if (!hay.includes(lowerQ)) return;

        const eurVal = meta.type === "tr"
          ? parseAmountToNum(it.eurAmount || 0)
          : parseAmountToNum(it.amount || 0);

        matches.push({
          sheet,
          monthLabel: mLabel,
          type: meta.type,
          tag: meta.tag,
          tagCls: meta.tagCls,
          isInc: meta.isInc,
          item: it,
          eurVal,
          ts: parseDateToTimestamp(it.date, false)
        });
      });
    });
  });

  return matches;
}

function renderSearchResults() {
  const listEl = document.getElementById("gsResultsList");
  const summaryEl = document.getElementById("gsSummaryBar");
  const chipsEl = document.getElementById("gsFilterChips");
  if (!listEl || !summaryEl || !chipsEl) return;

  const q = searchQuery.trim();
  if (!q) {
    chipsEl.innerHTML = "";
    summaryEl.style.display = "none";
    listEl.innerHTML = `<div class="empty">Aramak istediğiniz kelimeyi veya tutarı yazın.<br><span style="font-size:12px; opacity:0.75;">Tüm geçmiş aylar, Kart, Diğer, TR ve Gelir kayıtları taranır.</span></div>`;
    return;
  }

  const allMatches = collectMatches(q);

  const counts = { all: allMatches.length, card: 0, manual: 0, tr: 0, income: 0 };
  allMatches.forEach((m) => { counts[m.type]++; });

  const chipDefs = [
    { k: "all", label: `Tümü (${counts.all})` },
    { k: "card", label: `Kart (${counts.card})` },
    { k: "manual", label: `Diğer (${counts.manual})` },
    { k: "tr", label: `TR (${counts.tr})` },
    { k: "income", label: `Gelir (${counts.income})` }
  ];
  chipsEl.innerHTML = chipDefs.map((c) =>
    `<button type="button" class="chip${activeCatFilter === c.k ? " on" : ""}" data-gs-cat="${c.k}">${c.label}</button>`
  ).join("");

  const filtered = activeCatFilter === "all"
    ? allMatches
    : allMatches.filter((m) => m.type === activeCatFilter);

  if (!filtered.length) {
    summaryEl.style.display = "none";
    listEl.innerHTML = `<div class="empty">"${esc(q)}" için eşleşen kayıt bulunamadı.</div>`;
    return;
  }

  let expSum = 0;
  let incSum = 0;
  filtered.forEach((m) => {
    if (m.isInc) incSum += m.eurVal;
    else expSum += m.eurVal;
  });

  summaryEl.style.display = "flex";
  let sumText = "";
  if (expSum > 0 && incSum > 0) {
    sumText = `<span style="color:var(--green);">+€${formatNum(incSum)}</span> / <span style="color:var(--red);">-€${formatNum(expSum)}</span>`;
  } else if (incSum > 0) {
    sumText = `<span style="color:var(--green);">+€${formatNum(incSum)}</span>`;
  } else {
    sumText = `<span style="color:var(--red);">-€${formatNum(expSum)}</span>`;
  }
  summaryEl.innerHTML = `<span>${filtered.length} kayıt bulundu</span><b>${sumText}</b>`;

  // Yeniden eskiye sırala
  filtered.sort((a, b) => b.ts - a.ts);

  const maxShown = filtered.slice(0, 120);
  listEl.innerHTML = maxShown.map((m) => {
    const it = m.item;
    const isPend = !it.date || String(it.date).trim() === "";
    const color = m.isInc ? "var(--green)" : "var(--red)";
    const sign = m.isInc ? "+" : "-";
    const primaryAmt = m.type === "tr" && it.eurAmount
      ? `${sign}${esc(formatAmount(it.eurAmount))}`
      : `${sign}${esc(formatAmount(it.amount))}`;
    const subAmt = m.type === "tr" ? `<div class="sub-eur">${esc(formatAmount(it.amount))}</div>` : "";
    const subLine = `${esc(m.monthLabel)} • ${isPend ? '<span style="color:var(--orange);">Bekliyor</span>' : esc(it.date)}${it.card ? " • " + esc(it.card) : ""}`;

    return `
      <div class="item-card" data-gs-jump-sheet="${esc(m.sheet)}" data-gs-jump-type="${esc(m.type)}" style="margin-bottom:8px;">
        <div class="item-left">
          <div class="name" style="display:flex; align-items:center; flex-wrap:wrap; gap:4px;">
            <span class="template-tag ${m.tagCls}" style="margin-right:2px;">${m.tag}</span>
            <span>${esc(it.merchant || "Açıklamasız")}</span>
          </div>
          <div class="sub">${subLine}</div>
        </div>
        <div class="item-right" style="color:${color};">
          ${primaryAmt}
          ${subAmt}
        </div>
      </div>
    `;
  }).join("") + (filtered.length > 120 ? `<div class="empty" style="padding:12px;">İlk 120 sonuç gösteriliyor (${filtered.length} kayıt).</div>` : "");
}

export function openGlobalSearchModal() {
  activeCatFilter = "all";
  openModal("modalGlobalSearch");
  renderSearchResults();
  ensureAllSheetsLoaded();
  setTimeout(() => document.getElementById("gsInput")?.focus(), 80);
}

export function initGlobalSearchModule() {
  const input = document.getElementById("gsInput");
  const clearBtn = document.getElementById("gsClearBtn");
  const chipsEl = document.getElementById("gsFilterChips");
  const listEl = document.getElementById("gsResultsList");

  if (input) {
    input.addEventListener("input", (e) => {
      searchQuery = e.target.value;
      if (clearBtn) clearBtn.style.display = searchQuery ? "flex" : "none";
      renderSearchResults();
    });
  }

  if (clearBtn) {
    clearBtn.onclick = () => {
      searchQuery = "";
      if (input) { input.value = ""; input.focus(); }
      clearBtn.style.display = "none";
      renderSearchResults();
    };
  }

  if (chipsEl) {
    chipsEl.onclick = (e) => {
      const b = e.target.closest("[data-gs-cat]");
      if (!b) return;
      activeCatFilter = b.getAttribute("data-gs-cat");
      renderSearchResults();
    };
  }

  if (listEl) {
    listEl.onclick = (e) => {
      const card = e.target.closest("[data-gs-jump-sheet]");
      if (!card) return;
      const sheet = card.getAttribute("data-gs-jump-sheet");
      const type = card.getAttribute("data-gs-jump-type");
      closeModal("modalGlobalSearch");
      if (onJumpCallback) onJumpCallback(sheet, type);
    };
  }
}
