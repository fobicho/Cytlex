# Configuración de Supabase para Cytlex

1. Crea un proyecto de Supabase y abre **SQL Editor**.
2. Ejecuta las migraciones de `migrations/` en orden.
3. En **Authentication → Providers**, activa Email. Configura la confirmación por correo y SMTP según el flujo de registro que quieras ofrecer. Define la URL del sitio del proyecto y las URL de redirección permitidas con los orígenes de la aplicación web.
4. Copia la URL del proyecto y la clave **publishable** (o la clave heredada `anon`) a un archivo `.env` local. Usa `.env.example` como plantilla:

   ```dotenv
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```

5. Reinicia el servidor de desarrollo de Vite o vuelve a compilar y desplegar la aplicación después de configurar las variables. Para las compilaciones desplegadas, define las mismas variables en el entorno de compilación del proveedor de alojamiento.

## Verificación y limpieza de cuentas pendientes

La pantalla **Cuenta** muestra la verificación después de crear una cuenta. Si alguien intenta iniciar sesión con una cuenta cuyo correo sigue sin verificar, Cytlex solicita otro código y abre el formulario de verificación automáticamente. Supabase no elimina esos registros automáticamente. El trabajo programado de abajo borra únicamente cuentas creadas hace más de 7 días que todavía tengan el correo sin confirmar y usen el proveedor de correo.

Para activar la limpieza en producción:

1. Instala e inicia sesión en Supabase CLI (`supabase login`, si aún no lo hiciste) y despliega `cleanup-unverified-users` en el proyecto de Cytlex, con la verificación JWT del gateway desactivada. La función acepta la API key secreta mediante `withSupabase` y no expone operaciones administrativas al cliente:

   ```powershell
   supabase functions deploy cleanup-unverified-users --project-ref wkzbxihwfglpmuzcagyg --no-verify-jwt
   ```

2. En **Supabase → Vault**, guarda estos valores con sus nombres exactos: `cytlex_project_url` (URL del proyecto, por ejemplo `https://<project-ref>.supabase.co`) y `cytlex_secret_key` (la API key secreta `sb_secret_…` de **Settings → API Keys**). La función valida esa clave en el encabezado `apikey`; nunca uses la publicable `sb_publishable_…` ni guardes la secreta en el repositorio o el cliente.

3. Ejecuta la migración `202611290001_cleanup_unverified_users.sql`. Esta habilita `pg_cron` y `pg_net` y programa la función para ejecutarse todos los días a las 04:15 UTC. El umbral de 7 días se aplica dentro de la función.

4. Confirma las ejecuciones en **Integrations → Cron** (`cron.job_run_details`) y revisa el resultado en los logs de **Edge Functions → cleanup-unverified-users**. Si desplegaste la función antes de crear Vault y aplicar la migración, la limpieza comenzará en la próxima ejecución diaria.

La eliminación usa `ctx.supabaseAdmin` dentro de la Edge Function y la clave secreta solo se lee desde Vault para el cron. La clave `service_role` es la credencial heredada; este flujo usa la API key secreta actual de Supabase. No ejecutes la función desde el frontend.

Nunca incluyas una clave `service_role` ni una clave secreta en estas variables o en la aplicación cliente. La migración restringe cada usuario autenticado a su propia fila de sincronización mediante seguridad a nivel de fila (RLS); los datos de la cuenta se guardan en una única instantánea JSON. Se sincronizan los favoritos, las categorías, el progreso de lectura y los ID y versiones de las extensiones instaladas. Las credenciales de extensiones, los repositorios personalizados, las cachés y las preferencias visuales permanecen en el dispositivo. En otro dispositivo, las extensiones se restauran desde el repositorio configurado allí, siempre que estén disponibles el mismo ID y la misma versión.

La aplicación consulta los datos de la cuenta al iniciar y permite cargarlos o guardar los datos locales desde Cuenta. Los cambios locales no se envían automáticamente. Las solicitudes a las fuentes de manga siguen usando el flujo existente de fuentes y proxy de Cytlex.

El contador de usuarios activos de la sidebar usa Realtime Presence y no guarda pulsos en tablas. En proyectos existentes, aplica también la última migración para permitir leer esa presencia y limitar su publicación a cuentas autenticadas.

## Suscripciones de Cytlex Plus

La migración `202611280002_subscription_entitlements.sql` crea el registro de suscripciones y restringe la lectura y escritura de `cytlex_sync_state` a cuentas con un plan activo. Ejecútala antes de desplegar la nueva versión: desde ese momento, las cuentas sin una suscripción activa conservan sus datos locales, pero no pueden leer ni guardar la copia remota.

Los precios configurados son **$2.000 CLP mensuales** y **$15.000 CLP anuales**. Mercado Pago administra los cobros recurrentes; Cytlex crea el checkout desde Pages Functions y activa el acceso después de verificar el estado directamente con Mercado Pago y reflejarlo en Supabase.

En Cloudflare Pages configura estos bindings/secrets de runtime (no uses prefijo `VITE_`):

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `MP_ACCESS_TOKEN`
- `MP_WEBHOOK_SECRET`
- `CYTLEX_SITE_URL` con `https://cytlex.dev`

El endpoint de notificaciones es `https://cytlex.dev/api/billing/webhook`. En Mercado Pago configura los eventos **subscription_preapproval**, **subscription_authorized_payment** y **Pagos** para ese endpoint y usa la clave secreta del webhook como `MP_WEBHOOK_SECRET`. Cytlex activa el acceso solo después de comprobar un pago aprobado; el estado y el período pagado se confirman contra la API de Mercado Pago. Se recomienda probar primero con credenciales y URL de prueba de Mercado Pago en un entorno separado.

Para la app local, `VITE_CYTLEX_BILLING_API_URL` puede apuntar a un backend de pruebas de Pages Functions. No la apuntes a producción mientras uses credenciales de producción, porque la autorización se aplica a la cuenta real. La URL base termina en `/api/billing`; el checkout regresa al origen local permitido o a `CYTLEX_SITE_URL`.
