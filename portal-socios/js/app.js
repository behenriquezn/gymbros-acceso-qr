/**
 * GYMBROS | Portal de Socios — Orquestador UI (Login Google + Credencial QR)
 */

import {
    CONFIG,
    getChileDateString,
    getChileDateTimeString,
    normalizeDateYMD,
    normalizeText
} from "./config.js";
import {
    initGoogleAuth,
    loginDemoMember,
    saveMemberSession,
    getCurrentSession,
    signOut
} from "./auth.js";
import { getMemberProfile } from "./api.js";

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

function evaluateMembershipStatus(socio) {
    const todayYMD = getChileDateString(new Date());
    const estadoNorm = normalizeText(socio.Estado);
    const vencimientoYMD = normalizeDateYMD(socio.Vencimiento);
    const isValidStatus = estadoNorm === "activo" || estadoNorm === "por vencer";
    const isNotExpired = vencimientoYMD !== "" && vencimientoYMD >= todayYMD;

    if (isValidStatus && isNotExpired) {
        return {
            status: "permitido",
            isExpiringSoon: estadoNorm === "por vencer"
        };
    }

    return {
        status: "vencido",
        isExpiringSoon: false
    };
}

const state = {
    session: null,
    clockTimerId: null,
    toastTimerId: null,
    qrInstance: null,
    qrPass: null,
    qrExpiresAtMs: 0,
    qrTtlMs: 60000,
    qrTimerId: null,
    isRefreshingQr: false
};

const els = {};

function cacheDomElements() {
    const ids = [
        "view-login",
        "view-member",
        "global-mode-badge",
        "header-clock",
        "toast-container",
        "google-btn-container",
        "login-error",
        "demo-login-section",
        "demo-login-grid",
        "auth-mode-label",
        "member-avatar",
        "member-greeting",
        "member-email",
        "member-card-body",
        "btn-member-logout"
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

function stopQrRefreshLoop() {
    clearInterval(state.qrTimerId);
    state.qrTimerId = null;
    state.qrExpiresAtMs = 0;
    state.qrPass = null;
    state.isRefreshingQr = false;
}

function drawQrCode(codeText) {
    if (typeof window.QRCode === "undefined") return;
    const qrTarget = document.getElementById("member-qr-canvas");
    if (!qrTarget) return;
    qrTarget.innerHTML = "";
    state.qrInstance = new window.QRCode(qrTarget, {
        text: codeText,
        width: 220,
        height: 220,
        colorDark: "#0F0F0F",
        colorLight: "#FFFFFF",
        correctLevel: window.QRCode.CorrectLevel.M
    });
}

function updateQrCountdownUI() {
    const secEl = document.getElementById("qr-countdown-sec");
    const barEl = document.getElementById("qr-countdown-bar");
    if (!state.qrExpiresAtMs || !state.qrTtlMs) return;

    const remainingMs = Math.max(0, state.qrExpiresAtMs - Date.now());
    const remainingSec = Math.ceil(remainingMs / 1000);
    const pct = Math.max(0, Math.min(100, (remainingMs / state.qrTtlMs) * 100));

    if (secEl) secEl.textContent = String(remainingSec);
    if (barEl) {
        barEl.style.width = `${pct}%`;
        barEl.className =
            remainingSec <= 10
                ? "h-full bg-amber-400 transition-[width] duration-200 linear"
                : "h-full bg-[#FF6B00] transition-[width] duration-200 linear";
    }
}

function startQrRefreshLoop(qrPass) {
    clearInterval(state.qrTimerId);
    if (!qrPass || !qrPass.code) return;

    state.qrPass = qrPass;
    state.qrTtlMs = Math.max(15, Number(qrPass.ttlSeconds) || 60) * 1000;
    // Ancla el temporizador al reloj local para evitar desfase con el reloj del teléfono
    state.qrExpiresAtMs = Date.now() + state.qrTtlMs;
    updateQrCountdownUI();

    state.qrTimerId = setInterval(() => {
        updateQrCountdownUI();
        const remainingMs = state.qrExpiresAtMs - Date.now();
        if (
            remainingMs <= 5000 &&
            document.visibilityState === "visible" &&
            !state.isRefreshingQr &&
            state.session
        ) {
            refreshMemberQr();
        }
    }, 250);
}

async function refreshMemberQr({ manual = false } = {}) {
    if (!state.session || state.isRefreshingQr) return;
    state.isRefreshingQr = true;

    const btn = document.getElementById("btn-refresh-qr");
    if (btn) {
        btn.disabled = true;
        btn.textContent = "Renovando…";
    }

    try {
        const { socio, qrPass } = await getMemberProfile(state.session);
        if (!socio) {
            stopQrRefreshLoop();
            state.session = null;
            state.qrInstance = null;
            signOut();
            switchView("login");
            const msg = "Tu acceso ya no está activo en Gymbros.";
            showLoginError(msg);
            showToast(msg, "error");
            return;
        }

        if (qrPass?.code) {
            drawQrCode(qrPass.code);
            startQrRefreshLoop(qrPass);
            if (manual) showToast("Código QR renovado.", "success");
        }
    } catch (error) {
        const msg = String(error?.message || "");
        const lower = msg.toLowerCase();
        if (
            error?.code === "NOT_REGISTERED" ||
            lower.includes("expirad") ||
            lower.includes("inválido") ||
            lower.includes("no autorizado")
        ) {
            stopQrRefreshLoop();
            state.session = null;
            state.qrInstance = null;
            signOut();
            switchView("login");
            showLoginError(msg || "Tu sesión expiró. Inicia sesión nuevamente.");
            showToast(msg || "Tu sesión expiró.", "error");
        } else if (manual) {
            showToast("No se pudo renovar el QR. Verifica tu conexión.", "error");
        }
    } finally {
        state.isRefreshingQr = false;
        const currentBtn = document.getElementById("btn-refresh-qr");
        if (currentBtn) {
            currentBtn.disabled = false;
            currentBtn.textContent = "Renovar ahora";
        }
    }
}

function switchView(viewName) {
    if (viewName === "login") {
        stopQrRefreshLoop();
    }
    els["view-login"]?.classList.toggle("hidden", viewName !== "login");
    els["view-member"]?.classList.toggle("hidden", viewName !== "member");
}

function renderDemoLoginButtons() {
    if (!els["demo-login-section"] || !els["demo-login-grid"]) return;

    if (!CONFIG.DEMO_MODE) {
        els["demo-login-section"].classList.add("hidden");
        return;
    }

    els["demo-login-section"].classList.remove("hidden");

    const profiles = [
        {
            email: "carlos.munoz@gmail.com",
            name: "Carlos Muñoz",
            badge: "ACTIVO",
            badgeClass: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
            desc: "Plan Trimestral Full (@gmail.com)"
        },
        {
            email: "valentina.rojas@gmail.com",
            name: "Valentina Rojas",
            badge: "POR VENCER",
            badgeClass: "bg-amber-500/20 text-amber-300 border-amber-500/40",
            desc: "Vence en 3 días"
        },
        {
            email: "diego.soto@gmail.com",
            name: "Diego Soto",
            badge: "VENCIDO",
            badgeClass: "bg-red-500/20 text-red-300 border-red-500/40",
            desc: "Venció hace 12 días"
        },
        {
            email: "camila.fuentes@gmail.com",
            name: "Camila Fuentes",
            badge: "SIN QR",
            badgeClass: "bg-neutral-500/20 text-neutral-300 border-neutral-500/40",
            desc: "Activa, sin Token_QR asignado"
        },
        {
            email: "matias.herrera@empresa.cl",
            name: "Matías Herrera",
            badge: "EMPRESA",
            badgeClass: "bg-sky-500/20 text-sky-300 border-sky-500/40",
            desc: "Otro correo (@empresa.cl)"
        }
    ];

    els["demo-login-grid"].innerHTML = profiles
        .map(
            (p, idx) => `
            <button
                type="button"
                data-demo-idx="${idx}"
                class="group flex flex-col items-start rounded-xl border border-neutral-700/80 bg-[#141414] p-3 text-left transition hover:border-[#FF6B00] hover:bg-[#1E1E1E]"
            >
                <div class="flex w-full items-center justify-between gap-2">
                    <span class="truncate text-sm font-semibold text-white group-hover:text-[#FF6B00]">${escapeHtml(p.name)}</span>
                    <span class="shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-wider ${p.badgeClass}">${escapeHtml(p.badge)}</span>
                </div>
                <span class="mt-1 truncate text-xs text-neutral-400">${escapeHtml(p.email)}</span>
                <span class="mt-0.5 text-[11px] text-neutral-500">${escapeHtml(p.desc)}</span>
            </button>
        `
        )
        .join("");

    els["demo-login-grid"].querySelectorAll("[data-demo-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const profile = profiles[Number(btn.getAttribute("data-demo-idx"))];
            if (!profile) return;
            const session = loginDemoMember(profile);
            verifyAndOpenMemberView(session, { persist: true });
        });
    });
}

function renderMemberCredentialCard(session, socio, qrPass = null) {
    const container = els["member-card-body"];
    if (!container) return;

    if (!socio) {
        container.innerHTML = `
            <div class="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-6 text-center">
                <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-amber-400/50 bg-amber-500/20 text-xl">!</div>
                <h3 class="mt-3 font-display text-xl font-bold text-amber-300">Correo aún no vinculado</h3>
                <p class="mx-auto mt-2 max-w-md text-sm text-neutral-300">
                    La cuenta <strong class="text-white">${escapeHtml(session.email)}</strong> no coincide con ningún registro en la hoja de Socios.
                    Solicita en recepción que actualicen tu correo electrónico.
                </p>
            </div>
        `;
        return;
    }

    const membership = evaluateMembershipStatus(socio);
    const statusBadge =
        membership.status === "permitido"
            ? membership.isExpiringSoon
                ? `<span class="rounded-full border border-amber-400/50 bg-amber-500/20 px-3 py-1 text-xs font-bold uppercase text-amber-200">Por vencer</span>`
                : `<span class="rounded-full border border-emerald-400/50 bg-emerald-500/20 px-3 py-1 text-xs font-bold uppercase text-emerald-200">Activo</span>`
            : `<span class="rounded-full border border-red-400/50 bg-red-500/20 px-3 py-1 text-xs font-bold uppercase text-red-200">Vencido</span>`;

    const hasQr = String(socio.Token_QR || "").trim() !== "";
    const isRotating = Boolean(qrPass && qrPass.code);
    const qrPayload = isRotating ? qrPass.code : socio.Token_QR;
    const ttlDisplay = isRotating ? Number(qrPass.ttlSeconds) || 60 : 60;

    const qrSection = hasQr
        ? `
            <div class="mt-6 flex flex-col items-center">
                <div class="qr-card-frame rounded-2xl bg-white p-4 shadow-xl">
                    <div id="member-qr-canvas"></div>
                </div>
                ${
                    isRotating
                        ? `
                    <div class="mt-4 w-full max-w-[260px]">
                        <div class="flex items-center justify-between text-xs">
                            <span class="font-semibold text-neutral-300">QR dinámico anti-captura</span>
                            <span class="font-mono font-bold text-[#FF6B00]"><span id="qr-countdown-sec">${ttlDisplay}</span> s</span>
                        </div>
                        <div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-neutral-800">
                            <div id="qr-countdown-bar" class="h-full w-full bg-[#FF6B00] transition-[width] duration-200 linear"></div>
                        </div>
                        <div class="mt-3 flex items-center justify-between gap-2">
                            <span class="font-mono text-[11px] text-neutral-500">ID: ${escapeHtml(socio.ID_Socio)}</span>
                            <button
                                id="btn-refresh-qr"
                                type="button"
                                class="rounded-lg border border-neutral-700 bg-[#141414] px-2.5 py-1 text-[11px] font-semibold text-neutral-200 transition hover:border-[#FF6B00] hover:text-white disabled:opacity-60"
                            >
                                Renovar ahora
                            </button>
                        </div>
                    </div>
                `
                        : `
                    <p class="mt-3 font-mono text-xs text-neutral-400">${escapeHtml(socio.ID_Socio)}</p>
                    <p class="mt-1 text-center text-xs text-neutral-500">Presenta este código QR en el escáner de recepción.</p>
                `
                }
            </div>
        `
        : `
            <div class="mt-6 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5 text-center">
                <h4 class="text-sm font-bold text-amber-300">Sin código QR asignado</h4>
                <p class="mt-1 text-xs leading-relaxed text-neutral-300">
                    Tu membresía está registrada, pero aún no tienes un <code class="font-mono text-amber-200">Token_QR</code> asignado.
                    Solicítalo en recepción para habilitar tu ingreso con QR.
                </p>
            </div>
        `;

    container.innerHTML = `
        <div class="flex flex-wrap items-start justify-between gap-3 border-b border-neutral-800 pb-5">
            <div>
                <p class="text-xs font-semibold uppercase tracking-widest text-[#FF6B00]">Credencial Digital</p>
                <h3 class="mt-1 font-display text-2xl font-black text-white">${escapeHtml(socio.Nombre)}</h3>
                <p class="mt-0.5 text-xs text-neutral-400">RUT: ${escapeHtml(socio.RUT)} · ID: <span class="font-mono text-neutral-200">${escapeHtml(socio.ID_Socio)}</span></p>
            </div>
            ${statusBadge}
        </div>

        <div class="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div class="rounded-2xl border border-neutral-800 bg-[#141414] p-4">
                <span class="text-[11px] uppercase tracking-wider text-neutral-500">Plan Activo</span>
                <p class="mt-1 text-base font-bold text-white">${escapeHtml(socio.Plan_Activo || "—")}</p>
            </div>
            <div class="rounded-2xl border border-neutral-800 bg-[#141414] p-4">
                <span class="text-[11px] uppercase tracking-wider text-neutral-500">Vencimiento</span>
                <p class="mt-1 text-base font-bold text-white">${escapeHtml(formatDateChile(socio.Vencimiento))}</p>
            </div>
        </div>

        ${qrSection}
    `;

    if (hasQr) {
        drawQrCode(qrPayload);
        if (isRotating) {
            document.getElementById("btn-refresh-qr")?.addEventListener("click", () => {
                refreshMemberQr({ manual: true });
            });
            startQrRefreshLoop(qrPass);
        }
    } else {
        stopQrRefreshLoop();
    }
}

function showLoginError(message) {
    if (els["login-error"]) {
        els["login-error"].textContent = message;
        els["login-error"].className =
            "w-full max-w-md rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-center text-xs font-medium text-red-200";
    }
}

function showLoginVerifying(message) {
    if (els["login-error"]) {
        els["login-error"].textContent = message;
        els["login-error"].className =
            "w-full max-w-md rounded-xl border border-neutral-700 bg-neutral-900 p-3 text-center text-xs font-medium text-neutral-300";
    }
}

function clearLoginError() {
    if (els["login-error"]) {
        els["login-error"].textContent = "";
        els["login-error"].classList.add("hidden");
    }
}

async function verifyAndOpenMemberView(candidateSession, { persist = true } = {}) {
    showLoginVerifying("Verificando membresía…");

    try {
        const { socio, qrPass } = await getMemberProfile(candidateSession);

        if (!socio) {
            state.session = null;
            state.qrInstance = null;
            stopQrRefreshLoop();
            signOut();
            switchView("login");
            const msg = `Acceso no autorizado: el correo ${candidateSession.email} no está registrado como socio en Gymbros. Solicita tu habilitación en recepción.`;
            showLoginError(msg);
            showToast(msg, "error");
            return;
        }

        if (persist) {
            saveMemberSession(candidateSession);
        }

        state.session = candidateSession;
        clearLoginError();

        if (els["member-greeting"]) els["member-greeting"].textContent = candidateSession.name || "Socio Gymbros";
        if (els["member-email"]) els["member-email"].textContent = candidateSession.email;

        if (els["member-avatar"]) {
            if (candidateSession.picture) {
                els["member-avatar"].innerHTML = `<img src="${escapeHtml(candidateSession.picture)}" alt="Foto de perfil" class="h-full w-full rounded-full object-cover" referrerpolicy="no-referrer">`;
            } else {
                els["member-avatar"].textContent = (candidateSession.name || candidateSession.email || "G").charAt(0).toUpperCase();
            }
        }

        switchView("member");
        renderMemberCredentialCard(candidateSession, socio, qrPass);
    } catch (error) {
        state.session = null;
        state.qrInstance = null;
        stopQrRefreshLoop();
        signOut();
        switchView("login");
        const msg =
            error?.code === "NOT_REGISTERED"
                ? error.message
                : error?.message || "No se pudo verificar tu membresía. Intenta nuevamente.";
        showLoginError(msg);
        showToast(msg, "error");
    }
}

function handleSignOut() {
    stopQrRefreshLoop();
    state.session = null;
    state.qrInstance = null;
    signOut();
    switchView("login");
    showToast("Sesión cerrada correctamente.", "info");
}

function bindEvents() {
    els["btn-member-logout"]?.addEventListener("click", handleSignOut);
    document.addEventListener("visibilitychange", () => {
        if (
            document.visibilityState === "visible" &&
            state.session &&
            state.qrExpiresAtMs > 0 &&
            state.qrExpiresAtMs - Date.now() <= 10000
        ) {
            refreshMemberQr();
        }
    });
}

function bootstrap() {
    cacheDomElements();
    bindEvents();
    startChileClock();

    if (els["global-mode-badge"]) {
        if (CONFIG.DEMO_MODE) {
            els["global-mode-badge"].textContent = "DEMO MODE";
            els["global-mode-badge"].className =
                "rounded-full border border-amber-500/50 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300";
        } else {
            els["global-mode-badge"].textContent = "SOCIOS";
            els["global-mode-badge"].className =
                "rounded-full border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300";
        }
    }

    if (els["auth-mode-label"]) {
        els["auth-mode-label"].textContent =
            CONFIG.AUTH_MODE === "allowlist"
                ? "Acceso restringido a dominios autorizados"
                : "Acepta cualquier cuenta de Google (@gmail.com o corporativa)";
    }

    renderDemoLoginButtons();

    initGoogleAuth({
        buttonContainerId: "google-btn-container",
        onLoginSuccess: (session) => verifyAndOpenMemberView(session, { persist: true }),
        onLoginError: (msg) => {
            signOut();
            showLoginError(msg);
            showToast(msg, "error");
        }
    });

    const existingSession = getCurrentSession();
    if (existingSession) {
        verifyAndOpenMemberView(existingSession, { persist: false });
    } else {
        switchView("login");
    }
}

document.addEventListener("DOMContentLoaded", bootstrap);
