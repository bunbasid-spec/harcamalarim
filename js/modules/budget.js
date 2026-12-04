import { LS_KEYS, TR_MONTH_NAMES } from "../config.js";
import { Storage } from "../storage.js";
import { apiGet, apiPost } from "../api.js";
import { AppState } from "../state.js";
import {
  esc,
  parseAmountToNum,
  formatNum,
  formatCurrency,
  formatAmount,
  formatAmountForInput,
  getLocalTodayISO,
  dmyToISO,
  isoToDMY,
  parseDateToTimestamp
} from "../format.js";
import { showToast, openModal, closeModal, openCenterModal, closeCenterModal, closeAllSwipes } from "../ui.js";

let editingRowIndex = null;
let modalSelectedType = "card";
let isSubmitting = false;
let onNavigateCallback = null;
let cardTempTimeout = null;
let budgetSortMode = "date"; // "date" | "amount"
const BUDGET_TAB_LABELS = { card: "Kart", manual: "Diğer", tr: "TR", income: "Gelir" };

export function setBudgetCallbacks({ onNavigate }) {
  onNavigateCallback = onNavigate;
}

/* ---------- AY SIRALAMA & STEPPER (Sol < Gelecek Ay, Sağ > Geçmiş Aylar) ---------- */
function parseSheetYM(name) {
  const m = /^(\d{4}) (\S+)$/.exec(String(name || "").trim());
  if (!m) return null;
  const mi = TR_MONTH_NAMES.indexOf(m[2]);
  return mi < 0 ? null : { y: parseInt(m[1], 10), m: mi };
}

function currentMonthYM() {
  let best = null;
  (AppState.availableSheets || []).forEach((n) => {
    const p = parseSheetYM(n);
    if (p && (!best || p.y > best.y || (p.y === best.y && p.m > best.m))) best = p;
  });
  if (best) {
    let y = best.y;
    let m = best.m + 1;
    if (m > 11) { m = 0; y++; }
    return { y, m };
  }
  const d = new Date();
  return { y: d.getFullYear(), m: d.getMonth() };
}

export function getMonthInfo(sheet) {
  const cur = currentMonthYM();
  if (sheet === "Mevcut Ay") {
    return { label: `${TR_MONTH_NAMES[cur.m]} ${cur.y}`, cap: "Mevcut ay", kind: "cur" };
  }
  if (sheet === "Gelecek Ay") {
    let y = cur.y;
    let m = cur.m + 1;
    if (m > 11) { m = 0; y++; }
    return { label: `${TR_MONTH_NAMES[m]} ${y}`, cap: "Gelecek ay", kind: "next" };
  }
  const p = parseSheetYM(sheet);
  return { label: p ? `${TR_MONTH_NAMES[p.m]} ${p.y}` : sheet, cap: "Geçmiş ay", kind: "past" };
}

export function getOrderedSheets() {
  const vals = AppState.availableSheets.length
    ? AppState.availableSheets.slice()
    : ["Mevcut Ay", "Gelecek Ay"];
  if (!vals.includes("Mevcut Ay")) vals.unshift("Mevcut Ay");
  if (!vals.includes("Gelecek Ay")) vals.unshift("Gelecek Ay");

  const rank = (v) => {
    if (v === "Gelecek Ay") return [3, 0, 0];
    if (v === "Mevcut Ay") return [2, 0, 0];
    const p = parseSheetYM(v);
    return p ? [1, p.y, p.m] : [0, 0, 0];
  };

  return vals
    .map((v, i) => ({ v, i, r: rank(v) }))
    .sort((a, b) => (b.r[0] - a.r[0]) || (b.r[1] - a.r[1]) || (b.r[2] - a.r[2]) || (a.i - b.i))
    .map((x) => x.v);
}

export function syncBudgetTopBar() {
  const sheet = AppState.activeSheet || "Mevcut Ay";
  const info = getMonthInfo(sheet);
  const mnav = document.getElementById("monthNav");
  const titleEl = document.getElementById("mnTitle");
  const subEl = document.getElementById("mnSub");
  const prevBtn = document.getElementById("mnPrev");
  const nextBtn = document.getElementById("mnNext");

  if (titleEl) titleEl.textContent = info.label;
  if (subEl) subEl.textContent = info.cap;
  if (mnav) {
    mnav.classList.remove("past", "next");
    if (info.kind === "past") mnav.classList.add("past");
    if (info.kind === "next") mnav.classList.add("next");
  }

  const list = getOrderedSheets();
  const selEl = document.getElementById("sheetSelect");
  if (selEl) {
    selEl.innerHTML = list.map((s) => {
      const mInfo = getMonthInfo(s);
      const label = (s === "Mevcut Ay" || s === "Gelecek Ay") ? `${s} (${mInfo.label})` : s;
      return `<option value="${esc(s)}"${s === sheet ? " selected" : ""}>${esc(label)}</option>`;
    }).join("");
  }

  const idx = list.indexOf(sheet);
  // Sol ok (<): Gelecek Ay (idx - 1), Sağ ok (>): Geçmiş Aylar (idx + 1)
  if (prevBtn) prevBtn.disabled = idx <= 0;
  if (nextBtn) nextBtn.disabled = idx < 0 || idx >= list.length - 1;

  const edge = document.getElementById("edgeIndicator");
  const banner = document.getElementById("pastMonthBannerContainer");
  const pill = document.getElementById("pastMonthBannerPill");
  const bText = document.getElementById("pastMonthBannerText");

  if (edge) {
    edge.className = "edge-indicator";
    if (AppState.currentModule === "budget") {
      if (info.kind === "next") edge.classList.add("next-month");
      else if (info.kind === "past") edge.classList.add("past-month");
    }
  }

  if (banner && pill && bText) {
    if (sheet === "Mevcut Ay") {
      banner.style.display = "none";
    } else if (sheet === "Gelecek Ay") {
      pill.classList.add("next-theme");
      bText.textContent = "Gelecek Ay Hazırlığı •";
      banner.style.display = "flex";
    } else {
      pill.classList.remove("next-theme");
      bText.textContent = `${info.label} İnceleniyor •`;
      banner.style.display = "flex";
    }
  }
}

export async function selectSheet(sheetName) {
  if (!sheetName) return;
  AppState.activeSheet = sheetName;
  syncBudgetTopBar();

  if (AppState.memoryCache[sheetName]) {
    renderBudgetDashboard(AppState.memoryCache[sheetName]);
  } else {
    const cardEl = document.getElementById("cardVal");
    if (cardEl) cardEl.textContent = "...";
  }

  try {
    const data = await apiGet("getDashboardData", { sheet: sheetName }, "budgetSheet");
    if (data && AppState.activeSheet === sheetName) {
      AppState.memoryCache[sheetName] = data;
      renderBudgetDashboard(data);
    }
  } catch (err) {
    if (err.name !== "AbortError") {
      showToast("Ay verisi alınamadı");
    }
  }
}

export function stepMonth(dir) {
  if (AppState.currentModule !== "budget") return;
  const list = getOrderedSheets();
  const idx = list.indexOf(AppState.activeSheet);
  const nextIdx = idx + dir;
  if (idx < 0 || nextIdx < 0 || nextIdx >= list.length) return;
  selectSheet(list[nextIdx]);
}

export function openMonthPicker() {
  const list = getOrderedSheets();
  const cur = AppState.activeSheet;
  let html = `<h3>Ay Seçin</h3><p>Görüntülemek istediğiniz dönemi seçin.</p><div class="copts">`;
  list.forEach((s) => {
    const info = getMonthInfo(s);
    const active = s === cur;
    html += `<button type="button" class="copt${active ? " cur" : ""}" data-pick-sheet="${esc(s)}">${active ? "✓ " : ""}${esc(info.label)} <span style="opacity:0.7;font-weight:500;">(${esc(info.cap)})</span></button>`;
  });
  html += `</div><button type="button" class="cclose" id="btnCloseCenterModal">Kapat</button>`;
  openCenterModal(html);

  const box = document.getElementById("centerModalBox");
  box.querySelectorAll("[data-pick-sheet]").forEach((btn) => {
    btn.onclick = () => {
      const target = btn.getAttribute("data-pick-sheet");
      closeCenterModal();
      selectSheet(target);
    };
  });
  const closeBtn = document.getElementById("btnCloseCenterModal");
  if (closeBtn) closeBtn.onclick = closeCenterModal;
}

/* ---------- GİZLİLİK MASKESİ & KART LİMİTİ (2.html ile birebir) ---------- */
export function updateBudgetMaskedDisplay() {
  const d = AppState.currentData;
  if (!d) return;

  const remEl = document.getElementById("remVal");
  const cardEl = document.getElementById("cardVal");
  const manEl = document.getElementById("manualVal");
  const trEl = document.getElementById("trVal");
  const incEl = document.getElementById("incVal");

  if (remEl) {
    if (AppState.maskedState.rem) {
      remEl.textContent = "••••••";
      remEl.classList.add("masked");
      remEl.style.color = "";
    } else {
      const remStr = d.remaining != null ? String(d.remaining) : formatCurrency(parseAmountToNum(d.cardLimit || 0) - parseAmountToNum(d.cardTotal || 0), "€");
      remEl.textContent = remStr;
      remEl.classList.remove("masked");
      remEl.style.color = remStr.includes("-") ? "var(--red)" : "var(--green)";
    }
  }

  if (cardEl) {
    if (cardTempTimeout) { clearTimeout(cardTempTimeout); cardTempTimeout = null; }
    cardEl.style.color = "";
    cardEl.textContent = d.cardTotal != null ? String(d.cardTotal) : formatCurrency(0, "€");
  }

  const applyMask = (el, key, val) => {
    if (!el) return;
    if (AppState.maskedState[key]) {
      el.textContent = "••••••";
      el.classList.add("masked");
    } else {
      el.textContent = val != null ? String(val) : "€0,00";
      el.classList.remove("masked");
    }
  };

  applyMask(manEl, "manual", d.manualTotal || "€0,00");
  applyMask(trEl, "tr", d.trTotal || "€0,00");
  applyMask(incEl, "inc", d.incomeTotal || "€0,00");
}

function openCardPrivacyModal(key, title) {
  const isMasked = !!AppState.maskedState[key];
  openCenterModal(`
    <h3>${esc(title)}</h3>
    <p>Bu kart uygulama açılışında nasıl görünsün?</p>
    <div class="copts">
      <button type="button" class="copt${isMasked ? " cur" : ""}" id="privHide">🙈 Varsayılan Gizli (••••)</button>
      <button type="button" class="copt${!isMasked ? " cur" : ""}" id="privShow">👁️ Varsayılan Açık</button>
    </div>
    <button type="button" class="cclose" id="privCancel">Vazgeç</button>
  `);
  const save = (val) => {
    AppState.maskedState[key] = val;
    const saved = Storage.getJSON(LS_KEYS.PRIVACY_DEFAULTS, {}) || {};
    saved[key] = val;
    Storage.setJSON(LS_KEYS.PRIVACY_DEFAULTS, saved);
    updateBudgetMaskedDisplay();
    closeCenterModal();
    showToast("Gizlilik tercihi kaydedildi");
  };
  document.getElementById("privHide").onclick = () => save(true);
  document.getElementById("privShow").onclick = () => save(false);
  document.getElementById("privCancel").onclick = closeCenterModal;
}

function openCardLimitModal() {
  const currentLimit = AppState.currentData && AppState.currentData.cardLimit ? AppState.currentData.cardLimit : "€0,00";
  const content = document.getElementById("modalDynamicContent");
  content.innerHTML = `
    <h3 class="modal-title">Kart Harcama Limiti</h3>
    <div class="form-group">
      <label for="lblCurrentCardLimit">Mevcut Hedef Limit</label>
      <input type="text" id="lblCurrentCardLimit" class="form-input" readonly value="${esc(currentLimit)}" style="color:var(--accent); font-weight:700; background:rgba(56, 189, 248, 0.08); border-color:var(--accent);">
    </div>
    <div class="form-group">
      <label for="mNewCardLimit">Yeni Kart Harcama Limiti (€)</label>
      <input type="text" id="mNewCardLimit" class="form-input" inputmode="decimal" placeholder="örn: 300,00 €" autocomplete="off">
    </div>
    <div class="modal-actions">
      <button type="button" class="btn-submit" id="btnSaveCardLimit">Kaydet</button>
      <button type="button" class="btn-cancel" id="btnCancelCardLimit">Vazgeç</button>
    </div>
  `;
  openModal("modalDynamic");
  setTimeout(() => document.getElementById("mNewCardLimit")?.focus(), 80);

  document.getElementById("btnCancelCardLimit").onclick = () => closeModal("modalDynamic");
  document.getElementById("btnSaveCardLimit").onclick = async () => {
    const val = document.getElementById("mNewCardLimit").value.trim();
    if (!val) {
      showToast("Yeni limit girin");
      return;
    }
    const btn = document.getElementById("btnSaveCardLimit");
    btn.disabled = true;
    btn.textContent = "Kaydediliyor...";
    try {
      await apiPost({
        action: "updateCardLimit",
        sheet: AppState.activeSheet,
        limit: val
      });
      closeModal("modalDynamic");
      delete AppState.memoryCache[AppState.activeSheet];
      showToast("Kart limiti güncellendi");
      await selectSheet(AppState.activeSheet);
    } catch (e) {
      showToast(e.message || "Limit güncellenemedi");
      btn.disabled = false;
      btn.textContent = "Kaydet";
    }
  };
}

/* ---------- DASHBOARD & LİSTE RENDER ---------- */
export function renderBudgetProgressBar(d = AppState.currentData) {
  const wrap = document.getElementById("budgetProgressWrap");
  if (!wrap) return;

  const isEnabled = Storage.get(LS_KEYS.BUDGET_PROG_ENABLED, "1") === "1";
  const sheet = AppState.activeSheet;
  const show = isEnabled && d && (sheet === "Mevcut Ay" || sheet === "Gelecek Ay");
  if (!show) {
    wrap.style.display = "none";
    return;
  }

  const targetLimit = parseAmountToNum(d.cardLimit || 0);
  const paidCard = parseAmountToNum(d.cardTotal || 0);
  const remCard = Math.max(0, targetLimit - paidCard);

  let paidMan = 0, remMan = 0;
  (d.manualItems || []).forEach((it) => {
    const amt = parseAmountToNum(it.amount);
    if (!it.date || String(it.date).trim() === "") remMan += amt;
    else paidMan += amt;
  });

  let sumT = 0, sumE = 0;
  (d.trItems || []).forEach((it) => {
    const t = parseAmountToNum(it.amount);
    const e = parseAmountToNum(it.eurAmount || 0);
    if (t > 0 && e > 0) { sumT += t; sumE += e; }
  });
  const trRate = (sumT > 0 && sumE > 0) ? sumE / sumT : (1 / 55);

  let paidTr = 0, remTr = 0;
  (d.trItems || []).forEach((it) => {
    const t = parseAmountToNum(it.amount);
    const e = parseAmountToNum(it.eurAmount || 0);
    const eur = e > 0 ? e : (t > 0 ? t * trRate : 0);
    if (!it.date || String(it.date).trim() === "") remTr += eur;
    else paidTr += eur;
  });

  const totalOdenen = paidCard + paidMan + paidTr;
  const totalKalan = remCard + remMan + remTr;
  const grand = totalOdenen + totalKalan;
  const pctPaid = grand > 0 ? Math.round((totalOdenen / grand) * 100) : 0;
  const pctRem = grand > 0 ? (100 - pctPaid) : 0;

  const isExpanded = Storage.get(LS_KEYS.BUDGET_PROG_OPEN, "0") === "1";
  wrap.style.display = "block";
  wrap.classList.toggle("expanded", isExpanded);
  wrap.setAttribute("aria-expanded", String(isExpanded));

  const hdr = document.getElementById("budgetProgHeader");
  if (hdr) hdr.style.display = isExpanded ? "flex" : "none";

  document.getElementById("budgetProgPaidLbl").textContent = `€${formatNum(totalOdenen)} (%${pctPaid})`;
  document.getElementById("budgetProgRemLbl").textContent = `€${formatNum(totalKalan)} (%${pctRem})`;
  document.getElementById("budgetProgPaidBar").style.width = `${pctPaid}%`;
  document.getElementById("budgetProgRemBar").style.width = `${pctRem}%`;
  document.getElementById("budgetProgPct").textContent = `%${pctPaid} ▾`;
}

export function openBudgetProgressSettingModal() {
  const isEnabled = Storage.get(LS_KEYS.BUDGET_PROG_ENABLED, "1") === "1";
  openCenterModal(`
    <h3>Ödenen / Kalan Çubuğu</h3>
    <p>Bütçe ana ekranında ödenen ve kalan ilerleme çubuğu gösterilsin mi?</p>
    <div class="copts">
      <button type="button" class="copt${isEnabled ? " cur" : ""}" id="btnProgEnable">${isEnabled ? "✓ " : ""}👁️ Göster (Olsun)</button>
      <button type="button" class="copt${!isEnabled ? " cur" : ""}" id="btnProgDisable">${!isEnabled ? "✓ " : ""}🙈 Gizle (Olmasın)</button>
    </div>
    <button type="button" class="cclose" id="btnProgCancel">Vazgeç</button>
  `);
  const save = (val) => {
    Storage.set(LS_KEYS.BUDGET_PROG_ENABLED, val ? "1" : "0");
    renderBudgetProgressBar(AppState.currentData);
    closeCenterModal();
    showToast(val ? "İlerleme çubuğu açıldı" : "İlerleme çubuğu gizlendi");
  };
  document.getElementById("btnProgEnable").onclick = () => save(true);
  document.getElementById("btnProgDisable").onclick = () => save(false);
  document.getElementById("btnProgCancel").onclick = closeCenterModal;
}

export function renderBudgetDashboard(data) {
  AppState.currentData = data;
  updateBudgetMaskedDisplay();
  renderBudgetProgressBar(data);
  renderBudgetList();
}

function syncBudgetTabLabels() {
  document.querySelectorAll("#budgetTabsRow [data-btab]").forEach((b) => {
    const t = b.getAttribute("data-btab");
    const isActive = t === AppState.activeBudgetTab;
    b.classList.toggle("active", isActive);
    const base = BUDGET_TAB_LABELS[t] || b.textContent;
    if (isActive && budgetSortMode === "amount") {
      b.innerHTML = `${base}<span style="position:absolute;right:5px;top:50%;transform:translateY(-50%);font-size:10px;opacity:0.85;pointer-events:none;">↓</span>`;
    } else {
      b.textContent = base;
    }
  });
}

export function switchBudgetTab(tab) {
  AppState.activeBudgetTab = tab;
  syncBudgetTabLabels();
  renderBudgetList();
}

function getSortTimestamp(item) {
  if (item.date && String(item.date).trim() !== "") {
    return parseDateToTimestamp(item.date, false);
  }
  const m = String(item.merchant || "").match(/\((\d{1,2})\.(\d{1,2})\)/);
  if (m) {
    const day = parseInt(m[1], 10);
    const month = parseInt(m[2], 10) - 1;
    const year = new Date().getFullYear();
    return new Date(year, month, day).getTime();
  }
  return Number.MAX_SAFE_INTEGER;
}

export function renderBudgetList() {
  const container = document.getElementById("budgetListContainer");
  const badge = document.getElementById("budgetSearchSumBadge");
  if (!container) return;

  if (!AppState.currentData) {
    container.innerHTML = `<div class="empty">Yükleniyor...</div>`;
    return;
  }

  const sheet = AppState.activeSheet;
  const canManage = sheet === "Mevcut Ay" || sheet === "Gelecek Ay";
  const tab = AppState.activeBudgetTab;
  const isIncome = tab === "income";

  let rawItems = [];
  if (tab === "card") rawItems = AppState.currentData.cardItems || [];
  else if (tab === "manual") rawItems = AppState.currentData.manualItems || [];
  else if (tab === "tr") rawItems = AppState.currentData.trItems || [];
  else if (tab === "income") rawItems = AppState.currentData.incomeItems || [];

  if (AppState.isSearchActiveBudget && AppState.searchQueryBudget) {
    const q = AppState.searchQueryBudget.toLowerCase();
    rawItems = rawItems.filter((item) =>
      `${item.merchant || ""} ${item.card || ""} ${item.amount || ""} ${item.date || ""}`
        .toLowerCase()
        .includes(q)
    );
    let totalSum = 0;
    rawItems.forEach((item) => {
      totalSum += parseAmountToNum(tab === "tr" ? (item.eurAmount || 0) : (item.amount || 0));
    });
    if (badge) {
      badge.textContent = `(${rawItems.length}) ${formatCurrency(totalSum, "€")}`;
      badge.style.display = "inline-block";
    }
  } else if (badge) {
    badge.style.display = "none";
  }

  if (!rawItems.length) {
    container.innerHTML = `<div class="empty">${AppState.isSearchActiveBudget ? "Aramaya uygun kayıt bulunamadı." : "Kayıt bulunamadı."}</div>`;
    return;
  }

  const items = [...rawItems].sort((a, b) => {
    if (budgetSortMode === "amount") {
      return parseAmountToNum(b.amount) - parseAmountToNum(a.amount) || (b.rowIndex || 0) - (a.rowIndex || 0);
    }
    const pendA = !a.date || String(a.date).trim() === "";
    const pendB = !b.date || String(b.date).trim() === "";
    if (pendA && pendB) return getSortTimestamp(a) - getSortTimestamp(b);
    if (pendA !== pendB) return pendA ? -1 : 1;
    return getSortTimestamp(b) - getSortTimestamp(a) || (b.rowIndex || 0) - (a.rowIndex || 0);
  });

  const itemColor = isIncome ? "var(--green)" : "var(--red)";
  const sign = isIncome ? "+" : "-";

  const html = items.map((item) => {
    const isPending = !item.date || String(item.date).trim() === "";
    let subText = isPending ? `<span class="badge-pending">⏳ Bekliyor</span>` : esc(item.date);
    if (item.card) subText += ` • ${esc(item.card)}`;
    if (tab === "tr" && item.rate) subText += ` • Kur: ${esc(item.rate)}`;

    const eurSub = (tab === "tr" && item.eurAmount) ? `<div class="sub-eur">${esc(item.eurAmount)}</div>` : "";
    const cardHtml = `
      <div class="item-card${isPending ? " pending-card" : ""}">
        <div class="item-left">
          <div class="name">${esc(item.merchant || "Açıklamasız")}</div>
          <div class="sub">${subText}</div>
        </div>
        <div class="item-right" style="color:${itemColor};">
          ${sign}${esc(formatAmount(item.amount))}
          ${eurSub}
        </div>
      </div>
    `;

    if (!canManage) {
      return `<div class="row-wrapper" data-row-index="${item.rowIndex}">${cardHtml}</div>`;
    }

    return `
      <div class="swipe-container" data-row-index="${item.rowIndex}">
        <div class="swipe-actions" style="width:150px;">
          <button type="button" class="swipe-btn edit" data-bact="edit" data-row="${item.rowIndex}">Düzenle</button>
          <button type="button" class="swipe-btn delete" data-bact="del" data-row="${item.rowIndex}">Sil</button>
        </div>
        ${cardHtml}
      </div>
    `;
  }).join("");

  container.innerHTML = html;
}

/* ---------- SATIR İÇİ ARAMA ---------- */
export function openBudgetSearch() {
  if (AppState.isSearchActiveBudget) {
    closeBudgetSearch();
    return;
  }
  AppState.isSearchActiveBudget = true;
  document.getElementById("budgetSearchBar").classList.add("active");
  document.getElementById("btnBudgetSearchOpen")?.classList.add("active");
  const input = document.getElementById("liveSearchInputBudget");
  input.value = AppState.searchQueryBudget;
  setTimeout(() => input.focus(), 60);
  renderBudgetList();
}

export function closeBudgetSearch() {
  AppState.isSearchActiveBudget = false;
  AppState.searchQueryBudget = "";
  document.getElementById("liveSearchInputBudget").value = "";
  document.getElementById("budgetSearchSumBadge").style.display = "none";
  document.getElementById("budgetSearchBar").classList.remove("active");
  document.getElementById("btnBudgetSearchOpen")?.classList.remove("active");
  renderBudgetList();
}

/* ---------- KAYIT EKLE / DÜZENLE / SİL / AY TAŞI ---------- */
function getComboboxList(kind) {
  const s = AppState.settingsData || {};
  if (kind === "desc") {
    if (modalSelectedType === "manual") return s.manualKime || [];
    if (modalSelectedType === "income") return s.gelirNereden || [];
    if (modalSelectedType === "tr") return s.trNereye || [];
    return [];
  }
  if (kind === "account") {
    if (modalSelectedType === "card") return s.cardList || [];
    if (modalSelectedType === "manual") return s.manualHesap || [];
    return [];
  }
  return [];
}

function populateDropdown(kind, filterText = "") {
  const dd = document.getElementById(kind === "desc" ? "descDropdown" : "accountDropdown");
  if (!dd) return;
  const list = getComboboxList(kind).filter((x) => x.toLowerCase().includes(filterText.toLowerCase()));
  if (!list.length) {
    dd.innerHTML = `<div style="padding:10px 12px; font-size:12px; color:var(--text-dim);">Eşleşen kayıt bulunamadı</div>`;
    return;
  }
  dd.innerHTML = list.map((x) => `<div class="combobox-item" data-pick-val="${esc(x)}">${esc(x)}</div>`).join("");
}

export function closeAllComboboxes() {
  document.querySelectorAll(".combobox-dropdown").forEach((d) => d.classList.remove("open"));
}

function setModalType(type, clearInputs = true) {
  modalSelectedType = type;
  closeAllComboboxes();

  if (clearInputs) {
    document.getElementById("mDesc").value = "";
    document.getElementById("mAccount").value = "";
  }

  document.querySelectorAll("#budgetTypeSwitcher [data-btype]").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-btype") === type);
  });

  const lblDateTitle = document.getElementById("lblDateTitle");
  const lblAmt = document.getElementById("lblAmount");
  const lblDesc = document.getElementById("lblDesc");
  const lblAccountTitle = document.getElementById("lblAccountTitle");
  const mAmt = document.getElementById("mAmount");
  const mDesc = document.getElementById("mDesc");
  const fgAcc = document.getElementById("fgAccount");
  const btnDescDd = document.getElementById("btnDescDropdown");

  if (type === "card") {
    lblDateTitle.textContent = "Tarih";
    lblDesc.textContent = "Satıcı";
    lblAmt.textContent = "Tutar (€)";
    mAmt.placeholder = "örn: 25,50 €";
    mDesc.placeholder = "örn: Rewe, Amazon";
    fgAcc.style.display = "block";
    lblAccountTitle.textContent = "Kart";
    btnDescDd.style.display = "none";
  } else if (type === "manual") {
    lblDateTitle.textContent = "Tarih (İsteğe Bağlı / Boş = Bekliyor)";
    lblDesc.textContent = "Kime / Açıklama";
    lblAmt.textContent = "Tutar (€)";
    mAmt.placeholder = "örn: 50,00 €";
    mDesc.placeholder = "örn: Kira";
    fgAcc.style.display = "block";
    lblAccountTitle.textContent = "Hesap / Ödeme Türü";
    btnDescDd.style.display = "flex";
  } else if (type === "tr") {
    lblDateTitle.textContent = "Tarih (İsteğe Bağlı / Boş = Bekliyor)";
    lblDesc.textContent = "Nereye / Açıklama";
    lblAmt.textContent = "Tutar (₺)";
    mAmt.placeholder = "örn: 500,00 ₺";
    mDesc.placeholder = "örn: Spotify, Enpara";
    fgAcc.style.display = "none";
    btnDescDd.style.display = "flex";
  } else if (type === "income") {
    lblDateTitle.textContent = "Tarih (İsteğe Bağlı / Boş = Bekliyor)";
    lblDesc.textContent = "Nereden / Açıklama";
    lblAmt.textContent = "Tutar (€)";
    mAmt.placeholder = "örn: 500,00 €";
    mDesc.placeholder = "örn: Maaş";
    fgAcc.style.display = "none";
    btnDescDd.style.display = "flex";
  }
}

export function openBudgetAddModal() {
  const sheet = AppState.activeSheet;
  if (sheet !== "Mevcut Ay" && sheet !== "Gelecek Ay") {
    openCenterModal(`
      <h3>Geçmiş Aydasınız</h3>
      <p>${esc(getMonthInfo(sheet).label)} inceleniyor. Mevcut Ay'a dönüp yeni kayıt eklemek ister misiniz?</p>
      <div class="copts">
        <button type="button" class="copt cur" id="btnSwitchCurAdd">Mevcut Ay'a Dön ve Ekle</button>
      </div>
      <button type="button" class="cclose" id="btnCancelCurAdd">Vazgeç</button>
    `);
    document.getElementById("btnSwitchCurAdd").onclick = async () => {
      closeCenterModal();
      await selectSheet("Mevcut Ay");
      openBudgetAddModal();
    };
    document.getElementById("btnCancelCurAdd").onclick = closeCenterModal;
    return;
  }

  editingRowIndex = null;
  document.getElementById("lblModalBudgetTitle").textContent = "Kayıt Ekle";
  document.getElementById("btnBudgetSubmit").textContent = "Kaydet";
  document.getElementById("budgetTypeSwitcher").style.display = "flex";
  document.getElementById("btnMoveMonthAction").style.display = "none";

  const tab = AppState.activeBudgetTab;
  setModalType(tab);
  document.getElementById("mDate").value = tab === "card" ? getLocalTodayISO() : "";
  document.getElementById("mAmount").value = "";
  document.getElementById("mDesc").value = "";
  document.getElementById("mAccount").value = "";
  openModal("modalBudget");
}

function openEditBudgetModal(type, item) {
  editingRowIndex = item.rowIndex;
  document.getElementById("lblModalBudgetTitle").textContent = "Kaydı Düzenle";
  document.getElementById("btnBudgetSubmit").textContent = "Güncelle";
  document.getElementById("budgetTypeSwitcher").style.display = "none";

  const moveBtn = document.getElementById("btnMoveMonthAction");
  if (AppState.activeSheet === "Mevcut Ay") {
    moveBtn.style.display = "block";
    moveBtn.textContent = "Gelecek Ay'a Aktar (-EH / -EG)";
  } else if (AppState.activeSheet === "Gelecek Ay") {
    moveBtn.style.display = "block";
    moveBtn.textContent = "Mevcut Ay'a Geri Aktar";
  } else {
    moveBtn.style.display = "none";
  }

  setModalType(type, false);
  document.getElementById("mDate").value = dmyToISO(item.date);
  document.getElementById("mAmount").value = formatAmountForInput(item.amount);
  document.getElementById("mDesc").value = item.merchant || "";
  document.getElementById("mAccount").value = item.card || "";
  closeAllSwipes();
  openModal("modalBudget");
}

async function submitBudgetEntry() {
  if (isSubmitting) return;
  const amountVal = document.getElementById("mAmount").value.trim();
  const descVal = document.getElementById("mDesc").value.trim();
  if (!amountVal || parseAmountToNum(amountVal) <= 0) {
    showToast("Geçerli bir tutar girin");
    return;
  }

  isSubmitting = true;
  const btn = document.getElementById("btnBudgetSubmit");
  const prevText = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Kaydediliyor...";

  try {
    const rawDate = document.getElementById("mDate").value;
    const dateFormatted = rawDate ? isoToDMY(rawDate) : "";
    let merchantText = descVal;
    if (dateFormatted) {
      merchantText = merchantText.replace(/\s*\(\d{1,2}\.\d{1,2}\)\s*$/, "").trim();
    }

    const payload = {
      date: dateFormatted,
      amount: amountVal,
      merchant: merchantText,
      card: document.getElementById("mAccount").value.trim()
    };

    const sheet = AppState.activeSheet || "Mevcut Ay";
    const isEdit = editingRowIndex !== null;

    await apiPost({
      action: isEdit ? "editEntry" : "addEntry",
      sheet,
      type: modalSelectedType,
      rowIndex: editingRowIndex,
      payload
    });

    closeModal("modalBudget");
    delete AppState.memoryCache[sheet];
    showToast(isEdit ? "Kayıt güncellendi" : "Kayıt eklendi");
    await selectSheet(sheet);
  } catch (err) {
    showToast(err.message || "Kaydedilemedi");
  } finally {
    btn.disabled = false;
    btn.textContent = prevText;
    isSubmitting = false;
  }
}

async function submitMoveMonthEntry() {
  if (isSubmitting || editingRowIndex === null) return;
  const currentSheet = AppState.activeSheet;
  const isMovingToNext = currentSheet === "Mevcut Ay";
  const tagSuffix = modalSelectedType === "income" ? "- EG" : "- EH";

  openCenterModal(`
    <h3>Ay Değiştir</h3>
    <p>${isMovingToNext
      ? `Bu kayıt Mevcut Ay'dan silinip Gelecek Ay'a (${tagSuffix}) taşınacak.`
      : `Bu kayıt Gelecek Ay'dan Mevcut Ay'a geri taşınacak (${tagSuffix} silinir).`}</p>
    <div class="copts">
      <button type="button" class="copt cur" id="btnConfirmMove">Taşı</button>
    </div>
    <button type="button" class="cclose" id="btnCancelMove">Vazgeç</button>
  `);
  document.getElementById("btnCancelMove").onclick = closeCenterModal;
  document.getElementById("btnConfirmMove").onclick = async () => {
    closeCenterModal();
    isSubmitting = true;
    try {
      const rawDate = document.getElementById("mDate").value;
      const dateFormatted = rawDate ? isoToDMY(rawDate) : "";
      let merchantVal = document.getElementById("mDesc").value.trim();
      if (isMovingToNext) {
        if (!merchantVal.includes("- EH") && !merchantVal.includes("- EG")) {
          merchantVal = `${merchantVal} ${tagSuffix}`.trim();
        }
      } else {
        merchantVal = merchantVal.replace(/\s*-\s*E[HG]/gi, "").trim();
      }

      await apiPost({
        action: "moveBudgetItem",
        sourceSheet: currentSheet,
        type: modalSelectedType,
        rowIndex: editingRowIndex,
        payload: {
          date: dateFormatted,
          amount: document.getElementById("mAmount").value.trim(),
          merchant: merchantVal,
          card: document.getElementById("mAccount").value.trim()
        }
      });

      closeModal("modalBudget");
      delete AppState.memoryCache["Mevcut Ay"];
      delete AppState.memoryCache["Gelecek Ay"];
      showToast("Kayıt taşındı");
      await selectSheet(currentSheet);
    } catch (err) {
      showToast(err.message || "Taşıma başarısız");
    } finally {
      isSubmitting = false;
    }
  };
}

function askDeleteBudgetItem(type, rowIndex) {
  openCenterModal(`
    <h3>Kayıt Silinsin mi?</h3>
    <p>Bu harcama/gelir kaydı kalıcı olarak silinecek.</p>
    <div class="copts">
      <button type="button" class="copt danger" id="btnConfirmDelBudget">Sil</button>
    </div>
    <button type="button" class="cclose" id="btnCancelDelBudget">Vazgeç</button>
  `);
  document.getElementById("btnCancelDelBudget").onclick = () => {
    closeCenterModal();
    closeAllSwipes();
  };
  document.getElementById("btnConfirmDelBudget").onclick = async () => {
    closeCenterModal();
    const sheet = AppState.activeSheet;
    try {
      await apiPost({
        action: "deleteEntry",
        sheet,
        type,
        rowIndex
      });
      delete AppState.memoryCache[sheet];
      showToast("Kayıt silindi");
      await selectSheet(sheet);
    } catch (err) {
      showToast(err.message || "Silinemedi");
      closeAllSwipes();
    }
  };
}

/* ---------- GEÇEN AYDAN / MEVCUT AYDAN ŞABLON AKTARIMI (OLD\2 ile birebir) ---------- */
function getTemplateDayNum(it) {
  if (it.date && String(it.date).trim() !== "") {
    const p = String(it.date).trim().split(".");
    if (p.length === 3) return parseInt(p[0], 10) || 99;
  }
  const match = String(it.merchant || "").match(/\((\d{1,2})\.(\d{1,2})\)/);
  if (match) return parseInt(match[1], 10) || 99;
  return 99;
}

export async function openLastMonthTemplateModal() {
  const currentActiveSheet = AppState.activeSheet || "Mevcut Ay";
  if (currentActiveSheet !== "Mevcut Ay" && currentActiveSheet !== "Gelecek Ay") {
    openCenterModal(`
      <h3>Aktarım Yapılamaz</h3>
      <p>Geçmiş aylara kayıt aktarımı yapılamaz. Lütfen 'Mevcut Ay' veya 'Gelecek Ay' sayfasına geçin.</p>
      <button type="button" class="cclose" id="btnTplWarnClose">Tamam</button>
    `);
    document.getElementById("btnTplWarnClose").onclick = closeCenterModal;
    return;
  }

  const listEl = document.getElementById("templateItemsList");
  const titleEl = document.getElementById("lblLastMonthTitle");
  const submitBtn = document.getElementById("btnTemplateSubmit");

  const now = new Date();
  const currentMonthText = `${now.getFullYear()} ${TR_MONTH_NAMES[now.getMonth()]}`;
  const pastMonthsList = (AppState.availableSheets || []).filter((s) => s !== "Mevcut Ay" && s !== "Gelecek Ay");
  const latestArchivedMonth = pastMonthsList.length > 0
    ? pastMonthsList[0]
    : (Storage.get(LS_KEYS.TEMPLATE_NAME, "Geçen Ay"));

  if (currentActiveSheet === "Gelecek Ay") {
    titleEl.textContent = `${currentMonthText} Kayıtları`;
    submitBtn.textContent = "Seçilenleri GELECEK Ay'a Ekle";
  } else {
    titleEl.textContent = `${latestArchivedMonth} Kayıtları`;
    submitBtn.textContent = "Seçilenleri MEVCUT Ay'a Ekle";
  }

  listEl.innerHTML = `<div class="empty">Kayıtlar yükleniyor...</div>`;
  openModal("modalTemplate");

  try {
    let items = [];
    if (currentActiveSheet === "Gelecek Ay") {
      const data = await apiGet("getDashboardData", { sheet: "Mevcut Ay" });
      if (data) {
        (data.manualItems || []).forEach((it) => items.push({ ...it, type: "manual", typeName: "HESAP" }));
        (data.trItems || []).forEach((it) => items.push({ ...it, type: "tr", typeName: "TR KART" }));
        (data.incomeItems || []).forEach((it) => items.push({ ...it, type: "income", typeName: "GELİR" }));
      }
    } else {
      const data = await apiGet("getLastMonthTemplate");
      if (data && Array.isArray(data.items) && data.items.length > 0) {
        items = data.items.filter((it) => it.type !== "card").map((it) => ({
          ...it,
          typeName: it.typeName || (it.type === "manual" ? "HESAP" : it.type === "tr" ? "TR KART" : "GELİR")
        }));
        AppState.loadedTemplateItems = items;
        Storage.setJSON(LS_KEYS.TEMPLATE_ITEMS, items);
        if (data.lastMonthName) {
          Storage.set(LS_KEYS.TEMPLATE_NAME, data.lastMonthName);
          titleEl.textContent = `${data.lastMonthName} Kayıtları`;
        }
      }
    }

    const cleanItems = items.filter((it) => it.type !== "card");
    if (!cleanItems.length) {
      listEl.innerHTML = `<div class="empty">Aktarılacak Hesap/TR/Gelir kaydı bulunamadı.</div>`;
      listEl._tplItems = [];
      return;
    }

    const targetSheet = currentActiveSheet === "Gelecek Ay" ? "Gelecek Ay" : "Mevcut Ay";
    const targetData = AppState.memoryCache[targetSheet] || AppState.currentData || {};
    const existingNames = new Set();
    ["manualItems", "trItems", "incomeItems"].forEach((key) => {
      (targetData[key] || []).forEach((it) => {
        const clean = String(it.merchant || "").toLowerCase().replace(/\s*\(\d{1,2}\.\d{1,2}\)\s*$/, "").trim();
        if (clean) existingNames.add(clean);
      });
    });

    const typePriority = { manual: 1, tr: 2, income: 3 };
    cleanItems.sort((a, b) => {
      const pA = typePriority[a.type] || 99;
      const pB = typePriority[b.type] || 99;
      if (pA !== pB) return pA - pB;
      return getTemplateDayNum(a) - getTemplateDayNum(b);
    });

    listEl.innerHTML = cleanItems.map((item, idx) => {
      const tagClass = `tag-${item.type}`;
      let subInfo = item.date ? esc(item.date) : `<span style="color:var(--orange);">⏳ Bekliyor</span>`;
      if (item.card) subInfo += ` • ${esc(item.card)}`;

      const cleanName = String(item.merchant || "").toLowerCase().replace(/\s*\(\d{1,2}\.\d{1,2}\)\s*$/, "").trim();
      const isAlreadyExists = existingNames.has(cleanName);
      const isCheckedAttr = isAlreadyExists ? "" : "checked";
      const existsBadgeHtml = isAlreadyExists
        ? `<span style="font-size:10px; font-weight:700; color:var(--orange); background:rgba(245,158,11,0.15); border:1px solid rgba(245,158,11,0.3); padding:2px 6px; border-radius:4px; margin-left:6px; white-space:nowrap;">⚠️</span>`
        : "";
      const rowStyle = isAlreadyExists
        ? ` style="opacity:0.55; border:2px solid rgba(245, 158, 11, 0.5);"`
        : "";

      return `
        <label class="template-item"${rowStyle}>
          <div style="display:flex; align-items:center; min-width:0;">
            <input type="checkbox" class="tpl-chk" data-idx="${idx}" ${isCheckedAttr}>
            <div style="min-width:0;">
              <div style="font-weight:600; font-size:13px; display:flex; align-items:center; flex-wrap:wrap; gap:2px;">
                <span class="template-tag ${tagClass}">${esc(item.typeName || "KAYIT")}</span>
                <span>${esc(item.merchant || "Açıklamasız")}</span>
                ${existsBadgeHtml}
              </div>
              <div style="font-size:11px; color:var(--text-dim); margin-top:2px;">${subInfo}</div>
            </div>
          </div>
          <div style="font-weight:700; font-size:14px; white-space:nowrap; margin-left:8px;">${esc(formatAmount(item.amount))}</div>
        </label>
      `;
    }).join("");

    listEl._tplItems = cleanItems;
    listEl._targetSheet = targetSheet;
  } catch (err) {
    listEl.innerHTML = `<div class="errbox" style="color:var(--red);">${esc(err.message || "Veri yüklenirken hata oluştu.")}</div>`;
  }
}

/* ---------- EVENT BAĞLANTILARI ---------- */
export function initBudgetModule() {
  document.getElementById("mnPrev").onclick = () => stepMonth(-1); // Sol: Gelecek Ay
  document.getElementById("mnNext").onclick = () => stepMonth(+1); // Sağ: Geçmiş Aylar
  const sheetSel = document.getElementById("sheetSelect");
  if (sheetSel) {
    sheetSel.onchange = (e) => selectSheet(e.target.value);
  }

  document.getElementById("pastMonthBannerPill").onclick = () => selectSheet("Mevcut Ay");

  const progWrap = document.getElementById("budgetProgressWrap");
  if (progWrap) {
    progWrap.onclick = () => {
      const next = Storage.get(LS_KEYS.BUDGET_PROG_OPEN, "0") !== "1";
      Storage.set(LS_KEYS.BUDGET_PROG_OPEN, next ? "1" : "0");
      renderBudgetProgressBar(AppState.currentData);
    };
  }

  const tabsRow = document.getElementById("budgetTabsRow");
  let tabLpTimer = null;
  let tabLpFired = false;
  let tabStartX = 0;
  let tabStartY = 0;

  tabsRow.addEventListener("pointerdown", (e) => {
    const btn = e.target.closest("[data-btab]");
    if (!btn) return;
    tabLpFired = false;
    clearTimeout(tabLpTimer);
    tabStartX = e.clientX;
    tabStartY = e.clientY;
    const tab = btn.getAttribute("data-btab");
    tabLpTimer = setTimeout(() => {
      tabLpFired = true;
      if (navigator.vibrate) navigator.vibrate(35);
      budgetSortMode = budgetSortMode === "date" ? "amount" : "date";
      AppState.activeBudgetTab = tab;
      syncBudgetTabLabels();
      renderBudgetList();
      showToast(budgetSortMode === "amount" ? "Tutara göre sıralandı (Yüksekten düşüğe)" : "Tarihe göre sıralandı");
    }, 450);
  });

  tabsRow.addEventListener("pointermove", (e) => {
    if (!tabLpTimer) return;
    if (Math.abs(e.clientX - tabStartX) > 10 || Math.abs(e.clientY - tabStartY) > 10) {
      clearTimeout(tabLpTimer);
      tabLpTimer = null;
    }
  });

  const cancelTabLp = () => { clearTimeout(tabLpTimer); tabLpTimer = null; };
  tabsRow.addEventListener("pointerup", cancelTabLp);
  tabsRow.addEventListener("pointercancel", cancelTabLp);
  tabsRow.addEventListener("contextmenu", (e) => {
    if (e.target.closest("[data-btab]")) e.preventDefault();
  });

  tabsRow.addEventListener("click", (e) => {
    if (tabLpFired) {
      e.preventDefault();
      e.stopPropagation();
      tabLpFired = false;
      return;
    }
    const btn = e.target.closest("[data-btab]");
    if (btn) switchBudgetTab(btn.getAttribute("data-btab"));
  });

  document.getElementById("btnBudgetSearchOpen").onclick = openBudgetSearch;
  document.getElementById("btnBudgetSearchClose").onclick = closeBudgetSearch;
  document.getElementById("liveSearchInputBudget").addEventListener("input", (e) => {
    AppState.searchQueryBudget = e.target.value.trim();
    renderBudgetList();
  });

  // Liste aksiyonları (Düzenle / Sil)
  document.getElementById("budgetListContainer").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-bact]");
    if (!btn) return;
    const act = btn.getAttribute("data-bact");
    const rowIdx = parseInt(btn.getAttribute("data-row"), 10);
    const tab = AppState.activeBudgetTab;
    const d = AppState.currentData;
    if (!d) return;

    const listMap = {
      card: d.cardItems || [],
      manual: d.manualItems || [],
      tr: d.trItems || [],
      income: d.incomeItems || []
    };
    const item = (listMap[tab] || []).find((x) => x.rowIndex === rowIdx);

    if (act === "edit" && item) openEditBudgetModal(tab, item);
    else if (act === "del") askDeleteBudgetItem(tab, rowIdx);
  });

  // Kart Harcaması kartı (2.html ile birebir): tek dokunuş 3sn kalan limit gösterir, basılı tutunca (500ms) limit modalı açar
  const cardExpEl = document.getElementById("cardExpSummaryCard");
  if (cardExpEl) {
    let clTimer = null;
    let clFired = false;
    cardExpEl.addEventListener("pointerdown", () => {
      clFired = false;
      clearTimeout(clTimer);
      clTimer = setTimeout(() => {
        clFired = true;
        if (navigator.vibrate) navigator.vibrate(40);
        openCardLimitModal();
      }, 500);
    });
    const cancelCl = () => { clearTimeout(clTimer); clTimer = null; };
    cardExpEl.addEventListener("pointermove", cancelCl);
    cardExpEl.addEventListener("pointercancel", cancelCl);
    cardExpEl.addEventListener("pointerup", () => {
      clearTimeout(clTimer);
      if (clFired) { clFired = false; return; }
      const d = AppState.currentData;
      const valEl = document.getElementById("cardVal");
      if (!d || !valEl) return;

      if (cardTempTimeout) clearTimeout(cardTempTimeout);

      const limitNum = parseAmountToNum(d.cardLimit);
      const spentNum = parseAmountToNum(d.cardTotal);
      const remNum = limitNum - spentNum;
      const remStr = formatNum(remNum);
      const limitClean = String(d.cardLimit || "€0,00").replace("€", "").trim();

      const now = new Date();
      const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      const remDays = Math.max(1, daysInMonth - now.getDate() + 1);
      const dailyNum = remNum > 0 ? remNum / remDays : 0;

      const line1 = `<div style="font-size:clamp(13px,3.6vw,15px);line-height:1.25;white-space:nowrap;">€${remStr} (€${limitClean})</div>`;
      const line2 = AppState.activeSheet === "Mevcut Ay"
        ? `<div style="font-size:clamp(11px,3vw,12px);font-weight:600;color:var(--text-dim);margin-top:3px;line-height:1.2;white-space:nowrap;">€${formatNum(dailyNum)} • ${remDays} gün</div>`
        : "";

      valEl.innerHTML = line1 + line2;
      valEl.style.color = remNum < 0 ? "var(--red)" : "var(--accent)";

      cardTempTimeout = setTimeout(() => {
        valEl.textContent = d.cardTotal != null ? String(d.cardTotal) : formatCurrency(0, "€");
        valEl.style.color = "var(--text)";
        cardTempTimeout = null;
      }, 3000);
    });
  }

  // Özet kartları: Tek dokunuş gizle/göster, basılı tutunca varsayılan gizlilik
  const grid = document.getElementById("budgetSummaryGrid");
  let lpTimer = null;
  let lpFired = false;

  grid.addEventListener("pointerdown", (e) => {
    const card = e.target.closest("[data-privacy-key]");
    if (!card) return;
    lpFired = false;
    clearTimeout(lpTimer);
    const key = card.getAttribute("data-privacy-key");
    const title = card.getAttribute("data-privacy-title");
    lpTimer = setTimeout(() => {
      lpFired = true;
      if (navigator.vibrate) navigator.vibrate(35);
      openCardPrivacyModal(key, title);
    }, 480);
  });

  const cancelCardPress = () => { clearTimeout(lpTimer); lpTimer = null; };
  grid.addEventListener("pointermove", cancelCardPress);
  grid.addEventListener("pointercancel", cancelCardPress);
  grid.addEventListener("pointerup", (e) => {
    clearTimeout(lpTimer);
    if (lpFired) { lpFired = false; return; }
    const card = e.target.closest("[data-privacy-key]");
    if (!card) return;
    const key = card.getAttribute("data-privacy-key");
    AppState.maskedState[key] = !AppState.maskedState[key];
    updateBudgetMaskedDisplay();
  });

  // Modal tipleri & combobox
  document.getElementById("budgetTypeSwitcher").addEventListener("click", (e) => {
    const b = e.target.closest("[data-btype]");
    if (b) setModalType(b.getAttribute("data-btype"));
  });

  document.getElementById("btnDescDropdown").onclick = (e) => {
    e.stopPropagation();
    const dd = document.getElementById("descDropdown");
    const open = dd.classList.contains("open");
    closeAllComboboxes();
    if (!open) {
      populateDropdown("desc", document.getElementById("mDesc").value.trim());
      dd.classList.add("open");
    }
  };
  document.getElementById("btnAccountDropdown").onclick = (e) => {
    e.stopPropagation();
    const dd = document.getElementById("accountDropdown");
    const open = dd.classList.contains("open");
    closeAllComboboxes();
    if (!open) {
      populateDropdown("account", document.getElementById("mAccount").value.trim());
      dd.classList.add("open");
    }
  };

  document.getElementById("mDesc").addEventListener("input", (e) => {
    if (modalSelectedType === "card") return;
    populateDropdown("desc", e.target.value.trim());
    document.getElementById("descDropdown").classList.add("open");
  });
  document.getElementById("mAccount").addEventListener("input", (e) => {
    populateDropdown("account", e.target.value.trim());
    document.getElementById("accountDropdown").classList.add("open");
  });

  document.getElementById("descDropdown").addEventListener("click", (e) => {
    const it = e.target.closest("[data-pick-val]");
    if (!it) return;
    document.getElementById("mDesc").value = it.getAttribute("data-pick-val");
    closeAllComboboxes();
  });
  document.getElementById("accountDropdown").addEventListener("click", (e) => {
    const it = e.target.closest("[data-pick-val]");
    if (!it) return;
    document.getElementById("mAccount").value = it.getAttribute("data-pick-val");
    closeAllComboboxes();
  });

  document.getElementById("btnBudgetSubmit").onclick = submitBudgetEntry;
  document.getElementById("btnMoveMonthAction").onclick = submitMoveMonthEntry;

  // Şablon aktarımı
  document.getElementById("btnTemplateToggleAll").onclick = () => {
    const chks = Array.from(document.querySelectorAll(".tpl-chk"));
    const allChecked = chks.every((c) => c.checked);
    chks.forEach((c) => { c.checked = !allChecked; });
  };
  document.getElementById("btnTemplateSubmit").onclick = async () => {
    const listEl = document.getElementById("templateItemsList");
    const items = listEl._tplItems || [];
    const targetSheet = listEl._targetSheet || "Mevcut Ay";
    const selected = [];
    document.querySelectorAll(".tpl-chk:checked").forEach((c) => {
      const idx = parseInt(c.getAttribute("data-idx"), 10);
      if (items[idx]) selected.push(items[idx]);
    });
    if (!selected.length) {
      showToast("Lütfen aktarmak için en az bir kayıt seçin");
      return;
    }
    const btn = document.getElementById("btnTemplateSubmit");
    const prevText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Aktarılıyor...";
    try {
      await apiPost({
        action: "importLastMonthItems",
        sheet: targetSheet,
        items: selected
      });
      closeModal("modalTemplate");
      delete AppState.memoryCache[targetSheet];
      showToast(`${selected.length} kayıt aktarıldı`);
      await selectSheet(targetSheet);
    } catch (err) {
      showToast(err.message || "Aktarım başarısız");
    } finally {
      btn.disabled = false;
      btn.textContent = prevText;
    }
  };
}
