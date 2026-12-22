/**
 * GYMBROS | Consola Escáner QR — Autenticación local con usuario y contraseña.
 *
 * - En DEMO_MODE: valida contra CONFIG.DEMO_USERS.
 * - En producción: valida en el servidor de Google Apps Script mediante la acción
 *   "scannerLogin" (las credenciales reales viven en Propiedades del Script, no en el HTML/JS).
 */

import { CONFIG, isPlaceholderAppsScriptUrl } from "./config.js";

function persistSession(session, remember) {
    const raw = JSON.stringify(session);
    if (remember) {
        localStorage.setItem(CONFIG.SESSION_KEY_SCANNER, raw);
        sessionStorage.removeItem(CONFIG.SESSION_KEY_SCANNER);
    } else {
        sessionStorage.setItem(CONFIG.SESSION_KEY_SCANNER, raw);
        localStorage.removeItem(CONFIG.SESSION_KEY_SCANNER);
    }
}

export async function authenticateScanner({ username, password, remember = true }) {
    const cleanUser = String(username ?? "").trim().toLowerCase();
    const rawPassword = String(password ?? "");

    if (!cleanUser || !rawPassword) {
        throw new Error("Ingresa tu usuario y contraseña para continuar.");
    }

    if (CONFIG.DEMO_MODE) {
        const matched = (CONFIG.DEMO_USERS || []).find(
            (u) => u.username.trim().toLowerCase() === cleanUser && u.password === rawPassword
        );

        if (!matched) {
            throw new Error("Usuario o contraseña incorrectos.");
        }

        const session = {
            username: matched.username.trim().toLowerCase(),
            password: rawPassword,
            displayName: matched.displayName || matched.username,
            role: "staff",
            isDemo: true,
            remember: Boolean(remember),
            loggedAt: Date.now()
        };

        persistSession(session, Boolean(remember));
        return session;
    }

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
            action: "scannerLogin",
            scannerAuth: {
                username: cleanUser,
                password: rawPassword
            },
            payload: {}
        })
    });

    if (!response.ok) {
        throw new Error(`Error HTTP ${response.status} al validar credenciales.`);
    }

    const data = await response.json();
    if (!data || data.ok === false) {
        throw new Error(data?.error || "Usuario o contraseña incorrectos.");
    }

    const session = {
        username: data.user?.username || cleanUser,
        password: rawPassword,
        displayName: data.user?.name || cleanUser,
        role: "staff",
        isDemo: false,
        remember: Boolean(remember),
        loggedAt: Date.now()
    };

    persistSession(session, Boolean(remember));
    return session;
}

export function getScannerSession() {
    const readFrom = (storage) => {
        try {
            const raw = storage.getItem(CONFIG.SESSION_KEY_SCANNER);
            if (!raw) return null;
            return JSON.parse(raw);
        } catch {
            return null;
        }
    };

    const session = readFrom(sessionStorage) || readFrom(localStorage);
    if (!session || !session.username || !session.password) {
        return null;
    }

    // Evita arrastrar sesiones de DEMO_MODE al pasar a producción y viceversa
    if (Boolean(session.isDemo) !== Boolean(CONFIG.DEMO_MODE)) {
        signOutScanner();
        return null;
    }

    return session;
}

export function signOutScanner() {
    sessionStorage.removeItem(CONFIG.SESSION_KEY_SCANNER);
    localStorage.removeItem(CONFIG.SESSION_KEY_SCANNER);
}
