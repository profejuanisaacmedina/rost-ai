# Rost-AI · Plan de despliegue (Cloudflare + Fly.io + Supabase + R2)

Objetivo: publicar Rost-AI en **https://rost.mytics-ai.com** sin servidores propios.

## 1. Cómo queda

```
Navegador / kiosco
      │ HTTPS
      ▼
Cloudflare  ·  rost.mytics-ai.com
  Worker "rost-web": sirve la web (React) y reenvía /api/* a Fly
      │ HTTPS + encabezado secreto
      ▼
Fly.io · región iad (Virginia)
  rost-api  (Node/Hono)  ── red privada ──►  rost-bio (Python, sin acceso desde internet)
      │                         │
      ▼                         ▼
Supabase (Postgres, Virginia)   Cloudflare R2 (fotos y documentos, cifrados)
```

| Pieza | Dónde | Por qué |
|---|---|---|
| Web (React) | Cloudflare Worker con archivos estáticos | Mismo dominio para la web y la API: la cookie de sesión sigue funcionando igual |
| API | Fly.io, app `rost-api` | Corre el código actual sin reescribirlo (argon2, Excel, Word, tareas programadas) |
| Biometría | Fly.io, app `rost-bio` | Solo visible en la red privada de Fly: no tiene dirección pública |
| Base de datos | Supabase | Postgres con la seguridad por empresa (RLS) tal como está |
| Fotos y documentos | Cloudflare R2 | Se suben **ya cifrados** con `APP_LLAVE`: Cloudflare no puede ver su contenido |

Región: **Fly `iad` + Supabase "East US (North Virginia)"**. Así la API y la base de datos quedan a pocos milisegundos entre sí, que es lo que más pesa. Desde Panamá a Virginia hay unos 50–60 ms.

## 2. Cambios en el código (los hago yo)

1. **Almacén en R2.** Se cambia `lib/almacen.ts` por una versión que guarda en R2 (API compatible con S3) con la misma interfaz `guardar / leer / borrar`, así las 40 llamadas actuales no cambian. Los archivos siguen cifrados antes de subir. Si no hay variables `R2_*`, usa el disco como hoy (desarrollo local).
2. **Script `almacen:migrar`.** Sube a R2 todo lo que hoy está en `storage/`, con las mismas claves, para no perder fotos ni documentos.
3. **Solo se entra por Cloudflare.** En producción la API rechaza cualquier petición que no traiga el encabezado secreto que pone el Worker (salvo `/api/salud`). De ese encabezado toma la IP real del usuario, que se usa para el límite de intentos de acceso y la auditoría. Hoy la API confía en `X-Forwarded-For` sin verificar; esto lo corrige.
4. **Conexión a Supabase con SSL verificado** (certificado de Supabase en `DATABASE_CA`) y tamaño del pool configurable (`DB_POOL`, 10 por omisión).
5. **Escuchar en la red de Fly.** La API escucha en `0.0.0.0` y la biometría en `::` (IPv6, que es lo que usa la red privada `rost-bio.internal`), configurable con `HOST`.
6. **Dockerfiles y `fly.toml`** para `rost-api` y `rost-bio`. Los modelos faciales (38 MB) van dentro de la imagen.
7. **Worker de Cloudflare** (`deploy/cloudflare/`): `wrangler.toml` y un archivo de unas 30 líneas que sirve `apps/web/dist` y reenvía `/api/*` a `https://rost-api.fly.dev` con el encabezado secreto y la IP del usuario.
8. **Script SQL para Supabase:** crea el usuario `rostai` (no administrador) y le da los permisos y el `search_path` que necesita, porque Supabase instala `citext` en el esquema `extensions`.

Luego corro todas las pruebas de nuevo, con R2 simulado y una base con SSL.

## 3. Lo que haces tú (cuentas y claves)

> Las claves y contraseñas **no** se pegan en el chat: van en `fly secrets` y en el archivo `.env` de tu equipo.

### 3.1 Supabase
1. Crear el proyecto `rost-ai`, región **East US (North Virginia)**, y guardar la contraseña de la base.
2. En *Project Settings → Data API*, **desactivar la Data API**. Rost-AI no la usa, y así nadie puede leer tablas con la clave pública de Supabase.
3. En el *SQL Editor*, correr el script del punto 2.8 con una contraseña nueva para `rostai`.
4. Copiar la cadena de conexión del **Session pooler** (puerto 5432), con usuario `rostai`, y descargar el certificado SSL (*Database → SSL Configuration*).

### 3.2 Cloudflare R2
1. El dominio `mytics-ai.com` debe estar en tu cuenta de Cloudflare.
2. En R2, crear el bucket **`rost-ai-archivos`**, **sin acceso público**.
3. Crear un *API Token* de R2 con permiso "Object Read & Write" **solo para ese bucket**. Guardar el Access Key ID, el Secret Access Key y el Account ID.

### 3.3 Fly.io
1. Crear la cuenta e instalar `flyctl`. **Agregar una tarjeta** en https://fly.io/trial: sin tarjeta la cuenta queda en prueba y Fly apaga cada máquina a los 5 minutos.
2. `fly auth login`.

## 4. Puesta en marcha por fases (base de datos vacía)

Cada fase se prueba antes de pasar a la siguiente.

| Fase | Qué se hace | Cómo se comprueba |
|---|---|---|
| 1. Pruebas locales ✅ | Las mismas imágenes de Docker, el Worker con `wrangler dev`, Postgres con SSL y R2 simulado | Ver sección 4.1 |
| 2. Cuentas | Tú: Supabase, R2 y Fly (punto 3) | Supabase: el `select` final del script muestra `rostai \| f \| f` |
| 3. Biometría | En `services/biometria`: `fly launch --no-deploy --copy-config` → `fly secrets set BIOMETRIA_TOKEN=…` → `fly deploy` → `fly ips list` (no debe tener IP pública; si tiene, `fly ips release`) | `fly logs -a rost-bio` sin errores; el chequeo `salud` en verde |
| 4. API | En la raíz: `fly launch --no-deploy --copy-config` → `fly secrets set` (lista abajo) → `fly deploy`. Al desplegar, Fly corre las migraciones solo (`release_command`) | `curl https://rost-api.fly.dev/api/salud` responde `ok`; cualquier otra ruta, 403 |
| 5. Datos iniciales | `fly ssh console -a rost-api -C "/app/node_modules/.bin/tsx src/scripts/semilla.ts"`: crea el superadministrador y la empresa demo, y muestra sus contraseñas temporales (anótalas en tu gestor; no en el chat) | Entrar y cambiar la contraseña |
| 6. Web | `npm run build` → en `deploy/cloudflare`: `npx wrangler secret put PROXY_SECRETO` (el mismo de Fly) → `npx wrangler deploy` | `https://rost.mytics-ai.com` carga y permite entrar |
| 7. Verificar | Lista de la sección 6 | |

### 4.1 Resultado de la fase 1 (pruebas locales)

Se probó con las imágenes que van a Fly, una base Postgres con SSL que imita a Supabase (extensiones en `extensions`, usuario `rostai` no administrador) y un R2 simulado que verifica la firma de cada petición. Todo el tráfico entró por el Worker.

- Migraciones 001–011 y semilla, con el usuario `rostai` y SSL verificado.
- Pruebas funcionales de visitas y desempeño: 90/90. Aislamiento entre empresas: 16/16.
- R2: la foto se guarda como `.enc` (no es un JPEG legible), se lee igual y se borra con la visita. Ninguna firma rechazada.
- La API rechaza (403) toda petición sin el encabezado del Worker o con uno falso; `/api/salud` sí responde.
- La auditoría guarda la IP que pone Cloudflare e ignora `X-Forwarded-For` falsificado por el cliente.
- Biometría: la API la alcanza por la red privada con su token; escucha en IPv6 (red de Fly) e IPv4 (`arrancar.py`) y corre sin privilegios.
- Base de datos: con un certificado equivocado la conexión se rechaza; con el correcto usa TLS 1.3.

Para repetirlas en local: `wrangler dev` sirve por `http`, y la cookie de sesión es `Secure` en producción. Chrome la acepta en `127.0.0.1`; otros clientes no.

Secretos de `rost-api` (`fly secrets set`). `NODE_ENV`, `APP_URL`, `BIOMETRIA_URL`, `R2_BUCKET` y `DB_POOL` ya van en `fly.toml`.

Para `DATABASE_CA` (el certificado que descargas de Supabase): en Git Bash, `fly secrets set DATABASE_CA="$(base64 -w0 prod-ca-2021.crt)"`; en PowerShell, `fly secrets set "DATABASE_CA=$([Convert]::ToBase64String([IO.File]::ReadAllBytes('prod-ca-2021.crt')))"` (con comillas, o PowerShell lo parte en dos y el secreto queda vacío).

| Variable | Valor |
|---|---|
| `DATABASE_URL` | Session pooler de Supabase, usuario `rostai` |
| `DATABASE_CA` | Certificado de Supabase |
| `APP_LLAVE` | Nueva (`openssl rand -hex 32`); guárdala aparte: sin ella no se pueden leer las fotos ni los datos cifrados |
| `BIOMETRIA_TOKEN` | El mismo que en `rost-bio` |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Los de R2 |
| `PROXY_SECRETO` | Una clave larga al azar; la misma va en el Worker |

Máquinas: `rost-bio` con 512 MB y `rost-api` con 512 MB (las exportaciones a Excel y Word necesitan memoria). Las dos con `auto_stop_machines = "off"` y `min_machines_running = 1`, para que no se duerman y sigan corriendo las tareas programadas (salida automática de visitas, limpieza de sesiones).

## 5. Datos

**Decidido: se empieza con la base vacía.** La semilla (fase 5) crea el superadministrador y la empresa demo. `APP_LLAVE` es nueva: genérala con `openssl rand -hex 32` y guárdala en tu gestor de contraseñas, porque sin ella no se pueden leer las fotos ni los datos cifrados.

Si más adelante quieres pasar datos de tu base local: `pg_dump --data-only`, restaurar en Supabase con el usuario `postgres`, `npm run almacen:migrar` para los archivos, y usar la misma `APP_LLAVE` de tu `.env` local.

## 6. Verificación antes de dar acceso

- [ ] `https://rost.mytics-ai.com` carga con candado; `/api/salud` responde.
- [ ] `https://rost-api.fly.dev/api/empleados` **sin** pasar por Cloudflare responde 403.
- [ ] `rost-bio` no responde desde internet; la API sí lo alcanza (registrar un rostro y marcar).
- [ ] Iniciar sesión, cambiar contraseña, cerrar sesión.
- [ ] Marcar asistencia con rostro desde el celular y desde el kiosco (la cámara exige HTTPS).
- [ ] Subir una foto de empleado y un documento: aparecen en R2 como `.enc` y se ven en la app.
- [ ] Visitas: escanear cédula, imprimir etiqueta, salida por QR.
- [ ] Planilla: generar ACH, SIPE y cheques; descargar Excel y Word.
- [ ] Correo: "olvidé mi contraseña" llega (Resend o Gmail).
- [ ] La auditoría muestra la IP real del usuario, no la de Cloudflare.
- [ ] El inicio de sesión se bloquea tras varios intentos fallidos.

## 7. Costo mensual estimado

| Servicio | Plan | Costo |
|---|---|---|
| Cloudflare Workers + dominio | Free (100 000 peticiones al día) | USD 0 |
| Cloudflare R2 | Free (10 GB y operaciones incluidas) | USD 0 al inicio |
| Fly.io | Free (USD 5 de uso) · 2 máquinas de 512 MB | USD 0–2 de exceso |
| Supabase | Free (500 MB de base) | USD 0 |
| **Total** | | **USD 0–2 al mes** |

Los precios y límites cambian: revísalos al crear cada cuenta.

## 8. Riesgos y límites de los planes gratis

- **Supabase Free** pausa el proyecto tras una semana sin uso y no incluye copias de seguridad que se puedan descargar. Con uso diario no se pausa, pero conviene un respaldo propio: un `pg_dump` diario desde Fly a R2, que puedo agregar. Con clientes reales, el plan Pro (USD 25) da copias diarias.
- **Fly Free** se lanzó en noviembre de 2026: puede cambiar. Si se pasa de USD 5, cobra la diferencia; no apaga.
- **Una sola máquina por servicio:** cada despliegue deja la app unos segundos fuera de servicio. Para alta disponibilidad, se agrega una segunda máquina de API (unos USD 3).
- **Datos sensibles** (biometría, salud, cédulas) en servidores de EE. UU.: revisar el consentimiento y la Ley 81 de 2019 de protección de datos de Panamá. A favor: los archivos van cifrados con una llave que solo tiene Rost-AI.

## 9. Orden de trabajo

1. ✅ Yo: cambios de código del punto 2 y pruebas locales (fase 1).
2. Tú: crear las cuentas y el bucket (punto 3).
3. Juntos: fases 3 a 7.
4. Opcional: respaldo diario de la base a R2.
