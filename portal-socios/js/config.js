/**
 * GYMBROS | Portal de Socios — Configuración global y utilidades de fecha Chile.
 *
 * Para probar inmediatamente sin credenciales reales, deja DEMO_MODE: true.
 * Para producción, completa CLIENT_ID y APPS_SCRIPT_WEB_APP_URL y cambia DEMO_MODE: false.
 */

export const CONFIG = Object.freeze({
    APP_NAME: "GYMBROS | Portal de Socios",
    TIMEZONE: "America/Santiago",

    // ID de cliente OAuth 2.0 (tipo "Aplicación web") de Google Cloud Console
    CLIENT_ID: "807585431506-b8qqguqu7led7ej6a4b5fahrh2a3lmju.apps.googleusercontent.com",

    // URL de Google Apps Script Web App (/exec)
    APPS_SCRIPT_WEB_APP_URL: "https://script.google.com/macros/s/AKfycbwWKVUxLDBRcdeSbyfFSU9TGvpmlIHZpnesZM4HDMGsQOiSfO8jK0QMspSJs2hweVUqGw/exec",

    // "public_google" acepta cualquier cuenta Google (@gmail.com o corporativa)
    // "allowlist" restringe a dominios en ALLOWED_DOMAINS
    AUTH_MODE: "public_google",
    ALLOWED_DOMAINS: [],

    // Producción activa con Google Sign-In real
    DEMO_MODE: false,

    SESSION_KEY_MEMBER: "gymbros_member_session_v1"
});

function getChileParts(date = new Date()) {
    const formatter = new Intl.DateTimeFormat("en-CA", {
        timeZone: CONFIG.TIMEZONE,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false
    });

    const parts = {};
    for (const item of formatter.formatToParts(date)) {
        if (item.type !== "literal") {
            parts[item.type] = item.value;
        }
    }

    return {
        year: parts.year,
        month: parts.month,
        day: parts.day,
        hour: parts.hour === "24" ? "00" : parts.hour,
        minute: parts.minute,
        second: parts.second
    };
}

export function getChileDateString(date = new Date()) {
    const p = getChileParts(date);
    return `${p.year}-${p.month}-${p.day}`;
}

export function getChileDateTimeString(date = new Date()) {
    const p = getChileParts(date);
    return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

export function addDaysToChileToday(days) {
    const todayStr = getChileDateString(new Date());
    const [year, month, day] = todayStr.split("-").map(Number);
    const utcDate = new Date(Date.UTC(year, month - 1, day + days));
    const y = utcDate.getUTCFullYear();
    const m = String(utcDate.getUTCMonth() + 1).padStart(2, "0");
    const d = String(utcDate.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

export function normalizeText(text) {
    return String(text ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim()
        .toLowerCase();
}

export function normalizeDateYMD(rawValue) {
    const value = String(rawValue ?? "").trim();
    if (!value) return "";

    const isoMatch = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (isoMatch) {
        return `${isoMatch[1]}-${isoMatch[2].padStart(2, "0")}-${isoMatch[3].padStart(2, "0")}`;
    }

    const clMatch = value.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (clMatch) {
        return `${clMatch[3]}-${clMatch[2].padStart(2, "0")}-${clMatch[1].padStart(2, "0")}`;
    }

    return "";
}

export function isPlaceholderClientId() {
    return !CONFIG.CLIENT_ID || CONFIG.CLIENT_ID.includes("TU_GOOGLE_CLIENT_ID");
}

export function isPlaceholderAppsScriptUrl() {
    return (
        !CONFIG.APPS_SCRIPT_WEB_APP_URL ||
        CONFIG.APPS_SCRIPT_WEB_APP_URL.includes("TU_DEPLOYMENT_ID")
    );
}
