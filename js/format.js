export function esc(str) {
  return String(str == null ? "" : str).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

export function parseAmountToNum(amt) {
  if (typeof amt === "number") return Number.isFinite(amt) ? amt : 0;
  if (!amt) return 0;
  let str = String(amt).replace(/[€₺\s]/g, "").trim();
  if (!str) return 0;
  if (str.includes(".") && str.includes(",")) {
    if (str.lastIndexOf(",") > str.lastIndexOf(".")) {
      str = str.replace(/\./g, "").replace(",", ".");
    } else {
      str = str.replace(/,/g, "");
    }
  } else if (str.includes(",")) {
    str = str.replace(",", ".");
  }
  const num = parseFloat(str);
  return Number.isFinite(num) ? num : 0;
}

export function parseStrictAmt(s) {
  let str = String(s == null ? "" : s).replace(/[€₺\s]/g, "").trim();
  if (!str) return NaN;
  if (str.includes(",") && str.includes(".")) {
    if (str.lastIndexOf(",") > str.lastIndexOf(".")) {
      str = str.replace(/\./g, "").replace(",", ".");
    } else {
      str = str.replace(/,/g, "");
    }
  } else if (str.includes(",")) {
    str = str.replace(",", ".");
  }
  return /^-?\d+(\.\d+)?$/.test(str) ? parseFloat(str) : NaN;
}

export function formatNum(n) {
  const num = Number(n) || 0;
  return num.toLocaleString("de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

export function formatInt(n) {
  return Math.round(Number(n) || 0).toLocaleString("de-DE");
}

export function formatCurrency(n, symbol = "€") {
  return symbol + formatNum(n);
}

export function formatAmount(val) {
  if (!val && val !== 0) return "€0,00";
  const str = String(val).trim();
  if (str.includes("€") || str.includes("₺")) return str;
  const num = parseAmountToNum(str);
  return formatCurrency(num, "€");
}

export function formatAmountForInput(amtStr) {
  if (!amtStr && amtStr !== 0) return "";
  return String(amtStr).replace(/[€₺\s]/g, "").replace(/\./g, "").trim();
}

export function getLocalTodayISO() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().split("T")[0];
}

export function dmyToISO(dateStr) {
  if (!dateStr) return "";
  const p = String(dateStr).trim().split(".");
  if (p.length !== 3) return "";
  return `${p[2]}-${p[1].padStart(2, "0")}-${p[0].padStart(2, "0")}`;
}

export function isoToDMY(isoStr) {
  if (!isoStr) return "";
  const p = String(isoStr).trim().split("-");
  if (p.length !== 3) return isoStr;
  return `${p[2]}.${p[1]}.${p[0]}`;
}

export function parseDateToTimestamp(dateStr, emptyToMax = true) {
  if (!dateStr || String(dateStr).trim() === "") {
    return emptyToMax ? Number.MAX_SAFE_INTEGER : 0;
  }
  const p = String(dateStr).trim().split(".");
  if (p.length !== 3) return 0;
  return new Date(parseInt(p[2], 10), parseInt(p[1], 10) - 1, parseInt(p[0], 10)).getTime();
}

export function getYearFromDMY(dateStr) {
  const p = String(dateStr || "").split(".");
  return p.length === 3 ? parseInt(p[2], 10) || 0 : 0;
}
