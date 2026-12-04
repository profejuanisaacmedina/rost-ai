import type { Context } from 'hono';
import { z } from 'zod';
import { ipDe } from '../lib/auth.js';
import { una, type Tx } from '../lib/db.js';

const imagen = z.string().max(800_000).regex(/^data:image\/jpeg;base64,/, 'Imagen inválida');

/** Capturas de la secuencia facial enviadas por el navegador. */
export const capturasEsquema = z.object({
  inicio: z.array(imagen).min(1).max(4),
  pasos: z.array(imagen).max(4),
  final: z.array(imagen).min(1).max(4),
});

export async function registrarIntento(tx: Tx, c: Context, empresaId: string, empleadoId: string | null, proposito: string,
  motivo: string, detalle?: unknown, dispositivoId: string | null = null) {
  await tx.query(`insert into intentos_marcacion (empresa_id, empleado_id, proposito, motivo, detalle, ip, agente, dispositivo_id)
    values ($1, $2, $3, $4, $5, $6, $7, $8)`, [empresaId, empleadoId, proposito, motivo, detalle ? JSON.stringify(detalle) : null,
    ipDe(c), (c.req.header('user-agent') || '').slice(0, 300), dispositivoId]);
}

/** Más de 5 fallos biométricos en 15 minutos bloquea temporalmente al empleado. */
export async function demasiadosIntentos(tx: Tx, empleadoId: string): Promise<boolean> {
  const r = await una<{ n: number }>(tx, `select count(*)::int as n from intentos_marcacion
    where empleado_id = $1 and fecha_hora > now() - interval '15 minutes'`, [empleadoId]);
  return (r?.n ?? 0) >= 5;
}

/** Fecha y hora local de la empresa. */
export async function ahoraLocal(tx: Tx, empresaId: string) {
  return (await una<{ fecha: string; hora: string; zona: string }>(tx, `
    select to_char(now() at time zone zona_horaria, 'YYYY-MM-DD') as fecha,
           to_char(now() at time zone zona_horaria, 'HH24:MI:SS') as hora, zona_horaria as zona
      from empresas where id = $1`, [empresaId]))!;
}
