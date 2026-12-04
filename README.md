# Rost-AI · Plataforma de Recursos Humanos

Asistencia biométrica, portal del empleado y gestión de RRHH para empresas privadas y entidades del
Estado, de cualquier tamaño. Varias empresas en una misma instalación, cada una aislada de las demás.
El plan completo está en [docs/PLAN.md](docs/PLAN.md).

## Componentes

| Carpeta | Qué es | Tecnología |
|---|---|---|
| `apps/web` | Interfaz (tema administrativo azul, funciona en PC y celular) | React 19 + TypeScript + Tailwind 4 |
| `apps/api` | API y reglas de negocio | Node 24 + Hono + PostgreSQL |
| `services/biometria` | Reconocimiento facial en el servidor | Python + OpenCV (YuNet + SFace) |
| `db/migraciones` | Esquema de la base de datos | SQL (PostgreSQL 18) |
| `legacy/demo-cloudflare` | Demo anterior (Cloudflare Workers + D1), solo como referencia | — |

## Instalación local (Windows)

Requisitos: Node.js 24, Python 3.11 o superior y PostgreSQL 18 (ya instalados en esta máquina).

```powershell
npm install                                                  # dependencias de la web y la API
powershell -ExecutionPolicy Bypass -File scripts\crear-bd.ps1 # crea la base "rostai" y el archivo .env (pide la clave de postgres)
npm run db:migrar                                            # crea las tablas y carga provincias, distritos y corregimientos
npm run db:semilla                                           # crea el superadministrador y la "Empresa Demo" (muestra las claves una vez)
npm run bio:instalar                                         # entorno de Python + modelos faciales (~40 MB)
npm run dev                                                  # http://localhost:5173
```

`npm run dev` inicia los tres servicios: biometría (puerto 8790), API (8787) y web (5173).

**Guarda una copia de `APP_LLAVE` (en `.env`) en un lugar seguro.** Con ella se cifran las plantillas
faciales, las fotos y las API keys. Si se pierde, no se pueden leer.

### Primeros pasos

1. Entra con el superadministrador (`admin@rostai.local`) → **Plataforma → IA y API keys** → agrega tu
   API key de Gemini y pulsa **Probar**.
2. Sal y entra con `admin@demo.com` (Empresa Demo) → crea dependencias, la estructura y los empleados.
3. En cada empleado: **Registrar rostro** (la persona debe estar presente) y, si hace falta,
   **Crear acceso con contraseña**.
4. El empleado entra (con su contraseña o con **Mi rostro**, usando el código de empresa `demo` y su
   cédula) y marca en **Marcar asistencia**.

### Probar desde el celular

Los celulares solo abren la cámara por HTTPS. Con `npm run dev` corriendo:

```powershell
npx cloudflared tunnel --url http://localhost:5173
```

## Seguridad

- **Biometría en el servidor:** el navegador solo guía los movimientos y toma las fotos. El servidor
  detecta el rostro y verifica cada movimiento pedido al azar. También comprueba que sea la misma
  persona de principio a fin, que coincida con su plantilla y que no se parezca igual o más a otro
  empleado.
- **Cifrado (AES-256-GCM):** plantillas faciales, fotos de marcaciones, fotos de empleados y
  dependencias, y API keys de IA.
- **Aislamiento por empresa:** Row-Level Security forzada en PostgreSQL. Una empresa no puede leer ni
  modificar datos de otra, aunque haya un error en el código.
- **Roles:** superadministrador, administrador, RRHH, supervisor y empleado. Los supervisores y
  analistas pueden limitarse a ciertas dependencias o unidades.
- **Acceso:** contraseñas con Argon2id, bloqueo tras 5 intentos fallidos, cambio obligatorio de la
  contraseña temporal, cookies `httpOnly` y protección CSRF.
- **Auditoría:** registro de quién creó, editó, exportó o vio fotos.

## Configuración (`.env`)

| Variable | Qué controla |
|---|---|
| `DATABASE_URL` | Conexión a PostgreSQL (usuario **sin** privilegios de superusuario) |
| `APP_LLAVE` | Llave maestra de cifrado (64 caracteres hex) |
| `BIOMETRIA_URL`, `BIOMETRIA_TOKEN` | Servicio biométrico interno |
| `BIO_COINCIDENCIA` | Similitud mínima con la plantilla del empleado (0.42) |
| `BIO_MARGEN` | Ventaja mínima sobre el parecido con cualquier otro empleado (0.08) |
| `BIO_SESION`, `BIO_CONTINUIDAD` | Misma persona de principio a fin (0.45 / 0.20) |

Los umbrales deben calibrarse con personas reales: registra entre 10 y 20 empleados, haz marcaciones
propias y cruzadas y revisa **Marcaciones → Intentos fallidos**.

## Estado

Listas: **Fase 0** (fundaciones), **Fase 1** (asistencia), **Fase 2** (expediente, solicitudes y flujos) y **Fase 3**:

- **Asistente de RRHH** (chatbot con Gemini), que pasa la conversación a una persona de RRHH cuando hace falta.
- **Base de conocimiento** con las políticas de la empresa.
- **Consulta con IA** sobre empleados, marcaciones y solicitudes. La IA no recibe nombres ni cédulas.
- **Catálogos:**
  - cargos y nacionalidades, con importación desde Excel;
  - jornadas legales;
  - feriados de Panamá;
  - código de empleado automático.
- **Correo saliente** (Plataforma → Correo):
  - envío de contraseñas temporales;
  - recuperación de contraseña;
  - avisos de solicitudes.
- **Nuevo inicio de sesión** con video de fondo.
  - El video se genera con `scripts/video-login/generar.py`, que necesita `pillow`, `imageio` e `imageio-ffmpeg`.

Pendiente:

- Active Directory (pospuesto).
- Detección pasiva de fotos o pantallas.
- Fase 4: nómina.

Después de actualizar el código, ejecuta `npm run db:migrar` para aplicar las migraciones nuevas.

El detalle está en [docs/PLAN.md](docs/PLAN.md).
