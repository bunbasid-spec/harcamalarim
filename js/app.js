import { LS_KEYS } from "./config.js";
import { Storage, migrateStorageOnVersionChange } from "./storage.js";
import { apiGet } from "./api.js";
import { AppState } from "./state.js";
import {
  showToast,
  closeModal,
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
  openBudgetSearch,
  closeBudgetSearch,
  openLastMonthTemplateModal,
  closeAllComboboxes
} from "./modules/budget.js";
import {
  initDebtsModule,
  loadDebtsData,
  syncDebtsTopBar,
  renderDebtsDashboard,
  openDebtAddModal,
  openDebtsSearch,
  closeDebtsSearch
} from "./modules/debts.js";
import { renderTimelineView } from "./modules/timeline.js";
import { renderReportsView, setReportsCallbacks } from "./modules/reports.js";
import { renderProjectsView, loadProjectsData, openProjectsAddAction, handleProjectsPopState } from "./modules/projects.js";
import { renderChartsView, loadChartsData, setChartsCallbacks } from "./modules/charts.js";

function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

function applyNightTheme(isNight) {
  document.documentElement.classList.toggle("theme-night", isNight);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", isNight ? "#070b14" : "#0f172a");
  const btn = document.getElementById("btnFabThemeToggle");
  if (btn) btn.textContent = isNight ? "☀️ Standart Tema" : "🌙 Gece Kontrastı";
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
  applyNightTheme(Storage.get(LS_KEYS.THEME_NIGHT, "0") === "1");

  // Gün numarasını sol üst butona bas
  const dayEl = document.getElementById("btnTimelineDayNum");
  if (dayEl) dayEl.textContent = String(new Date().getDate()).padStart(2, "0");

  initGlobalSwipeEngine();
  initBudgetModule();
  initDebtsModule();

  setReportsCallbacks({
    onGoToBudgetMonth: (sheetName) => {
      switchModule("budget");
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

  // Sağ üst Grafikler butonu
  document.getElementById("btnChartsTop").onclick = () => switchModule("charts");

  // Orta FAB (+ ve Basılı Tutma Menüsü)
  initFabEngine({
    onTap: () => {
      if (AppState.currentModule === "debts") openDebtAddModal();
      else if (AppState.currentModule === "projects") openProjectsAddAction();
      else {
        if (AppState.currentModule !== "budget") switchModule("budget");
        openBudgetAddModal();
      }
    },
    onAction: (act) => {
      if (act === "template") {
        if (AppState.currentModule !== "budget") switchModule("budget");
        openLastMonthTemplateModal();
      } else if (act === "charts") {
        switchModule("charts");
      } else if (act === "search") {
        if (AppState.currentModule === "debts") {
          if (AppState.isSearchActiveDebts) closeDebtsSearch();
          else openDebtsSearch();
        } else {
          if (AppState.currentModule !== "budget") switchModule("budget");
          if (AppState.isSearchActiveBudget) closeBudgetSearch();
          else openBudgetSearch();
        }
      } else if (act === "theme") {
        const next = !document.documentElement.classList.contains("theme-night");
        Storage.set(LS_KEYS.THEME_NIGHT, next ? "1" : "0");
        applyNightTheme(next);
        showToast(next ? "Gece yüksek kontrast aktif" : "Standart tema aktif");
      } else if (act === "refresh") {
        if (AppState.currentModule === "debts") loadDebtsData();
        else if (AppState.currentModule === "projects") loadProjectsData();
        else if (AppState.currentModule === "charts") loadChartsData();
        else if (AppState.currentModule === "timeline") renderTimelineView(true);
        else selectSheet(AppState.activeSheet);
        showToast("Yenileniyor...");
      }
    }
  });

  // Pull-to-refresh
  initPullToRefresh(async () => {
    if (AppState.currentModule === "debts") await loadDebtsData();
    else if (AppState.currentModule === "projects") await loadProjectsData();
    else if (AppState.currentModule === "charts") await loadChartsData();
    else if (AppState.currentModule === "timeline") await renderTimelineView(true);
    else if (AppState.currentModule === "reports") await renderReportsView();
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
