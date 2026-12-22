/**
 * GYMBROS | Consola Escáner QR — Configuración global y utilidades de hora Chile.
 *
 * - En DEMO_MODE: true valida usuario/contraseña locales contra DEMO_USERS y usa
 *   los 5 socios de prueba (mismos Token_QR que portal-socios/).
 * - En producción (DEMO_MODE: false): valida usuario/contraseña contra Apps Script
 *   (Propiedades del Script: SCANNER_USERNAME y SCANNER_PASSWORD).
 */

export const CONFIG = Object.freeze({
    APP_NAME: "GYMBROS | Consola Escáner QR",
    TIMEZONE: "America/Santiago",

    // URL de Google Apps Script publicado como Web App (termina en /exec)
    APPS_SCRIPT_WEB_APP_URL: "https://script.google.com/macros/s/AKfycbwWKVUxLDBRcdeSbyfFSU9TGvpmlIHZpnesZM4HDMGsQOiSfO8jK0QMspSJs2hweVUqGw/exec",

    // Conectado en vivo a Google Sheets (valida SCANNER_USERNAME / SCANNER_PASSWORD en Apps Script)
    DEMO_MODE: false,

    // Credenciales locales válidas únicamente cuando DEMO_MODE === true
    DEMO_USERS: Object.freeze([
        Object.freeze({
            username: "recepcion",
            password: "gymbros2026",
            displayName: "Recepción Gymbros"
        })
    ]),

    // Puntos de acceso seleccionables en la consola
    ACCESS_POINTS: [
        "Recepción Principal",
        "Tablet Sala",
        "Acceso Móvil"
    ],
    DEFAULT_ACCESS_POINT: "Recepción Principal",

    // Planes disponibles (misma lista desplegable que la pestaña Socios en Google Sheets)
    PLANS: Object.freeze([
        Object.freeze({ name: "Plan Mensual Básico", days: 30 }),
        Object.freeze({ name: "Plan Mensual Black", days: 30 }),
        Object.freeze({ name: "Plan Trimestral Full", days: 90 }),
        Object.freeze({ name: "Plan Semestral Pro", days: 180 }),
        Object.freeze({ name: "Plan Anual VIP", days: 365 }),
        Object.freeze({ name: "Plan Staff / Admin", days: 365 })
    ]),
    MEMBER_STATES: Object.freeze(["Activo", "Por vencer", "Vencido"]),

    // Parámetros de escaneo y UX
    COOLDOWN_MS: 5000,       // Cooldown anti-duplicados (5 segundos)
    RESET_DISPLAY_MS: 4000,  // Retorno automático a "Listo para escanear" (4 segundos)

    // Claves de almacenamiento local independientes de portal-socios
    CACHE_KEY_SOCIOS: "gymbros_scanner_cache_socios_v1",
    STORAGE_KEY_POINT: "gymbros_scanner_punto_v1",
    STORAGE_KEY_SOUND: "gymbros_scanner_sonido_v1",
    STORAGE_KEY_STOP_AFTER_SCAN: "gymbros_scanner_stop_after_scan_v1",
    SESSION_KEY_SCANNER: "gymbros_scanner_session_v1"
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

export function generateAccessId(date = new Date()) {
    const p = getChileParts(date);
    return `ACC-${p.year}${p.month}${p.day}-${p.hour}${p.minute}${p.second}`;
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

export function isPlaceholderAppsScriptUrl() {
    return (
        !CONFIG.APPS_SCRIPT_WEB_APP_URL ||
        CONFIG.APPS_SCRIPT_WEB_APP_URL.includes("TU_DEPLOYMENT_ID")
    );
}
