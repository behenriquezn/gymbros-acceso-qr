/**
 * GYMBROS | Portal de Socios — Autenticación con Google Identity Services (GIS)
 *
 * Acepta cualquier cuenta de Google (@gmail.com o corporativa) SIN filtro "hd"
 * y SIN solicitar permisos sensibles sobre Google Sheets.
 */

import { CONFIG, isPlaceholderClientId } from "./config.js";

export function decodeJwtPayload(token) {
    if (!token || typeof token !== "string") {
        throw new Error("Token de identidad inválido.");
    }

    const parts = token.split(".");
    if (parts.length !== 3) {
        throw new Error("Formato de JWT no válido.");
    }

    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");

    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
    }

    const jsonText = new TextDecoder("utf-8").decode(bytes);
    return JSON.parse(jsonText);
}

export function evaluateMemberAuthorization(rawEmail) {
    const email = String(rawEmail || "").trim().toLowerCase();
    const domain = email.includes("@") ? email.split("@")[1] : "";

    if (CONFIG.AUTH_MODE === "allowlist") {
        const allowedDomains = (CONFIG.ALLOWED_DOMAINS || []).map((d) => d.trim().toLowerCase());
        const allowed = domain !== "" && allowedDomains.includes(domain);
        return {
            allowed,
            email,
            domain,
            reason: allowed
                ? ""
                : `El correo ${email} no está autorizado en la lista de acceso (AUTH_MODE: "allowlist").`
        };
    }

    return {
        allowed: Boolean(email),
        email,
        domain,
        reason: email ? "" : "La cuenta no expuso un correo electrónico válido."
    };
}

export function saveMemberSession(session) {
    sessionStorage.setItem(CONFIG.SESSION_KEY_MEMBER, JSON.stringify(session));
}

export function getCurrentSession() {
    try {
        const raw = sessionStorage.getItem(CONFIG.SESSION_KEY_MEMBER);
        if (!raw) return null;

        const session = JSON.parse(raw);
        if (!session || !session.email) return null;

        // Evita arrastrar sesiones de DEMO_MODE al pasar a producción y viceversa
        if (Boolean(session.isDemo) !== Boolean(CONFIG.DEMO_MODE)) {
            sessionStorage.removeItem(CONFIG.SESSION_KEY_MEMBER);
            return null;
        }

        if (!session.isDemo && session.exp) {
            const nowSec = Math.floor(Date.now() / 1000);
            if (session.exp <= nowSec + 30) {
                sessionStorage.removeItem(CONFIG.SESSION_KEY_MEMBER);
                return null;
            }
        }

        const authCheck = evaluateMemberAuthorization(session.email);
        if (!authCheck.allowed && !session.isDemo) {
            sessionStorage.removeItem(CONFIG.SESSION_KEY_MEMBER);
            return null;
        }

        return session;
    } catch {
        return null;
    }
}

export function loginDemoMember(demoProfile) {
    const email = String(demoProfile.email || "").trim().toLowerCase();
    return {
        email,
        name: demoProfile.name || email.split("@")[0],
        picture: demoProfile.picture || "",
        idToken: "DEMO_TOKEN",
        isDemo: true,
        exp: Math.floor(Date.now() / 1000) + 86400
    };
}

function waitForGoogleSdk(timeoutMs = 6000) {
    if (window.google?.accounts?.id) {
        return Promise.resolve(true);
    }

    return new Promise((resolve) => {
        const start = Date.now();
        const interval = setInterval(() => {
            if (window.google?.accounts?.id) {
                clearInterval(interval);
                resolve(true);
            } else if (Date.now() - start >= timeoutMs) {
                clearInterval(interval);
                resolve(false);
            }
        }, 150);
    });
}

export async function initGoogleAuth({ buttonContainerId, onLoginSuccess, onLoginError }) {
    const container = document.getElementById(buttonContainerId);
    if (!container) return;

    if (CONFIG.DEMO_MODE && isPlaceholderClientId()) {
        container.innerHTML = `
            <div class="w-full rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-center text-sm text-amber-200">
                <p class="font-semibold text-amber-300">Modo Demostración Activo</p>
                <p class="mt-1 text-xs leading-relaxed text-neutral-300">
                    El botón oficial de Google Identity Services se activará al configurar
                    <code class="font-mono text-amber-300">CLIENT_ID</code> en
                    <code class="font-mono text-amber-300">js/config.js</code> y cambiar
                    <code class="font-mono text-amber-300">DEMO_MODE: false</code>.
                </p>
            </div>
        `;
        return;
    }

    if (isPlaceholderClientId()) {
        container.innerHTML = `
            <div class="w-full rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-center text-sm text-red-200">
                Falta configurar <code class="font-mono">CLIENT_ID</code> en <code class="font-mono">js/config.js</code>.
            </div>
        `;
        return;
    }

    const sdkReady = await waitForGoogleSdk();
    if (!sdkReady) {
        container.innerHTML = `
            <div class="w-full rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-center text-xs text-red-200">
                No se pudo cargar Google Identity Services. Verifica tu conexión a internet.
            </div>
        `;
        return;
    }

    window.google.accounts.id.initialize({
        client_id: CONFIG.CLIENT_ID,
        auto_select: false,
        cancel_on_tap_outside: true,
        callback: (response) => {
            try {
                if (!response || !response.credential) {
                    throw new Error("Google no devolvió una credencial válida.");
                }

                const payload = decodeJwtPayload(response.credential);
                const authCheck = evaluateMemberAuthorization(payload.email);
                if (!authCheck.allowed) {
                    if (typeof onLoginError === "function") {
                        onLoginError(authCheck.reason);
                    }
                    return;
                }

                const session = {
                    email: authCheck.email,
                    name: payload.name || authCheck.email.split("@")[0],
                    picture: payload.picture || "",
                    idToken: response.credential,
                    isDemo: false,
                    exp: payload.exp || 0
                };

                // NO se guarda el token hasta que el backend confirme que es socio registrado
                if (typeof onLoginSuccess === "function") {
                    onLoginSuccess(session);
                }
            } catch (error) {
                if (typeof onLoginError === "function") {
                    onLoginError(error.message || "Error al iniciar sesión con Google.");
                }
            }
        }
    });

    container.innerHTML = "";
    window.google.accounts.id.renderButton(container, {
        theme: "filled_black",
        size: "large",
        shape: "rectangular",
        text: "signin_with",
        locale: "es",
        width: 300
    });
}

export function signOut() {
    sessionStorage.removeItem(CONFIG.SESSION_KEY_MEMBER);
    localStorage.removeItem(CONFIG.SESSION_KEY_MEMBER);
    try {
        if (window.google?.accounts?.id?.disableAutoSelect) {
            window.google.accounts.id.disableAutoSelect();
        }
    } catch {
        // Ignora errores si GIS no alcanzó a cargarse
    }
}
