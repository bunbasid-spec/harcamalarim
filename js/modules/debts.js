import { LS_KEYS } from "../config.js";
import { Storage } from "../storage.js";
import { apiGet, apiPost } from "../api.js";
import { AppState } from "../state.js";
import {
  esc,
  parseAmountToNum,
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

export async function loadDebtsData(silent = false) {
  try {
    const data = await apiGet("getDebtsData", { archive: AppState.debtsArchive }, "debts");
    if (data) {
      AppState.debtsData = data;
      if (!AppState.debtsArchive) {
        Storage.setJSON(LS_KEYS.DEBTS_ACTIVE, data);
      }
      renderDebtsDashboard(data);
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
}

export function updateDebtsMaskedDisplay() {
  const d = AppState.debtsData;
  if (!d) return;

  const setMask = (elId, key, val, color) => {
    const el = document.getElementById(elId);
    if (!el) return;
    if (AppState.maskedState[key]) {
      el.textContent = "••••••";
      el.classList.add("masked");
      el.style.color = "";
    } else {
      el.textContent = formatAmount(val);
      el.classList.remove("masked");
      if (color) el.style.color = color;
      else {
        const n = parseAmountToNum(val);
        el.style.color = n < 0 ? "var(--red)" : n > 0 ? "var(--green)" : "var(--text)";
      }
    }
  };

  setMask("debtNetVal", "debtNet", d.netBalance || 0, null);
  setMask("debtGiveVal", "debtGive", d.totalDebt || 0, "var(--red)");
  setMask("debtGetVal", "debtGet", d.totalCredit || 0, "var(--green)");
}

export function renderDebtsDashboard(data) {
  AppState.debtsData = data;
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
  let raw = [];
  if (tab === "debt") raw = d.debts || [];
  else if (tab === "credit") raw = d.credits || [];
  else raw = d.history || [];

  if (AppState.isSearchActiveDebts && AppState.searchQueryDebts) {
    const q = AppState.searchQueryDebts.toLowerCase();
    raw = raw.filter((item) =>
      `${item.person || ""} ${item.date || ""} ${item.amount || ""} ${item.remainingAmount || ""} ${item.type || ""}`
        .toLowerCase()
        .includes(q)
    );
    let sum = 0;
    raw.forEach((it) => {
      sum += parseAmountToNum(it.remainingAmount || it.amount || 0);
    });
    if (badge) {
      badge.textContent = `(${raw.length}) ${formatCurrency(sum, "€")}`;
      badge.style.display = "inline-block";
    }
  } else if (badge) {
    badge.style.display = "none";
  }

  if (!raw.length) {
    container.innerHTML = `<div class="empty">${AppState.isSearchActiveDebts ? "Aramaya uygun kayıt bulunamadı." : "Kayıt bulunamadı."}</div>`;
    return;
  }

  // Tarihe göre yeniden eskiye sıralama
  const items = [...raw].sort((a, b) => {
    const da = AppState.debtsArchive ? (a.closeDate || a.date) : a.date;
    const db = AppState.debtsArchive ? (b.closeDate || b.date) : b.date;
    return parseDateToTimestamp(db, false) - parseDateToTimestamp(da, false) || (b.rowIndex || 0) - (a.rowIndex || 0);
  });

  if (tab === "history") {
    container.innerHTML = items.map((h) => {
      const isRepayment = String(h.type || "").toLowerCase().includes("geri ödeme");
      const cardHtml = `
        <div class="item-card">
          <div class="item-left">
            <div class="name">${esc(h.person || "Bilinmeyen")}</div>
            <div class="sub">${esc(h.date || "")}${h.type ? " • " + esc(h.type) : ""}</div>
          </div>
          <div class="item-right" style="color:${isRepayment ? "var(--green)" : "var(--text)"};">
            ${esc(formatAmount(h.amount))}
          </div>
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

  const isDebt = tab === "debt";
  const color = isDebt ? "var(--red)" : "var(--green)";

  container.innerHTML = items.map((it) => {
    const rem = it.remainingAmount || it.amount;
    const totalSub = (it.paidAmount && parseAmountToNum(it.paidAmount) > 0)
      ? `<div class="sub-eur">Toplam: ${esc(formatAmount(it.amount))} • Ödenen: ${esc(formatAmount(it.paidAmount))}</div>`
      : "";
    const dateSub = AppState.debtsArchive && it.closeDate ? `Kapanış: ${esc(it.closeDate)}` : esc(it.date || "");

    const cardHtml = `
      <div class="item-card">
        <div class="item-left">
          <div class="name">${esc(it.person || "İsimsiz")}</div>
          <div class="sub">${dateSub}</div>
        </div>
        <div class="item-right" style="color:${color};">
          ${esc(formatAmount(rem))}
          ${totalSub}
        </div>
      </div>
    `;

    if (AppState.debtsArchive) {
      return `
        <div class="swipe-container" data-drow="${it.rowIndex}">
          <div class="swipe-actions" style="width:75px;">
            <button type="button" class="swipe-btn delete" data-dact="del" data-type="${tab}" data-row="${it.rowIndex}">Sil</button>
          </div>
          ${cardHtml}
        </div>
      `;
    }

    return `
      <div class="swipe-container" data-drow="${it.rowIndex}">
        <div class="swipe-actions" style="width:225px;">
          <button type="button" class="swipe-btn pay" data-dact="pay" data-type="${tab}" data-row="${it.rowIndex}" data-person="${esc(it.person || "")}">Ödeme</button>
          <button type="button" class="swipe-btn archive" data-dact="arc" data-type="${tab}" data-row="${it.rowIndex}">Arşiv</button>
          <button type="button" class="swipe-btn delete" data-dact="del" data-type="${tab}" data-row="${it.rowIndex}">Sil</button>
        </div>
        ${cardHtml}
      </div>
    `;
  }).join("");
}

export function openDebtsSearch() {
  AppState.isSearchActiveDebts = true;
  document.getElementById("debtsTabsRow").style.display = "none";
  document.getElementById("debtsSearchBar").classList.add("active");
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
  document.getElementById("debtsTabsRow").style.display = "flex";
  renderDebtsList();
}

export function openDebtAddModal() {
  modalDebtType = AppState.activeDebtTab === "credit" ? "credit" : "debt";
  document.querySelectorAll("#debtTypeSwitcher [data-dtype]").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-dtype") === modalDebtType);
  });
  document.getElementById("mDebtPerson").value = "";
  document.getElementById("mDebtDate").value = getLocalTodayISO();
  document.getElementById("mDebtAmount").value = "";
  openModal("modalDebt");
}

function openPaymentModal(debtType, rowIndex, personName) {
  document.getElementById("lblPaymentTitle").textContent = `Ödeme Ekle • ${personName}`;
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
  document.getElementById("btnDebtActive").onclick = () => {
    AppState.debtsArchive = false;
    syncDebtsTopBar();
    loadDebtsData();
  };
  document.getElementById("btnDebtArchive").onclick = () => {
    AppState.debtsArchive = true;
    syncDebtsTopBar();
    loadDebtsData();
  };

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
    const title = card.getAttribute("data-privacy-title");
    lpTimer = setTimeout(() => {
      lpFired = true;
      if (navigator.vibrate) navigator.vibrate(35);
      const isMasked = !!AppState.maskedState[key];
      openCenterModal(`
        <h3>${esc(title)}</h3>
        <p>Açılışta nasıl görünsün?</p>
        <div class="copts">
          <button type="button" class="copt${isMasked ? " cur" : ""}" id="dPrivH">🙈 Varsayılan Gizli</button>
          <button type="button" class="copt${!isMasked ? " cur" : ""}" id="dPrivS">👁️ Varsayılan Açık</button>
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
    }, 480);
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
    AppState.maskedState[key] = !AppState.maskedState[key];
    updateDebtsMaskedDisplay();
  });

  // Liste aksiyonları
  document.getElementById("debtsListContainer").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-dact]");
    if (!btn) return;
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
  });

  // Borç ekle modalı
  document.getElementById("debtTypeSwitcher").addEventListener("click", (e) => {
    const b = e.target.closest("[data-dtype]");
    if (!b) return;
    modalDebtType = b.getAttribute("data-dtype");
    document.querySelectorAll("#debtTypeSwitcher [data-dtype]").forEach((x) => {
      x.classList.toggle("active", x === b);
    });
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
