/**
 * GYMBROS | Consola Escáner QR — Cliente API (Apps Script Web App / DEMO_MODE)
 *
 * Respeta el esquema exacto de Google Sheets:
 * - Pestaña "Socios":
 *   ID_Socio | Nombre | RUT | Email | Teléfono | Plan_Activo | Vencimiento | Estado | Token_QR
 * - Pestaña "Accesos_QR":
 *   ID_Acceso | Fecha_Hora | ID_Socio | Resultado | Punto_Acceso
 */

import {
    CONFIG,
    addDaysToChileToday,
    getChileDateTimeString,
    generateAccessId,
    isPlaceholderAppsScriptUrl
} from "./config.js";

/**
 * 5 socios de demostración (coinciden exactamente con portal-socios/js/api.js).
 */
export function getDemoSocios() {
    return [
        {
            ID_Socio: "SOC-001",
            Nombre: "Carlos Muñoz",
            RUT: "18.452.310-4",
            Email: "carlos.munoz@gmail.com",
            "Teléfono": "+56 9 8123 4567",
            Plan_Activo: "Plan Trimestral Full",
            Vencimiento: addDaysToChileToday(45),
            Estado: "Activo",
            Token_QR: "GYMBROS-QR-001-ACTIVO"
        },
        {
            ID_Socio: "SOC-002",
            Nombre: "Valentina Rojas",
            RUT: "19.876.543-2",
            Email: "valentina.rojas@gmail.com",
            "Teléfono": "+56 9 7654 3210",
            Plan_Activo: "Plan Mensual Black",
            Vencimiento: addDaysToChileToday(3),
            Estado: "Por vencer",
            Token_QR: "GYMBROS-QR-002-PORVENCER"
        },
        {
            ID_Socio: "SOC-003",
            Nombre: "Diego Soto",
            RUT: "17.234.567-8",
            Email: "diego.soto@gmail.com",
            "Teléfono": "+56 9 6543 2109",
            Plan_Activo: "Plan Mensual Básico",
            Vencimiento: addDaysToChileToday(-12),
            Estado: "Vencido",
            Token_QR: "GYMBROS-QR-003-VENCIDO"
        },
        {
            ID_Socio: "SOC-004",
            Nombre: "Camila Fuentes",
            RUT: "20.112.334-K",
            Email: "camila.fuentes@gmail.com",
            "Teléfono": "+56 9 5432 1098",
            Plan_Activo: "Plan Semestral Pro",
            Vencimiento: addDaysToChileToday(90),
            Estado: "Activo",
            Token_QR: ""
        },
        {
            ID_Socio: "SOC-005",
            Nombre: "Matías Herrera",
            RUT: "16.998.776-5",
            Email: "matias.herrera@empresa.cl",
            "Teléfono": "+56 9 4321 0987",
            Plan_Activo: "Plan Anual VIP",
            Vencimiento: addDaysToChileToday(180),
            Estado: "Activo",
            Token_QR: "GYMBROS-QR-005-EMPRESA"
        }
    ];
}

function normalizeSocioObject(item = {}) {
    return {
        ID_Socio: String(item.ID_Socio ?? "").trim(),
        Nombre: String(item.Nombre ?? "").trim(),
        RUT: String(item.RUT ?? "").trim(),
        Email: String(item.Email ?? "").trim().toLowerCase(),
        "Teléfono": String(item["Teléfono"] ?? item.Telefono ?? "").trim(),
        Plan_Activo: String(item.Plan_Activo ?? "").trim(),
        Vencimiento: String(item.Vencimiento ?? "").trim(),
        Estado: String(item.Estado ?? "").trim(),
        Token_QR: String(item.Token_QR ?? "").trim()
    };
}

export function getCachedSocios() {
    try {
        const raw = localStorage.getItem(CONFIG.CACHE_KEY_SOCIOS);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (parsed.isDemo !== undefined && Boolean(parsed.isDemo) !== Boolean(CONFIG.DEMO_MODE)) {
            return [];
        }
        return Array.isArray(parsed.socios) ? parsed.socios : [];
    } catch {
        return [];
    }
}

export function saveCachedSocios(socios) {
    const payload = {
        updatedAt: getChileDateTimeString(new Date()),
        updatedAtMs: Date.now(),
        isDemo: Boolean(CONFIG.DEMO_MODE),
        count: socios.length,
        socios
    };
    localStorage.setItem(CONFIG.CACHE_KEY_SOCIOS, JSON.stringify(payload));
}

export function getCacheMetadata() {
    try {
        const raw = localStorage.getItem(CONFIG.CACHE_KEY_SOCIOS);
        if (!raw) return { count: 0, updatedAt: null, updatedAtMs: null };
        const parsed = JSON.parse(raw);
        return {
            count: Array.isArray(parsed.socios) ? parsed.socios.length : 0,
            updatedAt: parsed.updatedAt || null,
            updatedAtMs: parsed.updatedAtMs || null
        };
    } catch {
        return { count: 0, updatedAt: null, updatedAtMs: null };
    }
}

async function callAppsScript(action, session, payload = {}) {
    if (isPlaceholderAppsScriptUrl()) {
        throw new Error(
            "Falta configurar APPS_SCRIPT_WEB_APP_URL en js/config.js (o activa DEMO_MODE: true)."
        );
    }

    const response = await fetch(CONFIG.APPS_SCRIPT_WEB_APP_URL, {
        method: "POST",
        redirect: "follow",
        headers: {
            "Content-Type": "text/plain;charset=utf-8"
        },
        body: JSON.stringify({
            action,
            scannerAuth: {
                username: session.username,
                password: session.password
            },
            payload
        })
    });

    if (!response.ok) {
        throw new Error(`Error HTTP ${response.status} al comunicarse con Apps Script.`);
    }

    const data = await response.json();
    if (!data || data.ok === false) {
        throw new Error(data?.error || "El servidor de Apps Script rechazó la solicitud.");
    }

    return data;
}

export async function syncSocios(session, { forceRefresh = false } = {}) {
    if (!forceRefresh) {
        const cached = getCachedSocios();
        if (cached.length > 0) {
            const meta = getCacheMetadata();
            return {
                socios: cached,
                source: "cache",
                updatedAt: meta.updatedAt || getChileDateTimeString(new Date())
            };
        }
    }

    if (CONFIG.DEMO_MODE || session?.isDemo) {
        const demoSocios = getDemoSocios();
        saveCachedSocios(demoSocios);
        return {
            socios: demoSocios,
            source: "demo",
            updatedAt: getCacheMetadata().updatedAt
        };
    }

    const result = await callAppsScript("listSocios", session);
    const socios = (result.socios || []).map(normalizeSocioObject);
    saveCachedSocios(socios);
    return {
        socios,
        source: "apps_script",
        updatedAt: getCacheMetadata().updatedAt
    };
}

export async function registerAccess(session, accessRecord) {
    const now = new Date();
    const entry = {
        ID_Acceso: accessRecord.ID_Acceso || generateAccessId(now),
        Fecha_Hora: accessRecord.Fecha_Hora || getChileDateTimeString(now),
        ID_Socio: String(accessRecord.ID_Socio || "").trim(),
        Resultado: accessRecord.Resultado || "No Registrado",
        Punto_Acceso: accessRecord.Punto_Acceso || CONFIG.DEFAULT_ACCESS_POINT,
        Nombre: accessRecord.Nombre || "",
        Plan_Activo: accessRecord.Plan_Activo || "",
        Vencimiento: accessRecord.Vencimiento || "",
        RawCode: accessRecord.RawCode || accessRecord.ID_Socio || ""
    };

    if (CONFIG.DEMO_MODE || session?.isDemo) {
        return {
            acceso: entry,
            synced: true,
            mode: "demo"
        };
    }

    const result = await callAppsScript("validateAndLog", session, {
        tokenQR: accessRecord.Token_QR || "",
        idSocioManual: accessRecord.manualLookupIdSocio || "",
        rawCode: entry.RawCode,
        puntoAcceso: entry.Punto_Acceso,
        clientAccessId: entry.ID_Acceso
    });

    const serverAcceso = result.acceso
        ? {
            ID_Acceso: result.acceso.ID_Acceso,
            Fecha_Hora: result.acceso.Fecha_Hora,
            ID_Socio: result.acceso.ID_Socio,
            Resultado: result.acceso.Resultado,
            Punto_Acceso: result.acceso.Punto_Acceso,
            Nombre: result.socio?.Nombre || entry.Nombre,
            Plan_Activo: result.socio?.Plan_Activo || entry.Plan_Activo,
            Vencimiento: result.socio?.Vencimiento || entry.Vencimiento,
            RawCode: entry.RawCode
        }
        : entry;

    return {
        acceso: serverAcceso,
        synced: true,
        mode: "apps_script",
        serverSocio: result.socio ? normalizeSocioObject(result.socio) : null,
        serverResultado: result.resultado || serverAcceso.Resultado
    };
}

/**
 * Registra un nuevo socio en la pestaña "Socios" de Google Sheets (o en caché local en DEMO_MODE).
 * El backend asigna ID_Socio secuencial y Token_QR único automáticamente.
 *
 * @param {object} session
 * @param {object} memberData
 * @returns {Promise<{socio: object, mode: string}>}
 */
export async function createSocio(session, memberData) {
    const cleanEmail = String(memberData.Email || "").trim().toLowerCase();

    if (CONFIG.DEMO_MODE || session?.isDemo) {
        const list = getCachedSocios().length > 0 ? getCachedSocios() : getDemoSocios();
        if (list.some((s) => s.Email.toLowerCase() === cleanEmail)) {
            throw new Error(`Ya existe un socio registrado con el correo ${cleanEmail}.`);
        }

        let maxNum = 0;
        for (const s of list) {
            const m = String(s.ID_Socio || "").match(/^SOC-(\d+)$/i);
            if (m) maxNum = Math.max(maxNum, Number(m[1]));
        }
        const nextNum = maxNum + 1;
        const numStr = nextNum < 1000 ? String(nextNum).padStart(3, "0") : String(nextNum);
        const socio = normalizeSocioObject({
            ID_Socio: `SOC-${numStr}`,
            Nombre: memberData.Nombre,
            RUT: memberData.RUT,
            Email: cleanEmail,
            "Teléfono": memberData["Teléfono"] || memberData.Telefono || "",
            Plan_Activo: memberData.Plan_Activo,
            Vencimiento: memberData.Vencimiento,
            Estado: memberData.Estado || "Activo",
            Token_QR: `GYMBROS-QR-${numStr}-DEMO`
        });

        saveCachedSocios([...list, socio]);
        return { socio, mode: "demo" };
    }

    const result = await callAppsScript("createSocio", session, {
        Nombre: String(memberData.Nombre || "").trim(),
        RUT: String(memberData.RUT || "").trim(),
        Email: cleanEmail,
        "Teléfono": String(memberData["Teléfono"] || memberData.Telefono || "").trim(),
        Plan_Activo: String(memberData.Plan_Activo || "").trim(),
        Vencimiento: String(memberData.Vencimiento || "").trim(),
        Estado: String(memberData.Estado || "Activo").trim()
    });

    const socio = normalizeSocioObject(result.socio);
    const cached = getCachedSocios();
    if (cached.length > 0 && !cached.some((s) => s.ID_Socio === socio.ID_Socio)) {
        saveCachedSocios([...cached, socio]);
    }

    return { socio, mode: "apps_script" };
}
