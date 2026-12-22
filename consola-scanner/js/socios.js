/**
 * GYMBROS | Consola Escáner QR — Página de Registro de Nuevos Socios
 */

import {
    CONFIG,
    getChileDateTimeString,
    addDaysToChileToday
} from "./config.js";
import { getScannerSession, signOutScanner } from "./auth.js";
import { createSocio } from "./api.js";

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function formatDateChile(ymd) {
    const m = String(ymd || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return ymd || "—";
    return `${m[3]}/${m[2]}/${m[1]}`;
}

const state = {
    session: null,
    vencimientoManual: false,
    clockTimerId: null,
    toastTimerId: null
};

const els = {};

function cacheDomElements() {
    const ids = [
        "global-mode-badge",
        "header-clock",
        "toast-container",
        "view-unauth",
        "view-form",
        "staff-user-info",
        "btn-logout",
        "socio-form",
        "socio-nombre",
        "socio-email",
        "socio-rut",
        "socio-telefono",
        "socio-plan",
        "socio-vencimiento",
        "socio-estado",
        "form-error",
        "btn-submit-socio",
        "created-card"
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
    }, 3400);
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

function getPlanDays(planName) {
    const found = (CONFIG.PLANS || []).find((p) => p.name === planName);
    return found ? Number(found.days) || 30 : 30;
}

function populateSelects() {
    if (els["socio-plan"]) {
        els["socio-plan"].innerHTML = (CONFIG.PLANS || [])
            .map((p) => `<option value="${escapeHtml(p.name)}">${escapeHtml(p.name)} (${p.days} días)</option>`)
            .join("");
    }

    if (els["socio-estado"]) {
        els["socio-estado"].innerHTML = (CONFIG.MEMBER_STATES || ["Activo", "Por vencer", "Vencido"])
            .map((st) => `<option value="${escapeHtml(st)}">${escapeHtml(st)}</option>`)
            .join("");
        els["socio-estado"].value = "Activo";
    }

    applyDefaultVencimiento();
}

function applyDefaultVencimiento() {
    if (!els["socio-vencimiento"] || !els["socio-plan"]) return;
    const days = getPlanDays(els["socio-plan"].value);
    els["socio-vencimiento"].value = addDaysToChileToday(days);
}

function showFormError(message) {
    if (!els["form-error"]) return;
    els["form-error"].textContent = message;
    els["form-error"].classList.remove("hidden");
}

function hideFormError() {
    if (!els["form-error"]) return;
    els["form-error"].textContent = "";
    els["form-error"].classList.add("hidden");
}

function showCreatedCard(socio) {
    if (!els["created-card"]) return;
    els["created-card"].classList.remove("hidden");
    els["created-card"].innerHTML = `
        <div class="result-pop">
            <div class="flex items-center gap-2 text-emerald-300">
                <span class="flex h-7 w-7 items-center justify-center rounded-full border border-emerald-400/50 bg-emerald-500/20 text-sm font-black">✓</span>
                <h2 class="font-display text-lg font-black">Socio registrado con éxito</h2>
            </div>

            <div class="mt-4 grid grid-cols-1 gap-2.5 text-sm sm:grid-cols-2">
                <div class="rounded-xl border border-white/10 bg-black/30 p-3">
                    <div class="text-[11px] uppercase tracking-wider text-neutral-400">ID Socio</div>
                    <div class="mt-0.5 font-mono font-bold text-white">${escapeHtml(socio.ID_Socio)}</div>
                </div>
                <div class="rounded-xl border border-white/10 bg-black/30 p-3">
                    <div class="text-[11px] uppercase tracking-wider text-neutral-400">Nombre</div>
                    <div class="mt-0.5 font-bold text-white">${escapeHtml(socio.Nombre)}</div>
                </div>
                <div class="rounded-xl border border-white/10 bg-black/30 p-3 sm:col-span-2">
                    <div class="text-[11px] uppercase tracking-wider text-neutral-400">Correo autorizado (Portal de Socios)</div>
                    <div class="mt-0.5 break-all font-mono text-xs font-semibold text-emerald-200">${escapeHtml(socio.Email)}</div>
                </div>
                <div class="rounded-xl border border-white/10 bg-black/30 p-3">
                    <div class="text-[11px] uppercase tracking-wider text-neutral-400">Plan</div>
                    <div class="mt-0.5 font-semibold text-white">${escapeHtml(socio.Plan_Activo)}</div>
                </div>
                <div class="rounded-xl border border-white/10 bg-black/30 p-3">
                    <div class="text-[11px] uppercase tracking-wider text-neutral-400">Vencimiento</div>
                    <div class="mt-0.5 font-semibold text-white">${escapeHtml(formatDateChile(socio.Vencimiento))} (${escapeHtml(socio.Estado)})</div>
                </div>
            </div>

            <p class="mt-3 text-xs text-neutral-300">
                El socio ya puede iniciar sesión en el Portal de Socios con su cuenta de Google y obtener su QR rotativo.
            </p>

            <div class="mt-4 flex flex-wrap gap-2">
                <button
                    id="btn-add-another"
                    type="button"
                    class="rounded-xl bg-[#FF6B00] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#ff7f24]"
                >
                    Registrar otro socio
                </button>
                <a
                    href="./"
                    class="rounded-xl border border-neutral-600 bg-[#141414] px-4 py-2 text-xs font-bold text-white transition hover:border-[#FF6B00]"
                >
                    Volver al escáner
                </a>
            </div>
        </div>
    `;

    document.getElementById("btn-add-another")?.addEventListener("click", () => {
        els["created-card"].classList.add("hidden");
        els["socio-form"]?.reset();
        if (els["socio-estado"]) els["socio-estado"].value = "Activo";
        state.vencimientoManual = false;
        applyDefaultVencimiento();
        els["socio-nombre"]?.focus();
    });
}

async function handleSubmit(event) {
    event.preventDefault();
    if (!state.session) return;

    hideFormError();
    els["created-card"]?.classList.add("hidden");

    const memberData = {
        Nombre: els["socio-nombre"]?.value || "",
        Email: els["socio-email"]?.value || "",
        RUT: els["socio-rut"]?.value || "",
        "Teléfono": els["socio-telefono"]?.value || "",
        Plan_Activo: els["socio-plan"]?.value || "",
        Vencimiento: els["socio-vencimiento"]?.value || "",
        Estado: els["socio-estado"]?.value || "Activo"
    };

    const btn = els["btn-submit-socio"];
    if (btn) {
        btn.disabled = true;
        btn.textContent = "Guardando socio…";
    }

    try {
        const { socio } = await createSocio(state.session, memberData);
        showCreatedCard(socio);
        showToast(`Socio ${socio.ID_Socio} (${socio.Nombre}) registrado correctamente.`, "success");
        els["socio-form"]?.reset();
        if (els["socio-estado"]) els["socio-estado"].value = "Activo";
        state.vencimientoManual = false;
        applyDefaultVencimiento();
    } catch (error) {
        const msg = error?.message || "No se pudo registrar el socio.";
        showFormError(msg);
        showToast(msg, "error");
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = "Registrar socio en Google Sheets";
        }
    }
}

function bindEvents() {
    els["socio-form"]?.addEventListener("submit", handleSubmit);

    els["socio-plan"]?.addEventListener("change", () => {
        if (!state.vencimientoManual) {
            applyDefaultVencimiento();
        }
    });

    els["socio-vencimiento"]?.addEventListener("input", () => {
        state.vencimientoManual = true;
    });

    els["btn-logout"]?.addEventListener("click", () => {
        signOutScanner();
        window.location.href = "./";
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
            els["global-mode-badge"].textContent = "ESCÁNER ACTIVO";
            els["global-mode-badge"].className =
                "rounded-full border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300";
        }
    }

    const session = getScannerSession();
    if (!session) {
        els["view-unauth"]?.classList.remove("hidden");
        els["view-form"]?.classList.add("hidden");
        return;
    }

    state.session = session;
    if (els["staff-user-info"]) {
        els["staff-user-info"].textContent = `${session.displayName} (@${session.username})`;
    }

    populateSelects();
    els["view-unauth"]?.classList.add("hidden");
    els["view-form"]?.classList.remove("hidden");
}

document.addEventListener("DOMContentLoaded", bootstrap);
