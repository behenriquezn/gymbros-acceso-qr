/**
 * GYMBROS | Portal de Socios — Cliente API (Apps Script Web App / DEMO_MODE)
 *
 * SOLO consulta el propio perfil del socio mediante la acción "me" usando el
 * Google ID Token. Nunca descarga la lista completa de socios ni escribe accesos.
 */

import {
    CONFIG,
    addDaysToChileToday,
    isPlaceholderAppsScriptUrl
} from "./config.js";

/**
 * 5 socios de demostración (coinciden exactamente con consola-scanner/js/api.js).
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

export async function getMemberProfile(session) {
    if (!session || !session.email) {
        return { socio: null };
    }

    const email = session.email.toLowerCase();

    if (CONFIG.DEMO_MODE || session.isDemo) {
        const found = getDemoSocios().find((s) => s.Email.toLowerCase() === email) || null;
        const issuedAtSec = Math.floor(Date.now() / 1000);
        const ttlSeconds = 60;
        const expiresAtSec = issuedAtSec + ttlSeconds;
        const qrPass =
            found && found.Token_QR
                ? {
                    code: `GBQR1|${found.ID_Socio}|${expiresAtSec}|demo0000000000000000`,
                    issuedAtSec,
                    expiresAtSec,
                    ttlSeconds
                }
                : null;
        return { socio: found, qrPass };
    }

    if (isPlaceholderAppsScriptUrl()) {
        throw new Error(
            "Falta configurar APPS_SCRIPT_WEB_APP_URL en js/config.js (o activa DEMO_MODE: true)."
        );
    }

    // Content-Type text/plain evita el preflight OPTIONS en CORS de Apps Script
    const response = await fetch(CONFIG.APPS_SCRIPT_WEB_APP_URL, {
        method: "POST",
        redirect: "follow",
        headers: {
            "Content-Type": "text/plain;charset=utf-8"
        },
        body: JSON.stringify({
            action: "me",
            idToken: session.idToken,
            payload: {}
        })
    });

    if (!response.ok) {
        throw new Error(`Error HTTP ${response.status} al comunicarse con Apps Script.`);
    }

    const data = await response.json();
    if (!data || data.ok === false) {
        const err = new Error(data?.error || "El servidor rechazó la solicitud.");
        err.code = data?.code || "";
        throw err;
    }

    return {
        socio: data.socio ? normalizeSocioObject(data.socio) : null,
        qrPass: data.qrPass || null
    };
}
