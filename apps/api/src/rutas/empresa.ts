// Parámetros laborales de la empresa (cambian entre países) y asistencia mensual del empleado.
import { Hono } from 'hono';
import { z } from 'zod';
import { auditar, empresaDe, requierePermiso, requiereSesion, type Vars } from '../lib/auth.js';
import { conEmpresa, una } from '../lib/db.js';
import { cuerpo } from '../lib/http.js';
import { parametros, PREDETERMINADOS } from '../lib/saldos.js';
import { almacen } from '../lib/almacen.js';

export const empresa = new Hono<Vars>();
empresa.use('*', requiereSesion);

empresa.get('/parametros', async (c) => {
  const u = c.get('usuario');
  return c.json(await conEmpresa(empresaDe(u), async (tx) => {
    const e = await una<{ pais: string; zona_horaria: string; nombre: string }>(tx, 'select pais, zona_horaria, nombre from empresas where id = $1', [u.empresa_id]);
    return { ...(await parametros(tx, u.empresa_id!)), ...e, predeterminados: PREDETERMINADOS };
  }));
});

empresa.put('/parametros', requierePermiso('empresa.config'), async (c) => {
  const u = c.get('usuario');
  const d = await cuerpo(c, z.object({
    vacaciones_dias: z.number().min(0).max(60),
    vacaciones_meses: z.number().int().min(1).max(24),
    incapacidad_dias_anuales: z.number().min(0).max(365),
    permisos_horas_anuales: z.number().min(0).max(2000).default(144),
    gravidez_prenatal_semanas: z.number().min(0).max(52),
    gravidez_posnatal_semanas: z.number().min(0).max(52),
    paternidad_dias: z.number().min(0).max(120),
    paternidad_base_legal: z.string().trim().max(200).default(''),
    fuero_maternidad_meses: z.number().int().min(0).max(60),
    fuero_paternidad_meses: z.number().int().min(0).max(60),
    fuero_sindical_meses: z.number().int().min(0).max(60),
    pais: z.string().length(2).toUpperCase(),
    zona_horaria: z.string().min(3).max(60).refine((z1) => { try { new Intl.DateTimeFormat('es', { timeZone: z1 }); return true; } catch { return false; } }, 'Zona horaria inválida'),
  }));
  const { pais, zona_horaria, ...config } = d;
  await conEmpresa(empresaDe(u), async (tx) => {
    // Los parámetros se guardan en empresas.config (la política solo permite al sistema escribir empresas)
    await tx.query("select set_config('app.bypass', 'on', true)");
    await tx.query('update empresas set config = config || $2::jsonb, pais = $3, zona_horaria = $4 where id = $1', [u.empresa_id, JSON.stringify(config), pais, zona_horaria]);
    await tx.query("select set_config('app.bypass', 'off', true)");
    // Los límites de las licencias de salud siguen a estos parámetros
    await tx.query(`update procesos set limite_cantidad = $1, limite_periodo = 'evento',
      base_legal = coalesce(nullif(base_legal, ''), 'Código de Trabajo, art. 107') where codigo = 'maternidad'`,
      [(config.gravidez_prenatal_semanas + config.gravidez_posnatal_semanas) * 7]);
    await tx.query(`update procesos set limite_cantidad = $1::numeric, limite_periodo = case when $1::numeric is null then null else 'evento' end,
      base_legal = $2 where codigo = 'paternidad'`, [config.paternidad_dias || null, config.paternidad_base_legal || null]);
    await auditar(tx, c, u, 'editar', 'parametros_laborales', u.empresa_id, d);
  });
  return c.json({ ok: true });
});

/** Logo de la empresa (para el menú, el carné y el kiosco). */
empresa.get('/logo', async (c) => {
  const u = c.get('usuario');
  const f = await conEmpresa(empresaDe(u), (tx) => una<{ logo: string | null; logo_tipo: string | null }>(tx, 'select logo, logo_tipo from empresas where id = $1', [u.empresa_id]));
  const datos = f?.logo ? await almacen.leer(f.logo) : null;
  if (!datos) return c.json({ error: 'Sin logo' }, 404);
  return c.body(new Uint8Array(datos), 200, { 'Content-Type': f!.logo_tipo ?? 'image/png', 'Cache-Control': 'private, max-age=300' });
});
