import { Hono } from 'hono';
import { z } from 'zod';
import { auditar, cerrarSesion, crearSesion, hashClave, ipDe, permisosDe, requiereSesion, validarClaveNueva, verificarClave, type Vars } from '../lib/auth.js';
import { sha256, tokenAleatorio } from '../lib/cifrado.js';
import { avisar, correoConfigurado, URL_APP } from '../lib/correo.js';
import { CODIGO_INTENTOS, codigoIgual, equipoConfiable, exigeCodigo, iniciarDesafio, recordarEquipo, reenviarCodigo } from '../lib/dobleFactor.js';
import { comoSistema, conEmpresa, una } from '../lib/db.js';
import { cuerpo, error } from '../lib/http.js';
import { evaluarSecuencia, pasosAleatorios, verificarIdentidad, type Paso } from '../lib/biometria.js';
import { descifrarVector } from '../lib/cifrado.js';
import { capturasEsquema, demasiadosIntentos, registrarIntento } from './comun.js';

export const auth = new Hono<Vars>();

const MAX_FALLOS = 5;
const BLOQUEO_MIN = 15;

// ------------------------------------------------------------------ Usuario y contraseña
auth.post('/entrar', async (c) => {
  const { email, clave } = await cuerpo(c, z.object({ email: z.string().trim().toLowerCase().max(200), clave: z.string().max(200) }));
  const resultado = await comoSistema(async (tx) => {
    const u = await una<{ id: string; empresa_id: string | null; email: string; nombre: string; rol: string; hash: string | null; activo: boolean; bloqueado_hasta: Date | null; empresa_activa: boolean | null }>(tx, `
      select u.id, u.empresa_id, u.email, u.nombre, u.rol, u.hash, u.activo, u.bloqueado_hasta, e.activo as empresa_activa
        from usuarios u left join empresas e on e.id = u.empresa_id where u.email = $1`, [email]);
    if (u?.bloqueado_hasta && u.bloqueado_hasta > new Date()) {
      return { error: `Cuenta bloqueada por intentos fallidos. Intenta de nuevo en ${Math.ceil((u.bloqueado_hasta.getTime() - Date.now()) / 60000)} min.` };
    }
    const ok = !!u?.hash && u.activo && u.empresa_activa !== false && (await verificarClave(u.hash, clave));
    if (!ok) {
      if (u) {
        await tx.query(`update usuarios set intentos_fallidos = intentos_fallidos + 1,
          bloqueado_hasta = case when intentos_fallidos + 1 >= $2 then now() + make_interval(mins => $3) end where id = $1`, [u.id, MAX_FALLOS, BLOQUEO_MIN]);
        await auditar(tx, c, { id: u.id, empresa_id: u.empresa_id }, 'login_fallido', 'usuario', u.id);
      }
      return { error: 'Correo o contraseña incorrectos.' };
    }
    // Administradores: además de la contraseña, un código enviado al correo (salvo en un equipo recordado)
    if (await exigeCodigo(tx, u!.rol)) {
      if (!(await equipoConfiable(c, tx, u!.id))) {
        const d = await iniciarDesafio(c, tx, u!);
        await auditar(tx, c, { id: u!.id, empresa_id: u!.empresa_id }, 'codigo_enviado', 'usuario', u!.id);
        return { desafio: d };
      }
    }
    await crearSesion(c, tx, u!.id, 'clave');
    await auditar(tx, c, { id: u!.id, empresa_id: u!.empresa_id }, 'login', 'usuario', u!.id, { metodo: 'clave' });
    return { ok: true };
  });
  if ('error' in resultado) throw error(401, resultado.error!);
  if ('desafio' in resultado) return c.json(resultado.desafio);
  return c.json({ ok: true });
});

// Segundo paso de los administradores: el código que llegó al correo
auth.post('/codigo', async (c) => {
  const { desafio, codigo, recordar } = await cuerpo(c, z.object({
    desafio: z.string().min(20).max(200), codigo: z.string().trim().regex(/^\d{6}$/, 'El código tiene 6 dígitos.'), recordar: z.boolean().default(false),
  }));
  const r = await comoSistema(async (tx): Promise<{ ok: true } | { error: string; reiniciar?: boolean }> => {
    const f = await una<{ id: string; usuario_id: string; empresa_id: string | null; codigo_hmac: Buffer; intentos: number; valido: boolean; bloqueado_hasta: Date | null }>(tx, `
      select ca.id, ca.usuario_id, u.empresa_id, ca.codigo_hmac, ca.intentos, u.bloqueado_hasta,
             (not ca.usado and ca.expira > now() and u.activo and (u.empresa_id is null or e.activo)) as valido
        from codigos_acceso ca join usuarios u on u.id = ca.usuario_id left join empresas e on e.id = u.empresa_id
       where ca.desafio_hash = $1 for update of ca`, [sha256(desafio)]);
    if (!f || !f.valido) return { error: 'El código venció o ya no es válido. Vuelve a escribir tu contraseña.', reiniciar: true };
    if (f.bloqueado_hasta && f.bloqueado_hasta > new Date()) return { error: 'Cuenta bloqueada por intentos fallidos. Intenta más tarde.', reiniciar: true };
    const quien = { id: f.usuario_id, empresa_id: f.empresa_id };
    if (!codigoIgual(f.codigo_hmac, f.id, codigo)) {
      const intentos = f.intentos + 1;
      await tx.query('update codigos_acceso set intentos = $2, usado = $3 where id = $1', [f.id, intentos, intentos >= CODIGO_INTENTOS]);
      await tx.query(`update usuarios set intentos_fallidos = intentos_fallidos + 1,
        bloqueado_hasta = case when intentos_fallidos + 1 >= $2 then now() + make_interval(mins => $3) end where id = $1`, [f.usuario_id, MAX_FALLOS, BLOQUEO_MIN]);
      await auditar(tx, c, quien, 'codigo_fallido', 'usuario', f.usuario_id);
      if (intentos >= CODIGO_INTENTOS) return { error: 'Demasiados intentos con este código. Vuelve a escribir tu contraseña.', reiniciar: true };
      const quedan = CODIGO_INTENTOS - intentos;
      return { error: `Código incorrecto. Te ${quedan === 1 ? 'queda 1 intento' : `quedan ${quedan} intentos`}.` };
    }
    await tx.query('update codigos_acceso set usado = true where id = $1', [f.id]);
    await crearSesion(c, tx, f.usuario_id, 'clave');
    if (recordar) await recordarEquipo(c, tx, f.usuario_id);
    await auditar(tx, c, quien, 'login', 'usuario', f.usuario_id, { metodo: 'clave', doble_factor: true, recordar_equipo: recordar });
    return { ok: true };
  });
  if ('error' in r) return c.json(r, 401);
  return c.json({ ok: true });
});

auth.post('/codigo/reenviar', async (c) => {
  const { desafio } = await cuerpo(c, z.object({ desafio: z.string().min(20).max(200) }));
  await comoSistema((tx) => reenviarCodigo(tx, desafio));
  return c.json({ ok: true });
});

auth.post('/salir', async (c) => {
  await cerrarSesion(c);
  return c.json({ ok: true });
});

auth.get('/yo', requiereSesion, async (c) => {
  const u = c.get('usuario');
  const empresa = u.empresa_id
    ? await comoSistema((tx) => una<{ id: string; codigo: string; nombre: string; zona_horaria: string; pais: string; modulos: string[]; tiene_logo: boolean }>(tx,
        'select id, codigo, nombre, zona_horaria, pais, sector, tipo_estatal, modulos, logo is not null as tiene_logo from empresas where id = $1', [u.empresa_id]))
    : null;
  return c.json({
    id: u.id, email: u.email, nombre: u.nombre, rol: u.rol, empleado_id: u.empleado_id, debe_cambiar: u.debe_cambiar,
    metodo: u.metodo, permisos: permisosDe(u.rol), empresa,
  });
});

// ------------------------------------------------------------------ Entrar con el rostro
// 1) código de empresa + cédula -> reto con movimientos al azar  2) capturas -> sesión
auth.post('/rostro/reto', async (c) => {
  const { empresa, cedula } = await cuerpo(c, z.object({ empresa: z.string().trim().max(60), cedula: z.string().trim().max(30) }));
  const pasos = pasosAleatorios(2);
  const emp = await comoSistema((tx) => una<{ id: string }>(tx, 'select id from empresas where codigo = $1 and activo', [empresa]));
  if (!emp) throw error(404, 'Código de empresa no encontrado.');
  const r = await conEmpresa(emp.id, async (tx) => {
    const e = await una<{ id: string; tiene_rostro: boolean }>(tx, `select e.id, exists(select 1 from rostros r where r.empleado_id = e.id) as tiene_rostro
      from empleados e where e.cedula = $1 and e.estado <> 'inactivo'`, [cedula]);
    if (!e?.tiene_rostro) return null;
    if (await demasiadosIntentos(tx, e.id)) throw error(429, 'Demasiados intentos fallidos. Espera unos minutos o usa tu contraseña.');
    return una<{ nonce: string }>(tx, `insert into retos (empresa_id, empleado_id, proposito, pasos, expira)
      values ($1, $2, 'entrar', $3, now() + interval '2 minutes') returning nonce`, [emp.id, e.id, JSON.stringify(pasos)]);
  });
  // Mismo tipo de respuesta exista o no la cédula (no revela quién está registrado)
  return c.json({ nonce: r?.nonce ?? crypto.randomUUID(), pasos, empresa_id: emp.id });
});

auth.post('/rostro', async (c) => {
  const b = await cuerpo(c, z.object({ empresa_id: z.string().uuid(), nonce: z.string().uuid(), capturas: capturasEsquema }));
  const fallo = 'No se pudo verificar tu identidad.';
  const res = await conEmpresa(b.empresa_id, async (tx) => {
    const reto = await una<{ empleado_id: string; pasos: Paso[]; expira: Date; usado: boolean }>(tx,
      "select empleado_id, pasos, expira, usado from retos where nonce = $1 and proposito = 'entrar' for update", [b.nonce]);
    if (!reto) return { error: fallo };
    await tx.query('update retos set usado = true where nonce = $1', [b.nonce]);
    if (reto.usado || reto.expira < new Date()) return { error: 'La sesión de validación venció. Intenta de nuevo.' };

    const sec = await evaluarSecuencia(b.capturas, reto.pasos);
    if (!sec.ok) {
      await registrarIntento(tx, c, b.empresa_id, reto.empleado_id, 'entrar', sec.motivo!, sec.detalle);
      return { error: sec.motivo! };
    }
    const rostro = await una<{ plantilla: Buffer }>(tx, 'select plantilla from rostros where empleado_id = $1', [reto.empleado_id]);
    const v = await verificarIdentidad(tx, reto.empleado_id, descifrarVector(rostro!.plantilla), sec);
    if (!v.ok) {
      await registrarIntento(tx, c, b.empresa_id, reto.empleado_id, 'entrar', v.motivo, v.detalle);
      return { error: fallo };
    }
    return { empleadoId: reto.empleado_id };
  });
  if ('error' in res) throw error(401, res.error!);

  // Sesión con la cuenta del empleado (se crea si aún no tiene una; entra solo por rostro)
  await comoSistema(async (tx) => {
    let u = await una<{ id: string; activo: boolean }>(tx, 'select id, activo from usuarios where empleado_id = $1', [res.empleadoId]);
    if (u && !u.activo) throw error(403, 'Tu cuenta está desactivada. Consulta con Recursos Humanos.');
    if (!u) {
      const e = await una<{ cedula: string; correo: string | null; nombre: string; codigo: string }>(tx, `
        select e.cedula, e.correo, e.nombres || ' ' || e.apellidos as nombre, emp.codigo
          from empleados e join empresas emp on emp.id = e.empresa_id where e.id = $1`, [res.empleadoId]);
      const email = e!.correo && !(await una(tx, 'select 1 from usuarios where email = $1', [e!.correo])) ? e!.correo : `${e!.cedula}@${e!.codigo}.rostai`;
      u = await una(tx, `insert into usuarios (empresa_id, email, nombre, rol, empleado_id)
        values ($1, $2, $3, 'empleado', $4) returning id, activo`, [b.empresa_id, email, e!.nombre, res.empleadoId]);
    }
    await crearSesion(c, tx, u!.id, 'rostro');
    await auditar(tx, c, { id: u!.id, empresa_id: b.empresa_id }, 'login', 'usuario', u!.id, { metodo: 'rostro', ip: ipDe(c) });
  });
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ Olvidé mi contraseña
// Respuesta siempre igual (no revela si el correo existe). El enlace vale 1 hora y un solo uso.
auth.post('/olvide', async (c) => {
  const { email } = await cuerpo(c, z.object({ email: z.string().trim().toLowerCase().email('Correo inválido') }));
  const u = await comoSistema((tx) => una<{ id: string; nombre: string; empresa_id: string | null }>(tx, `
    select u.id, u.nombre, u.empresa_id from usuarios u left join empresas e on e.id = u.empresa_id
     where u.email = $1 and u.activo and (u.empresa_id is null or e.activo)`, [email]));
  if (u) {
    const token = tokenAleatorio();
    await comoSistema(async (tx) => {
      // Máximo 3 solicitudes por hora por usuario
      const n = await una<{ n: number }>(tx, "select count(*)::int as n from recuperaciones where usuario_id = $1 and creado > now() - interval '1 hour'", [u.id]);
      if ((n?.n ?? 0) >= 3) return;
      await tx.query("insert into recuperaciones (token_hash, usuario_id, expira) values ($1, $2, now() + interval '1 hour')", [sha256(token), u.id]);
      await auditar(tx, c, { id: u.id, empresa_id: u.empresa_id }, 'solicitar_recuperacion', 'usuario', u.id);
      avisar({
        para: email, asunto: 'Restablecer tu contraseña de Rost-AI', titulo: `Hola, ${u.nombre}`,
        parrafos: ['Recibimos una solicitud para restablecer tu contraseña. El enlace vale por 1 hora.', 'Si no fuiste tú, ignora este mensaje: tu contraseña no cambia.'],
        boton: { texto: 'Crear una nueva contraseña', url: `${URL_APP}/restablecer?token=${token}` },
      });
    });
  }
  return c.json({ ok: true, correo: await correoConfigurado() });
});

auth.post('/restablecer', async (c) => {
  const { token, nueva } = await cuerpo(c, z.object({ token: z.string().min(20).max(200), nueva: z.string().max(200) }));
  const problema = validarClaveNueva(nueva);
  if (problema) throw error(400, problema);
  await comoSistema(async (tx) => {
    const r = await una<{ usuario_id: string; empresa_id: string | null }>(tx, `
      update recuperaciones rc set usado = true from usuarios u
       where rc.token_hash = $1 and not rc.usado and rc.expira > now() and u.id = rc.usuario_id
       returning rc.usuario_id, u.empresa_id`, [sha256(token)]);
    if (!r) throw error(400, 'El enlace no es válido o ya venció. Solicita uno nuevo.');
    await tx.query('update usuarios set hash = $2, debe_cambiar = false, intentos_fallidos = 0, bloqueado_hasta = null where id = $1', [r.usuario_id, await hashClave(nueva)]);
    await tx.query('delete from sesiones where usuario_id = $1', [r.usuario_id]);
    await tx.query('update recuperaciones set usado = true where usuario_id = $1', [r.usuario_id]);
    await auditar(tx, c, { id: r.usuario_id, empresa_id: r.empresa_id }, 'restablecer_clave_correo', 'usuario', r.usuario_id);
  });
  return c.json({ ok: true });
});
