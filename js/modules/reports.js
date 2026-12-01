import { apiGet, apiPost } from "../api.js";
import { AppState } from "../state.js";
import { esc, parseAmountToNum, formatNum, formatCurrency } from "../format.js";
import { showToast, openCenterModal, closeCenterModal } from "../ui.js";
import { renderGenericCalendarView } from "./timeline.js";

let activePanel = "ctrl"; // ctrl | past | liq
let ctrlSubTab = "kalan"; // odenen | all | kalan
let ctrlView = "summary"; // summary | calendar
let pastView = "summary"; // summary | calendar
let liqView = "summary";  // summary | calendar
let selectedPastSheet = null;
let onNavigateToMonth = null;

export function setReportsCallbacks({ onGoToBudgetMonth }) {
  onNavigateToMonth = onGoToBudgetMonth;
}

function summarizeMonth(data) {
  const trList = data.trItems || [];
  let sumTRY = 0;
  let sumEUR = 0;
  trList.forEach((x) => {
    const t = parseAmountToNum(x.amount);
    const e = parseAmountToNum(x.eurAmount);
    if (t > 0 && e > 0) { sumTRY += t; sumEUR += e; }
  });
  const trRate = (sumTRY > 0 && sumEUR > 0) ? (sumEUR / sumTRY) : (1 / 38);

  const calcItems = (arr, isTr = false) => {
    let paid = 0;
    let pending = 0;
    let paidCount = 0;
    let pendCount = 0;
    (arr || []).forEach((it) => {
      const isPend = !it.date || String(it.date).trim() === "";
      let val = 0;
      if (isTr) {
        const e = parseAmountToNum(it.eurAmount);
        const t = parseAmountToNum(it.amount);
        val = e > 0 ? e : (t > 0 ? t * trRate : 0);
      } else {
        val = parseAmountToNum(it.amount);
      }
      if (isPend) { pending += val; pendCount++; }
      else { paid += val; paidCount++; }
    });
    return { paid, pending, total: paid + pending, paidCount, pendCount, totalCount: paidCount + pendCount };
  };

  return {
    card: calcItems(data.cardItems),
    manual: calcItems(data.manualItems),
    tr: calcItems(data.trItems, true),
    income: calcItems(data.incomeItems),
    cardLimit: parseAmountToNum(data.cardLimit || 0),
    cardTotal: parseAmountToNum(data.cardTotal || 0)
  };
}

export async function renderReportsView() {
  const root = document.getElementById("viewReports");
  if (!root) return;

  root.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; padding-top:6px; margin-bottom:12px;">
      <h2 style="font-size:20px; font-weight:700;">Raporlar</h2>
      <button type="button" id="btnRepTelegram" class="tb-icon-btn" aria-label="Telegram Raporu Gönder" style="display:${activePanel === "ctrl" ? "flex" : "none"}; width:auto; padding:0 12px; gap:6px; font-size:12px; font-weight:700;">
        ✈️ Gönder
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

  const tgBtn = document.getElementById("btnRepTelegram");
  if (tgBtn) tgBtn.onclick = openTelegramChooser;

  const body = document.getElementById("repPanelBody");
  if (activePanel === "ctrl") await renderControlPanel(body);
  else if (activePanel === "past") await renderPastPanel(body);
  else await renderLiquidityPanel(body);
}

async function ensureSheetData(sheet) {
  if (AppState.memoryCache[sheet]) return AppState.memoryCache[sheet];
  const d = await apiGet("getDashboardData", { sheet });
  if (d) AppState.memoryCache[sheet] = d;
  return d;
}

/* ---------- 1. AY İÇİ KONTROL ---------- */
async function renderControlPanel(body) {
  try {
    const data = await ensureSheetData("Mevcut Ay");
    const s = summarizeMonth(data);

    const odenenCount = s.manual.paidCount + s.tr.paidCount + s.income.paidCount;
    const kalanCount = s.manual.pendCount + s.tr.pendCount + s.income.pendCount;
    const allCount = odenenCount + kalanCount;

    body.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
        <div class="mini-view-switcher" style="width:160px;">
          <button type="button" class="mini-view-btn${ctrlView === "summary" ? " active" : ""}" data-cv="summary">Özet</button>
          <button type="button" class="mini-view-btn${ctrlView === "calendar" ? " active" : ""}" data-cv="calendar">Ajanda</button>
        </div>
      </div>
      <div style="display:flex; background:rgba(255,255,255,0.06); padding:3px; border-radius:10px; gap:4px; margin-bottom:12px;">
        <button type="button" class="tab-btn${ctrlSubTab === "odenen" ? " active" : ""}" data-csub="odenen" style="font-size:12px;">Ödenenler (${odenenCount})</button>
        <button type="button" class="tab-btn${ctrlSubTab === "all" ? " active" : ""}" data-csub="all" style="flex:0.45; font-size:12px;">(${allCount})</button>
        <button type="button" class="tab-btn${ctrlSubTab === "kalan" ? " active" : ""}" data-csub="kalan" style="font-size:12px; ${ctrlSubTab === "kalan" ? "background:var(--red);color:#fff;" : ""}">Kalanlar (${kalanCount})</button>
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
      renderGenericCalendarView(inner, data, "ctrl", AppState.selectedFiltersCtrl, {
        onlyPending: ctrlSubTab === "kalan",
        flowTitle: ctrlSubTab === "kalan" ? "Kalan ödeme akışı:" : "Mevcut Ay ödeme akışı:"
      });
      return;
    }

    const pickVal = (stat) => ctrlSubTab === "odenen" ? stat.paid : ctrlSubTab === "kalan" ? stat.pending : stat.total;
    const manVal = pickVal(s.manual);
    const trVal = pickVal(s.tr);
    const incVal = pickVal(s.income);
    const cardRem = Math.max(0, s.cardLimit - s.cardTotal);
    const totalOut = manVal + trVal + (ctrlSubTab === "kalan" ? cardRem : s.cardTotal);
    const net = incVal - totalOut;

    inner.innerHTML = `
      <div class="hero">
        <div style="display:flex; justify-content:space-between; margin-bottom:8px; font-size:13px;">
          <span style="color:var(--text-dim);">Kart (${ctrlSubTab === "kalan" ? "Kalan Limit" : "Harcanan"})</span>
          <strong>€${formatNum(ctrlSubTab === "kalan" ? cardRem : s.cardTotal)}</strong>
        </div>
        <div style="display:flex; justify-content:space-between; margin-bottom:8px; font-size:13px;">
          <span style="color:var(--text-dim);">Diğer Harcamalar</span>
          <strong>€${formatNum(manVal)}</strong>
        </div>
        <div style="display:flex; justify-content:space-between; margin-bottom:8px; font-size:13px;">
          <span style="color:var(--text-dim);">TR Harcamaları</span>
          <strong>€${formatNum(trVal)}</strong>
        </div>
        <div style="display:flex; justify-content:space-between; margin-bottom:10px; font-size:13px;">
          <span style="color:var(--text-dim);">Gelirler</span>
          <strong style="color:var(--green);">+€${formatNum(incVal)}</strong>
        </div>
        <div style="display:flex; justify-content:space-between; border-top:1px solid var(--border); padding-top:10px; font-size:15px;">
          <span style="font-weight:700;">Net Durum</span>
          <strong style="color:${net >= 0 ? "var(--green)" : "var(--red)"};">${net >= 0 ? "+" : "-"}€${formatNum(Math.abs(net))}</strong>
        </div>
      </div>
    `;
  } catch (err) {
    body.innerHTML = `<div class="errbox">${esc(err.message || "Rapor yüklenemedi.")}</div>`;
  }
}

/* ---------- 2. GEÇMİŞ AY RAPORU ---------- */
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
    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:12px;">
      <select id="pastSheetSel" class="sheet-select" style="flex:1; height:36px; min-height:36px; font-size:13px; padding:0 10px;">
        ${pastSheets.map((s) => `<option value="${esc(s)}"${s === selectedPastSheet ? " selected" : ""}>${esc(s)}</option>`).join("")}
      </select>
      <div class="mini-view-switcher" style="width:140px;">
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
        flowTitle: `${selectedPastSheet} ödeme akışı:`
      });
      return;
    }

    const s = summarizeMonth(data);
    const totalOut = s.cardTotal + s.manual.total + s.tr.total;
    const net = s.income.total - totalOut;

    inner.innerHTML = `
      <div class="hero">
        <div style="display:flex; justify-content:space-between; margin-bottom:8px; font-size:13px;">
          <span style="color:var(--text-dim);">Kart Harcaması</span>
          <strong>€${formatNum(s.cardTotal)}</strong>
        </div>
        <div style="display:flex; justify-content:space-between; margin-bottom:8px; font-size:13px;">
          <span style="color:var(--text-dim);">Diğer Harcamalar</span>
          <strong>€${formatNum(s.manual.total)}</strong>
        </div>
        <div style="display:flex; justify-content:space-between; margin-bottom:8px; font-size:13px;">
          <span style="color:var(--text-dim);">TR Harcamaları</span>
          <strong>€${formatNum(s.tr.total)}</strong>
        </div>
        <div style="display:flex; justify-content:space-between; margin-bottom:10px; font-size:13px;">
          <span style="color:var(--text-dim);">Toplam Gelir</span>
          <strong style="color:var(--green);">+€${formatNum(s.income.total)}</strong>
        </div>
        <div style="display:flex; justify-content:space-between; border-top:1px solid var(--border); padding-top:10px; font-size:15px;">
          <span style="font-weight:700;">Ay Sonu Net</span>
          <strong style="color:${net >= 0 ? "var(--green)" : "var(--red)"};">${net >= 0 ? "+" : "-"}€${formatNum(Math.abs(net))}</strong>
        </div>
        <button type="button" id="btnGoPastMonth" class="btn-submit" style="margin-top:14px;">Bu Ayın Detaylarına Git</button>
      </div>
    `;

    document.getElementById("btnGoPastMonth").onclick = () => {
      if (onNavigateToMonth) onNavigateToMonth(selectedPastSheet);
    };
  } catch (err) {
    inner.innerHTML = `<div class="errbox">${esc(err.message || "Veri alınamadı.")}</div>`;
  }
}

/* ---------- 3. LİKİDİTE PLANLAMASI ---------- */
async function renderLiquidityPanel(body) {
  body.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
      <span style="font-size:12px; color:var(--text-dim);">Mevcut Ay Bekleyen Akış</span>
      <div class="mini-view-switcher" style="width:150px;">
        <button type="button" class="mini-view-btn${liqView === "summary" ? " active" : ""}" data-lv="summary">Özet</button>
        <button type="button" class="mini-view-btn${liqView === "calendar" ? " active" : ""}" data-lv="calendar">Ajanda</button>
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
        onlyPending: true,
        flowTitle: "Bekleyen likidite akışı:"
      });
      return;
    }

    const s = summarizeMonth(data);
    const cardRem = Math.max(0, s.cardLimit - s.cardTotal);
    const pendingOut = cardRem + s.manual.pending + s.tr.pending;
    const pendingIn = s.income.pending;
    const netBuffer = pendingIn - pendingOut;

    inner.innerHTML = `
      <div class="hero">
        <div style="display:flex; justify-content:space-between; margin-bottom:8px; font-size:13px;">
          <span style="color:var(--text-dim);">Bekleyen Gelirler</span>
          <strong style="color:var(--green);">+€${formatNum(pendingIn)}</strong>
        </div>
        <div style="display:flex; justify-content:space-between; margin-bottom:8px; font-size:13px;">
          <span style="color:var(--text-dim);">Kalan Kart Limiti</span>
          <strong style="color:var(--red);">-€${formatNum(cardRem)}</strong>
        </div>
        <div style="display:flex; justify-content:space-between; margin-bottom:8px; font-size:13px;">
          <span style="color:var(--text-dim);">Bekleyen Diğer</span>
          <strong style="color:var(--red);">-€${formatNum(s.manual.pending)}</strong>
        </div>
        <div style="display:flex; justify-content:space-between; margin-bottom:10px; font-size:13px;">
          <span style="color:var(--text-dim);">Bekleyen TR</span>
          <strong style="color:var(--red);">-€${formatNum(s.tr.pending)}</strong>
        </div>
        <div style="display:flex; justify-content:space-between; border-top:1px solid var(--border); padding-top:10px; font-size:15px;">
          <span style="font-weight:700;">Likidite Tamponu</span>
          <strong style="color:${netBuffer >= 0 ? "var(--green)" : "var(--red)"};">${netBuffer >= 0 ? "+" : "-"}€${formatNum(Math.abs(netBuffer))}</strong>
        </div>
      </div>
    `;
  } catch (err) {
    inner.innerHTML = `<div class="errbox">${esc(err.message || "Likidite hesaplanamadı.")}</div>`;
  }
}

/* ---------- TELEGRAM RAPORU GÖNDERİMİ ---------- */
function openTelegramChooser() {
  openCenterModal(`
    <h3>Telegram Raporu Gönder</h3>
    <p>Hangi rapor Telegram botuna gönderilsin?</p>
    <div class="copts">
      <button type="button" class="copt cur" data-tg="summary">📊 Ay İçi Özet Rapor</button>
      <button type="button" class="copt" data-tg="pending">⏳ Kalan Ödemeler Listesi</button>
    </div>
    <button type="button" class="cclose" id="btnTgCancel">Vazgeç</button>
  `);
  document.getElementById("btnTgCancel").onclick = closeCenterModal;
  document.getElementById("centerModalBox").querySelectorAll("[data-tg]").forEach((b) => {
    b.onclick = async () => {
      const type = b.getAttribute("data-tg");
      closeCenterModal();
      try {
        await apiPost({ action: "sendTelegramReport", reportType: type });
        showToast("Telegram raporu gönderildi");
      } catch (err) {
        showToast(err.message || "Telegram gönderilemedi");
      }
    };
  });
}
