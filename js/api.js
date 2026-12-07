import { API_URL, LS_KEYS } from "./config.js";
import { Storage } from "./storage.js";

const inflightControllers = new Map();

function checkUnauthorized(msg) {
  const s = String(msg || "").toLowerCase();
  if (s.includes("yetkisiz") || s.includes("unauthorized")) {
    window.dispatchEvent(new CustomEvent("app:unauthorized"));
  }
}

/**
 * Tekil anahtar (abortKey) verildiğinde aynı türdeki önceki bekleyen GET isteğini iptal eder
 * ve yarış durumlarını (race condition) önler.
 */
export async function apiGet(action, params = {}, abortKey = null) {
  let signal;
  if (abortKey) {
    const prev = inflightControllers.get(abortKey);
    if (prev) prev.abort();
    const ctrl = new AbortController();
    inflightControllers.set(abortKey, ctrl);
    signal = ctrl.signal;
  }

  const url = new URL(API_URL);
  url.searchParams.set("action", action);
  const apiKey = Storage.get(LS_KEYS.API_KEY, "");
  if (apiKey) url.searchParams.set("apiKey", apiKey);
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
  });
  url.searchParams.set("t", String(Date.now()));

  try {
    const res = await fetch(url.toString(), { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data && data.error) {
      checkUnauthorized(data.error);
      throw new Error(data.error);
    }
    return data;
  } finally {
    if (abortKey) {
      const cur = inflightControllers.get(abortKey);
      if (cur && cur.signal === signal) inflightControllers.delete(abortKey);
    }
  }
}

/**
 * Apps Script POST çağrılarında yanıtı doğrular; sunucu hata döndürürse Error fırlatır.
 */
export async function apiPost(payload) {
  const apiKey = Storage.get(LS_KEYS.API_KEY, "");
  const body = apiKey ? { ...payload, apiKey } : payload;
  const res = await fetch(API_URL, {
    method: "POST",
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(`Sunucu hatası (${res.status})`);
  const text = await res.text();
  if (!text) return { status: "success" };

  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("Sunucu yanıtı okunamadı.");
  }
  if (json && json.status === "error") {
    checkUnauthorized(json.message);
    throw new Error(json.message || "İşlem başarısız.");
  }
  return json;
}
