# Cytlex

Cytlex es un lector de manga para Windows y navegador. Permite organizar una biblioteca, buscar en extensiones, leer capítulos y conservar el progreso. También ofrece respaldos y una cuenta opcional para transferir datos entre dispositivos.

**[Abrir Cytlex en la web](https://cytlex.dev)** · [Documentación de extensiones](./docs/README.md) · [Configuración de Supabase](./supabase/README.md)

> Las capturas 01–07 corresponden a una versión anterior de la interfaz; la 08 muestra el apartado de apoyo actual.

![Biblioteca de Cytlex en tema oscuro](./docs/screenshots/01-biblioteca.webp)

## Primeros pasos

1. Abre Cytlex en el navegador o inicia la aplicación de Windows.
2. En **Explorar → Extensiones**, agrega un repositorio de confianza si todavía no tienes uno y después instala las extensiones que quieras usar. El repositorio oficial se puede agregar desde la introducción o desde Ajustes.
3. Busca un título en **Explorar → Mangas** o navega por una fuente en **Catálogos**.
4. Abre la ficha de un manga y agrégalo a la biblioteca. Puedes organizarlo mediante categorías.
5. Abre un capítulo y continúa la lectura desde la última página guardada.

Cytlex no aloja mangas. Las extensiones consultan fuentes externas y su disponibilidad depende de cada sitio.

## Funciones

### Biblioteca y categorías

Organiza tus mangas en categorías, busca dentro de la biblioteca y cambia el orden de los títulos. Puedes elegir entre vista de cuadrícula y lista, ajustar el tamaño de las portadas y consultar capítulos sin leer. **Buscar actualizaciones** consulta las fuentes para detectar capítulos nuevos.

Las portadas y los detalles que se recuperan para la biblioteca pueden guardarse localmente para reutilizarlos. La disponibilidad posterior depende de la caché del dispositivo y de la fuente.

### Explorar y extensiones

Busca en las extensiones instaladas o entra en el catálogo de una fuente. Los resultados se agrupan por extensión y pueden abrirse para ver los detalles de cada manga.

![Resultados de búsqueda agrupados por extensión](./docs/screenshots/02-explorar.webp)

En **Explorar → Extensiones** puedes instalar, actualizar y desinstalar extensiones de los repositorios configurados. Algunas fuentes requieren configuración adicional o confirmación de mayoría de edad.

![Lista de extensiones de Cytlex](./docs/screenshots/05-extensiones.webp)

El índice oficial está disponible en:

```text
https://fobicho.github.io/Cytlex/index.json
```

La lista de fuentes puede cambiar; consulta el índice para ver las disponibles. Para crear una extensión, revisa la [documentación de extensiones](./docs/README.md).

### Detalles y lector

La ficha reúne información del título y sus capítulos. Desde ella puedes añadirlo a la biblioteca, cambiar sus categorías y gestionar el estado de lectura.

![Ficha de un manga con información y capítulos](./docs/screenshots/03-detalle.webp)

El lector ofrece modos **paginado** y **vertical**, selección de capítulo y página, controles de navegación y ajustes de lectura. El progreso se guarda en el dispositivo.

![Lector de Cytlex en modo paginado](./docs/screenshots/04-lector.webp)

### Cuenta y sincronización

La cuenta es opcional. Cuando está configurada, aparece en **Ajustes → Cuenta** y permite transferir biblioteca, categorías, progreso e identificadores de extensiones entre dispositivos.

La sincronización es **manual**: pulsa **Sincronizar ahora**, revisa las diferencias y confirma **Cargar datos** para usar los de la cuenta en el dispositivo, o **Guardar datos** para reemplazar los de la cuenta con los del dispositivo. Lee la confirmación antes de continuar: cada opción reemplaza los datos de destino. Los cambios no se envían automáticamente entre dispositivos.

Al cargar datos, Cytlex intenta restaurar las extensiones disponibles desde el repositorio configurado y recuperar los detalles necesarios. Si la cuenta contiene extensiones con contenido para adultos y el dispositivo aún no tiene habilitada esa opción, se solicita la confirmación de edad.

Para ejecutar tu propio servicio de cuenta, sigue la [guía de Supabase](./supabase/README.md). Sin las variables de Supabase, la sección Cuenta no se muestra.

### Respaldos

En **Ajustes → Respaldo** puedes exportar tus datos e importar un respaldo de Cytlex. También puedes importar respaldos compatibles de Mihon. La restauración muestra su progreso y puede requerir volver a instalar o configurar fuentes disponibles en el dispositivo.

Exporta un respaldo antes de restablecer datos o reemplazar una biblioteca. El almacenamiento del navegador pertenece al navegador y al origen donde se usa; abrir la web en otro navegador o dispositivo no comparte sus datos locales por sí solo.

### Seguimiento y apariencia

Cytlex permite vincular títulos con AniList y Comick, consultar las listas y sincronizar el progreso de lectura. En **Ajustes → Seguimiento** puedes conectar cada servicio; desde la ficha de un manga puedes vincularlo con una entrada de la lista de Comick. La interfaz ofrece temas claros y oscuros, ajustes de apariencia y distribución adaptable para escritorio y móvil.

Para habilitar Comick, registra una app pública en [Comick Developers](https://comick.dev/developers/apps), agrega `https://cytlex.dev/` como URL de redirección y concede los permisos `library:read`, `library:write` y `offline_access`. Si también usarás `cytlex.pages.dev` o desarrollo local, registra `https://cytlex.pages.dev/` o `http://localhost:5174/` como URLs adicionales de redirección. Configura el `VITE_COMICK_CLIENT_ID` de esa app como variable de compilación en Cloudflare Pages y vuelve a desplegar; para desarrollo local, ponlo en `.env`. Cytlex usa PKCE y no necesita un client secret; los tokens se mantienen en memoria del navegador.

![Ejemplo de ajustes de apariencia](./docs/screenshots/06-ajustes.webp)

![Biblioteca de Cytlex con el tema claro](./docs/screenshots/07-tema-claro.webp)

### Apoyar a Cytlex

En **Ajustes → ¿Deseas apoyar a Cytlex?** encontrarás enlaces voluntarios para apoyar el proyecto mediante Ko-fi o PayPal.

![Apartado de apoyo a Cytlex con Ko-fi y PayPal](./docs/screenshots/08-apoyo.png)

## Ejecutar el proyecto

Necesitas Node.js **22.12 o superior** y npm. Para generar el instalador de escritorio, usa Windows.

```bash
npm install
npm run dev:web
```

El servidor de desarrollo usa el puerto **5174**. Para abrirlo desde otro dispositivo de la misma red, visita `http://IP-DE-TU-PC:5174`.

| Comando | Acción |
| --- | --- |
| `npm run dev` | Inicia Vite localmente. |
| `npm run dev:web` | Inicia Vite accesible desde la red local. |
| `npm run dev:electron` | Inicia Vite y abre Electron. |
| `npm run eb:dev` | Abre Electron con el servidor de desarrollo ya iniciado. |
| `npm run build:web` | Compila la aplicación web en `dist/`. |
| `npm run dist` | Compila y genera el instalador de Windows. |

El servidor de desarrollo también proporciona el proxy local para las fuentes. El instalador de Windows no está firmado.

### Configurar la cuenta en desarrollo

Copia `.env.example` a `.env` y completa las variables de los servicios que vayas a usar. Para Cuenta, agrega la URL y la clave pública de Supabase; para Comick, agrega el ID público de la app. Para conectar AniList desde `localhost`, registra una app con `http://localhost:5174/` como URL de redirección y define su ID en `VITE_ANILIST_LOCAL_CLIENT_ID`:

```dotenv
VITE_SUPABASE_URL=https://tu-proyecto.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_tu_clave
VITE_COMICK_CLIENT_ID=tu_id_publico_de_comick
# Opcional: ID de AniList registrado para http://localhost:5174/
# VITE_ANILIST_LOCAL_CLIENT_ID=
```

Ejecuta las migraciones y configura Authentication como se indica en [supabase/README.md](./supabase/README.md). Reinicia Vite después de cambiar estas variables. Usa una clave **publishable** o la clave pública heredada `anon`; nunca incluyas `service_role` ni claves secretas en la aplicación cliente.

## Publicar la web

El proyecto está preparado para Cloudflare Pages:

- Comando de compilación: `npm run build:web`.
- Directorio de salida: `dist`.
- La Function [`functions/api/proxy.js`](./functions/api/proxy.js) proporciona `/api/proxy` para las fuentes compatibles.
- Si se usa Cuenta, configura las dos variables `VITE_SUPABASE_*` para la compilación de producción y vuelve a desplegar después de cambiarlas.

El proxy ayuda con las restricciones entre dominios, pero una fuente puede seguir aplicando límites o bloqueos. Un alojamiento exclusivamente estático no ejecuta la Function y puede encontrar restricciones de CORS. La versión web utiliza rutas normales (`/biblioteca`, `/explorar`, etc.) y convierte automáticamente los enlaces antiguos con hash. La app de escritorio conserva las rutas con hash.

## Datos y estructura

La biblioteca, las categorías, el progreso y los ajustes se guardan principalmente en `localStorage`; las cachés de fuentes y portadas pueden usar IndexedDB. Los datos sincronizados con la cuenta se almacenan en Supabase cuando el usuario elige guardarlos. Las credenciales de extensiones, los repositorios personalizados, las cachés y las preferencias visuales permanecen en el dispositivo.

```text
electron/        proceso principal y puente de Electron
src/pages/       vistas de la aplicación
src/components/  componentes de interfaz
src/lib/         biblioteca, lector, fuentes, respaldos y sincronización
functions/api/   proxy para la versión web
docs/            índice de extensiones, documentación y capturas
supabase/        migraciones y configuración de cuenta
```

Las extensiones de tipo `module` se ejecutan en un iframe aislado y usan un intermediario para las solicitudes HTTP. Instala únicamente extensiones de repositorios en los que confíes.

## Limitaciones

- La aplicación de escritorio está orientada a Windows; la versión web funciona en navegadores compatibles de escritorio y móvil.
- La disponibilidad de capítulos, imágenes y catálogos depende de fuentes externas.
- La sincronización de cuenta requiere configuración de Supabase y una acción manual de carga o guardado.
- Las capturas de biblioteca, exploración, ficha, lector y ajustes no reflejan los cambios visuales más recientes.

## Aviso legal

Cytlex no aloja ni distribuye contenido de manga. Es un cliente que consulta fuentes de terceros; el contenido pertenece a sus respectivos titulares.

## Licencia

El proyecto declara la licencia MIT en [package.json](./package.json).
