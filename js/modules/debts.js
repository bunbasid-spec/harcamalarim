import { LS_KEYS } from "../config.js";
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

let modalDebtType = "debt";
let isSubmitting = false;
let debtsActiveCache = Storage.getJSON(LS_KEYS.DEBTS_ACTIVE, null);
let debtsArchiveCache = null;
let openDebtAccId = null;

function calculateDurationText(startDateStr, endDateStr) {
  if (!startDateStr) return "";
  const sParts = String(startDateStr).trim().split(".");
  if (sParts.length !== 3) return "";
  const start = new Date(parseInt(sParts[2], 10), parseInt(sParts[1], 10) - 1, parseInt(sParts[0], 10));
  let end = new Date();
  if (endDateStr) {
    const eParts = String(endDateStr).trim().split(".");
    if (eParts.length === 3) {
      end = new Date(parseInt(eParts[2], 10), parseInt(eParts[1], 10) - 1, parseInt(eParts[0], 10));
    }
  }
  if (end < start) return "(0 gün)";
  let years = end.getFullYear() - start.getFullYear();
  let months = end.getMonth() - start.getMonth();
  let days = end.getDate() - start.getDate();
  if (days < 0) {
    months -= 1;
    days += new Date(end.getFullYear(), end.getMonth(), 0).getDate();
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  const totalMonths = years * 12 + months;
  const parts = [];
  if (totalMonths > 0) parts.push(`${totalMonths} ay`);
  if (days > 0 || totalMonths === 0) parts.push(`${days} gün`);
  return `(${parts.join(" ")})`;
}

export async function loadDebtsData(silent = false) {
  const targetArchive = AppState.debtsArchive;
  try {
    const data = await apiGet("getDebtsData", { archive: targetArchive }, "debts");
    if (data) {
      if (targetArchive) debtsArchiveCache = data;
      else {
        debtsActiveCache = data;
        Storage.setJSON(LS_KEYS.DEBTS_ACTIVE, data);
      }
      if (AppState.debtsArchive === targetArchive) {
        AppState.debtsData = data;
        renderDebtsDashboard(data);
      }
    }
  } catch (err) {
    if (err.name !== "AbortError" && !silent) {
      showToast("Borç verileri alınamadı");
    }
  }
}

export function syncDebtsTopBar() {
  const actBtn = document.getElementById("btnDebtActive");
  const arcBtn = document.getElementById("btnDebtArchive");
  if (actBtn) actBtn.classList.toggle("active", !AppState.debtsArchive);
  if (arcBtn) arcBtn.classList.toggle("active", AppState.debtsArchive);

  const netCard = document.getElementById("cardDebtNet");
  const arcGetCard = document.getElementById("cardDebtArcGetCount");
  const netLbl = document.getElementById("lblDebtNetTitle");
  const giveLbl = document.getElementById("lblDebtGiveTitle");
  const getLbl = document.getElementById("lblDebtGetTitle");

  if (AppState.debtsArchive) {
    if (netCard) {
      netCard.style.gridColumn = "span 1";
      netCard.style.borderLeftColor = "var(--red)";
    }
    if (arcGetCard) arcGetCard.style.display = "block";
    if (netLbl) netLbl.textContent = "KAPANAN BORÇ";
    if (giveLbl) giveLbl.innerHTML = "KAPATTIĞIM<br>BORÇLAR";
    if (getLbl) getLbl.innerHTML = "TAHSİL ETTİĞİM<br>ALACAKLAR";
  } else {
    if (netCard) {
      netCard.style.gridColumn = "span 2";
      netCard.style.borderLeftColor = "";
    }
    if (arcGetCard) arcGetCard.style.display = "none";
    if (netLbl) netLbl.textContent = "NET BORÇ / ALACAK DURUMU";
    if (giveLbl) giveLbl.innerHTML = "BORÇLARIM (ALDIKLARIM)";
    if (getLbl) getLbl.innerHTML = "ALACAKLARIM (VERDİKLERİM)";
  }

  const histTabBtn = document.getElementById("tab-debt-history");
  if (histTabBtn) histTabBtn.style.display = AppState.debtsArchive ? "none" : "";
  if (AppState.debtsArchive && AppState.activeDebtTab === "history") {
    AppState.activeDebtTab = "debt";
    document.querySelectorAll("#debtsTabsRow [data-dtab]").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-dtab") === "debt");
    });
  }
}

export function updateDebtsMaskedDisplay() {
  const d = AppState.debtsData;
  if (!d) return;

  const netEl = document.getElementById("debtNetVal");
  const arcGetCountEl = document.getElementById("debtArcGetCountVal");

  if (AppState.debtsArchive) {
    if (netEl) {
      netEl.textContent = `${(d.debts || []).length} Adet`;
      netEl.classList.remove("masked");
      netEl.classList.add("val-rem");
      netEl.style.color = "var(--red)";
    }
    if (arcGetCountEl) {
      arcGetCountEl.textContent = `${(d.credits || []).length} Adet`;
      arcGetCountEl.classList.add("val-rem");
    }
  } else if (netEl) {
    netEl.classList.add("val-rem");
    if (AppState.maskedState.debtNet) {
      netEl.textContent = "••••••";
      netEl.classList.add("masked");
      netEl.style.color = "";
    } else {
      const valStr = d.netBalance != null ? String(d.netBalance) : "€0,00";
      netEl.textContent = formatAmount(valStr);
      netEl.classList.remove("masked");
      netEl.style.color = valStr.includes("-") ? "var(--red)" : "var(--green)";
    }
  }

  const setMask = (elId, key, val, color) => {
    const el = document.getElementById(elId);
    if (!el) return;
    if (AppState.maskedState[key]) {
      el.textContent = "••••••";
      el.classList.add("masked");
    } else {
      el.textContent = formatAmount(val);
      el.classList.remove("masked");
      el.style.color = color;
    }
  };

  setMask("debtGiveVal", "debtGive", d.totalDebt || 0, "var(--red)");
  setMask("debtGetVal", "debtGet", d.totalCredit || 0, "var(--green)");
}

export function renderDebtsDashboard(data) {
  AppState.debtsData = data;
  syncDebtsTopBar();
  updateDebtsMaskedDisplay();
  renderDebtsList();
}

export function switchDebtTab(tab) {
  AppState.activeDebtTab = tab;
  document.querySelectorAll("#debtsTabsRow [data-dtab]").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-dtab") === tab);
  });
  renderDebtsList();
}

export function renderDebtsList() {
  const container = document.getElementById("debtsListContainer");
  const badge = document.getElementById("debtsSearchSumBadge");
  if (!container) return;

  const d = AppState.debtsData;
  if (!d) {
    container.innerHTML = `<div class="empty">Yükleniyor...</div>`;
    return;
  }

  const tab = AppState.activeDebtTab;
  const isArchive = AppState.debtsArchive;

  if (tab === "history") {
    let history = [...(d.history || [])];
    if (AppState.isSearchActiveDebts && AppState.searchQueryDebts) {
      const q = AppState.searchQueryDebts.toLowerCase();
      history = history.filter((item) =>
        `${item.person || ""} ${item.note || item.type || ""} ${item.amount || ""} ${item.date || ""}`
          .toLowerCase()
          .includes(q)
      );
      const sum = history.reduce((acc, it) => acc + parseAmountToNum(it.amount || 0), 0);
      if (badge) {
        badge.textContent = `(${history.length}) ${formatCurrency(sum, "€")}`;
        badge.style.display = "inline-block";
      }
    } else if (badge) {
      badge.style.display = "none";
    }

    history.sort((a, b) => parseDateToTimestamp(b.date, false) - parseDateToTimestamp(a.date, false));
    if (!history.length) {
      container.innerHTML = `<div class="empty">Kayıt bulunamadı.</div>`;
      return;
    }

    container.innerHTML = history.map((h) => {
      const noteText = h.note || h.type || "";
      const isRepayment = noteText.toLowerCase().includes("geri ödeme");
      const itemColor = noteText.includes("Borç Alma")
        ? "var(--red)"
        : noteText.includes("Borç Verme")
          ? "var(--accent)"
          : "var(--green)";

      const cardHtml = `
        <div class="item-card">
          <div class="item-left">
            <div class="name">${esc(h.person || "Bilinmeyen")}</div>
            <div class="sub">${esc(h.date || "")}${noteText ? " • " + esc(noteText) : ""}</div>
          </div>
          <div class="item-right" style="color:${itemColor};">${esc(formatAmount(h.amount))}</div>
        </div>
      `;

      if (!isRepayment) {
        return `<div class="row-wrapper">${cardHtml}</div>`;
      }
      return `
        <div class="swipe-container" data-hrow="${h.rowIndex}">
          <div class="swipe-actions" style="width:150px;">
            <button type="button" class="swipe-btn edit" data-dact="hedit" data-row="${h.rowIndex}">Düzenle</button>
            <button type="button" class="swipe-btn delete" data-dact="hundo" data-row="${h.rowIndex}">Geri Al</button>
          </div>
          ${cardHtml}
        </div>
      `;
    }).join("");
    return;
  }

  let rawItems = tab === "debt" ? (d.debts || []) : (d.credits || []);
  if (AppState.isSearchActiveDebts && AppState.searchQueryDebts) {
    const q = AppState.searchQueryDebts.toLowerCase();
    rawItems = rawItems.filter((item) =>
      `${item.person || ""} ${item.totalAmount || item.amount || ""} ${item.remainingAmount || ""} ${item.date || ""}`
        .toLowerCase()
        .includes(q)
    );
    const sum = rawItems.reduce((acc, it) => acc + parseAmountToNum(isArchive ? (it.totalAmount || it.amount) : it.remainingAmount), 0);
    if (badge) {
      badge.textContent = `(${rawItems.length}) ${formatCurrency(sum, "€")}`;
      badge.style.display = "inline-block";
    }
  } else if (badge) {
    badge.style.display = "none";
  }

  if (!rawItems.length) {
    container.innerHTML = `<div class="empty">Kayıt bulunamadı.</div>`;
    return;
  }

  const isDebt = tab === "debt";
  const mainColor = isDebt ? "var(--red)" : "var(--green)";
  const initialLabel = isDebt ? "Borç Alındı" : "Borç Verildi";
  const initialColor = isDebt ? "var(--red)" : "var(--green)";
  const paymentColor = isDebt ? "var(--green)" : "var(--red)";

  container.innerHTML = rawItems.map((it) => {
    const total = formatAmount(it.totalAmount != null ? it.totalAmount : it.amount);
    const rem = formatAmount(it.remainingAmount != null ? it.remainingAmount : (it.totalAmount || it.amount));
    const paid = formatAmount(it.paidAmount || 0);
    const durationText = isArchive
      ? calculateDurationText(it.date, it.closeDate)
      : calculateDurationText(it.date, null);

    let histHtml = `
      <div class="acc-row">
        <span class="acc-date">📅 ${esc(it.date || "")}</span>
        <span class="acc-note">${initialLabel}</span>
        <span class="acc-amount" style="color:${initialColor};">${esc(total)}</span>
      </div>
    `;
    if (it.history && it.history.length > 0) {
      it.history
        .filter((h) => String(h.note || "").includes("Geri Ödeme"))
        .forEach((h) => {
          histHtml += `
            <div class="acc-row">
              <span class="acc-date">📅 ${esc(h.date || "")}</span>
              <span class="acc-note">Geri Ödeme</span>
              <span class="acc-amount" style="color:${paymentColor};">${esc(formatAmount(h.amount))}</span>
            </div>
          `;
        });
    }

    const archiveCloseHtml = (isArchive && it.closeDate) ? `
      <div class="acc-row" style="color:var(--text-dim); border-top:1px dashed rgba(255,255,255,0.08); margin-top:4px; padding-top:4px;">
        <span class="acc-date">📅 ${esc(it.closeDate)}</span>
        <span class="acc-note" style="color:var(--text-dim);">Kapanma Tarihi</span>
        <span class="acc-amount" style="color:var(--text-dim);">Kapandı</span>
      </div>
    ` : "";

    const actionsHtml = !isArchive
      ? `<div class="swipe-actions" style="width:225px;">
          <button type="button" class="swipe-btn pay" data-dact="pay" data-type="${tab}" data-row="${it.rowIndex}" data-person="${esc(it.person || "")}">Ödeme</button>
          <button type="button" class="swipe-btn close" data-dact="arc" data-type="${tab}" data-row="${it.rowIndex}">Kapat</button>
          <button type="button" class="swipe-btn delete" data-dact="del" data-type="${tab}" data-row="${it.rowIndex}">Sil</button>
        </div>`
      : `<div class="swipe-actions" style="width:75px;">
          <button type="button" class="swipe-btn delete" data-dact="del" data-type="${tab}" data-row="${it.rowIndex}">Sil</button>
        </div>`;

    const accId = `acc-debt-${it.rowIndex}`;
    const isOpen = openDebtAccId === accId;
    const totalNum = parseAmountToNum(it.totalAmount != null ? it.totalAmount : it.amount);
    const paidNum = parseAmountToNum(it.paidAmount || 0);
    const paidPct = totalNum > 0 ? Math.max(0, Math.min(100, Math.round((paidNum / totalNum) * 100))) : 0;
    const progBarHtml = !isArchive
      ? `<div style="position:absolute;left:0;right:0;bottom:0;height:3px;background:rgba(148,163,184,0.22);pointer-events:none;"><div style="height:100%;width:${paidPct}%;background:var(--green);transition:width 0.3s ease;"></div></div>`
      : "";

    return `
      <div class="swipe-container${isOpen ? " open" : ""}" data-drow="${it.rowIndex}">
        ${actionsHtml}
        <div class="item-card" data-dacc="${accId}"${!isArchive ? ' style="position:relative;overflow:hidden;"' : ""}>
          <div class="item-left">
            <div class="name"><span style="font-size:10px; color:var(--text-dim); margin-right:4px;">▼</span>${esc(it.person || "İsimsiz")} <span style="font-weight:normal; font-size:12px; color:var(--text-dim);">&nbsp;/&nbsp;${esc(durationText)}</span></div>
            <div class="sub">${isArchive ? `${esc(it.date || "")} • Kapanış: ${esc(it.closeDate || "")}` : `${esc(it.date || "")} • ${isDebt ? "Alınan" : "Verilen"}: ${esc(total)}`}</div>
          </div>
          <div class="item-right" style="color:${mainColor};">
            ${esc(isArchive ? total : rem)}
            <div class="sub-eur">${isArchive ? "Kapandı" : `${isDebt ? "Ödenen" : "Alınan"}: ${esc(paid)}`}</div>
          </div>
          ${progBarHtml}
        </div>
        <div class="accordion-body${isOpen ? " open" : ""}" id="${accId}">
          <div style="font-size:11px; font-weight:700; color:var(--text-dim); margin-bottom:6px; text-transform:uppercase;">İşlem Geçmişi</div>
          ${histHtml}
          ${archiveCloseHtml}
          <div class="acc-row" style="margin-top:6px; padding-top:6px; border-top:1px solid var(--border); font-weight:bold;">
            <span style="grid-column:span 2;">${isArchive ? "Kapanan Tutar" : "Kalan Tutar"}</span>
            <span class="acc-amount" style="color:${mainColor};">${esc(isArchive ? total : rem)}</span>
          </div>
        </div>
      </div>
    `;
  }).join("");
}

export function openDebtsSearch() {
  if (AppState.isSearchActiveDebts) {
    closeDebtsSearch();
    return;
  }
  AppState.isSearchActiveDebts = true;
  document.getElementById("debtsSearchBar").classList.add("active");
  document.getElementById("btnDebtsSearchOpen")?.classList.add("active");
  const inp = document.getElementById("liveSearchInputDebts");
  inp.value = AppState.searchQueryDebts;
  setTimeout(() => inp.focus(), 60);
  renderDebtsList();
}

export function closeDebtsSearch() {
  AppState.isSearchActiveDebts = false;
  AppState.searchQueryDebts = "";
  document.getElementById("liveSearchInputDebts").value = "";
  document.getElementById("debtsSearchSumBadge").style.display = "none";
  document.getElementById("debtsSearchBar").classList.remove("active");
  document.getElementById("btnDebtsSearchOpen")?.classList.remove("active");
  renderDebtsList();
}

export function openDebtAddModal() {
  modalDebtType = AppState.activeDebtTab === "credit" ? "credit" : "debt";
  document.querySelectorAll("#debtTypeSwitcher [data-dtype]").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-dtype") === modalDebtType);
  });
  const lbl = document.getElementById("lblDebtPerson");
  if (lbl) lbl.textContent = modalDebtType === "debt" ? "Kimden Borç Aldım" : "Kime Borç Verdim";
  document.getElementById("mDebtPerson").value = "";
  document.getElementById("mDebtDate").value = getLocalTodayISO();
  document.getElementById("mDebtAmount").value = "";
  openModal("modalDebt");
}

function openPaymentModal(debtType, rowIndex, personName) {
  document.getElementById("lblPaymentTitle").textContent = debtType === "debt"
    ? `${personName} İçin Ödeme Ekle`
    : `${personName} İçin Tahsilat Ekle`;
  document.getElementById("payDebtType").value = debtType;
  document.getElementById("payRowIndex").value = String(rowIndex);
  document.getElementById("payPersonName").value = personName;
  document.getElementById("payIsHistoryEdit").value = "false";
  document.getElementById("payDate").value = getLocalTodayISO();
  document.getElementById("payAmount").value = "";
  closeAllSwipes();
  openModal("modalPayment");
}

function openEditHistoryModal(h) {
  document.getElementById("lblPaymentTitle").textContent = `Ödeme Düzenle • ${h.person || ""}`;
  document.getElementById("payRowIndex").value = String(h.rowIndex);
  document.getElementById("payIsHistoryEdit").value = "true";
  document.getElementById("payDate").value = dmyToISO(h.date) || getLocalTodayISO();
  document.getElementById("payAmount").value = formatAmountForInput(h.amount);
  closeAllSwipes();
  openModal("modalPayment");
}

export function initDebtsModule() {
  const switchArchiveMode = (toArchive) => {
    if (AppState.debtsArchive === toArchive) return;
    AppState.debtsArchive = toArchive;
    syncDebtsTopBar();
    const cached = toArchive ? debtsArchiveCache : debtsActiveCache;
    if (cached) {
      AppState.debtsData = cached;
      renderDebtsDashboard(cached);
    } else {
      AppState.debtsData = null;
      const netEl = document.getElementById("debtNetVal");
      const arcGetEl = document.getElementById("debtArcGetCountVal");
      const giveEl = document.getElementById("debtGiveVal");
      const getEl = document.getElementById("debtGetVal");
      if (netEl) { netEl.textContent = "..."; netEl.classList.remove("masked"); }
      if (arcGetEl) arcGetEl.textContent = "...";
      if (giveEl && !AppState.maskedState.debtGive) giveEl.textContent = "...";
      if (getEl && !AppState.maskedState.debtGet) getEl.textContent = "...";
      renderDebtsList();
    }
    loadDebtsData(!!cached);
  };

  document.getElementById("btnDebtActive").onclick = () => switchArchiveMode(false);
  document.getElementById("btnDebtArchive").onclick = () => switchArchiveMode(true);

  document.getElementById("debtsTabsRow").addEventListener("click", (e) => {
    const b = e.target.closest("[data-dtab]");
    if (b) switchDebtTab(b.getAttribute("data-dtab"));
  });

  document.getElementById("btnDebtsSearchOpen").onclick = openDebtsSearch;
  document.getElementById("btnDebtsSearchClose").onclick = closeDebtsSearch;
  document.getElementById("liveSearchInputDebts").addEventListener("input", (e) => {
    AppState.searchQueryDebts = e.target.value.trim();
    renderDebtsList();
  });

  // Özet kartı gizliliği
  const grid = document.getElementById("debtsSummaryGrid");
  let lpTimer = null;
  let lpFired = false;
  grid.addEventListener("pointerdown", (e) => {
    const card = e.target.closest("[data-privacy-key]");
    if (!card) return;
    lpFired = false;
    clearTimeout(lpTimer);
    const key = card.getAttribute("data-privacy-key");
    if (AppState.debtsArchive && key === "debtNet") return;
    const title = card.getAttribute("data-privacy-title");
    lpTimer = setTimeout(() => {
      lpFired = true;
      if (navigator.vibrate) navigator.vibrate(35);
      const isMasked = !!AppState.maskedState[key];
      openCenterModal(`
        <h3>${esc(title)}</h3>
        <p>Bu kart açılışta nasıl başlasın?</p>
        <div class="copts">
          <button type="button" class="copt${!isMasked ? " cur" : ""}" id="dPrivS">👁️ Açık Başlasın</button>
          <button type="button" class="copt${isMasked ? " cur" : ""}" id="dPrivH">🔒 Gizli Başlasın (••••••)</button>
        </div>
        <button type="button" class="cclose" id="dPrivX">Vazgeç</button>
      `);
      const save = (v) => {
        AppState.maskedState[key] = v;
        const saved = Storage.getJSON(LS_KEYS.PRIVACY_DEFAULTS, {}) || {};
        saved[key] = v;
        Storage.setJSON(LS_KEYS.PRIVACY_DEFAULTS, saved);
        updateDebtsMaskedDisplay();
        closeCenterModal();
        showToast("Gizlilik tercihi kaydedildi");
      };
      document.getElementById("dPrivH").onclick = () => save(true);
      document.getElementById("dPrivS").onclick = () => save(false);
      document.getElementById("dPrivX").onclick = closeCenterModal;
    }, 500);
  });
  const cancel = () => clearTimeout(lpTimer);
  grid.addEventListener("pointermove", cancel);
  grid.addEventListener("pointercancel", cancel);
  grid.addEventListener("pointerup", (e) => {
    clearTimeout(lpTimer);
    if (lpFired) { lpFired = false; return; }
    const card = e.target.closest("[data-privacy-key]");
    if (!card) return;
    const key = card.getAttribute("data-privacy-key");
    if (AppState.debtsArchive && key === "debtNet") return;
    AppState.maskedState[key] = !AppState.maskedState[key];
    updateDebtsMaskedDisplay();
  });

  // Liste tıklama (Akordeon detay) + Swipe butonları
  const listEl = document.getElementById("debtsListContainer");
  listEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-dact]");
    if (btn) {
      const act = btn.getAttribute("data-dact");
      const rowIdx = parseInt(btn.getAttribute("data-row"), 10);
      const dtype = btn.getAttribute("data-type");

      if (act === "pay") {
        openPaymentModal(dtype, rowIdx, btn.getAttribute("data-person") || "");
      } else if (act === "arc") {
        openCenterModal(`
          <h3>Arşive Taşınsın mı?</h3>
          <p>Bu kayıt kapandı olarak arşive taşınacak.</p>
          <div class="copts"><button type="button" class="copt cur" id="btnArcYes">Arşive Taşı</button></div>
          <button type="button" class="cclose" id="btnArcNo">Vazgeç</button>
        `);
        document.getElementById("btnArcNo").onclick = () => { closeCenterModal(); closeAllSwipes(); };
        document.getElementById("btnArcYes").onclick = async () => {
          closeCenterModal();
          try {
            await apiPost({ action: "archiveDebt", debtType: dtype, rowIndex: rowIdx });
            showToast("Arşive taşındı");
            await loadDebtsData();
          } catch (err) {
            showToast(err.message || "İşlem başarısız");
          }
        };
      } else if (act === "del") {
        openCenterModal(`
          <h3>Kayıt Silinsin mi?</h3>
          <p>Bu borç/alacak kaydı kalıcı olarak silinecek.</p>
          <div class="copts"><button type="button" class="copt danger" id="btnDelDYes">Sil</button></div>
          <button type="button" class="cclose" id="btnDelDNo">Vazgeç</button>
        `);
        document.getElementById("btnDelDNo").onclick = () => { closeCenterModal(); closeAllSwipes(); };
        document.getElementById("btnDelDYes").onclick = async () => {
          closeCenterModal();
          try {
            await apiPost({
              action: "deleteDebt",
              debtType: dtype,
              rowIndex: rowIdx,
              isArchive: AppState.debtsArchive
            });
            showToast("Kayıt silindi");
            await loadDebtsData();
          } catch (err) {
            showToast(err.message || "Silinemedi");
          }
        };
      } else if (act === "hedit") {
        const h = (AppState.debtsData?.history || []).find((x) => x.rowIndex === rowIdx);
        if (h) openEditHistoryModal(h);
      } else if (act === "hundo") {
        openCenterModal(`
          <h3>Ödeme Geri Alınsın mı?</h3>
          <p>Bu ödeme işlemi geçmişten silinip borç bakiyesine geri eklenecek.</p>
          <div class="copts"><button type="button" class="copt danger" id="btnUndoYes">Geri Al</button></div>
          <button type="button" class="cclose" id="btnUndoNo">Vazgeç</button>
        `);
        document.getElementById("btnUndoNo").onclick = () => { closeCenterModal(); closeAllSwipes(); };
        document.getElementById("btnUndoYes").onclick = async () => {
          closeCenterModal();
          try {
            await apiPost({ action: "deleteHistoryEntry", rowIndex: rowIdx });
            showToast("Ödeme geri alındı");
            await loadDebtsData();
          } catch (err) {
            showToast(err.message || "Geri alınamadı");
          }
        };
      }
      return;
    }

    // Akordeon aç/kapa (OLD\4 ile birebir)
    const card = e.target.closest("[data-dacc]");
    if (!card) return;
    const swc = card.closest(".swipe-container");
    if (swc && (swc.dataset.justSwiped || swc.classList.contains("swiped"))) return;
    const accId = card.getAttribute("data-dacc");
    const acc = document.getElementById(accId);
    if (!acc) return;
    const wasOpen = acc.classList.contains("open");
    openDebtAccId = wasOpen ? null : accId;
    listEl.querySelectorAll(".swipe-container").forEach((el) => el.classList.remove("open"));
    listEl.querySelectorAll(".accordion-body").forEach((el) => el.classList.remove("open"));
    if (!wasOpen) {
      acc.classList.add("open");
      if (swc) swc.classList.add("open");
    }
  });

  // Borç ekle modalı tür seçimi
  document.getElementById("debtTypeSwitcher").addEventListener("click", (e) => {
    const b = e.target.closest("[data-dtype]");
    if (!b) return;
    modalDebtType = b.getAttribute("data-dtype");
    document.querySelectorAll("#debtTypeSwitcher [data-dtype]").forEach((x) => {
      x.classList.toggle("active", x === b);
    });
    const lbl = document.getElementById("lblDebtPerson");
    if (lbl) lbl.textContent = modalDebtType === "debt" ? "Kimden Borç Aldım" : "Kime Borç Verdim";
  });

  document.getElementById("btnDebtSubmit").onclick = async () => {
    if (isSubmitting) return;
    const person = document.getElementById("mDebtPerson").value.trim();
    const amount = document.getElementById("mDebtAmount").value.trim();
    const rawDate = document.getElementById("mDebtDate").value;
    if (!person || parseAmountToNum(amount) <= 0) {
      showToast("Kişi ve geçerli tutar girin");
      return;
    }
    isSubmitting = true;
    const btn = document.getElementById("btnDebtSubmit");
    btn.disabled = true;
    btn.textContent = "Kaydediliyor...";
    try {
      await apiPost({
        action: "addDebt",
        debtType: modalDebtType,
        payload: {
          person,
          date: rawDate ? isoToDMY(rawDate) : "",
          amount,
          paid: "0"
        }
      });
      closeModal("modalDebt");
      showToast("Kayıt eklendi");
      await loadDebtsData();
    } catch (err) {
      showToast(err.message || "Kaydedilemedi");
    } finally {
      btn.disabled = false;
      btn.textContent = "Kaydet";
      isSubmitting = false;
    }
  };

  document.getElementById("btnPaymentSubmit").onclick = async () => {
    if (isSubmitting) return;
    const amount = document.getElementById("payAmount").value.trim();
    if (parseAmountToNum(amount) <= 0) {
      showToast("Geçerli tutar girin");
      return;
    }
    isSubmitting = true;
    const btn = document.getElementById("btnPaymentSubmit");
    btn.disabled = true;
    btn.textContent = "Kaydediliyor...";
    try {
      const rawDate = document.getElementById("payDate").value;
      const dateFormatted = rawDate ? isoToDMY(rawDate) : "";
      const isHistEdit = document.getElementById("payIsHistoryEdit").value === "true";

      if (isHistEdit) {
        await apiPost({
          action: "editHistoryEntry",
          rowIndex: document.getElementById("payRowIndex").value,
          amount,
          date: dateFormatted
        });
      } else {
        await apiPost({
          action: "updateDebtPayment",
          debtType: document.getElementById("payDebtType").value,
          rowIndex: document.getElementById("payRowIndex").value,
          amount,
          date: dateFormatted,
          person: document.getElementById("payPersonName").value
        });
      }
      closeModal("modalPayment");
      showToast("Ödeme kaydedildi");
      await loadDebtsData();
    } catch (err) {
      showToast(err.message || "Ödeme kaydedilemedi");
    } finally {
      btn.disabled = false;
      btn.textContent = "Kaydet";
      isSubmitting = false;
    }
  };
}
