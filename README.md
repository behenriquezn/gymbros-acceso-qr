# GYMBROS | Control de Acceso por Código QR (Dos Sitios Independientes)

Aplicación web ligera (HTML5, Tailwind CSS CDN y JavaScript modular ES6+, sin build complejo) separada en **dos sitios completamente independientes**, desplegables en dominios distintos:

1. **`portal-socios/`** — Portal de Socios: login con Google (`@gmail.com` o corporativa) y generación de la credencial digital con código QR.
2. **`consola-scanner/`** — Consola Escáner QR: login local con usuario y contraseña (ideal para un smartphone Android 15 o tablet dedicada), lectura exclusiva de códigos QR por cámara (`html5-qrcode`), confirmación visual/sonora inmediata, pausa automática anti-duplicados, búsqueda manual de respaldo y registro directo en Google Sheets (`Accesos_QR`).

Ambas aplicaciones comparten el mismo backend seguro en **`apps-script/Code.gs`** sin exponer la planilla de Google Sheets a los socios.

---

## Estructura del Repositorio

```text
gymbros-acceso-qr/
├── index.html                    # Selector rápido hacia ambos sitios (pruebas locales/túnel)
├── portal-socios/                # SITIO 1: Login Google + Credencial QR (iPhone / Socios)
│   ├── index.html
│   ├── css/styles.css
│   └── js/
│       ├── config.js
│       ├── auth.js
│       ├── api.js
│       └── app.js
├── consola-scanner/              # SITIO 2: Usuario/Clave local + Escáner QR (Android 15 / Recepción)
│   ├── index.html
│   ├── css/styles.css
│   └── js/
│       ├── config.js
│       ├── auth.js
│       ├── api.js
│       ├── scanner.js
│       └── app.js
├── apps-script/
│   └── Code.gs                   # Backend único (idToken para socios + scannerAuth para consola)
├── .gitignore
└── README.md
```

Ninguno de los dos sitios importa archivos fuera de su propia carpeta, por lo que pueden publicarse por separado en Cloudflare Pages, Netlify o GitHub Pages.

---

## 1. Arquitectura de Seguridad

```text
portal-socios/ (Google Sign-In, solo ID Token)
   │  POST action: "me"
   ▼
Google Apps Script Web App (/exec)
   │  Valida id_token contra oauth2.googleapis.com/tokeninfo
   │  Devuelve ÚNICAMENTE la fila del socio autenticado
   ▼
Google Sheets (Socios / Accesos_QR)

consola-scanner/ (Usuario/Contraseña local)
   │  POST action: "scannerLogin" | "listSocios" | "validateAndLog" | "recentAccesses"
   ▼
Google Apps Script Web App (/exec)
   │  Valida scannerAuth contra SCANNER_USERNAME / SCANNER_PASSWORD
   │  (en Propiedades del Script, nunca expuestos en el frontend)
   ▼
Google Sheets (Socios / Accesos_QR)
```

---

## 2. Prueba Inmediata en `DEMO_MODE`

Ambos sitios vienen con `DEMO_MODE: true`:

- **Sitio 1 (`./portal-socios/`)** — 5 socios de prueba:

| ID_Socio | Nombre | Correo | Estado | Token_QR |
| --- | --- | --- | --- | --- |
| `SOC-001` | Carlos Muñoz | `carlos.munoz@gmail.com` | Activo | `GYMBROS-QR-001-ACTIVO` |
| `SOC-002` | Valentina Rojas | `valentina.rojas@gmail.com` | Por vencer | `GYMBROS-QR-002-PORVENCER` |
| `SOC-003` | Diego Soto | `diego.soto@gmail.com` | Vencido | `GYMBROS-QR-003-VENCIDO` |
| `SOC-004` | Camila Fuentes | `camila.fuentes@gmail.com` | Activo (sin QR) | *(vacío)* |
| `SOC-005` | Matías Herrera | `matias.herrera@empresa.cl` | Activo | `GYMBROS-QR-005-EMPRESA` |

- **Sitio 2 (`./consola-scanner/`)** — credenciales locales de demostración:
  - Usuario: `recepcion`
  - Contraseña: `gymbros2026`

> Los `Token_QR` de demostración son idénticos en ambos sitios y las fechas se calculan dinámicamente respecto a la hora de Chile (`America/Santiago`).

---

## 3. Esquema de Google Sheets

### Pestaña `Socios`
```text
ID_Socio | Nombre | RUT | Email | Teléfono | Plan_Activo | Vencimiento | Estado | Token_QR
```

### Pestaña `Accesos_QR`
```text
ID_Acceso | Fecha_Hora | ID_Socio | Resultado | Punto_Acceso
```

### Pestaña `Reporte_Diario` *(generada automáticamente)*
Puedes crear las pestañas y encabezados ejecutando `setupSheets()` desde Apps Script (o desde el menú **GYMBROS Acceso QR → Inicializar pestañas** en Google Sheets). El reporte diario se genera directamente en Google Sheets desde el menú **GYMBROS Acceso QR → Generar reporte diario de hoy** (o con un activador diario) con totales, socios únicos y el detalle de ingresos del día.

---

## 4. Desplegar el Backend (`apps-script/Code.gs`)

1. Abre tu Google Sheet → **Extensiones → Apps Script**.
2. Pega el contenido de `apps-script/Code.gs`.
3. En **Configuración del proyecto → Propiedades de la secuencia de comandos**, define:
   - `SPREADSHEET_ID`: ID de tu planilla.
   - `CLIENT_ID`: ID de cliente OAuth 2.0 (para `portal-socios/`).
   - `AUTH_MODE`: `public_google` *(o `allowlist`)*.
   - `ALLOWED_EMAILS`: correos de staff separados por coma (opcional si solo usas `scannerAuth`).
   - `SCANNER_USERNAME`: usuario local para `consola-scanner/` (ej: `recepcion`).
   - `SCANNER_PASSWORD`: contraseña segura para `consola-scanner/` *(obligatoria en producción)*.
4. **Implementar → Nueva implementación → Aplicación web**:
   - Ejecutar como: **Yo (tu cuenta)**.
   - Quién tiene acceso: **Cualquier usuario** *(la seguridad se valida en el servidor en cada petición)*.
5. Copia la URL `/exec`.

---

## 5. Pasar a Producción y Desplegar por Separado

### Sitio 1: `portal-socios/` (ej. `https://socios.tudominio.cl`)
1. Edita `portal-socios/js/config.js`:
   - `CLIENT_ID`: tu ID de cliente OAuth 2.0 real.
   - `APPS_SCRIPT_WEB_APP_URL`: URL `/exec` de Apps Script.
   - `DEMO_MODE: false`.
2. Agrega la URL de este sitio a **Orígenes autorizados de JavaScript** en Google Cloud Console.
3. En Cloudflare Pages / Netlify / GitHub Pages, publica usando `portal-socios` como directorio de salida/publicación.

### Sitio 2: `consola-scanner/` (ej. `https://scanner.tudominio.cl`)
1. Edita `consola-scanner/js/config.js`:
   - `APPS_SCRIPT_WEB_APP_URL`: la misma URL `/exec` de Apps Script.
   - `DEMO_MODE: false`.
   - *(Las credenciales reales se validan en el servidor con `SCANNER_USERNAME` y `SCANNER_PASSWORD`, no en `config.js`.)*
2. En Cloudflare Pages / Netlify, publica usando `consola-scanner` como directorio de salida/publicación.

> **Importante:** En Android 15 / iOS la cámara web requiere `HTTPS`. Los hosting estáticos anteriores entregan `HTTPS` automáticamente.

---

## Reglas de Validación y Operación

- **Coincidencia exacta** en `Socios.Token_QR`.
- **ACCESO PERMITIDO** (verde + doble tono ascendente): `Estado` es `Activo` o `Por vencer` y `Vencimiento >= hoy` (hora Chile).
- **PLAN VENCIDO** (rojo + doble tono grave): plan vencido o estado no vigente.
- **QR NO REGISTRADO** (naranjo/amarillo + doble beep medio): código no encontrado.
- **Cooldown anti-duplicados**: 5 segundos por código/socio.
- **Retorno automático**: 4 segundos hasta volver a *Listo para escanear*.
- **Optimización móvil (Android 15)**: decodificación exclusiva `QR_CODE`, `qrbox` responsivo, sin auto-foco del teclado virtual en pantallas táctiles y desbloqueo de audio en gestos del usuario.
