# Cytlex

Aplicación web de lectura de manga construida con React y Vite. El proyecto incluye extensiones de fuentes, un proxy de solicitudes externas y sincronización opcional de datos con Supabase.

## Stack

- React 19 y React Router 7
- Vite 8, Tailwind CSS 3 y Framer Motion
- Cloudflare Pages Functions para `/api/proxy`
- Supabase para cuentas, sincronización remota y presencia, si se configura
- IndexedDB y `localStorage` para persistencia local

## Desarrollo local

Requisitos: Node.js y npm.

```bash
npm install
npm run dev
```

Vite usa `http://localhost:5174` y falla si el puerto está ocupado. Para aceptar conexiones desde la red local, usa `npm run dev:web`.

```bash
npm run build
npm run preview
```

La compilación web se genera en `dist/`. `npm run preview` sirve esa compilación localmente e incluye el manejador de proxy de desarrollo.

### Variables de entorno

La sincronización de cuentas requiere `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`. Copia `.env.example` a `.env` y completa esos valores para habilitar Supabase. Sin ellos, la app mantiene los datos en el navegador y desactiva la sincronización remota.

En Windows, `CYTLEX_DEV_MANGADEX_DNS=1` permite que el proxy local resuelva dominios de MangaDex con el resolver alternativo `1.1.1.1`. Solo afecta el proceso de Vite. Reinicia el servidor después de cambiar la variable.

## Arquitectura

| Ruta | Responsabilidad |
| --- | --- |
| `src/main.jsx` | Inicializa React, el router, tema, splash y tutorial. Usa `BrowserRouter` en web y `HashRouter` con protocolo `file:`. |
| `src/App.jsx` | Navegación y composición de vistas. |
| `src/pages/` | Biblioteca, exploración, ficha de manga, lector, cuenta, seguimiento y ajustes. |
| `src/components/` | Navegación, paneles, tarjetas y componentes compartidos. |
| `src/lib/` | API, extensiones, HTTP, caché, biblioteca, progreso, respaldos, autenticación y sincronización. |
| `functions/api/proxy.js` | Proxy HTTP de Cloudflare Pages, compartido con Vite durante desarrollo y preview. |
| `docs/index.json`, `docs/ext/` | Índice y módulos publicados del repositorio oficial de extensiones. |

En la web, las rutas principales son `/biblioteca`, `/explorar`, `/resultados`, `/manga`, `/leer`, `/ajustes` y `/seguimiento`. El router de archivos de Electron conserva rutas hash para el protocolo `file:`.

## Solicitudes HTTP y proxy

Las extensiones se ejecutan en iframes con sandbox y origen opaco. Sus solicitudes HTTP pasan por `src/lib/browserHttp.js` y `/api/proxy`; el proxy valida los hosts de destino y las redirecciones antes de enviar la solicitud.

Límites principales del proxy:

- Cuerpo de una solicitud POST: 1 MB.
- Solicitud individual a una fuente: 12 segundos.
- Respuesta normal: hasta 64 MiB.
- Lotes de texto: hasta 50 solicitudes, 8 MiB por respuesta, 64 MiB en total y seis conexiones simultáneas.
- Lotes de imágenes: hasta 50 imágenes, 8 MiB por imagen, 128 MiB en total y seis conexiones simultáneas. El lector solicita hasta 40 imágenes por lote.

El manejador local de Vite aplica estos límites sin invocar la Cloudflare Function desplegada. Las consultas directas a servicios externos, como GitHub o AniList, siguen usando la red de esos servicios.

## Extensiones

El índice oficial se publica en [GitHub Pages](https://fobicho.github.io/Cytlex/index.json) desde [`docs/index.json`](./docs/index.json). Los módulos de fuente viven en `docs/ext/`. Cytlex descarga e instala las extensiones desde la interfaz; no las activa automáticamente al añadir un repositorio.

Al publicar cambios en una extensión, actualiza su versión en el índice. Las instalaciones existentes deben actualizar la extensión desde Cytlex para recibir el nuevo módulo.

## Persistencia

| Almacenamiento | Datos |
| --- | --- |
| `localStorage` | Ajustes (`cytlex:settings:v1`), biblioteca (`cytlex:favs`), categorías (`cytlex:cats:v1`), extensiones, progreso, índice y orden de capítulos, seguimiento y estado de sincronización. |
| `sessionStorage` | Sesión web de AniList. |
| IndexedDB `cytlex-offline-chapters` | Capítulos e imágenes descargados expresamente para lectura sin conexión. |
| IndexedDB `cytlex-library-covers` | Miniaturas persistentes de la biblioteca. |
| IndexedDB `cytlex-source-cache` | Respuestas cacheadas de fuentes. |

Los datos locales pertenecen al origen del navegador. La cuenta de Cytlex puede sincronizar biblioteca, progreso y ajustes cuando Supabase está configurado y el usuario inicia sesión. Las descargas de capítulos permanecen locales y no se incluyen en la sincronización remota.

## Licencia

MIT. La declaración está en [`package.json`](./package.json).
