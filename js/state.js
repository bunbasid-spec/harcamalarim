import { LS_KEYS } from "./config.js";
import { Storage } from "./storage.js";

const DEFAULT_PRIVACY = {
  rem: true,
  manual: true,
  tr: true,
  inc: true,
  debtNet: true,
  debtGive: true,
  debtGet: true
};

export function loadPrivacyDefaults() {
  const saved = Storage.getJSON(LS_KEYS.PRIVACY_DEFAULTS, {});
  return { ...DEFAULT_PRIVACY, ...(saved || {}) };
}

export const AppState = {
  currentModule: "budget", // budget | debts | timeline | reports | projects | charts
  prevModuleBeforeCharts: "budget",

  availableSheets: [],
  activeSheet: "Mevcut Ay",
  currentData: null,
  memoryCache: {},
  settingsData: {
    manualKime: [],
    manualHesap: [],
    gelirNereden: [],
    trNereye: [],
    cardList: []
  },

  activeBudgetTab: "card",
  isSearchActiveBudget: false,
  searchQueryBudget: "",

  debtsData: null,
  debtsArchive: false,
  activeDebtTab: "debt",
  isSearchActiveDebts: false,
  searchQueryDebts: "",

  loadedTemplateItems: [],
  maskedState: loadPrivacyDefaults(),

  // Rapor & Ajanda filtre setleri
  selectedFiltersLiq: new Set(),
  selectedFiltersCtrl: new Set(),
  selectedFiltersPast: new Set(),
  selectedFiltersTimeline: new Set()
};
