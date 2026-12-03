import { APP_VERSION, LS_KEYS } from "./config.js";

export const Storage = {
  get(key, fallback = null) {
    try {
      const val = localStorage.getItem(key);
      return val === null ? fallback : val;
    } catch {
      return fallback;
    }
  },
  set(key, val) {
    try {
      localStorage.setItem(key, val);
    } catch {
      // Storage quota / private mode
    }
  },
  getJSON(key, fallback = null) {
    try {
      const val = localStorage.getItem(key);
      return val ? JSON.parse(val) : fallback;
    } catch {
      return fallback;
    }
  },
  setJSON(key, obj) {
    try {
      localStorage.setItem(key, JSON.stringify(obj));
    } catch {
      // ignore
    }
  }
};

/**
 * Sürüm değiştiğinde kullanıcı tercihlerini (gizlilik, proje/grafik ayarları)
 * silmeden yalnızca geçici önbellekleri tazeler.
 */
export function migrateStorageOnVersionChange() {
  const prev = Storage.get(LS_KEYS.APP_VERSION_KEY);
  if (prev && prev !== APP_VERSION) {
    // Kullanıcı ayarları korunur: app_card_privacy_defaults, proje_*, grafik_*
    const preserve = new Set([
      LS_KEYS.PRIVACY_DEFAULTS,
      LS_KEYS.GRAFIK_RANGE,
      LS_KEYS.PROJE_CHART_DEF,
      LS_KEYS.PROJE_CAT_DEF,
      LS_KEYS.THEME_NIGHT,
      LS_KEYS.BUDGET_PROG_OPEN,
      LS_KEYS.BUDGET_PROG_ENABLED
    ]);
    try {
      Object.keys(localStorage).forEach((k) => {
        if (!preserve.has(k) && !k.startsWith("proje_") && !k.startsWith("grafik_")) {
          localStorage.removeItem(k);
        }
      });
    } catch {
      // ignore
    }
  }
  Storage.set(LS_KEYS.APP_VERSION_KEY, APP_VERSION);
}
