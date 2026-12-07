import { LS_KEYS } from "./config.js";
import { Storage, migrateStorageOnVersionChange } from "./storage.js";
import { apiGet, apiPost } from "./api.js";
import { esc } from "./format.js";
import { AppState } from "./state.js";
import {
  showToast,
  closeModal,
  openCenterModal,
  closeCenterModal,
  initGlobalSwipeEngine,
  initFabEngine,
  initPullToRefresh
} from "./ui.js";
import {
  initBudgetModule,
  selectSheet,
  syncBudgetTopBar,
  renderBudgetDashboard,
  openBudgetAddModal,
  switchBudgetTab,
  openLastMonthTemplateModal,
  openBudgetProgressSettingModal,
  closeAllComboboxes
} from "./modules/budget.js";
import {
  initDebtsModule,
  loadDebtsData,
  syncDebtsTopBar,
  renderDebtsDashboard,
  openDebtAddModal
} from "./modules/debts.js";
import { renderTimelineView } from "./modules/timeline.js";
import { renderReportsView, setReportsCallbacks } from "./modules/reports.js";
import { renderProjectsView, loadProjectsData, openProjectsAddAction, handleProjectsPopState } from "./modules/projects.js";
import { renderChartsView, loadChartsData, setChartsCallbacks } from "./modules/charts.js";
import { initGlobalSearchModule, openGlobalSearchModal, setSearchCallbacks } from "./modules/search.js";

function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

let isApiKeyModalOpen = false;
function openApiKeyModal() {
  if (isApiKeyModalOpen) return;
  isApiKeyModalOpen = true;
  const cur = Storage.get(LS_KEYS.API_KEY, "");
  openCenterModal(`
    <h3>Erişim Anahtarı (PIN)</h3>
    <p>Apps Script sunucuna gönderilecek gizli erişim anahtarını gir.</p>
    <input type="password" id="inpApiKeyModal" class="form-input" placeholder="Erişim anahtarı..." autocomplete="off" value="${esc(cur)}" style="margin-bottom:12px;">
    <div class="copts">
      <button type="button" class="copt cur" id="btnSaveApiKey">Kaydet & Yenile</button>
    </div>
    <button type="button" class="cclose" id="btnCloseApiKey">Kapat</button>
  `);
  const close = () => {
    isApiKeyModalOpen = false;
    closeCenterModal();
  };
  document.getElementById("btnCloseApiKey").onclick = close;
  document.getElementById("btnSaveApiKey").onclick = () => {
    const val = (document.getElementById("inpApiKeyModal")?.value || "").trim();
    if (val) Storage.set(LS_KEYS.API_KEY, val);
    else Storage.remove(LS_KEYS.API_KEY);
    close();
    showToast(val ? "Erişim anahtarı kaydedildi" : "Erişim anahtarı temizlendi");
    window.location.reload();
  };
  setTimeout(() => document.getElementById("inpApiKeyModal")?.focus(), 80);
}

function applyPrivacyBlur(isOn) {
  document.documentElement.classList.toggle("privacy-blur-all", isOn);
  const btn = document.getElementById("btnFabPrivacyToggle");
  if (btn) {
    btn.innerHTML = isOn
      ? `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="var(--red)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg><span>Gizliliği Kapat</span>`
      : `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="var(--text-dim)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg><span>Gizlilik Modu</span>`;
  }
}

function applyNightTheme(mode) {
  const m = mode === true || mode === "1" ? "1" : (mode === "day" ? "day" : "0");
  const bgCol = m === "1" ? "#070b14" : (m === "day" ? "#e5e5ea" : "#0f172a");
  document.documentElement.classList.toggle("theme-night", m === "1");
  document.documentElement.classList.toggle("theme-day", m === "day");
  document.documentElement.style.backgroundColor = bgCol;
  if (document.body) document.body.style.backgroundColor = bgCol;

  const topStrip = document.querySelector(".ios-top-strip");
  if (topStrip) {
    topStrip.style.backgroundColor = bgCol;
    topStrip.style.display = "none";
    void topStrip.offsetHeight;
    topStrip.style.display = "";
  }

  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
  }
  meta.setAttribute("content", bgCol);

  // iOS PWA üst safe-area alanını modal aç/kapa etkisindeki gibi yeniden boyat
  if (document.body) {
    const pulse = document.createElement("div");
    pulse.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:99999;background:rgba(0,0,0,0.004);";
    document.body.appendChild(pulse);
    requestAnimationFrame(() => {
      setTimeout(() => pulse.remove(), 60);
    });
  }

  const dayBtn = document.getElementById("btnFabDayToggle");
  if (dayBtn) {
    dayBtn.innerHTML = m === "day"
      ? `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M3 12h1m8 -9v1m8 8h1m-9 8v1m-6.4 -15.4l.7 .7m12.1 -.7l-.7 .7m0 11.4l.7 .7m-12.1 -.7l-.7 .7"/></svg><span>Standart Tema</span>`
      : `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="var(--orange)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M3 12h1m8 -9v1m8 8h1m-9 8v1m-6.4 -15.4l.7 .7m12.1 -.7l-.7 .7m0 11.4l.7 .7m-12.1 -.7l-.7 .7"/></svg><span>Gündüz Modu</span>`;
  }

  const btn = document.getElementById("btnFabThemeToggle");
  if (btn) {
    btn.innerHTML = m === "1"
      ? `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3c.132 0 .263 0 .393 0a7.5 7.5 0 0 0 7.92 12.446a9 9 0 1 1 -8.313 -12.454z"/></svg><span>Standart Tema</span>`
      : `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="var(--orange)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3c.132 0 .263 0 .393 0a7.5 7.5 0 0 0 7.92 12.446a9 9 0 1 1 -8.313 -12.454z"/></svg><span>Gece Kontrastı</span>`;
  }
}

function restoreCachedStartup() {
  const initial = Storage.getJSON(LS_KEYS.INITIAL);
  if (initial) {
    if (initial.sheets) AppState.availableSheets = initial.sheets;
    if (initial.activeSheet) AppState.activeSheet = initial.activeSheet;
    if (initial.settings) AppState.settingsData = initial.settings;
    if (initial.dashboard) {
      AppState.currentData = initial.dashboard;
      AppState.memoryCache[AppState.activeSheet] = initial.dashboard;
      renderBudgetDashboard(initial.dashboard);
    }
  }
  const cachedDebts = Storage.getJSON(LS_KEYS.DEBTS_ACTIVE);
  if (cachedDebts) AppState.debtsData = cachedDebts;

  const cachedTpl = Storage.getJSON(LS_KEYS.TEMPLATE_ITEMS);
  if (cachedTpl) AppState.loadedTemplateItems = cachedTpl;

  syncBudgetTopBar();
}

async function fetchInitialData() {
  try {
    const data = await apiGet("getInitialData", {}, "initial");
    if (data && data.sheets) {
      Storage.setJSON(LS_KEYS.INITIAL, data);
      AppState.availableSheets = data.sheets;
      if (!AppState.activeSheet) AppState.activeSheet = data.activeSheet || "Mevcut Ay";
      if (data.settings) AppState.settingsData = data.settings;
      if (data.dashboard) {
        AppState.memoryCache[data.activeSheet || "Mevcut Ay"] = data.dashboard;
        if (AppState.activeSheet === (data.activeSheet || "Mevcut Ay")) {
          renderBudgetDashboard(data.dashboard);
        }
      }
      syncBudgetTopBar();
    }
  } catch (err) {
    if (err.name !== "AbortError") {
      showToast("Sunucuya bağlanılamadı");
    }
  }
}

function switchModule(mod) {
  if (mod !== "charts") AppState.prevModuleBeforeCharts = AppState.currentModule === "charts" ? "budget" : AppState.currentModule;
  AppState.currentModule = mod;

  const views = {
    budget: "viewBudget",
    debts: "viewDebts",
    timeline: "viewTimeline",
    reports: "viewReports",
    projects: "viewProjects",
    charts: "viewCharts"
  };

  Object.entries(views).forEach(([k, id]) => {
    const el = document.getElementById(id);
    if (el) el.style.display = k === mod ? "block" : "none";
  });

  // Alt navigasyon aktif durumu
  document.querySelectorAll("#bottomNav [data-nav]").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-nav") === mod);
  });

  // Üst çubuk görünürlüğü ve modu
  const topBar = document.getElementById("topBar");
  const topCenter = document.getElementById("topCenter");
  const monthNav = document.getElementById("monthNav");
  const topTitle = document.getElementById("topTitle");
  const btnCharts = document.getElementById("btnChartsTop");
  const btnTimeline = document.getElementById("btnTimelineView");

  const hideTopBar = mod === "debts" || mod === "reports" || mod === "projects" || mod === "charts";
  topBar.style.display = hideTopBar ? "none" : "grid";
  btnTimeline.classList.toggle("active", mod === "timeline");
  if (topCenter) topCenter.classList.toggle("tl-left", mod === "timeline");

  monthNav.style.display = mod === "budget" ? "grid" : "none";
  topTitle.style.display = mod === "timeline" ? "block" : "none";
  btnCharts.style.visibility = mod === "budget" ? "visible" : "hidden";

  const edge = document.getElementById("edgeIndicator");
  if (edge && mod !== "budget") edge.className = "edge-indicator";

  if (mod === "budget") {
    syncBudgetTopBar();
    if (AppState.memoryCache[AppState.activeSheet]) {
      renderBudgetDashboard(AppState.memoryCache[AppState.activeSheet]);
    }
  } else if (mod === "debts") {
    syncDebtsTopBar();
    if (AppState.debtsData && !AppState.debtsArchive) renderDebtsDashboard(AppState.debtsData);
    loadDebtsData(true);
  } else if (mod === "timeline") {
    renderTimelineView();
  } else if (mod === "reports") {
    renderReportsView();
  } else if (mod === "projects") {
    renderProjectsView();
    loadProjectsData(true);
  } else if (mod === "charts") {
    renderChartsView();
    loadChartsData(true);
  }

  window.scrollTo(0, 0);
}

window.addEventListener("DOMContentLoaded", () => {
  migrateStorageOnVersionChange();
  registerServiceWorker();
  applyNightTheme(Storage.get(LS_KEYS.THEME_NIGHT, "0"));

  // Gün numarasını sol üst butona bas
  const dayEl = document.getElementById("btnTimelineDayNum");
  if (dayEl) dayEl.textContent = String(new Date().getDate()).padStart(2, "0");

  initGlobalSwipeEngine();
  initBudgetModule();
  initDebtsModule();
  initGlobalSearchModule();

  setSearchCallbacks({
    onJump: (sheet, type) => {
      switchModule("budget");
      switchBudgetTab(type);
      selectSheet(sheet);
    }
  });

  setReportsCallbacks({
    onGoToBudgetMonth: (sheetName, tabName) => {
      switchModule("budget");
      if (tabName) switchBudgetTab(tabName);
      selectSheet(sheetName);
    }
  });

  setChartsCallbacks({
    onClose: () => switchModule(AppState.prevModuleBeforeCharts || "budget")
  });

  restoreCachedStartup();

  // Alt navigasyon
  document.getElementById("bottomNav").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-nav]");
    if (btn) switchModule(btn.getAttribute("data-nav"));
  });

  // Sol üst Ajanda butonu
  document.getElementById("btnTimelineView").onclick = () => {
    if (AppState.currentModule === "timeline") switchModule("budget");
    else switchModule("timeline");
  };

  // Sağ üst Grafikler butonu (Tek dokunuş: Grafikler, Basılı tutma: Ödenen/Kalan çubuğu ayarı)
  const chartsTopBtn = document.getElementById("btnChartsTop");
  if (chartsTopBtn) {
    let ctTimer = null;
    let ctLong = false;
    let ctX = 0, ctY = 0;
    chartsTopBtn.addEventListener("contextmenu", (e) => e.preventDefault());
    chartsTopBtn.addEventListener("pointerdown", (e) => {
      ctLong = false;
      ctX = e.clientX;
      ctY = e.clientY;
      clearTimeout(ctTimer);
      ctTimer = setTimeout(() => {
        ctLong = true;
        if (navigator.vibrate) navigator.vibrate(35);
        openBudgetProgressSettingModal();
      }, 500);
    });
    chartsTopBtn.addEventListener("pointermove", (e) => {
      if (ctTimer && Math.hypot(e.clientX - ctX, e.clientY - ctY) > 10) {
        clearTimeout(ctTimer);
        ctTimer = null;
      }
    });
    chartsTopBtn.addEventListener("pointercancel", () => {
      clearTimeout(ctTimer);
      ctTimer = null;
    });
    chartsTopBtn.addEventListener("pointerup", () => {
      clearTimeout(ctTimer);
      ctTimer = null;
      if (ctLong) { ctLong = false; return; }
      switchModule("charts");
    });
  }

  // Orta FAB (+ ve Basılı Tutma Menüsü)
  let isBackingUp = false;
  initFabEngine({
    onTap: () => {
      if (AppState.currentModule === "debts") openDebtAddModal();
      else if (AppState.currentModule === "projects") openProjectsAddAction();
      else {
        if (AppState.currentModule !== "budget") switchModule("budget");
        openBudgetAddModal();
      }
    },
    onAction: async (act) => {
      if (act === "privacy") {
        const next = !document.documentElement.classList.contains("privacy-blur-all");
        applyPrivacyBlur(next);
        showToast(next ? "Gizlilik modu açık (Rakamlar bulanık)" : "Gizlilik modu kapatıldı");
      } else if (act === "apikey") {
        openApiKeyModal();
      } else if (act === "backup") {
        if (isBackingUp) return;
        isBackingUp = true;
        showToast("Drive yedeği oluşturuluyor...");
        try {
          const res = await apiPost({ action: "backupSpreadsheet", folderName: "Harcama Yedek" });
          if (res && res.url) {
            openCenterModal(`
              <h3>Yedek Oluşturuldu</h3>
              <p>${esc(res.name || "Harcama_Yedek")} dosyası Drive'daki <b>Harcama Yedek</b> klasörüne kaydedildi.</p>
              <div class="copts">
                <a class="copt cur" href="${esc(res.url)}" target="_blank" rel="noopener" style="text-align:center;text-decoration:none;">Drive'da Aç</a>
              </div>
              <button type="button" class="cclose" id="btnBackupModalClose">Kapat</button>
            `);
            document.getElementById("btnBackupModalClose").onclick = closeCenterModal;
          } else {
            showToast((res && res.message) || "Google Drive yedeği oluşturuldu");
          }
        } catch (err) {
          showToast(err.message || "Drive yedeği oluşturulamadı");
        } finally {
          isBackingUp = false;
        }
      } else if (act === "template") {
        if (AppState.currentModule !== "budget") switchModule("budget");
        openLastMonthTemplateModal();
      } else if (act === "charts") {
        switchModule("charts");
      } else if (act === "search") {
        openGlobalSearchModal();
      } else if (act === "day") {
        const cur = Storage.get(LS_KEYS.THEME_NIGHT, "0");
        const next = cur === "day" ? "0" : "day";
        Storage.set(LS_KEYS.THEME_NIGHT, next);
        applyNightTheme(next);
        showToast(next === "day" ? "Gündüz modu aktif" : "Standart tema aktif");
      } else if (act === "theme") {
        const cur = Storage.get(LS_KEYS.THEME_NIGHT, "0");
        const next = cur === "1" ? "0" : "1";
        Storage.set(LS_KEYS.THEME_NIGHT, next);
        applyNightTheme(next);
        showToast(next === "1" ? "Gece yüksek kontrast aktif" : "Standart tema aktif");
      }
    }
  });

  window.addEventListener("app:unauthorized", () => {
    openApiKeyModal();
  });

  // Pull-to-refresh
  initPullToRefresh(async () => {
    if (AppState.currentModule === "debts") await loadDebtsData();
    else if (AppState.currentModule === "projects") await loadProjectsData();
    else if (AppState.currentModule === "charts") await loadChartsData();
    else if (AppState.currentModule === "timeline") await renderTimelineView(true);
    else if (AppState.currentModule === "reports") await renderReportsView(true);
    else await selectSheet(AppState.activeSheet);
  });

  // Modal kapatma
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".combobox-container")) closeAllComboboxes();
    const closeBtn = e.target.closest("[data-close-modal]");
    if (closeBtn) closeModal(closeBtn.getAttribute("data-close-modal"));
    if (e.target.classList.contains("modal")) closeModal(e.target.id);
    if (e.target.id === "centerModal") closeCenterModal();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeCenterModal();
      document.querySelectorAll(".modal.open").forEach((m) => closeModal(m.id));
    }
  });

  window.addEventListener("popstate", () => {
    if (AppState.currentModule === "projects") {
      handleProjectsPopState();
    }
  });

  // Başlangıç veri çekimi
  fetchInitialData();
  loadDebtsData(true);
});
