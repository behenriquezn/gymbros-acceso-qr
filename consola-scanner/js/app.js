/**
 * GYMBROS | Consola Escáner QR — Orquestador UI
 *
 * Incluye:
 * - Login local con usuario y contraseña (ideal para equipo/smartphone dedicado).
 * - Lectura QR por cámara web/celular (html5-qrcode) con confirmación inmediata.
 * - Búsqueda manual de respaldo por RUT, Nombre o ID_Socio.
 * - Cooldown de 5 s, retorno automático en 4 s y sonidos Web Audio API.
 * - Cada ingreso validado se registra directamente en Google Sheets (Accesos_QR).
 */

import {
    CONFIG,
    getChileDateString,
    getChileDateTimeString,
    generateAccessId
} from "./config.js";
import {
    authenticateScanner,
    getScannerSession,
    signOutScanner
} from "./auth.js";
import {
    getDemoSocios,
    getCacheMetadata,
    syncSocios,
    registerAccess
} from "./api.js";
import {
    normalizeDateYMD,
    normalizeText,
    validateMemberAccess,
    validateByQrToken,
    parseRotatingQrToken,
    buildValidationFromServerResult,
    searchMembersManual,
    createCameraScannerController
} from "./scanner.js";

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function formatDateChile(rawDate) {
    const ymd = normalizeDateYMD(rawDate);
    if (!ymd) return rawDate || "—";
    const [y, m, d] = ymd.split("-");
    return `${d}/${m}/${y}`;
}

class SoundEngine {
    constructor() {
        this.ctx = null;
        this.enabled = this._loadPreference();
    }

    _loadPreference() {
        const stored = localStorage.getItem(CONFIG.STORAGE_KEY_SOUND);
        return stored === null ? true : stored === "1";
    }

    setEnabled(value) {
        this.enabled = Boolean(value);
        localStorage.setItem(CONFIG.STORAGE_KEY_SOUND, this.enabled ? "1" : "0");
    }

    toggle() {
        this.setEnabled(!this.enabled);
        return this.enabled;
    }

    _ensureContext() {
        if (!this.enabled) return null;
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        if (!this.ctx) {
            this.ctx = new AudioCtx();
        }
        if (this.ctx.state === "suspended") {
            this.ctx.resume().catch(() => {});
        }
        return this.ctx;
    }

    /** Desbloquea Web Audio en gestos táctiles (Android/iOS). */
    unlock() {
        this._ensureContext();
    }

    _beep(freq, durationSec, startOffsetSec = 0, type = "sine", volume = 0.22) {
        const ctx = this._ensureContext();
        if (!ctx) return;

        const now = ctx.currentTime + startOffsetSec;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now);
        osc.stop(now + durationSec + 0.02);
    }

    playAllowed() {
        this._beep(587.33, 0.12, 0, "triangle", 0.24);
        this._beep(880.0, 0.22, 0.11, "triangle", 0.26);
    }

    playExpired() {
        this._beep(260, 0.18, 0, "sawtooth", 0.16);
        this._beep(195, 0.28, 0.2, "sawtooth", 0.18);
    }

    playUnregistered() {
        this._beep(440, 0.11, 0, "square", 0.1);
        this._beep(440, 0.14, 0.15, "square", 0.1);
    }

    playCooldown() {
        this._beep(320, 0.06, 0, "sine", 0.08);
    }
}

const state = {
    session: null,
    activeView: "login",
    socios: [],
    cacheUpdatedAt: null,
    cacheSource: "",
    puntoAcceso: localStorage.getItem(CONFIG.STORAGE_KEY_POINT) || CONFIG.DEFAULT_ACCESS_POINT,
    cooldownMap: new Map(), // clave -> { ts, warned }
    resetTimerId: null,
    clockTimerId: null,
    toastTimerId: null,
    isProcessingScan: false,
    stopAfterScan: localStorage.getItem(CONFIG.STORAGE_KEY_STOP_AFTER_SCAN) === "1",
    sound: new SoundEngine(),
    cameraController: null
};

const els = {};

function cacheDomElements() {
    const ids = [
        "view-login",
        "view-scanner",
        "global-mode-badge",
        "header-clock",
        "toast-container",
        // Login local
        "login-form",
        "login-username",
        "login-password",
        "btn-toggle-password",
        "login-remember",
        "btn-login-submit",
        "login-error",
        "demo-creds-box",
        "demo-creds-user",
        "demo-creds-pass",
        "btn-demo-autofill",
        // Consola escáner
        "scanner-user-info",
        "scanner-point-select",
        "scanner-cache-status",
        "btn-sync-socios",
        "btn-toggle-sound",
        "btn-scanner-logout",
        "btn-camera-toggle",
        "camera-panel",
        "camera-status-text",
        "camera-error-msg",
        "chk-stop-after-scan",
        "demo-quick-scan-bar",
        "status-panel",
        "status-idle",
        "status-result",
        "status-reset-bar",
        "manual-search-input",
        "manual-search-results"
    ];

    for (const id of ids) {
        els[id] = document.getElementById(id);
    }
}

function showToast(message, type = "info") {
    if (!els["toast-container"]) return;

    const styles = {
        info: "border-neutral-600 bg-neutral-900 text-neutral-100",
        success: "border-emerald-500/70 bg-emerald-950/95 text-emerald-100",
        warning: "border-amber-500/70 bg-amber-950/95 text-amber-100",
        error: "border-red-500/70 bg-red-950/95 text-red-100"
    };

    const toast = document.createElement("div");
    toast.className = `toast-enter rounded-xl border px-4 py-3 text-sm font-medium shadow-2xl ${styles[type] || styles.info}`;
    toast.textContent = message;

    els["toast-container"].innerHTML = "";
    els["toast-container"].appendChild(toast);

    clearTimeout(state.toastTimerId);
    state.toastTimerId = setTimeout(() => {
        if (toast.parentNode) toast.remove();
    }, 3200);
}

function startChileClock() {
    const update = () => {
        if (els["header-clock"]) {
            els["header-clock"].textContent = `${getChileDateTimeString(new Date())} CL`;
        }
    };
    update();
    clearInterval(state.clockTimerId);
    state.clockTimerId = setInterval(update, 1000);
}

async function switchView(viewName) {
    state.activeView = viewName;

    els["view-login"]?.classList.toggle("hidden", viewName !== "login");
    els["view-scanner"]?.classList.toggle("hidden", viewName !== "scanner");

    if (viewName === "scanner") {
        resetStatusPanel();
    } else if (state.cameraController?.isRunning()) {
        await state.cameraController.stop();
    }
}

function renderDemoCredentialsBox() {
    if (!els["demo-creds-box"]) return;

    if (!CONFIG.DEMO_MODE || !CONFIG.DEMO_USERS?.length) {
        els["demo-creds-box"].classList.add("hidden");
        return;
    }

    const demoUser = CONFIG.DEMO_USERS[0];
    els["demo-creds-box"].classList.remove("hidden");
    if (els["demo-creds-user"]) els["demo-creds-user"].textContent = demoUser.username;
    if (els["demo-creds-pass"]) els["demo-creds-pass"].textContent = demoUser.password;
}

function updateSoundButton() {
    if (!els["btn-toggle-sound"]) return;
    if (state.sound.enabled) {
        els["btn-toggle-sound"].innerHTML = `<span aria-hidden="true">🔊</span><span>Sonido ON</span>`;
        els["btn-toggle-sound"].className =
            "inline-flex items-center gap-1.5 rounded-xl border border-neutral-700 bg-[#1F1F1F] px-3 py-2 text-xs font-semibold text-white transition hover:border-[#FF6B00]";
    } else {
        els["btn-toggle-sound"].innerHTML = `<span aria-hidden="true">🔇</span><span>Sonido OFF</span>`;
        els["btn-toggle-sound"].className =
            "inline-flex items-center gap-1.5 rounded-xl border border-neutral-800 bg-[#141414] px-3 py-2 text-xs font-semibold text-neutral-400 transition hover:border-neutral-600";
    }
}

function updateCacheStatusUI() {
    if (!els["scanner-cache-status"]) return;
    const meta = getCacheMetadata();
    const count = state.socios.length || meta.count;
    const sourceLabel =
        state.cacheSource === "demo"
            ? "DEMO"
            : state.cacheSource === "apps_script"
              ? "Servidor"
              : "Caché";
    const timePart = (state.cacheUpdatedAt || meta.updatedAt || "").split(" ")[1] || "—";
    els["scanner-cache-status"].textContent = `${count} socios · ${sourceLabel} (${timePart})`;
}

async function performSociosSync(forceRefresh = false) {
    if (!state.session) return;

    const btn = els["btn-sync-socios"];
    if (btn) {
        btn.disabled = true;
        btn.classList.add("opacity-70");
        const icon = btn.querySelector(".sync-icon");
        if (icon) icon.classList.add("spin-slow");
    }

    try {
        const result = await syncSocios(state.session, { forceRefresh });
        state.socios = result.socios;
        state.cacheSource = result.source;
        state.cacheUpdatedAt = result.updatedAt;
        updateCacheStatusUI();
        if (forceRefresh) {
            showToast(`Sincronización completa: ${result.socios.length} socios cargados.`, "success");
        }
    } catch (error) {
        showToast(error.message || "Error al sincronizar Socios.", "error");
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.classList.remove("opacity-70");
            const icon = btn.querySelector(".sync-icon");
            if (icon) icon.classList.remove("spin-slow");
        }
    }
}

function checkCooldown(key) {
    const cleanKey = String(key || "").trim();
    if (!cleanKey) return { blocked: false, shouldWarn: false };

    const now = Date.now();
    for (const [k, entry] of state.cooldownMap.entries()) {
        if (now - entry.ts > CONFIG.COOLDOWN_MS * 4) {
            state.cooldownMap.delete(k);
        }
    }

    const existing = state.cooldownMap.get(cleanKey);
    if (existing && now - existing.ts < CONFIG.COOLDOWN_MS) {
        const shouldWarn = !existing.warned;
        existing.warned = true;
        return { blocked: true, shouldWarn };
    }

    state.cooldownMap.set(cleanKey, { ts: now, warned: false });
    return { blocked: false, shouldWarn: false };
}

function resetStatusPanel() {
    clearTimeout(state.resetTimerId);
    state.resetTimerId = null;

    if (els["status-panel"] && els["status-idle"] && els["status-result"]) {
        els["status-panel"].className =
            "status-panel relative overflow-hidden rounded-3xl border-2 border-neutral-800 bg-[#1A1A1A] p-6 sm:p-10 text-center transition-all duration-300";
        els["status-idle"].classList.remove("hidden");
        els["status-result"].classList.add("hidden");
        els["status-result"].innerHTML = "";
    }

    if (els["status-reset-bar"]) {
        els["status-reset-bar"].style.transition = "none";
        els["status-reset-bar"].style.width = "0%";
        els["status-reset-bar"].className = "h-full w-0 bg-[#FF6B00]";
    }

    if (state.cameraController?.isRunning() && state.cameraController?.isPaused()) {
        state.cameraController.resume();
        if (els["camera-status-text"]) {
            els["camera-status-text"].textContent = "Apunta un código QR frente a la cámara…";
        }
    }
}

function renderScanResult(validation, acceso, sourceLabel) {
    if (!els["status-panel"] || !els["status-idle"] || !els["status-result"]) return;

    clearTimeout(state.resetTimerId);

    const themeMap = {
        green: {
            panel: "status-panel relative overflow-hidden rounded-3xl border-2 border-emerald-500 bg-emerald-950/75 p-6 sm:p-10 text-center shadow-[0_0_50px_rgba(16,185,129,0.28)] transition-all duration-300",
            title: "text-emerald-300",
            bar: "h-full bg-emerald-400",
            iconBg: "bg-emerald-500/20 text-emerald-300 border-emerald-400/50",
            icon: "✓"
        },
        red: {
            panel: "status-panel relative overflow-hidden rounded-3xl border-2 border-red-500 bg-red-950/75 p-6 sm:p-10 text-center shadow-[0_0_50px_rgba(239,68,68,0.3)] transition-all duration-300",
            title: "text-red-300",
            bar: "h-full bg-red-400",
            iconBg: "bg-red-500/20 text-red-300 border-red-400/50",
            icon: "✕"
        },
        amber: {
            panel: "status-panel relative overflow-hidden rounded-3xl border-2 border-amber-500 bg-amber-950/75 p-6 sm:p-10 text-center shadow-[0_0_50px_rgba(245,158,11,0.28)] transition-all duration-300",
            title: "text-amber-300",
            bar: "h-full bg-amber-400",
            iconBg: "bg-amber-500/20 text-amber-300 border-amber-400/50",
            icon: "!"
        }
    };

    const theme = themeMap[validation.color] || themeMap.amber;
    els["status-panel"].className = theme.panel;
    els["status-idle"].classList.add("hidden");
    els["status-result"].classList.remove("hidden");

    const socio = validation.socio;
    const expiringBadge = validation.isExpiringSoon
        ? `<span class="mt-2 inline-flex rounded-full border border-amber-400/60 bg-amber-500/20 px-3 py-1 text-xs font-bold uppercase tracking-wider text-amber-200">Plan Por Vencer</span>`
        : "";

    const detailHtml = socio
        ? `
            <div class="mx-auto mt-5 grid max-w-xl grid-cols-1 gap-3 sm:grid-cols-3">
                <div class="rounded-2xl border border-white/10 bg-black/35 p-3">
                    <div class="text-[11px] uppercase tracking-wider text-neutral-400">ID Socio</div>
                    <div class="mt-0.5 font-mono text-sm font-bold text-white">${escapeHtml(socio.ID_Socio)}</div>
                </div>
                <div class="rounded-2xl border border-white/10 bg-black/35 p-3">
                    <div class="text-[11px] uppercase tracking-wider text-neutral-400">Plan</div>
                    <div class="mt-0.5 text-sm font-bold text-white">${escapeHtml(socio.Plan_Activo || "—")}</div>
                </div>
                <div class="rounded-2xl border border-white/10 bg-black/35 p-3">
                    <div class="text-[11px] uppercase tracking-wider text-neutral-400">Vencimiento</div>
                    <div class="mt-0.5 text-sm font-bold text-white">${escapeHtml(formatDateChile(socio.Vencimiento))}</div>
                </div>
            </div>
        `
        : `
            <div class="mx-auto mt-5 max-w-md rounded-2xl border border-amber-500/30 bg-black/35 p-3">
                <div class="text-[11px] uppercase tracking-wider text-neutral-400">Código leído</div>
                <div class="mt-1 break-all font-mono text-sm font-bold text-amber-200">${escapeHtml(validation.rawCode)}</div>
            </div>
        `;

    els["status-result"].innerHTML = `
        <div class="result-pop flex flex-col items-center">
            <div class="flex h-16 w-16 items-center justify-center rounded-full border-2 text-3xl font-black ${theme.iconBg}">
                ${theme.icon}
            </div>
            <h2 class="mt-4 font-display text-3xl font-black tracking-tight sm:text-4xl ${theme.title}">
                ${escapeHtml(validation.title)}
            </h2>
            ${socio ? `<p class="mt-1 text-xl font-bold text-white sm:text-2xl">${escapeHtml(socio.Nombre)}</p>` : ""}
            <p class="mt-1 max-w-lg text-sm text-neutral-200/90">${escapeHtml(validation.subtitle)}</p>
            ${expiringBadge}
            ${detailHtml}
            <div class="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-neutral-300/80">
                <span>ID: <strong class="font-mono text-white">${escapeHtml(acceso.ID_Acceso)}</strong></span>
                <span>Punto: <strong class="text-white">${escapeHtml(acceso.Punto_Acceso)}</strong></span>
                <span>Origen: <strong class="text-white">${escapeHtml(sourceLabel)}</strong></span>
            </div>
            <button
                type="button"
                data-resume-now="true"
                class="mt-5 rounded-xl border border-white/25 bg-black/35 px-4 py-2 text-xs font-bold text-white transition hover:bg-black/55"
            >
                Escanear siguiente
            </button>
        </div>
    `;

    els["status-result"].querySelector("[data-resume-now]")?.addEventListener("click", () => {
        resetStatusPanel();
    });

    if (els["status-reset-bar"]) {
        els["status-reset-bar"].className = theme.bar;
        els["status-reset-bar"].style.transition = "none";
        els["status-reset-bar"].style.width = "100%";
        void els["status-reset-bar"].offsetWidth;
        els["status-reset-bar"].style.transition = `width ${CONFIG.RESET_DISPLAY_MS}ms linear`;
        els["status-reset-bar"].style.width = "0%";
    }

    state.resetTimerId = setTimeout(() => {
        resetStatusPanel();
    }, CONFIG.RESET_DISPLAY_MS);
}

async function handleQrScan(rawCode, source = "camara") {
    const cleanCode = String(rawCode || "").trim();
    if (!cleanCode || state.isProcessingScan) return;

    const rotating = parseRotatingQrToken(cleanCode);
    const cooldownKey = rotating ? `qr-id:${rotating.idSocio}` : `qr:${cleanCode}`;
    const cooldown = checkCooldown(cooldownKey);
    if (cooldown.blocked) {
        if (cooldown.shouldWarn) {
            state.sound.playCooldown();
            showToast("Código ya leído hace menos de 5 s — duplicado evitado.", "warning");
        }
        return;
    }

    state.isProcessingScan = true;
    const sourceLabels = {
        camara: "Cámara",
        demo: "Prueba Rápida"
    };

    // En cámara: pausa o detiene de inmediato para no repetir lecturas mientras se procesa
    if (source === "camara") {
        if (state.stopAfterScan) {
            await state.cameraController?.stop();
        } else {
            state.cameraController?.pause();
            if (els["camera-status-text"]) {
                els["camera-status-text"].textContent = "Lectura completada — cámara en pausa hasta el próximo ingreso…";
            }
        }
    }

    try {
        const now = new Date();
        const isLiveServer = !CONFIG.DEMO_MODE && !state.session?.isDemo;

        if (isLiveServer) {
            // El servidor valida firma HMAC-SHA256, vencimiento de 60 s y estado del plan
            if (els["status-idle"] && els["status-result"]) {
                els["status-idle"].classList.add("hidden");
                els["status-result"].classList.remove("hidden");
                els["status-result"].innerHTML = `
                    <div class="py-8 text-center">
                        <p class="font-display text-2xl font-bold text-neutral-200">Validando código QR…</p>
                        <p class="mt-1 text-xs text-neutral-400">Comprobando vigencia y membresía en servidor.</p>
                    </div>
                `;
            }

            const savedResult = await registerAccess(state.session, {
                ID_Acceso: generateAccessId(now),
                Fecha_Hora: getChileDateTimeString(now),
                ID_Socio: rotating ? rotating.idSocio : cleanCode,
                Resultado: "No Registrado",
                Punto_Acceso: state.puntoAcceso,
                Token_QR: cleanCode,
                RawCode: cleanCode
            });

            const finalResultado = savedResult.serverResultado || savedResult.acceso?.Resultado || "No Registrado";
            const validation = buildValidationFromServerResult(
                finalResultado,
                savedResult.serverSocio || null,
                cleanCode
            );

            if (validation.status === "permitido") state.sound.playAllowed();
            else if (validation.status === "vencido" || validation.status === "expirado") state.sound.playExpired();
            else state.sound.playUnregistered();

            renderScanResult(validation, savedResult.acceso, sourceLabels[source] || source);
            return;
        }

        // Modo DEMO local
        let validation;
        if (rotating) {
            const demoSocio = state.socios.find((s) => s.ID_Socio === rotating.idSocio) || null;
            const nowSec = Math.floor(now.getTime() / 1000);
            if (!demoSocio) {
                validation = buildValidationFromServerResult("No Registrado", null, cleanCode);
            } else if (nowSec > rotating.expSec + 5) {
                validation = buildValidationFromServerResult("QR Expirado", demoSocio, cleanCode);
            } else {
                validation = validateMemberAccess(demoSocio, cleanCode, getChileDateString(now));
            }
        } else {
            validation = validateByQrToken(cleanCode, state.socios, getChileDateString(now));
        }

        if (!validation) return;

        const savedResult = await registerAccess(state.session, {
            ID_Acceso: generateAccessId(now),
            Fecha_Hora: getChileDateTimeString(now),
            ID_Socio: validation.idSocioLog,
            Resultado: validation.resultado,
            Punto_Acceso: state.puntoAcceso,
            Token_QR: cleanCode,
            RawCode: cleanCode,
            Nombre: validation.socio?.Nombre || "",
            Plan_Activo: validation.socio?.Plan_Activo || "",
            Vencimiento: validation.socio?.Vencimiento || ""
        });

        if (validation.status === "permitido") state.sound.playAllowed();
        else if (validation.status === "vencido" || validation.status === "expirado") state.sound.playExpired();
        else state.sound.playUnregistered();

        renderScanResult(validation, savedResult.acceso, sourceLabels[source] || source);
    } catch (error) {
        resetStatusPanel();
        showToast(error.message || "Error al validar o registrar el acceso.", "error");
    } finally {
        state.isProcessingScan = false;
    }
}

async function handleManualMemberEntry(socio) {
    if (!socio || state.isProcessingScan) return;

    const cooldown = checkCooldown(`id:${socio.ID_Socio}`);
    if (cooldown.blocked) {
        if (cooldown.shouldWarn) {
            state.sound.playCooldown();
            showToast(`${socio.Nombre} ya fue registrado hace menos de 5 s.`, "warning");
        }
        return;
    }

    state.isProcessingScan = true;
    try {
        const now = new Date();
        let validation = validateMemberAccess(socio, socio.ID_Socio, getChileDateString(now));

        const savedResult = await registerAccess(state.session, {
            ID_Acceso: generateAccessId(now),
            Fecha_Hora: getChileDateTimeString(now),
            ID_Socio: validation.idSocioLog,
            Resultado: validation.resultado,
            Punto_Acceso: state.puntoAcceso,
            Token_QR: socio.Token_QR || "",
            manualLookupIdSocio: socio.ID_Socio,
            RawCode: socio.ID_Socio,
            Nombre: socio.Nombre,
            Plan_Activo: socio.Plan_Activo,
            Vencimiento: socio.Vencimiento
        });

        if (savedResult.serverResultado) {
            validation = validateMemberAccess(
                savedResult.serverSocio ?? validation.socio,
                socio.ID_Socio,
                getChileDateString(now)
            );
        }

        if (validation.status === "permitido") state.sound.playAllowed();
        else if (validation.status === "vencido") state.sound.playExpired();
        else state.sound.playUnregistered();

        renderScanResult(validation, savedResult.acceso, "Búsqueda Manual");

        if (els["manual-search-input"]) els["manual-search-input"].value = "";
        if (els["manual-search-results"]) els["manual-search-results"].innerHTML = "";
    } catch (error) {
        showToast(error.message || "No se pudo registrar el ingreso manual.", "error");
    } finally {
        state.isProcessingScan = false;
    }
}

function renderManualSearchResults(query) {
    const container = els["manual-search-results"];
    if (!container) return;

    const clean = String(query || "").trim();
    if (clean.length < 2) {
        container.innerHTML = "";
        return;
    }

    const matches = searchMembersManual(clean, state.socios);
    if (matches.length === 0) {
        container.innerHTML = `
            <p class="rounded-xl border border-neutral-800 bg-[#141414] px-4 py-3 text-xs text-neutral-400">
                No se encontraron socios para "${escapeHtml(clean)}".
            </p>
        `;
        return;
    }

    container.innerHTML = matches
        .map((socio, idx) => {
            const estadoNorm = normalizeText(socio.Estado);
            const pillClass =
                estadoNorm === "activo"
                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                    : estadoNorm === "por vencer"
                      ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                      : "bg-red-500/20 text-red-300 border-red-500/40";

            return `
                <div class="flex flex-col justify-between gap-3 rounded-xl border border-neutral-800 bg-[#141414] p-3 sm:flex-row sm:items-center">
                    <div class="min-w-0">
                        <div class="flex flex-wrap items-center gap-2">
                            <span class="truncate text-sm font-bold text-white">${escapeHtml(socio.Nombre)}</span>
                            <span class="rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${pillClass}">${escapeHtml(socio.Estado)}</span>
                        </div>
                        <div class="mt-0.5 flex flex-wrap gap-x-3 text-xs text-neutral-400">
                            <span class="font-mono">${escapeHtml(socio.ID_Socio)}</span>
                            <span>${escapeHtml(socio.RUT)}</span>
                            <span>${escapeHtml(socio.Plan_Activo)} · Vence ${escapeHtml(formatDateChile(socio.Vencimiento))}</span>
                        </div>
                    </div>
                    <button
                        type="button"
                        data-manual-idx="${idx}"
                        class="shrink-0 rounded-lg bg-[#FF6B00] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#ff7f24]"
                    >
                        Validar ingreso
                    </button>
                </div>
            `;
        })
        .join("");

    container.querySelectorAll("[data-manual-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
            state.sound.unlock();
            const socio = matches[Number(btn.getAttribute("data-manual-idx"))];
            if (socio) handleManualMemberEntry(socio);
        });
    });
}

function renderDemoQuickScanBar() {
    const bar = els["demo-quick-scan-bar"];
    if (!bar) return;

    if (!CONFIG.DEMO_MODE) {
        bar.classList.add("hidden");
        return;
    }

    const demoList = getDemoSocios();
    const samples = [
        { label: "Activo (Carlos)", token: demoList[0].Token_QR, cls: "border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/15" },
        { label: "Por vencer (Valentina)", token: demoList[1].Token_QR, cls: "border-amber-500/40 text-amber-300 hover:bg-amber-500/15" },
        { label: "Vencido (Diego)", token: demoList[2].Token_QR, cls: "border-red-500/40 text-red-300 hover:bg-red-500/15" },
        { label: "Otro correo (Matías)", token: demoList[4].Token_QR, cls: "border-sky-500/40 text-sky-300 hover:bg-sky-500/15" },
        { label: "QR No Registrado", token: "QR-FALSO-9999", cls: "border-orange-500/40 text-orange-300 hover:bg-orange-500/15" }
    ];

    bar.classList.remove("hidden");
    bar.innerHTML = `
        <div class="flex flex-wrap items-center gap-2">
            <span class="mr-1 text-[11px] font-bold uppercase tracking-wider text-neutral-500">Simular lectura:</span>
            ${samples
                .map(
                    (s, i) => `
                    <button
                        type="button"
                        data-sim-idx="${i}"
                        class="rounded-lg border bg-[#141414] px-2.5 py-1.5 text-xs font-semibold transition ${s.cls}"
                    >
                        ${escapeHtml(s.label)}
                    </button>
                `
                )
                .join("")}
        </div>
    `;

    bar.querySelectorAll("[data-sim-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
            state.sound.unlock();
            const sample = samples[Number(btn.getAttribute("data-sim-idx"))];
            if (sample) handleQrScan(sample.token, "demo");
        });
    });
}

async function openScannerView(session) {
    state.session = session;
    els["login-error"]?.classList.add("hidden");

    if (els["scanner-user-info"]) {
        els["scanner-user-info"].textContent = `${session.displayName} (@${session.username})`;
    }

    if (els["scanner-point-select"]) {
        els["scanner-point-select"].innerHTML = CONFIG.ACCESS_POINTS.map(
            (pt) => `<option value="${escapeHtml(pt)}">${escapeHtml(pt)}</option>`
        ).join("");
        if (!CONFIG.ACCESS_POINTS.includes(state.puntoAcceso)) {
            state.puntoAcceso = CONFIG.DEFAULT_ACCESS_POINT;
        }
        els["scanner-point-select"].value = state.puntoAcceso;
    }

    if (els["chk-stop-after-scan"]) {
        els["chk-stop-after-scan"].checked = state.stopAfterScan;
    }

    updateSoundButton();
    renderDemoQuickScanBar();
    await switchView("scanner");
    await performSociosSync(false);
}

async function handleLoginSubmit(event) {
    event.preventDefault();
    state.sound.unlock();

    const username = els["login-username"]?.value || "";
    const password = els["login-password"]?.value || "";
    const remember = Boolean(els["login-remember"]?.checked);

    els["login-error"]?.classList.add("hidden");
    if (els["btn-login-submit"]) {
        els["btn-login-submit"].disabled = true;
        els["btn-login-submit"].textContent = "Verificando…";
    }

    try {
        const session = await authenticateScanner({ username, password, remember });
        if (els["login-password"]) els["login-password"].value = "";
        await openScannerView(session);
    } catch (error) {
        const msg = error.message || "No se pudo iniciar sesión.";
        if (els["login-error"]) {
            els["login-error"].textContent = msg;
            els["login-error"].classList.remove("hidden");
        }
        showToast(msg, "error");
    } finally {
        if (els["btn-login-submit"]) {
            els["btn-login-submit"].disabled = false;
            els["btn-login-submit"].textContent = "Ingresar a la consola";
        }
    }
}

async function handleSignOut() {
    if (state.cameraController?.isRunning()) {
        await state.cameraController.stop();
    }
    clearTimeout(state.resetTimerId);
    state.session = null;
    signOutScanner();
    await switchView("login");
    showToast("Sesión del escáner cerrada.", "info");
}

function bindEvents() {
    els["login-form"]?.addEventListener("submit", handleLoginSubmit);

    els["btn-toggle-password"]?.addEventListener("click", () => {
        const input = els["login-password"];
        if (!input) return;
        const isHidden = input.type === "password";
        input.type = isHidden ? "text" : "password";
        els["btn-toggle-password"].textContent = isHidden ? "Ocultar" : "Mostrar";
    });

    els["btn-demo-autofill"]?.addEventListener("click", () => {
        state.sound.unlock();
        const demoUser = CONFIG.DEMO_USERS?.[0];
        if (!demoUser) return;
        if (els["login-username"]) els["login-username"].value = demoUser.username;
        if (els["login-password"]) els["login-password"].value = demoUser.password;
        els["login-form"]?.requestSubmit();
    });

    els["scanner-point-select"]?.addEventListener("change", (event) => {
        state.puntoAcceso = event.target.value;
        localStorage.setItem(CONFIG.STORAGE_KEY_POINT, state.puntoAcceso);
        showToast(`Punto de acceso: ${state.puntoAcceso}`, "info");
    });

    els["btn-sync-socios"]?.addEventListener("click", () => {
        performSociosSync(true);
    });

    els["btn-toggle-sound"]?.addEventListener("click", () => {
        const enabled = state.sound.toggle();
        updateSoundButton();
        if (enabled) state.sound.playAllowed();
    });

    els["btn-camera-toggle"]?.addEventListener("click", async () => {
        state.sound.unlock();
        if (els["camera-error-msg"]) els["camera-error-msg"].classList.add("hidden");
        await state.cameraController?.toggle();
    });

    els["chk-stop-after-scan"]?.addEventListener("change", (event) => {
        state.stopAfterScan = Boolean(event.target.checked);
        localStorage.setItem(CONFIG.STORAGE_KEY_STOP_AFTER_SCAN, state.stopAfterScan ? "1" : "0");
    });

    els["manual-search-input"]?.addEventListener("input", (event) => {
        renderManualSearchResults(event.target.value);
    });

    els["btn-scanner-logout"]?.addEventListener("click", handleSignOut);

    state.cameraController = createCameraScannerController({
        containerId: "camera-reader",
        onScan: (code, source) => handleQrScan(code, source),
        onBeforeStart: () => {
            if (els["camera-panel"]) els["camera-panel"].classList.remove("hidden");
            if (els["camera-status-text"]) els["camera-status-text"].textContent = "Iniciando cámara…";
        },
        onStatusChange: (isActive) => {
            if (els["camera-panel"]) els["camera-panel"].classList.toggle("hidden", !isActive);
            if (els["btn-camera-toggle"]) {
                els["btn-camera-toggle"].innerHTML = isActive
                    ? `<span aria-hidden="true">■</span><span>Detener cámara</span>`
                    : `<span aria-hidden="true">📷</span><span>Activar cámara</span>`;
                els["btn-camera-toggle"].className = isActive
                    ? "inline-flex items-center justify-center gap-2 rounded-xl border border-red-500/60 bg-red-500/20 px-4 py-2.5 text-sm font-bold text-red-200 transition hover:bg-red-500/30"
                    : "inline-flex items-center justify-center gap-2 rounded-xl bg-[#FF6B00] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#ff7f24]";
            }
            if (els["camera-status-text"]) {
                els["camera-status-text"].textContent = isActive
                    ? "Apunta un código QR frente a la cámara…"
                    : "Cámara detenida.";
            }
        },
        onError: (msg) => {
            if (els["camera-error-msg"]) {
                els["camera-error-msg"].textContent = msg;
                els["camera-error-msg"].classList.remove("hidden");
            }
            showToast(msg, "error");
        }
    });
}

async function bootstrap() {
    cacheDomElements();
    bindEvents();
    startChileClock();

    if (els["global-mode-badge"]) {
        if (CONFIG.DEMO_MODE) {
            els["global-mode-badge"].textContent = "DEMO MODE";
            els["global-mode-badge"].className =
                "rounded-full border border-amber-500/50 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300";
        } else {
            els["global-mode-badge"].textContent = "ESCÁNER ACTIVO";
            els["global-mode-badge"].className =
                "rounded-full border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300";
        }
    }

    renderDemoCredentialsBox();

    const existingSession = getScannerSession();
    if (existingSession) {
        await openScannerView(existingSession);
    } else {
        await switchView("login");
    }
}

document.addEventListener("DOMContentLoaded", bootstrap);
