import { apiGet, apiPost } from "../api.js";
import { AppState } from "../state.js";
import { esc, parseAmountToNum, formatNum } from "../format.js";
import { showToast, openCenterModal, closeCenterModal } from "../ui.js";
import { renderGenericCalendarView } from "./timeline.js";

let activePanel = "ctrl"; // ctrl | past | liq
let ctrlSubTab = "kalan"; // odenen | all | kalan
let ctrlView = "summary"; // summary | calendar | plan
let pastView = "summary"; // summary | calendar
let liqView = "summary";  // summary | calendar | plan
let selectedPastSheet = null;
let isLiqSummaryTRYView = false;
let onNavigateToMonth = null;

export function setReportsCallbacks({ onGoToBudgetMonth }) {
  onNavigateToMonth = onGoToBudgetMonth;
}

const R_ICONS = {
  card: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18"/>',
  bank: '<path d="M3 21h18"/><path d="M3 10h18"/><path d="M5 6l7-3l7 3"/><path d="M4 10v11"/><path d="M20 10v11"/><path d="M8 14v3"/><path d="M12 14v3"/><path d="M16 14v3"/>',
  cash: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M11.5 3a17 17 0 0 0 0 18M12.5 3a17 17 0 0 1 0 18"/>',
  wallet: '<path d="M17 8v-3a1 1 0 0 0 -1 -1h-10a2 2 0 0 0 0 4h12a1 1 0 0 1 1 1v3m0 4v3a1 1 0 0 1 -1 1h-12a2 2 0 0 1 -2 -2v-12"/><path d="M20 12v4h-4a2 2 0 0 1 0 -4h4"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 14l4-4 3 3 5-5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m9 12 2 2 4-4"/>'
};

function rIcon(name, color = "currentColor", size = 14) {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px; margin-right:5px; flex-shrink:0;" aria-hidden="true">${R_ICONS[name] || ""}</svg>`;
}

async function ensureSheetData(sheet) {
  if (AppState.memoryCache[sheet]) return AppState.memoryCache[sheet];
  const d = await apiGet("getDashboardData", { sheet });
  if (d) AppState.memoryCache[sheet] = d;
  return d;
}

export async function renderReportsView(forceReload = false) {
  const root = document.getElementById("viewReports");
  if (!root) return;

  if (forceReload) {
    if (activePanel === "past") {
      const pastSheets = AppState.availableSheets.filter((s) => s !== "Mevcut Ay" && s !== "Gelecek Ay");
      const target = (selectedPastSheet && pastSheets.includes(selectedPastSheet)) ? selectedPastSheet : (pastSheets[0] || null);
      if (target) delete AppState.memoryCache[target];
    } else {
      delete AppState.memoryCache["Mevcut Ay"];
      if (activePanel === "liq") delete AppState.memoryCache["Gelecek Ay"];
    }
  }

  const showSend = activePanel === "ctrl";
  root.innerHTML = `
    <div class="rep-head">
      <h2 class="rep-title">Raporlar</h2>
      <button type="button" id="btnRepSend" class="rep-send" style="visibility:${showSend ? "visible" : "hidden"}; pointer-events:${showSend ? "auto" : "none"};" aria-label="Listeyi Telegram'a gönder">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14l11 -11"/><path d="M21 3l-6.5 18a.55 .55 0 0 1 -1 0l-3.5 -7l-7 -3.5a.55 .55 0 0 1 0 -1l18 -6.5"/></svg>
        <span>Gönder</span>
      </button>
    </div>

    <div class="rep-tabs">
      <button type="button" class="rep-tab-btn${activePanel === "ctrl" ? " active" : ""}" data-rpanel="ctrl">Ay İçi Kontrol</button>
      <button type="button" class="rep-tab-btn${activePanel === "past" ? " active" : ""}" data-rpanel="past">Geçmiş Ay</button>
      <button type="button" class="rep-tab-btn${activePanel === "liq" ? " active" : ""}" data-rpanel="liq">Likidite</button>
    </div>

    <div id="repPanelBody"><div class="empty">Yükleniyor...</div></div>
  `;

  root.querySelectorAll("[data-rpanel]").forEach((b) => {
    b.onclick = () => {
      activePanel = b.getAttribute("data-rpanel");
      renderReportsView();
    };
  });

  const tgBtn = document.getElementById("btnRepSend");
  if (tgBtn) tgBtn.onclick = openTelegramChooser;

  const body = document.getElementById("repPanelBody");
  if (activePanel === "ctrl") await renderControlPanel(body);
  else if (activePanel === "past") await renderPastPanel(body);
  else await renderLiquidityPanel(body);
}

/* =========================================================
   1. AY İÇİ KONTROL (OLD\2_cld İLE BİREBİR)
   ========================================================= */
async function renderControlPanel(body) {
  try {
    const data = await ensureSheetData("Mevcut Ay");
    const isOdenen = ctrlSubTab === "odenen";
    const isAll = ctrlSubTab === "all";
    const isKalan = ctrlSubTab === "kalan";

    const targetCardLimit = parseAmountToNum(data.cardLimit || 0);
    const spentCardTotal = parseAmountToNum(data.cardTotal || 0);
    const remCard = Math.max(0, targetCardLimit - spentCardTotal);
    const paidCard = spentCardTotal;

    let remSparkasse = 0, remN26 = 0, remNakit = 0, remC24 = 0, remOtherManual = 0, totalRemManual = 0;
    let paidSparkasse = 0, paidN26 = 0, paidNakit = 0, paidC24 = 0, paidOtherManual = 0, totalPaidManual = 0;
    const pendingManualItems = [];
    const paidManualItems = [];

    (data.manualItems || []).forEach((item) => {
      const amt = parseAmountToNum(item.amount);
      const acc = String(item.card || "").toLowerCase().trim();
      const isPending = !item.date || String(item.date).trim() === "";
      if (isPending) {
        totalRemManual += amt;
        if (acc.includes("sparkasse")) remSparkasse += amt;
        else if (acc.includes("n26")) remN26 += amt;
        else if (acc.includes("nakit") || acc.includes("bar")) remNakit += amt;
        else if (acc.includes("c24")) remC24 += amt;
        else remOtherManual += amt;
        pendingManualItems.push(item);
      } else {
        totalPaidManual += amt;
        if (acc.includes("sparkasse")) paidSparkasse += amt;
        else if (acc.includes("n26")) paidN26 += amt;
        else if (acc.includes("nakit") || acc.includes("bar")) paidNakit += amt;
        else if (acc.includes("c24")) paidC24 += amt;
        else paidOtherManual += amt;
        if (amt > 0) paidManualItems.push(item);
      }
    });

    let remWorldEkoTRY = 0, remEnparaTRY = 0, remFreeTRY = 0, remOtherTRY = 0;
    let totalRemTrTRY = 0, totalRemTrEUR = 0;
    let paidWorldEkoTRY = 0, paidEnparaTRY = 0, paidFreeTRY = 0, paidOtherTRY = 0;
    let totalPaidTrTRY = 0, totalPaidTrEUR = 0;
    let totalTrTRYAll = 0, totalTrEURAll = 0, trRateEUR = 0;
    const pendingTrItems = [];
    const paidTrItems = [];

    (data.trItems || []).forEach((item) => {
      const amtTRY = parseAmountToNum(item.amount);
      const amtEUR = parseAmountToNum(item.eurAmount || 0);
      const name = String(item.merchant || "").toLowerCase().trim();
      const isPending = !item.date || String(item.date).trim() === "";
      totalTrTRYAll += amtTRY;
      totalTrEURAll += amtEUR;
      const isWorld = name.includes("world") || name.includes("eko");
      const isEnpara = name.includes("enpara");
      const isFree = name.includes("free") || name.includes("bonus");
      if (isPending) {
        totalRemTrTRY += amtTRY;
        totalRemTrEUR += amtEUR;
        if (isWorld) remWorldEkoTRY += amtTRY;
        else if (isEnpara) remEnparaTRY += amtTRY;
        else if (isFree) remFreeTRY += amtTRY;
        else remOtherTRY += amtTRY;
        pendingTrItems.push(item);
      } else {
        totalPaidTrTRY += amtTRY;
        totalPaidTrEUR += amtEUR;
        if (isWorld) paidWorldEkoTRY += amtTRY;
        else if (isEnpara) paidEnparaTRY += amtTRY;
        else if (isFree) paidFreeTRY += amtTRY;
        else paidOtherTRY += amtTRY;
        if (amtTRY > 0) paidTrItems.push(item);
      }
    });
    if (totalTrTRYAll > 0 && totalTrEURAll > 0) trRateEUR = totalTrEURAll / totalTrTRYAll;

    const countKalan = pendingManualItems.length + pendingTrItems.length;
    const countOdenen = paidManualItems.length + paidTrItems.length;
    const countAll = countOdenen + countKalan;

    body.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; gap:8px; min-height:36px;">
        <span style="font-size:13px; font-weight:700; color:var(--text-dim);">Mevcut Ay</span>
        <div class="mini-view-switcher three-way">
          <button type="button" class="mini-view-btn${ctrlView === "summary" ? " active" : ""}" data-cv="summary">Özet</button>
          <button type="button" class="mini-view-btn${ctrlView === "calendar" ? " active" : ""}" data-cv="calendar">Ajanda</button>
          <button type="button" class="mini-view-btn${ctrlView === "plan" ? " active" : ""}" data-cv="plan">Plan</button>
        </div>
      </div>

      <div style="display:flex; background:rgba(255,255,255,0.06); padding:3px; border-radius:10px; gap:4px; margin-bottom:12px;">
        <button type="button" data-csub="odenen" style="flex:1; border:none; padding:8px 0; border-radius:7px; font-weight:700; font-size:12px; cursor:pointer; background:${isOdenen ? "var(--green)" : "transparent"}; color:${isOdenen ? "#000" : "var(--text-dim)"};">Ödenenler (${countOdenen})</button>
        <button type="button" data-csub="all" style="flex:0.45; max-width:55px; border:none; padding:8px 0; border-radius:7px; font-weight:700; font-size:12px; cursor:pointer; background:${isAll ? "var(--orange)" : "transparent"}; color:${isAll ? "#000" : "var(--text-dim)"};">(${countAll})</button>
        <button type="button" data-csub="kalan" style="flex:1; border:none; padding:8px 0; border-radius:7px; font-weight:700; font-size:12px; cursor:pointer; background:${isKalan ? "var(--red)" : "transparent"}; color:${isKalan ? "#fff" : "var(--text-dim)"};">Kalanlar (${countKalan})</button>
      </div>

      <div id="ctrlInnerBody"></div>
    `;

    body.querySelectorAll("[data-cv]").forEach((b) => {
      b.onclick = () => { ctrlView = b.getAttribute("data-cv"); renderControlPanel(body); };
    });
    body.querySelectorAll("[data-csub]").forEach((b) => {
      b.onclick = () => { ctrlSubTab = b.getAttribute("data-csub"); renderControlPanel(body); };
    });

    const inner = document.getElementById("ctrlInnerBody");
    if (ctrlView === "calendar") {
      const flowText = isAll ? "Tüm ödeme akışı:" : (isOdenen ? "Tamamlanan ödemeler:" : "Beklenen ödeme akışı:");
      renderGenericCalendarView(inner, data, "ctrl", AppState.selectedFiltersCtrl, {
        onlyPending: !isOdenen && !isAll,
        flowTitle: flowText
      });
      return;
    }

    const totalKalan = remCard + totalRemManual + totalRemTrEUR;
    const totalOdenen = paidCard + totalPaidManual + totalPaidTrEUR;
    const grandBudget = totalOdenen + totalKalan;
    const pctPaid = grandBudget > 0 ? Math.round((totalOdenen / grandBudget) * 100) : 0;
    const pctRem = grandBudget > 0 ? (100 - pctPaid) : 0;

    if (ctrlView === "summary") {
      let html = "";
      if (isAll) {
        html += `
          <div class="liq-section-title">${rIcon("card", "var(--accent)")}Kart Harcama (€${formatNum(targetCardLimit)})</div>
          <div class="liq-card" style="border-left:4px solid var(--accent);">
            <div class="liq-row"><span>Kart Harcanan</span><span style="font-weight:600; color:var(--red);">-€${formatNum(paidCard)}</span></div>
            <div class="liq-row"><span>Kart Kalan</span><span style="font-weight:600; color:var(--green);">€${formatNum(remCard)}</span></div>
          </div>
        `;
        const allSp = paidSparkasse + remSparkasse, allN26 = paidN26 + remN26, allNak = paidNakit + remNakit, allC24 = paidC24 + remC24, allOth = paidOtherManual + remOtherManual;
        const allMan = totalPaidManual + totalRemManual;
        if (allMan > 0) {
          const sumTwo = allSp + allN26;
          const hasSec = allNak > 0 || allC24 > 0 || allOth > 0;
          html += `<div class="liq-section-title">${rIcon("bank", "var(--orange)")}Diğer Giderler</div><div class="liq-card" style="border-left:4px solid var(--orange);">`;
          if (allSp > 0) html += `<div class="liq-row"><span>${rIcon("bank", "var(--orange)")}Sparkasse</span><span style="font-weight:600; color:var(--text);">€${formatNum(allSp)}</span></div>`;
          if (allN26 > 0) html += `<div class="liq-row"><span>${rIcon("bank", "var(--orange)")}N26</span><span style="font-weight:600; color:var(--text);">€${formatNum(allN26)}</span></div>`;
          if (hasSec) {
            if (allSp > 0 && allN26 > 0) html += `<div class="liq-row total-row" style="color:var(--orange);"><span>Toplam</span><span>€${formatNum(sumTwo)}</span></div>`;
            if (allNak > 0) html += `<div class="liq-row"><span>${rIcon("cash", "var(--green)")}Nakit</span><span style="font-weight:600; color:var(--text);">€${formatNum(allNak)}</span></div>`;
            if (allC24 > 0) html += `<div class="liq-row"><span>${rIcon("bank", "var(--orange)")}C24</span><span style="font-weight:600; color:var(--text);">€${formatNum(allC24)}</span></div>`;
            if (allOth > 0) html += `<div class="liq-row"><span>Diğer</span><span style="font-weight:600; color:var(--text);">€${formatNum(allOth)}</span></div>`;
          }
          html += `<div class="liq-row total-row" style="color:var(--orange);"><span>Toplam Diğer Giderler</span><span>€${formatNum(allMan)}</span></div></div>`;
        }
        const allW = paidWorldEkoTRY + remWorldEkoTRY, allE = paidEnparaTRY + remEnparaTRY, allF = paidFreeTRY + remFreeTRY, allOt = paidOtherTRY + remOtherTRY;
        const allTrT = totalPaidTrTRY + totalRemTrTRY, allTrE = totalPaidTrEUR + totalRemTrEUR;
        if (allTrT > 0 || pendingTrItems.length || paidTrItems.length) {
          html += `<div class="liq-section-title">${rIcon("globe", "var(--purple)")}TR Ödemeler</div><div class="liq-card" style="border-left:4px solid var(--purple);">`;
          if (allW > 0) html += `<div class="liq-row"><span>${rIcon("card", "var(--purple)")}World Eko</span><span style="font-weight:600; color:var(--text);">₺${formatNum(allW)}</span></div>`;
          if (allE > 0) html += `<div class="liq-row"><span>${rIcon("card", "var(--purple)")}Enpara</span><span style="font-weight:600; color:var(--text);">₺${formatNum(allE)}</span></div>`;
          if (allF > 0) html += `<div class="liq-row"><span>${rIcon("card", "var(--purple)")}Free</span><span style="font-weight:600; color:var(--text);">₺${formatNum(allF)}</span></div>`;
          if (allOt > 0) html += `<div class="liq-row"><span>${rIcon("card", "var(--purple)")}Diğer</span><span style="font-weight:600; color:var(--text);">₺${formatNum(allOt)}</span></div>`;
          html += `<div class="liq-row total-row" style="color:var(--purple);"><span>Toplam TR Ödemeleri</span><span style="text-align:right;">₺${formatNum(allTrT)}<div style="font-size:11px;font-weight:normal;color:var(--text-dim);margin-top:2px;">~€${formatNum(allTrE)}</div></span></div></div>`;
        }
        html += `
          <div class="liq-section-title">${rIcon("chart", "var(--accent)")}Toplam Tutar</div>
          <div class="liq-card" style="border-left:4px solid var(--green); margin-bottom:8px;">
            <div class="liq-row" style="border-bottom:none; padding:6px 0;"><span style="font-weight:700; font-size:15px; color:var(--green);">Gerçekleşen Ödemeler</span><span style="font-weight:700; font-size:18px; color:var(--green);">+€${formatNum(totalOdenen)}</span></div>
          </div>
          <div class="liq-card" style="border-left:4px solid var(--red); margin-bottom:8px;">
            <div class="liq-row" style="border-bottom:none; padding:6px 0;"><span style="font-weight:700; font-size:15px; color:var(--red);">Bekleyen Ödemeler</span><span style="font-weight:700; font-size:18px; color:var(--red);">${totalKalan > 0 ? "-" : ""}€${formatNum(totalKalan)}</span></div>
          </div>
          <div class="liq-card" style="margin-top:10px; padding:12px 14px;">
            <div style="display:flex; justify-content:space-between; font-size:12px; font-weight:700; margin-bottom:8px;">
              <span style="color:var(--green);">€${formatNum(totalOdenen)} (%${pctPaid})</span>
              <span style="color:var(--red);">€${formatNum(totalKalan)} (%${pctRem})</span>
            </div>
            <div style="width:100%; height:8px; background:rgba(255,255,255,0.08); border-radius:4px; overflow:hidden; display:flex;">
              <div style="width:${pctPaid}%; background:var(--green);"></div>
              <div style="width:${pctRem}%; background:var(--red);"></div>
            </div>
          </div>
        `;
        inner.innerHTML = html;
        return;
      }

      const activeCardVal = isOdenen ? paidCard : remCard;
      const curManual = isOdenen ? totalPaidManual : totalRemManual;
      const curSp = isOdenen ? paidSparkasse : remSparkasse;
      const curN26 = isOdenen ? paidN26 : remN26;
      const curNak = isOdenen ? paidNakit : remNakit;
      const curC24 = isOdenen ? paidC24 : remC24;
      const curOth = isOdenen ? paidOtherManual : remOtherManual;
      const curTrT = isOdenen ? totalPaidTrTRY : totalRemTrTRY;
      const curTrE = isOdenen ? totalPaidTrEUR : totalRemTrEUR;
      const curW = isOdenen ? paidWorldEkoTRY : remWorldEkoTRY;
      const curE = isOdenen ? paidEnparaTRY : remEnparaTRY;
      const curF = isOdenen ? paidFreeTRY : remFreeTRY;
      const curOt = isOdenen ? paidOtherTRY : remOtherTRY;
      const prefix = isOdenen ? "Ödenen" : "Kalan";
      const curDispTot = isOdenen ? totalOdenen : totalKalan;
      const totCol = isOdenen ? "var(--green)" : (totalKalan > 0 ? "var(--red)" : "var(--green)");
      const totSign = isOdenen ? "+" : (totalKalan > 0 ? "-" : "");

      html += `
        <div class="liq-section-title">${rIcon("card", "var(--accent)")}${prefix} Kart Harcama</div>
        <div class="liq-card" style="border-left:4px solid var(--accent);">
          <div class="liq-row"><span style="font-weight:700; color:var(--accent); font-size:12px;">Kart Harcama Limiti (€${formatNum(targetCardLimit)})</span><span style="font-weight:700; color:var(--accent);">€${formatNum(activeCardVal)}</span></div>
        </div>
      `;

      if (curManual > 0 || (!isOdenen && pendingManualItems.length)) {
        const sumTwo = curSp + curN26;
        const hasSec = curNak > 0 || curC24 > 0 || curOth > 0;
        html += `<div class="liq-section-title">${rIcon("bank", "var(--orange)")}${prefix} Diğer Giderler</div><div class="liq-card" style="border-left:4px solid var(--orange);">`;
        if (curSp > 0) html += `<div class="liq-row"><span>${rIcon("bank", "var(--orange)")}Sparkasse</span><span style="font-weight:600; color:var(--text);">€${formatNum(curSp)}</span></div>`;
        if (curN26 > 0) html += `<div class="liq-row"><span>${rIcon("bank", "var(--orange)")}N26</span><span style="font-weight:600; color:var(--text);">€${formatNum(curN26)}</span></div>`;
        if (hasSec) {
          if (curSp > 0 && curN26 > 0) html += `<div class="liq-row total-row" style="color:var(--orange);"><span>Toplam</span><span>€${formatNum(sumTwo)}</span></div>`;
          if (curNak > 0) html += `<div class="liq-row"><span>${rIcon("cash", "var(--green)")}Nakit</span><span style="font-weight:600; color:var(--text);">€${formatNum(curNak)}</span></div>`;
          if (curC24 > 0) html += `<div class="liq-row"><span>${rIcon("bank", "var(--orange)")}C24</span><span style="font-weight:600; color:var(--text);">€${formatNum(curC24)}</span></div>`;
          if (curOth > 0) html += `<div class="liq-row"><span>Diğer</span><span style="font-weight:600; color:var(--text);">€${formatNum(curOth)}</span></div>`;
        }
        html += `<div class="liq-row total-row" style="color:var(--orange);"><span>${prefix} Diğer Giderler</span><span>€${formatNum(curManual)}</span></div></div>`;
      }

      if (curTrT > 0 || (!isOdenen && pendingTrItems.length) || (isOdenen && paidTrItems.length)) {
        html += `<div class="liq-section-title">${rIcon("globe", "var(--purple)")}${prefix} TR Ödemeler</div><div class="liq-card" style="border-left:4px solid var(--purple);">`;
        if (curW > 0) html += `<div class="liq-row"><span>${rIcon("card", "var(--purple)")}World Eko</span><span style="font-weight:600; color:var(--text);">₺${formatNum(curW)}</span></div>`;
        if (curE > 0) html += `<div class="liq-row"><span>${rIcon("card", "var(--purple)")}Enpara</span><span style="font-weight:600; color:var(--text);">₺${formatNum(curE)}</span></div>`;
        if (curF > 0) html += `<div class="liq-row"><span>${rIcon("card", "var(--purple)")}Free</span><span style="font-weight:600; color:var(--text);">₺${formatNum(curF)}</span></div>`;
        if (curOt > 0) html += `<div class="liq-row"><span>${rIcon("card", "var(--purple)")}Diğer</span><span style="font-weight:600; color:var(--text);">₺${formatNum(curOt)}</span></div>`;
        html += `<div class="liq-row total-row" style="color:var(--purple);"><span>${prefix} TR Ödemeleri</span><span style="text-align:right;">₺${formatNum(curTrT)}<div style="font-size:11px;font-weight:normal;color:var(--text-dim);margin-top:2px;">~€${formatNum(curTrE)}</div></span></div></div>`;
      }

      html += `
        <div class="liq-section-title">${rIcon("chart", isOdenen ? "var(--green)" : "var(--red)")}${isOdenen ? "Ödenen Toplam Tutar" : "Kalan Toplam Tutar"}</div>
        <div class="liq-card" style="border-left:4px solid ${totCol}; margin-bottom:8px;">
          <div class="liq-row" style="border-bottom:none; padding:6px 0;"><span style="font-weight:700; font-size:15px; color:${totCol};">${isOdenen ? "Gerçekleşen Ödemeler" : (totalKalan > 0 ? "Bekleyen Ödemeler" : "Tümü Ödendi")}</span><span style="font-weight:700; font-size:18px; color:${totCol};">${totSign}€${formatNum(curDispTot)}</span></div>
        </div>
        <div class="liq-card" style="margin-top:10px; padding:12px 14px;">
          <div style="display:flex; justify-content:space-between; font-size:12px; font-weight:700; margin-bottom:8px;">
            <span style="color:var(--green);">€${formatNum(totalOdenen)} (%${pctPaid})</span>
            <span style="color:var(--red);">€${formatNum(totalKalan)} (%${pctRem})</span>
          </div>
          <div style="width:100%; height:8px; background:rgba(255,255,255,0.08); border-radius:4px; overflow:hidden; display:flex;">
            <div style="width:${pctPaid}%; background:var(--green);"></div>
            <div style="width:${pctRem}%; background:var(--red);"></div>
          </div>
        </div>
      `;
      inner.innerHTML = html;
      return;
    }

    // --- PLAN MODU (CHECKBOX LİSTESİ) ---
    const targetManualList = isAll ? [...paidManualItems, ...pendingManualItems] : (isOdenen ? paidManualItems : pendingManualItems);
    const targetTrList = isAll ? [...paidTrItems, ...pendingTrItems] : (isOdenen ? paidTrItems : pendingTrItems);
    const targetCardAmt = isAll ? targetCardLimit : (isOdenen ? paidCard : remCard);

    const getPlanTs = (it) => {
      if (it.date && String(it.date).trim() !== "") {
        const p = String(it.date).trim().split(".");
        if (p.length === 3) return new Date(+p[2], +p[1] - 1, +p[0]).getTime();
      }
      const m = String(it.merchant || "").match(/\((\d{1,2})[\.\/](\d{1,2})\)/);
      if (m) return new Date(new Date().getFullYear(), +m[2] - 1, +m[1]).getTime();
      return Number.MAX_SAFE_INTEGER;
    };
    targetManualList.sort((a, b) => getPlanTs(a) - getPlanTs(b));
    targetTrList.sort((a, b) => getPlanTs(a) - getPlanTs(b));

    const planTitle = isAll ? "Tüm İşlemler:" : (isOdenen ? "Ödenen İşlemler:" : "Bekleyen Ödemeler:");
    const planTotCol = isAll ? "var(--orange)" : (isOdenen ? "var(--green)" : "var(--red)");

    let pHtml = `
      <div style="margin-bottom:14px; padding-bottom:8px; border-bottom:1px solid var(--border);">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <div style="display:flex; align-items:center; gap:6px;">
            <div style="font-weight:700; font-size:14px;">${planTitle}</div>
            <div id="lblControlLiveTotal" style="font-weight:700; font-size:15px; color:${planTotCol};">€0,00</div>
          </div>
          <button type="button" id="btnCtrlToggleAll" style="background:transparent; border:none; color:var(--accent); font-size:12px; font-weight:700; cursor:pointer;">Tümünü Seç / Kaldır</button>
        </div>
        <div id="ctrlAccountsSummaryLines" style="margin-top:2px;"></div>
      </div>
      <div id="controlItemsList">
    `;

    if (targetCardAmt > 0) {
      const cardSubDesc = isAll
        ? `Kart Harcama Limiti (Harcanan: €${formatNum(paidCard)}, Kalan: €${formatNum(remCard)})`
        : (isOdenen ? `Harcanan Miktar (Limit: €${formatNum(targetCardLimit)})` : `Kalan Limit (Limit: €${formatNum(targetCardLimit)})`);
      pHtml += `
        <label class="template-item">
          <div style="display:flex; align-items:center;">
            <input type="checkbox" class="chk-control" data-eur="${targetCardAmt}" data-try="0" data-account="n26" checked>
            <div>
              <div style="font-weight:600; font-size:13px;"><span class="template-tag tag-card">KART</span>N26</div>
              <div style="font-size:11px; color:var(--text-dim); margin-top:2px;">${cardSubDesc}</div>
            </div>
          </div>
          <div style="font-weight:700; font-size:14px; color:var(--text);">€${formatNum(targetCardAmt)}</div>
        </label>
      `;
    }

    targetManualList.forEach((item) => {
      const numAmt = parseAmountToNum(item.amount);
      const rawAcc = String(item.card || "").toLowerCase().trim();
      let accType = "diger";
      if (rawAcc.includes("sparkasse")) accType = "sparkasse";
      else if (rawAcc.includes("n26")) accType = "n26";
      else if (rawAcc.includes("c24")) accType = "c24";
      else if (rawAcc.includes("nakit") || rawAcc.includes("bar")) accType = "nakit";
      const subInfo = item.date ? `${esc(item.date)} • ${esc(item.card || "Hesap")}` : (item.card ? `${rIcon("clock", "var(--orange)", 13)}Bekliyor • ${esc(item.card)}` : `${rIcon("clock", "var(--orange)", 13)}Bekleyen Gider`);
      pHtml += `
        <label class="template-item">
          <div style="display:flex; align-items:center;">
            <input type="checkbox" class="chk-control" data-eur="${numAmt}" data-try="0" data-account="${accType}" checked>
            <div>
              <div style="font-weight:600; font-size:13px;"><span class="template-tag tag-manual">HESAP</span>${esc(item.merchant || "Açıklamasız")}</div>
              <div style="font-size:11px; color:var(--text-dim); margin-top:2px;">${subInfo}</div>
            </div>
          </div>
          <div style="font-weight:700; font-size:14px; color:var(--text);">€${formatNum(numAmt)}</div>
        </label>
      `;
    });

    targetTrList.forEach((item) => {
      const amtTRY = parseAmountToNum(item.amount);
      let amtEUR = parseAmountToNum(item.eurAmount || 0);
      if (amtEUR === 0 && amtTRY > 0 && trRateEUR > 0) amtEUR = amtTRY * trRateEUR;
      const subInfo = item.date ? `${esc(item.date)} • ₺${formatNum(amtTRY)}` : `${rIcon("clock", "var(--orange)", 13)}Bekliyor • ₺${formatNum(amtTRY)}`;
      pHtml += `
        <label class="template-item">
          <div style="display:flex; align-items:center;">
            <input type="checkbox" class="chk-control" data-eur="${amtEUR}" data-try="${amtTRY}" data-account="tr" checked>
            <div>
              <div style="font-weight:600; font-size:13px;"><span class="template-tag tag-tr">TR KART</span>${esc(item.merchant || "TR Kart")}</div>
              <div style="font-size:11px; color:var(--text-dim); margin-top:2px;">${subInfo}</div>
            </div>
          </div>
          <div style="font-weight:700; font-size:14px; color:var(--text);">€${formatNum(amtEUR)}</div>
        </label>
      `;
    });

    pHtml += `</div>`;
    inner.innerHTML = pHtml;

    const recalcCtrl = () => {
      let liveTot = 0, sSp = 0, sN26 = 0, sC24 = 0, sNak = 0, sTrT = 0, sTrE = 0;
      inner.querySelectorAll(".chk-control:checked").forEach((c) => {
        const ev = parseFloat(c.getAttribute("data-eur") || 0);
        const tv = parseFloat(c.getAttribute("data-try") || 0);
        const acc = c.getAttribute("data-account") || "";
        liveTot += ev;
        if (acc === "sparkasse") sSp += ev;
        else if (acc === "n26") sN26 += ev;
        else if (acc === "c24") sC24 += ev;
        else if (acc === "nakit") sNak += ev;
        else if (acc === "tr") { sTrT += tv; sTrE += ev; }
      });
      const sign = isOdenen ? "+" : "-";
      const mainCol = isOdenen ? "var(--green)" : "var(--red)";
      const lbl = document.getElementById("lblControlLiveTotal");
      if (lbl) {
        lbl.textContent = liveTot > 0 ? `${sign}€${formatNum(liveTot)}` : "€0,00";
        lbl.style.color = liveTot > 0 ? mainCol : "var(--green)";
      }
      const lineArea = document.getElementById("ctrlAccountsSummaryLines");
      if (!lineArea) return;
      const line = (label, eur, tryV = 0) => `
        <div style="display:flex; align-items:center; gap:6px; margin-top:4px;">
          <div style="font-weight:700; font-size:14px; min-width:40px;">${label}:</div>
          <div style="font-weight:700; font-size:15px; color:${mainCol};">${sign}€${formatNum(eur)}</div>
          ${tryV > 0 ? `<div style="font-size:12px; color:var(--text-dim);">(-₺${formatNum(tryV)})</div>` : ""}
        </div>`;
      let l = "";
      if (sSp > 0) l += line("Sparkasse", sSp);
      if (sN26 > 0) l += line("N26", sN26);
      if (sC24 > 0) l += line("C24", sC24);
      if (sNak > 0) l += line("Nakit", sNak);
      if (sTrT > 0 || sTrE > 0) l += line("TR", sTrE, sTrT);
      lineArea.innerHTML = l;
    };

    inner.querySelectorAll(".chk-control").forEach((c) => { c.onchange = recalcCtrl; });
    document.getElementById("btnCtrlToggleAll").onclick = () => {
      const chks = Array.from(inner.querySelectorAll(".chk-control"));
      const allOn = chks.every((c) => c.checked);
      chks.forEach((c) => { c.checked = !allOn; });
      recalcCtrl();
    };
    recalcCtrl();
  } catch (err) {
    body.innerHTML = `<div class="errbox">${esc(err.message || "Rapor yüklenemedi.")}</div>`;
  }
}

/* =========================================================
   2. GEÇMİŞ AY RAPORU (OLD\2_cld İLE BİREBİR)
   ========================================================= */
async function renderPastPanel(body) {
  const pastSheets = (AppState.availableSheets || []).filter((s) => s !== "Mevcut Ay" && s !== "Gelecek Ay");
  if (!pastSheets.length) {
    body.innerHTML = `<div class="empty">Henüz geçmiş ay verisi yok.</div>`;
    return;
  }
  if (!selectedPastSheet || !pastSheets.includes(selectedPastSheet)) {
    selectedPastSheet = pastSheets[0];
  }

  body.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:12px; min-height:36px;">
      <div style="position:relative; flex:1; height:36px; background:var(--card-bg); border:1px solid var(--border); border-radius:8px; display:flex; align-items:center; justify-content:center; padding:0 10px; min-width:0;">
        <span style="font-size:14.5px; font-weight:700; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; pointer-events:none;">${esc(selectedPastSheet)}</span>
        <select id="pastSheetSel" aria-label="Geçmiş ay seç" style="position:absolute; inset:0; width:100%; height:100%; opacity:0; cursor:pointer; font-size:16px; border:none;">
          ${pastSheets.map((s) => `<option value="${esc(s)}"${s === selectedPastSheet ? " selected" : ""}>${esc(s)}</option>`).join("")}
        </select>
      </div>
      <div class="mini-view-switcher two-way">
        <button type="button" class="mini-view-btn${pastView === "summary" ? " active" : ""}" data-pv="summary">Özet</button>
        <button type="button" class="mini-view-btn${pastView === "calendar" ? " active" : ""}" data-pv="calendar">Ajanda</button>
      </div>
    </div>
    <div id="pastInnerBody"><div class="empty">Yükleniyor...</div></div>
  `;

  document.getElementById("pastSheetSel").onchange = (e) => {
    selectedPastSheet = e.target.value;
    renderPastPanel(body);
  };
  body.querySelectorAll("[data-pv]").forEach((b) => {
    b.onclick = () => { pastView = b.getAttribute("data-pv"); renderPastPanel(body); };
  });

  const inner = document.getElementById("pastInnerBody");
  try {
    const data = await ensureSheetData(selectedPastSheet);
    if (pastView === "calendar") {
      renderGenericCalendarView(inner, data, "past", AppState.selectedFiltersPast, {
        onlyPending: false,
        flowTitle: "Gerçekleşen ödeme akışı:"
      });
      return;
    }

    const targetCardLimit = parseAmountToNum(data.cardLimit || 0);
    const actualCardSpent = parseAmountToNum(data.cardTotal || 0);

    let sumSp = 0, sumN26 = 0, sumNak = 0, sumC24 = 0, sumOth = 0, totalMan = 0;
    (data.manualItems || []).forEach((it) => {
      const amt = parseAmountToNum(it.amount);
      const acc = String(it.card || "").toLowerCase().trim();
      totalMan += amt;
      if (acc.includes("sparkasse")) sumSp += amt;
      else if (acc.includes("n26")) sumN26 += amt;
      else if (acc.includes("nakit") || acc.includes("bar")) sumNak += amt;
      else if (acc.includes("c24")) sumC24 += amt;
      else sumOth += amt;
    });

    let sumW = 0, sumE = 0, sumF = 0, sumOt = 0, totalTrT = 0, totalTrE = 0;
    (data.trItems || []).forEach((it) => {
      const t = parseAmountToNum(it.amount);
      const e = parseAmountToNum(it.eurAmount || 0);
      const nm = String(it.merchant || "").toLowerCase().trim();
      totalTrT += t;
      totalTrE += e;
      if (nm.includes("world") || nm.includes("eko")) sumW += t;
      else if (nm.includes("enpara")) sumE += t;
      else if (nm.includes("free") || nm.includes("bonus")) sumF += t;
      else sumOt += t;
    });

    const incList = data.incomeItems || [];
    const totalInc = incList.reduce((acc, it) => acc + parseAmountToNum(it.amount), 0);
    const totalPaid = actualCardSpent + totalMan + totalTrE;
    const netFinal = totalInc - totalPaid;
    const isNetPos = netFinal >= 0;

    let html = `
      <div class="liq-section-title">${rIcon("card", "var(--accent)")}Kart Harcama</div>
      <div class="liq-card" style="border-left:4px solid var(--accent);">
        <div class="liq-row">
          <span style="font-weight:700; color:var(--accent);">Kart Harcama Limiti (€${formatNum(targetCardLimit)})</span>
          <span style="font-weight:700; color:var(--text);">€${formatNum(actualCardSpent)}</span>
        </div>
      </div>

      <div class="liq-section-title">${rIcon("bank", "var(--orange)")}Diğer Giderler</div>
      <div class="liq-card" style="border-left:4px solid var(--orange);">
        ${sumSp > 0 ? `<div class="liq-row"><span>${rIcon("bank", "var(--orange)")}Sparkasse</span><span style="font-weight:600; color:var(--text);">€${formatNum(sumSp)}</span></div>` : ""}
        ${sumN26 > 0 ? `<div class="liq-row"><span>${rIcon("bank", "var(--orange)")}N26</span><span style="font-weight:600; color:var(--text);">€${formatNum(sumN26)}</span></div>` : ""}
        ${sumC24 > 0 ? `<div class="liq-row"><span>${rIcon("bank", "var(--orange)")}C24</span><span style="font-weight:600; color:var(--text);">€${formatNum(sumC24)}</span></div>` : ""}
        ${sumNak > 0 ? `<div class="liq-row"><span>${rIcon("cash", "var(--green)")}Nakit</span><span style="font-weight:600; color:var(--text);">€${formatNum(sumNak)}</span></div>` : ""}
        ${sumOth > 0 ? `<div class="liq-row"><span>Diğer</span><span style="font-weight:600; color:var(--text);">€${formatNum(sumOth)}</span></div>` : ""}
        <div class="liq-row total-row" style="color:var(--orange);">
          <span style="display:flex; align-items:center; gap:6px;">Toplam Diğer Giderler <span data-go-tab="manual" style="cursor:pointer; font-size:14px;">↗</span></span>
          <span>€${formatNum(totalMan)}</span>
        </div>
      </div>

      <div class="liq-section-title">${rIcon("globe", "var(--purple)")}TR Ödemeler</div>
      <div class="liq-card" style="border-left:4px solid var(--purple);">
        ${sumW + sumE + sumF + sumOt === 0 ? `<div style="font-size:12px; color:var(--text-dim); padding:4px 0;">Bu ay için kayıtlı TR ödemesi bulunamadı.</div>` : `
          ${sumW > 0 ? `<div class="liq-row"><span>${rIcon("card", "var(--purple)")}World Eko</span><span style="font-weight:600; color:var(--text);">₺${formatNum(sumW)}</span></div>` : ""}
          ${sumE > 0 ? `<div class="liq-row"><span>${rIcon("card", "var(--purple)")}Enpara</span><span style="font-weight:600; color:var(--text);">₺${formatNum(sumE)}</span></div>` : ""}
          ${sumF > 0 ? `<div class="liq-row"><span>${rIcon("card", "var(--purple)")}Free</span><span style="font-weight:600; color:var(--text);">₺${formatNum(sumF)}</span></div>` : ""}
          ${sumOt > 0 ? `<div class="liq-row"><span>${rIcon("card", "var(--purple)")}Diğer</span><span style="font-weight:600; color:var(--text);">₺${formatNum(sumOt)}</span></div>` : ""}
          <div class="liq-row total-row" style="color:var(--purple);">
            <span style="display:flex; align-items:center; gap:6px;">Toplam TR Ödemeleri <span data-go-tab="tr" style="cursor:pointer; font-size:14px;">↗</span></span>
            <span style="text-align:right;">₺${formatNum(totalTrT)}<div style="font-size:11px;font-weight:normal;color:var(--text-dim);margin-top:2px;">~€${formatNum(totalTrE)}</div></span>
          </div>
        `}
      </div>

      <div class="liq-section-title">${rIcon("wallet", "var(--green)")}Gelirler</div>
      <div class="liq-card" style="border-left:4px solid var(--green);">
        <div class="liq-acc-header" id="pastIncToggle">
          <div>
            <div style="font-size:11px; color:var(--text-dim); font-weight:600;">Toplam Gelir</div>
            <div id="pastIncDisp" class="masked" style="font-weight:700; font-size:16px; margin-top:2px; color:var(--green);">••••••</div>
          </div>
          <div id="pastIncArr" style="font-size:12px; color:var(--accent); font-weight:bold;">Detay ▼</div>
        </div>
        <div id="pastIncBody" style="display:none; margin-top:10px; padding-top:8px; border-top:1px dashed rgba(255,255,255,0.08);">
          ${incList.length === 0 ? `<div style="font-size:12px; color:var(--text-dim);">Kayıtlı gelir kalemi bulunamadı.</div>` : incList.map((inc) => `
            <div class="liq-row"><span>${esc(inc.merchant || "Açıklamasız")}</span><span style="font-weight:600; color:var(--text);">€${formatNum(parseAmountToNum(inc.amount))}</span></div>
          `).join("") + `
            <div class="liq-row total-row" style="color:var(--green);">
              <span style="display:flex; align-items:center; gap:6px;">Toplam Gelir <span data-go-tab="income" style="cursor:pointer; font-size:14px;">↗</span></span>
              <span>€${formatNum(totalInc)}</span>
            </div>
          `}
        </div>
      </div>

      <div class="liq-section-title">${rIcon("chart", "var(--accent)")}Toplam Likidite Raporu</div>
      <div class="liq-card" style="border-left:4px solid var(--accent);">
        <div class="liq-acc-header" id="pastBalToggle">
          <div>
            <div style="font-size:11px; color:var(--text-dim); font-weight:600;">Net Kalan</div>
            <div id="pastBalDisp" style="font-weight:700; font-size:16px; margin-top:2px; color:${isNetPos ? "var(--green)" : "var(--red)"};">${isNetPos ? "+" : ""}€${formatNum(netFinal)}</div>
          </div>
          <div id="pastBalArr" style="font-size:12px; color:var(--accent); font-weight:bold;">Gizle ▲</div>
        </div>
        <div id="pastBalBody" style="display:block; margin-top:10px; padding-top:8px; border-top:1px dashed rgba(255,255,255,0.08);">
          <div class="liq-row"><span>Toplam Yapılan Harcama</span><span style="font-weight:600; color:var(--text);">€${formatNum(totalPaid)}</span></div>
          <div class="liq-row"><span>Toplam Gelir</span><span style="font-weight:600; color:var(--text);">€${formatNum(totalInc)}</span></div>
          <div class="liq-row total-row" style="color:${isNetPos ? "var(--green)" : "var(--red)"};">
            <span style="display:flex; align-items:center; gap:6px;">Net Kalan <span data-go-tab="card" style="cursor:pointer; font-size:14px;">↗</span></span>
            <span>${isNetPos ? "+" : ""}€${formatNum(netFinal)}</span>
          </div>
        </div>
      </div>
    `;

    inner.innerHTML = html;

    document.getElementById("pastIncToggle").onclick = () => {
      const b = document.getElementById("pastIncBody");
      const arr = document.getElementById("pastIncArr");
      const disp = document.getElementById("pastIncDisp");
      const open = b.style.display === "none";
      b.style.display = open ? "block" : "none";
      arr.textContent = open ? "Gizle ▲" : "Detay ▼";
      disp.classList.toggle("masked", !open);
      disp.textContent = open ? `€${formatNum(totalInc)}` : "••••••";
    };

    document.getElementById("pastBalToggle").onclick = () => {
      const b = document.getElementById("pastBalBody");
      const arr = document.getElementById("pastBalArr");
      const disp = document.getElementById("pastBalDisp");
      const open = b.style.display === "none";
      b.style.display = open ? "block" : "none";
      arr.textContent = open ? "Gizle ▲" : "Detay ▼";
      disp.classList.toggle("masked", !open);
      disp.textContent = open ? `${isNetPos ? "+" : ""}€${formatNum(netFinal)}` : "••••••";
      disp.style.color = open ? (isNetPos ? "var(--green)" : "var(--red)") : "";
    };

    inner.querySelectorAll("[data-go-tab]").forEach((el) => {
      el.onclick = () => {
        if (onNavigateToMonth) onNavigateToMonth(selectedPastSheet, el.getAttribute("data-go-tab"));
      };
    });
  } catch (err) {
    inner.innerHTML = `<div class="errbox">${esc(err.message || "Veri alınamadı.")}</div>`;
  }
}

/* =========================================================
   3. LİKİDİTE PLANLAMASI (OLD\2_cld İLE BİREBİR)
   ========================================================= */
async function renderLiquidityPanel(body) {
  body.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; gap:8px; min-height:36px;">
      <span style="font-size:13px; font-weight:700; color:var(--text-dim);">Likidite Planlaması</span>
      <div class="mini-view-switcher three-way">
        <button type="button" class="mini-view-btn${liqView === "summary" ? " active" : ""}" data-lv="summary">Özet</button>
        <button type="button" class="mini-view-btn${liqView === "calendar" ? " active" : ""}" data-lv="calendar">Ajanda</button>
        <button type="button" class="mini-view-btn${liqView === "plan" ? " active" : ""}" data-lv="plan">Plan</button>
      </div>
    </div>
    <div id="liqInnerBody"><div class="empty">Yükleniyor...</div></div>
  `;

  body.querySelectorAll("[data-lv]").forEach((b) => {
    b.onclick = () => { liqView = b.getAttribute("data-lv"); renderLiquidityPanel(body); };
  });

  const inner = document.getElementById("liqInnerBody");
  try {
    const data = await ensureSheetData("Mevcut Ay");
    if (liqView === "calendar") {
      renderGenericCalendarView(inner, data, "liq", AppState.selectedFiltersLiq, {
        onlyPending: false,
        flowTitle: "Planlanan ödeme akışı:"
      });
      return;
    }

    const targetCardLimit = parseAmountToNum(data.cardLimit || 0);
    const actualCardSpent = parseAmountToNum(data.cardTotal || 0);

    let sumSp = 0, sumN26 = 0, sumNak = 0, sumC24 = 0, sumOth = 0, totalMan = 0;
    (data.manualItems || []).forEach((it) => {
      const amt = parseAmountToNum(it.amount);
      const acc = String(it.card || "").toLowerCase().trim();
      totalMan += amt;
      if (acc.includes("sparkasse")) sumSp += amt;
      else if (acc.includes("n26")) sumN26 += amt;
      else if (acc.includes("nakit") || acc.includes("bar")) sumNak += amt;
      else if (acc.includes("c24")) sumC24 += amt;
      else sumOth += amt;
    });
    const sumMainTwo = sumSp + sumN26;
    const hasSecondary = sumNak > 0 || sumC24 > 0 || sumOth > 0;

    let sumW = 0, sumE = 0, sumF = 0, sumOt = 0, totalTrT = 0, totalTrE = 0, trRateEUR = 0;
    (data.trItems || []).forEach((it) => {
      const t = parseAmountToNum(it.amount);
      const e = parseAmountToNum(it.eurAmount || 0);
      const nm = String(it.merchant || "").toLowerCase().trim();
      totalTrT += t;
      totalTrE += e;
      if (nm.includes("world") || nm.includes("eko")) sumW += t;
      else if (nm.includes("enpara")) sumE += t;
      else if (nm.includes("free") || nm.includes("bonus")) sumF += t;
      else sumOt += t;
    });
    if (totalTrT > 0 && totalTrE > 0) trRateEUR = totalTrE / totalTrT;

    const incList = data.incomeItems || [];
    const totalInc = incList.reduce((acc, it) => acc + parseAmountToNum(it.amount), 0);
    const totalPaid = actualCardSpent + totalMan + totalTrE;
    const netBuffer = totalInc - totalPaid;
    const isNetPos = netBuffer >= 0;

    if (liqView === "summary") {
      let html = `
        <div class="liq-section-title">${rIcon("card", "var(--accent)")}Kart Harcama</div>
        <div class="liq-card" style="border-left:4px solid var(--accent);">
          <div class="liq-row">
            <span style="font-weight:700; color:var(--accent);">Kart Harcama Limiti (€${formatNum(targetCardLimit)})</span>
            <span style="font-weight:700; color:var(--text);">€${formatNum(actualCardSpent)}</span>
          </div>
        </div>

        <div class="liq-section-title">${rIcon("bank", "var(--orange)")}Diğer Giderler</div>
        <div class="liq-card" style="border-left:4px solid var(--orange);">
          <div class="liq-row"><span>${rIcon("bank", "var(--orange)")}Sparkasse</span><span style="font-weight:600; color:var(--text);">€${formatNum(sumSp)}</span></div>
          <div class="liq-row"><span>${rIcon("bank", "var(--orange)")}N26</span><span style="font-weight:600; color:var(--text);">€${formatNum(sumN26)}</span></div>
          ${hasSecondary ? `
            <div class="liq-row total-row" style="color:var(--orange);"><span>Toplam</span><span>€${formatNum(sumMainTwo)}</span></div>
            ${sumNak > 0 ? `<div class="liq-row"><span>${rIcon("cash", "var(--green)")}Nakit</span><span style="font-weight:600; color:var(--text);">€${formatNum(sumNak)}</span></div>` : ""}
            ${sumC24 > 0 ? `<div class="liq-row"><span>${rIcon("bank", "var(--orange)")}C24</span><span style="font-weight:600; color:var(--text);">€${formatNum(sumC24)}</span></div>` : ""}
            ${sumOth > 0 ? `<div class="liq-row"><span>Diğer</span><span style="font-weight:600; color:var(--text);">€${formatNum(sumOth)}</span></div>` : ""}
          ` : ""}
          <div class="liq-row total-row" style="color:var(--orange);"><span>Toplam Diğer Giderler</span><span>€${formatNum(totalMan)}</span></div>
        </div>

        <div class="liq-section-title">${rIcon("globe", "var(--purple)")}TR Ödemeler</div>
        <div class="liq-card" style="border-left:4px solid var(--purple);">
          ${sumW + sumE + sumF + sumOt === 0 ? `<div style="font-size:12px; color:var(--text-dim); padding:4px 0;">Bu ay için kayıtlı TR ödemesi bulunamadı.</div>` : `
            ${sumW > 0 ? `<div class="liq-row"><span>${rIcon("card", "var(--purple)")}World Eko</span><span style="font-weight:600; color:var(--text);">₺${formatNum(sumW)}</span></div>` : ""}
            ${sumE > 0 ? `<div class="liq-row"><span>${rIcon("card", "var(--purple)")}Enpara</span><span style="font-weight:600; color:var(--text);">₺${formatNum(sumE)}</span></div>` : ""}
            ${sumF > 0 ? `<div class="liq-row"><span>${rIcon("card", "var(--purple)")}Free</span><span style="font-weight:600; color:var(--text);">₺${formatNum(sumF)}</span></div>` : ""}
            ${sumOt > 0 ? `<div class="liq-row"><span>${rIcon("card", "var(--purple)")}Diğer</span><span style="font-weight:600; color:var(--text);">₺${formatNum(sumOt)}</span></div>` : ""}
            <div class="liq-row total-row" style="color:var(--purple);">
              <span>Toplam TR Ödemeleri</span>
              <span style="text-align:right;">₺${formatNum(totalTrT)}<div style="font-size:11px;font-weight:normal;color:var(--text-dim);margin-top:2px;">~€${formatNum(totalTrE)}</div></span>
            </div>
          `}
        </div>

        <div class="liq-section-title">${rIcon("wallet", "var(--green)")}Gelirler</div>
        <div class="liq-card" style="border-left:4px solid var(--green);">
          <div class="liq-acc-header" id="liqIncToggle">
            <div>
              <div style="font-size:11px; color:var(--text-dim); font-weight:600;">Toplam Gelir</div>
              <div id="liqIncDisp" class="masked" style="font-weight:700; font-size:16px; margin-top:2px; color:var(--green);">••••••</div>
            </div>
            <div id="liqIncArr" style="font-size:12px; color:var(--accent); font-weight:bold;">Detay ▼</div>
          </div>
          <div id="liqIncBody" style="display:none; margin-top:10px; padding-top:8px; border-top:1px dashed rgba(255,255,255,0.08);">
            ${incList.length === 0 ? `<div style="font-size:12px; color:var(--text-dim);">Kayıtlı gelir kalemi bulunamadı.</div>` : incList.map((inc) => `
              <div class="liq-row"><span>${esc(inc.merchant || "Açıklamasız")}</span><span style="font-weight:600; color:var(--text);">€${formatNum(parseAmountToNum(inc.amount))}</span></div>
            `).join("") + `
              <div class="liq-row total-row" style="color:var(--green);"><span>Toplam Gelir</span><span>€${formatNum(totalInc)}</span></div>
            `}
          </div>
        </div>

        <div class="liq-section-title">${rIcon("chart", "var(--accent)")}Toplam Likidite Raporu</div>
        <div class="liq-card" style="border-left:4px solid var(--accent);">
          <div class="liq-acc-header" id="liqBalToggle">
            <div>
              <div style="font-size:11px; color:var(--text-dim); font-weight:600;">Net Kalan</div>
              <div id="liqBalDisp" style="font-weight:700; font-size:16px; margin-top:2px; color:${isNetPos ? "var(--green)" : "var(--red)"};">${isNetPos ? "+" : ""}€${formatNum(netBuffer)}</div>
            </div>
            <div id="liqBalArr" style="font-size:12px; color:var(--accent); font-weight:bold;">Gizle ▲</div>
          </div>
          <div id="liqBalBody" style="display:block; margin-top:10px; padding-top:8px; border-top:1px dashed rgba(255,255,255,0.08);">
            <div class="liq-row"><span>Toplam Yapılan Harcama</span><span style="font-weight:600; color:var(--text);">€${formatNum(totalPaid)}</span></div>
            <div class="liq-row"><span>Toplam Gelir</span><span style="font-weight:600; color:var(--text);">€${formatNum(totalInc)}</span></div>
            <div class="liq-row total-row" style="color:${isNetPos ? "var(--green)" : "var(--red)"};"><span>Net Kalan</span><span>${isNetPos ? "+" : ""}€${formatNum(netBuffer)}</span></div>
          </div>
        </div>
      `;

      inner.innerHTML = html;
      document.getElementById("liqIncToggle").onclick = () => {
        const b = document.getElementById("liqIncBody");
        const arr = document.getElementById("liqIncArr");
        const disp = document.getElementById("liqIncDisp");
        const open = b.style.display === "none";
        b.style.display = open ? "block" : "none";
        arr.textContent = open ? "Gizle ▲" : "Detay ▼";
        disp.classList.toggle("masked", !open);
        disp.textContent = open ? `€${formatNum(totalInc)}` : "••••••";
      };
      document.getElementById("liqBalToggle").onclick = () => {
        const b = document.getElementById("liqBalBody");
        const arr = document.getElementById("liqBalArr");
        const disp = document.getElementById("liqBalDisp");
        const open = b.style.display === "none";
        b.style.display = open ? "block" : "none";
        arr.textContent = open ? "Gizle ▲" : "Detay ▼";
        disp.classList.toggle("masked", !open);
        disp.textContent = open ? `${isNetPos ? "+" : ""}€${formatNum(netBuffer)}` : "••••••";
        disp.style.color = open ? (isNetPos ? "var(--green)" : "var(--red)") : "";
      };
      return;
    }

    // --- LİKİDİTE PLAN MODU ---
    let pHtml = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; padding:2px 2px 8px 2px; border-bottom:1px solid var(--border);">
        <div style="font-weight:700; font-size:14px;">Toplam Tutar: <span id="lblSummaryLiveTotal" style="color:var(--orange); font-size:15px; cursor:pointer;">€0,00</span></div>
        <button type="button" id="btnLiqToggleAll" style="background:transparent; border:none; color:var(--accent); font-size:12px; font-weight:700; cursor:pointer;">Tümünü Seç / Kaldır</button>
      </div>
      <div id="summaryItemsList">
        <label class="template-item">
          <div style="display:flex; align-items:center;">
            <input type="checkbox" class="chk-summary" data-eur="${targetCardLimit}" data-try="0" checked>
            <div>
              <div style="font-weight:600; font-size:13px;"><span class="template-tag tag-card">KART</span>N26</div>
              <div style="font-size:11px; color:var(--text-dim); margin-top:2px;">Kart Harcama Limiti</div>
            </div>
          </div>
          <div style="font-weight:700; font-size:14px; color:var(--text);">€${formatNum(targetCardLimit)}</div>
        </label>
        <label class="template-item">
          <div style="display:flex; align-items:center;">
            <input type="checkbox" class="chk-summary" data-eur="${sumSp}" data-try="0" checked>
            <div><div style="font-weight:600; font-size:13px;"><span class="template-tag tag-manual">HESAP</span>Sparkasse</div><div style="font-size:11px; color:var(--text-dim); margin-top:2px;">Diğer Giderler</div></div>
          </div>
          <div style="font-weight:700; font-size:14px; color:var(--text);">€${formatNum(sumSp)}</div>
        </label>
        <label class="template-item">
          <div style="display:flex; align-items:center;">
            <input type="checkbox" class="chk-summary" data-eur="${sumN26}" data-try="0" checked>
            <div><div style="font-weight:600; font-size:13px;"><span class="template-tag tag-manual">HESAP</span>N26</div><div style="font-size:11px; color:var(--text-dim); margin-top:2px;">Diğer Giderler</div></div>
          </div>
          <div style="font-weight:700; font-size:14px; color:var(--text);">€${formatNum(sumN26)}</div>
        </label>
    `;
    const addManChk = (label, val) => val > 0 ? `
      <label class="template-item">
        <div style="display:flex; align-items:center;"><input type="checkbox" class="chk-summary" data-eur="${val}" data-try="0" checked><div><div style="font-weight:600; font-size:13px;"><span class="template-tag tag-manual">HESAP</span>${label}</div><div style="font-size:11px; color:var(--text-dim); margin-top:2px;">Diğer Giderler</div></div></div>
        <div style="font-weight:700; font-size:14px; color:var(--text);">€${formatNum(val)}</div>
      </label>` : "";
    const addTrChk = (label, tryV) => {
      if (tryV <= 0) return "";
      const eurV = tryV * trRateEUR;
      return `
        <label class="template-item">
          <div style="display:flex; align-items:center;"><input type="checkbox" class="chk-summary" data-eur="${eurV}" data-try="${tryV}" checked><div><div style="font-weight:600; font-size:13px;"><span class="template-tag tag-tr">TR KART</span>${label}</div><div style="font-size:11px; color:var(--text-dim); margin-top:2px;">₺${formatNum(tryV)}</div></div></div>
          <div style="font-weight:700; font-size:14px; color:var(--text);">€${formatNum(eurV)}</div>
        </label>`;
    };
    pHtml += addManChk("C24", sumC24) + addManChk("Nakit", sumNak) + addManChk("Diğer", sumOth);
    pHtml += addTrChk("World Eko", sumW) + addTrChk("Enpara", sumE) + addTrChk("Free", sumF) + addTrChk("Diğer", sumOt);
    pHtml += `</div>`;
    inner.innerHTML = pHtml;

    const recalcLiq = () => {
      let totE = 0, totT = 0, hasE = false, hasT = false;
      inner.querySelectorAll(".chk-summary:checked").forEach((c) => {
        const ev = parseFloat(c.getAttribute("data-eur") || 0);
        const tv = parseFloat(c.getAttribute("data-try") || 0);
        totE += ev;
        if (tv > 0) { hasT = true; totT += tv; }
        else if (ev > 0) hasE = true;
      });
      const onlyTry = hasT && !hasE;
      if (!onlyTry) isLiqSummaryTRYView = false;
      const lbl = document.getElementById("lblSummaryLiveTotal");
      if (!lbl) return;
      if (onlyTry && isLiqSummaryTRYView) {
        lbl.textContent = `₺${formatNum(totT)}`;
        lbl.style.color = "var(--accent)";
      } else {
        lbl.textContent = `€${formatNum(totE)}`;
        lbl.style.color = "var(--orange)";
      }
    };

    inner.querySelectorAll(".chk-summary").forEach((c) => { c.onchange = recalcLiq; });
    document.getElementById("lblSummaryLiveTotal").onclick = () => {
      isLiqSummaryTRYView = !isLiqSummaryTRYView;
      recalcLiq();
    };
    document.getElementById("btnLiqToggleAll").onclick = () => {
      const chks = Array.from(inner.querySelectorAll(".chk-summary"));
      const allOn = chks.every((c) => c.checked);
      chks.forEach((c) => { c.checked = !allOn; });
      recalcLiq();
    };
    recalcLiq();
  } catch (err) {
    inner.innerHTML = `<div class="errbox">${esc(err.message || "Likidite hesaplanamadı.")}</div>`;
  }
}

/* ---------- TELEGRAM RAPORU GÖNDERİMİ (OLD\2 ile birebir) ---------- */
function openTelegramChooser() {
  openCenterModal(`
    <h3>Telegram Raporu Gönder</h3>
    <p>Hangi rapor Telegram botuna gönderilsin?</p>
    <div class="copts">
      <button type="button" class="copt cur" data-tg="odenen">${rIcon("check", "currentColor", 15)}Ödenenler Raporu</button>
      <button type="button" class="copt danger" data-tg="kalan">${rIcon("clock", "currentColor", 14)}Kalanlar Raporu</button>
    </div>
    <button type="button" class="cclose" id="btnTgCancel">Vazgeç</button>
  `);
  document.getElementById("btnTgCancel").onclick = closeCenterModal;
  document.getElementById("centerModalBox").querySelectorAll("[data-tg]").forEach((b) => {
    b.onclick = async () => {
      const type = b.getAttribute("data-tg");
      const origHtml = b.innerHTML;
      b.disabled = true;
      b.textContent = "Gönderiliyor...";
      try {
        const data = await ensureSheetData("Mevcut Ay");
        if (!data) throw new Error("Mevcut ay verisi bulunamadı.");

        const isOdenen = type === "odenen";
        const rawCollectedItems = [];
        let totalEur = 0;
        let totalTry = 0;

        (data.manualItems || []).forEach((it) => {
          const amt = parseAmountToNum(it.amount);
          const isPending = !it.date || String(it.date).trim() === "";
          if (isOdenen && !isPending && amt > 0) {
            totalEur += amt;
            const name = String(it.merchant || "Açıklamasız").replace(/\s*\(\d{1,2}[\.\/]\d{1,2}\)/, "").trim();
            rawCollectedItems.push({ name, amount: `${formatNum(amt)} €`, rawDate: it.date, merchantText: it.merchant || "" });
          } else if (!isOdenen && isPending) {
            totalEur += amt;
            rawCollectedItems.push({ name: it.merchant || "Açıklamasız", amount: `${formatNum(amt)} €`, rawDate: it.date, merchantText: it.merchant || "" });
          }
        });

        (data.trItems || []).forEach((it) => {
          const amtTry = parseAmountToNum(it.amount);
          const isPending = !it.date || String(it.date).trim() === "";
          if (isOdenen && !isPending && amtTry > 0) {
            totalTry += amtTry;
            const name = String(it.merchant || "TR Kart").replace(/\s*\(\d{1,2}[\.\/]\d{1,2}\)/, "").trim();
            rawCollectedItems.push({ name, amount: `${formatNum(amtTry)} ₺`, rawDate: it.date, merchantText: it.merchant || "" });
          } else if (!isOdenen && isPending) {
            totalTry += amtTry;
            rawCollectedItems.push({ name: it.merchant || "TR Kart", amount: `${formatNum(amtTry)} ₺`, rawDate: it.date, merchantText: it.merchant || "" });
          }
        });

        if (!rawCollectedItems.length) {
          showToast("Gönderilecek kayıt bulunamadı.");
          b.disabled = false;
          b.innerHTML = origHtml;
          return;
        }

        const getSortTs = (it) => {
          if (it.rawDate && String(it.rawDate).trim() !== "") {
            const p = String(it.rawDate).trim().split(".");
            if (p.length === 3) return new Date(+p[2], +p[1] - 1, +p[0]).getTime();
          }
          const m = String(it.merchantText || "").match(/\((\d{1,2})[\.\/](\d{1,2})\)/);
          if (m) return new Date(new Date().getFullYear(), +m[2] - 1, +m[1]).getTime();
          return Number.MAX_SAFE_INTEGER;
        };
        rawCollectedItems.sort((a, b2) => getSortTs(a) - getSortTs(b2));

        const itemsToSend = rawCollectedItems.map((it) => ({ name: it.name, amount: it.amount }));
        const totalParts = [];
        if (totalEur > 0 || totalTry === 0) totalParts.push(`${formatNum(totalEur)} €`);
        if (totalTry > 0) totalParts.push(`${formatNum(totalTry)} ₺`);

        const titleStr = isOdenen ? "Yapılan Ödemeler" : "Kalan Ödemeler";
        const totalLabel = isOdenen ? `Ödenen Toplam: ${totalParts.join(" + ")}` : `Kalan Toplam: ${totalParts.join(" + ")}`;

        await apiPost({
          action: "sendTelegramReport",
          title: titleStr,
          items: itemsToSend,
          totalText: totalLabel
        });

        closeCenterModal();
        showToast("Telegram raporu gönderildi");
      } catch (err) {
        showToast(err.message || "Telegram gönderilemedi");
        b.disabled = false;
        b.innerHTML = origHtml;
      }
    };
  });
}
