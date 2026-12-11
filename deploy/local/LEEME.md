# Rost-AI en tu propio equipo

La API (Node) y la biometría (Python) corren en Docker en este equipo. La web sigue en Cloudflare
(`rost.mytics-ai.com`) y llega a la API por el túnel **rost-local**, con el servicio VPC `rost-api-local`.
No se abre ningún puerto del router y la API no tiene dirección pública: solo el Worker la alcanza.

```
navegador → Cloudflare (Worker rost-web) → túnel rost-local → contenedor "tunel" → api:8080 → bio:8790
                                                                                   └→ Supabase (base) y R2 (archivos)
```

## Una sola vez

1. Completa `deploy/local/.env` (está ignorado por git) con los valores de tu gestor de contraseñas:
   `DATABASE_URL`, `DATABASE_CA`, `APP_LLAVE` (**la misma de producción**: sin ella no se leen las fotos
   ni los datos cifrados) y las tres de R2. `TUNNEL_TOKEN`, `BIOMETRIA_TOKEN` y `PROXY_SECRETO` ya vienen generadas;
   no las cambies (el `PROXY_SECRETO` es el mismo que tiene el Worker).
2. Docker Desktop → Settings → General → activa **Start Docker Desktop when you sign in**.
3. Windows → Energía: que el equipo **no se suspenda** (la pantalla sí puede apagarse).

## Arrancar o actualizar

```powershell
cd deploy\local
docker compose up -d --build
```

Al arrancar, la API aplica sola las migraciones pendientes. Los contenedores se reinician solos si fallan
o si se reinicia el equipo (cuando Docker Desktop abre).

## Revisar

- En este equipo: http://127.0.0.1:8080/api/salud
- Desde internet: https://rost.mytics-ai.com/api/salud
- Registros: `docker compose logs -f api` (o `bio`, `tunel`)

## Si el equipo está apagado

La web carga, pero todo lo que necesita la API (entrar, marcar asistencia...) muestra
"El servidor no está disponible". Al encender el equipo e iniciar sesión, vuelve sola.

## Volver a una URL pública

Si un día la API vuelve a una nube, quita el bloque `[[vpc_services]]` de `deploy/cloudflare/wrangler.toml`
y pon la URL en `API_ORIGEN`.
