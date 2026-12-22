/**
 * GYMBROS | Motor de Escaneo QR por Cámara y Validación de Acceso
 *
 * Incluye:
 * - Reglas exactas de validación por Token_QR (Permitido / Vencido / No Registrado).
 * - Búsqueda manual de respaldo por RUT, Nombre o ID_Socio.
 * - Controlador para cámara web / celular usando html5-qrcode (solo QR_CODE, qrbox responsivo, pause/resume).
 */

import { getChileDateString } from "./config.js";

export function normalizeText(text) {
    return String(text ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim()
        .toLowerCase();
}

export function normalizeRut(rut) {
    return String(rut ?? "")
        .replace(/[^0-9kK]/g, "")
        .toUpperCase();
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

export function validateMemberAccess(socio, rawCode, todayYMD = getChileDateString(new Date())) {
    const cleanCode = String(rawCode ?? "").trim();

    if (!socio) {
        return {
            status: "no_registrado",
            resultado: "No Registrado",
            title: "QR NO REGISTRADO",
            subtitle: "El código leído no coincide con ningún socio activo ni histórico.",
            color: "amber",
            isExpiringSoon: false,
            socio: null,
            idSocioLog: cleanCode || "DESCONOCIDO",
            rawCode: cleanCode
        };
    }

    const estadoNorm = normalizeText(socio.Estado);
    const vencimientoYMD = normalizeDateYMD(socio.Vencimiento);
    const isValidStatus = estadoNorm === "activo" || estadoNorm === "por vencer";
    const isNotExpired = vencimientoYMD !== "" && vencimientoYMD >= todayYMD;

    if (isValidStatus && isNotExpired) {
        const isExpiringSoon = estadoNorm === "por vencer";
        return {
            status: "permitido",
            resultado: "Permitido",
            title: "ACCESO PERMITIDO",
            subtitle: isExpiringSoon
                ? "Plan próximo a vencer — recuerda renovar en recepción."
                : "Membresía vigente. ¡Buen entrenamiento!",
            color: "green",
            isExpiringSoon,
            socio,
            idSocioLog: socio.ID_Socio || cleanCode,
            rawCode: cleanCode
        };
    }

    return {
        status: "vencido",
        resultado: "Vencido",
        title: "PLAN VENCIDO",
        subtitle: "Acércate a recepción para renovar tu membresía.",
        color: "red",
        isExpiringSoon: false,
        socio,
        idSocioLog: socio.ID_Socio || cleanCode,
        rawCode: cleanCode
    };
}

export function parseRotatingQrToken(rawCode) {
    const match = String(rawCode ?? "").trim().match(/^GBQR1\|([^|]+)\|(\d+)\|([0-9a-fA-F]{16,64})$/);
    if (!match) return null;
    return {
        idSocio: match[1],
        expSec: Number(match[2]),
        sig: match[3].toLowerCase()
    };
}

export function buildValidationFromServerResult(resultado, socio, rawCode) {
    const cleanCode = String(rawCode ?? "").trim();
    const resNorm = normalizeText(resultado);

    if (resNorm === "permitido") {
        const isExpiringSoon = normalizeText(socio?.Estado) === "por vencer";
        return {
            status: "permitido",
            resultado: "Permitido",
            title: "ACCESO PERMITIDO",
            subtitle: isExpiringSoon
                ? "Plan próximo a vencer — recuerda renovar en recepción."
                : "Membresía vigente. ¡Buen entrenamiento!",
            color: "green",
            isExpiringSoon,
            socio: socio || null,
            idSocioLog: socio?.ID_Socio || cleanCode,
            rawCode: cleanCode
        };
    }

    if (resNorm === "vencido") {
        return {
            status: "vencido",
            resultado: "Vencido",
            title: "PLAN VENCIDO",
            subtitle: "Acércate a recepción para renovar tu membresía.",
            color: "red",
            isExpiringSoon: false,
            socio: socio || null,
            idSocioLog: socio?.ID_Socio || cleanCode,
            rawCode: cleanCode
        };
    }

    if (resNorm === "qr expirado") {
        return {
            status: "expirado",
            resultado: "QR Expirado",
            title: "QR EXPIRADO",
            subtitle: "Este código caducó (dura 60 s). Pide al socio mostrar su QR en vivo — no se aceptan capturas de pantalla.",
            color: "amber",
            isExpiringSoon: false,
            socio: socio || null,
            idSocioLog: socio?.ID_Socio || cleanCode,
            rawCode: cleanCode
        };
    }

    return {
        status: "no_registrado",
        resultado: "No Registrado",
        title: "QR NO REGISTRADO",
        subtitle: "El código leído no es válido o no coincide con ningún socio registrado.",
        color: "amber",
        isExpiringSoon: false,
        socio: null,
        idSocioLog: cleanCode || "DESCONOCIDO",
        rawCode: cleanCode
    };
}

export function validateByQrToken(tokenQR, sociosList = [], todayYMD = getChileDateString(new Date())) {
    const cleanToken = String(tokenQR ?? "").trim();
    if (!cleanToken) return null;

    const matched = sociosList.find(
        (socio) =>
            String(socio.Token_QR ?? "").trim() !== "" &&
            String(socio.Token_QR).trim() === cleanToken
    ) || null;

    return validateMemberAccess(matched, cleanToken, todayYMD);
}

export function searchMembersManual(query, sociosList = []) {
    const raw = String(query ?? "").trim();
    if (raw.length < 2) return [];

    const textNorm = normalizeText(raw);
    const rutNorm = normalizeRut(raw);

    return sociosList
        .filter((socio) => {
            const nombreMatch = normalizeText(socio.Nombre).includes(textNorm);
            const idMatch = normalizeText(socio.ID_Socio).includes(textNorm);
            const rutMatch = rutNorm.length >= 2 && normalizeRut(socio.RUT).includes(rutNorm);
            return nombreMatch || idMatch || rutMatch;
        })
        .slice(0, 8);
}

export function createCameraScannerController({ containerId, onScan, onBeforeStart, onStatusChange, onError }) {
    let html5QrCode = null;
    let running = false;
    let starting = false;
    let paused = false;

    function notifyStatus(isActive) {
        if (typeof onStatusChange === "function") {
            onStatusChange(isActive);
        }
    }

    function notifyError(message) {
        if (typeof onError === "function") {
            onError(message);
        }
    }

    function pause() {
        if (!running || paused) return;
        paused = true;
        try {
            if (html5QrCode?.pause) {
                html5QrCode.pause(true);
            }
        } catch {
            // Ignora si la librería aún no soporta pause en este estado
        }
    }

    function resume() {
        if (!running || !paused) return;
        paused = false;
        try {
            if (html5QrCode?.resume) {
                html5QrCode.resume();
            }
        } catch {
            // Ignora si la librería ya está activa
        }
    }

    async function start() {
        if (running || starting) return;

        if (typeof window.Html5Qrcode === "undefined") {
            notifyError("La librería de cámara (html5-qrcode) no pudo cargarse desde el CDN.");
            return;
        }

        const container = document.getElementById(containerId);
        if (!container) {
            notifyError("No se encontró el contenedor de video de la cámara.");
            return;
        }

        starting = true;
        try {
            if (typeof onBeforeStart === "function") {
                onBeforeStart();
            }
            // Espera un frame para que el contenedor sea visible y tenga dimensiones reales
            await new Promise((resolve) => requestAnimationFrame(resolve));

            if (!html5QrCode) {
                if (window.Html5QrcodeSupportedFormats?.QR_CODE !== undefined) {
                    html5QrCode = new window.Html5Qrcode(containerId, {
                        formatsToSupport: [window.Html5QrcodeSupportedFormats.QR_CODE],
                        verbose: false
                    });
                } else {
                    html5QrCode = new window.Html5Qrcode(containerId);
                }
            }

            const scanConfig = {
                fps: 10,
                qrbox: (viewfinderWidth, viewfinderHeight) => {
                    const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
                    const size = Math.max(160, Math.min(260, Math.floor(minEdge * 0.72)));
                    return { width: size, height: size };
                },
                aspectRatio: 1.0
            };

            const onDecoded = (decodedText) => {
                if (!running || paused) return;
                if (typeof onScan === "function") {
                    onScan(decodedText, "camara");
                }
            };

            try {
                await html5QrCode.start(
                    { facingMode: "environment" },
                    scanConfig,
                    onDecoded,
                    () => {}
                );
            } catch {
                const cameras = await window.Html5Qrcode.getCameras();
                if (!cameras || cameras.length === 0) {
                    throw new Error("No se detectó ninguna cámara disponible en este dispositivo.");
                }
                await html5QrCode.start(cameras[0].id, scanConfig, onDecoded, () => {});
            }

            paused = false;
            running = true;
            notifyStatus(true);
        } catch (err) {
            running = false;
            notifyStatus(false);
            const msg = String(err?.message || err || "");
            if (msg.toLowerCase().includes("permission") || msg.toLowerCase().includes("denied")) {
                notifyError("Permiso de cámara denegado. Habilítalo en el navegador para escanear.");
            } else if (!window.isSecureContext && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") {
                notifyError("La cámara requiere HTTPS o localhost para funcionar.");
            } else {
                notifyError(msg || "No se pudo iniciar la cámara.");
            }
        } finally {
            starting = false;
        }
    }

    async function stop() {
        if (!html5QrCode || !running) {
            running = false;
            notifyStatus(false);
            return;
        }

        try {
            await html5QrCode.stop();
        } catch {
            // Ignora errores si la cámara ya fue liberada
        } finally {
            try {
                html5QrCode.clear();
            } catch {
                // Ignora errores al limpiar el viewport
            }
            paused = false;
            running = false;
            notifyStatus(false);
        }
    }

    async function toggle() {
        if (running) {
            await stop();
        } else {
            await start();
        }
    }

    return {
        start,
        stop,
        pause,
        resume,
        toggle,
        isRunning: () => running,
        isPaused: () => paused
    };
}
