# Rost-AI · Asistencia con reconocimiento facial

App web (React + PWA) para registrar entradas y salidas con el rostro. Funciona en celulares y PC.
Todo corre en Cloudflare: la app (React), el servidor (Workers) y la base de datos (D1).

## Cómo funciona

1. **RRHH registra al empleado** (pestaña RRHH → Registrar empleado). El empleado mira de frente,
   gira a la izquierda, a la derecha y vuelve al frente. Se guardan solo vectores del rostro **de frente**
   (inicio y final). Los empleados se pueden **editar** (datos, estado activo, recaptura del rostro).
2. **El empleado marca** con su cédula: mira de frente, mueve la cabeza en **3 direcciones aleatorias**
   que define el servidor (izquierda, derecha, arriba o abajo) y vuelve a mirar de frente.
   Si el rostro desaparece o aparece otra persona a mitad de la secuencia, se empieza de nuevo.
3. **El servidor valida** y registra la marcación con su propia hora (Panamá, UTC-5):
   - el rostro de frente, al inicio **y** al final, coincide con el registrado;
   - no se parece igual o más a **otro empleado** registrado (verificación 1:N);
   - es la misma persona en toda la secuencia;
   - no es una foto ni una pantalla (anti-spoofing y prueba de vida);
   - el código del reto se usa una sola vez y vence en 2 minutos;
   - opcionalmente, que esté dentro de la sede (geocerca).
4. Decide solo si es **entrada o salida**. Los intentos fallidos quedan registrados para RRHH, con el detalle
   (por ejemplo, a qué otro empleado se parecía el rostro).

### ¿Qué se guarda?

- **No se guardan fotos ni video**, ni en el registro ni al marcar. La cámara se procesa en el navegador.
- Registro: vectores faciales de frente (números) y su promedio, en la tabla `empleados`.
- Marcación: hora, tipo, puntajes (similitud, real, vivo), ubicación si se permite y el navegador usado.
- Los vectores faciales siguen siendo datos biométricos: ver *Límites* al final.

## Requisitos

- Node.js 20 o superior
- Una cuenta gratuita de Cloudflare (solo para publicar)

## Ejecutar en local

```bash
npm install                    # instala dependencias y copia los modelos de IA a public/models
cp .dev.vars.example .dev.vars # PIN de RRHH para local (por defecto 1234)
npm run db:local               # crea las tablas en la base D1 local
npm run dev                    # http://localhost:5173
```

En la PC, `localhost` ya permite usar la cámara.

### Probar desde el celular

Los celulares solo abren la cámara por **HTTPS**. Con `npm run dev` corriendo, abre otra terminal:

```bash
npx cloudflared tunnel --url http://localhost:5173
```

Te dará una dirección `https://xxxx.trycloudflare.com`. Ábrela en el celular.

## Publicar la demo en Cloudflare

```bash
npx wrangler login                 # abre el navegador para autorizar tu cuenta
npx wrangler d1 create rost-ai-db   # copia el "database_id" que imprime...
```

...y pégalo en `wrangler.jsonc`, en `database_id`. Luego:

```bash
npm run db:remote                  # crea las tablas en la base D1 de Cloudflare
npm run deploy                     # compila y publica
npx wrangler secret put ADMIN_PIN  # define el PIN de RRHH en producción (no uses 1234)
```

Quedará en `https://rost-ai.<tu-subdominio>.workers.dev`, que ya tiene HTTPS y funciona en celulares.
Para actualizar, solo vuelve a correr `npm run deploy`.

## Configuración (`wrangler.jsonc` → `vars`)

| Variable | Qué controla | Valor inicial |
|---|---|---|
| `MATCH_THRESHOLD` | Similitud coseno mínima del rostro (de frente) con el registrado | 0.72 |
| `MATCH_MARGIN` | Ventaja mínima sobre el parecido con cualquier otro empleado | 0.06 |
| `CONTINUITY_MIN` | Similitud mínima de cada posición con el frente de la sesión | 0.50 |
| `SESSION_MIN` | Similitud mínima entre el frente inicial y el final (y entre muestras del registro) | 0.80 |
| `ANTISPOOF_MIN` | Puntaje mínimo de "rostro real" (no foto/pantalla) | 0.40 |
| `LIVENESS_MIN` | Puntaje mínimo de "persona viva" | 0.40 |
| `SEDE_LAT`, `SEDE_LNG`, `SEDE_RADIO_M` | Geocerca opcional (vacío = desactivada) | — |

**Calibra con personas reales.** Registra a 5–10 personas y haz marcaciones propias y cruzadas
(una persona intentando marcar con la cédula de otra). Revisa la columna *Similitud* en RRHH y en
*Intentos fallidos* y ajusta los umbrales.

Los empleados registrados antes del reconocimiento v2 aparecen con **Recapturar** en la lista: funcionan con
su muestra frontal, pero conviene recapturarlos (Empleados → Editar → Guardar y recapturar rostro).

## Estructura

```
src/
  lib/face.js                 motor facial (Human/TensorFlow.js) y detección de posiciones
  components/CapturaFacial.jsx cámara + secuencia de validación
  pages/Marcar.jsx            flujo del empleado
  pages/Admin.jsx             panel de RRHH (marcaciones, empleados, registro, intentos, CSV)
worker/index.js               API: retos, marcación, administración
migrations/                   tablas D1 (0002: reconocimiento v2)
```

## Límites de esta demo y qué hacer antes de producción

- **El vector facial se calcula en el navegador.** Alguien con conocimientos técnicos podría enviar
  datos manipulados a la API. En producción, envía 3–4 cuadros de la secuencia al servidor y calcula
  ahí el reconocimiento (por ejemplo FastAPI + InsightFace/ArcFace) y el anti-spoofing.
- Agregar límite de intentos por cédula e IP (Cloudflare Rate Limiting o Turnstile).
- Cambiar el PIN de RRHH por inicio de sesión real con roles (por ejemplo Cloudflare Access).
- **Datos personales:** los datos biométricos son datos sensibles (Ley 81 de 2019, Panamá). Hace falta
  consentimiento informado, una política de retención y una revisión por Asesoría Legal.
- Agregar la marcación manual aprobada por el supervisor para los casos que fallen repetidamente.
