// Marcación rápida desde el inicio de sesión: el empleado escribe su cédula, valida el rostro y queda
// registrada su asistencia, SIN abrir sesión en el portal. Es pública (como el kiosco), por eso:
// verificación 1:1 en el servidor, retos de un solo uso que vencen en 2 minutos, bloqueo por fallos del
// empleado y límite de intentos por dirección IP.
import { Hono } from 'hono';
import { z } from 'zod';
import { auditar, ipDe, type Vars } from '../lib/auth.js';
import { comoSistema, conEmpresa, una, varias } from '../lib/db.js';
import { cuerpo, error } from '../lib/http.js';
import { evaluarSecuencia, pasosAleatorios, r2, verificarIdentidad, type Paso } from '../lib/biometria.js';
import { descifrarVector } from '../lib/cifrado.js';
import { ahoraLocal, capturasEsquema, demasiadosIntentos, registrarIntento } from './comun.js';
import { guardarMarcacion, permitidos, TIPOS, type TipoMarcacion } from './portal.js';

export const asistencia = new Hono<Vars>();

/** Límite por IP: 15 consultas de cédula cada 10 minutos (evita recorrer cédulas o probar fotos). */
const VENTANA_MS = 10 * 60 * 1000, MAX_POR_IP = 15;
const porIp = new Map<string, number[]>();
function limitarIp(ip: string) {
  const ahora = Date.now();
  const lista = (porIp.get(ip) ?? []).filter((t) => ahora - t < VENTANA_MS);
  if (lista.length >= MAX_POR_IP) throw error(429, 'Demasiados intentos desde este equipo. Espera unos minutos.');
  lista.push(ahora); porIp.set(ip, lista);
  if (porIp.size > 5000) for (const [k, v] of porIp) if (!v.some((t) => ahora - t < VENTANA_MS)) porIp.delete(k);
}

asistencia.post('/reto', async (c) => {
  // El código de empresa es opcional: la empresa se encuentra por la cédula (si la persona está en varias, se le pregunta)
  const d = await cuerpo(c, z.object({ empresa: z.string().trim().max(60).nullish(), cedula: z.string().trim().min(3).max(30) }));
  limitarIp(ipDe(c));
  const candidatas = await comoSistema((tx) => varias<{ id: string; codigo: string; nombre: string }>(tx, `
    select distinct emp.id, emp.codigo, emp.nombre from empleados e join empresas emp on emp.id = e.empresa_id
     where upper(e.cedula) = upper($1) and e.estado = 'activo' and emp.activo and ($2::text is null or emp.codigo = $2)`,
    [d.cedula, d.empresa ? d.empresa.toLowerCase() : null]));
  if (!candidatas.length) throw error(404, 'Cédula no encontrada. Consulta con Recursos Humanos.');
  if (candidatas.length > 1) {
    return c.json({ error: 'Trabajas en más de una empresa: elige en cuál vas a marcar.', empresas: candidatas.map((x) => ({ codigo: x.codigo, nombre: x.nombre })) }, 409);
  }
  const emp = candidatas[0];
  const pasos = pasosAleatorios(2);
  const r = await conEmpresa(emp.id, async (tx) => {
    const e = await una<{ id: string; tiene_rostro: boolean }>(tx, `select e.id, exists(select 1 from rostros r where r.empleado_id = e.id) as tiene_rostro
      from empleados e where e.cedula = $1 and e.estado = 'activo'`, [d.cedula]);
    if (!e) throw error(404, 'Cédula no encontrada. Consulta con Recursos Humanos.');
    if (!e.tiene_rostro) throw error(400, 'Tu rostro aún no está registrado. Pide a Recursos Humanos que lo registre.');
    if (await demasiadosIntentos(tx, e.id)) throw error(429, 'Demasiados intentos fallidos. Espera 15 minutos o avisa a tu supervisor.');
    const ahora = await ahoraLocal(tx, emp.id);
    const ok = await permitidos(tx, e.id, ahora.fecha);
    const reto = await una<{ nonce: string }>(tx, `insert into retos (empresa_id, empleado_id, proposito, pasos, datos, expira)
      values ($1, $2, 'rapida', $3, $4, now() + interval '2 minutes') returning nonce`, [emp.id, e.id, JSON.stringify(pasos), JSON.stringify({ permitidos: ok })]);
    return { nonce: reto!.nonce, permitidos: ok };
  });
  // No se devuelve el nombre: solo se muestra después de validar el rostro
  return c.json({ ...r, pasos, empresa_id: emp.id });
});

asistencia.post('/marcar', async (c) => {
  const b = await cuerpo(c, z.object({
    empresa_id: z.string().uuid(),
    nonce: z.string().uuid(),
    tipo: z.enum(TIPOS as [TipoMarcacion, ...TipoMarcacion[]]),
    capturas: capturasEsquema,
    lat: z.number().min(-90).max(90).nullish(),
    lng: z.number().min(-180).max(180).nullish(),
    precision: z.number().min(0).max(100000).nullish(),
  }));
  const res = await conEmpresa(b.empresa_id, async (tx) => {
    const reto = await una<{ empleado_id: string; pasos: Paso[]; datos: { permitidos: TipoMarcacion[] }; expira: Date; usado: boolean }>(tx,
      "select empleado_id, pasos, datos, expira, usado from retos where nonce = $1 and proposito = 'rapida' for update", [b.nonce]);
    if (!reto) return { error: 'Sesión de marcación no válida. Intenta de nuevo.' };
    await tx.query('update retos set usado = true where nonce = $1', [b.nonce]);
    if (reto.usado || reto.expira < new Date()) return { error: 'Se agotó el tiempo. Intenta de nuevo.' };
    if (!reto.datos.permitidos.includes(b.tipo)) return { error: 'Esa marcación no corresponde ahora.' };
    const yo = reto.empleado_id;
    const fallo = async (motivo: string, detalle?: unknown) => {
      await registrarIntento(tx, c, b.empresa_id, yo, 'rapida', motivo, detalle);
      return { error: motivo };
    };

    // 1) Biometría en el servidor: secuencia de movimientos + verificación 1:1 contra la plantilla
    const sec = await evaluarSecuencia(b.capturas, reto.pasos);
    if (!sec.ok) return fallo(sec.motivo!, sec.detalle);
    const rostro = await una<{ plantilla: Buffer }>(tx, 'select plantilla from rostros where empleado_id = $1', [yo]);
    if (!rostro) return fallo('Tu rostro no está registrado.');
    const v = await verificarIdentidad(tx, yo, descifrarVector(rostro.plantilla), sec);
    if (!v.ok) return fallo(v.motivo, v.detalle);

    // 2) Geocerca, orden del día, foto y registro (igual que en el portal)
    const m = await guardarMarcacion(tx, c, { emp: b.empresa_id, empleadoId: yo, tipo: b.tipo, capturas: b.capturas, sim: v.sim,
      lat: b.lat, lng: b.lng, precision: b.precision, observacion: 'Marcación rápida (inicio de sesión)' });
    if ('error' in m) return m.contar ? fallo(m.error, m.detalle) : { error: m.error };
    const persona = await una<{ nombres: string; apellidos: string }>(tx, 'select nombres, apellidos from empleados where id = $1', [yo]);
    const usuario = await una<{ id: string }>(tx, 'select id from usuarios where empleado_id = $1', [yo]);
    await auditar(tx, c, { id: (usuario?.id ?? null) as unknown as string, empresa_id: b.empresa_id }, 'marcar_rapida', 'marcacion', m.id, { tipo: b.tipo });
    return { ok: true, tipo: b.tipo, fecha: m.fecha, hora: m.hora, nombre: `${persona?.nombres} ${persona?.apellidos}`, similitud: r2(v.sim) };
  });
  if ('error' in res) throw error(422, res.error!);
  return c.json(res);
});
