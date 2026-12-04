// Notificaciones dentro de la aplicación (campana) y, si hay correo configurado, también por correo.
import { varias, type Tx } from './db.js';
import { avisar, URL_APP } from './correo.js';

export interface Aviso { titulo: string; texto?: string; enlace?: string; correo?: boolean }

/** Notifica a usuarios de la empresa actual (por id de usuario). Devuelve a cuántos llegó. */
export async function notificar(tx: Tx, usuarioIds: string[], a: Aviso): Promise<number> {
  const ids = [...new Set(usuarioIds.filter(Boolean))];
  if (!ids.length) return 0;
  const destinos = await varias<{ id: string; email: string; nombre: string }>(tx, 'select id, email, nombre from usuarios where id = any($1) and activo', [ids]);
  for (const d of destinos) {
    await tx.query('insert into notificaciones (empresa_id, usuario_id, titulo, texto, enlace) values (app_empresa(), $1, $2, $3, $4)',
      [d.id, a.titulo.slice(0, 200), a.texto?.slice(0, 1000) ?? null, a.enlace ?? null]);
    if (a.correo && !d.email.endsWith('.rostai')) {
      avisar({ para: d.email, asunto: a.titulo, titulo: `Hola, ${d.nombre}`, parrafos: [a.titulo, ...(a.texto ? [a.texto] : [])],
        boton: a.enlace ? { texto: 'Abrir en Rost-AI', url: `${URL_APP}${a.enlace}` } : undefined });
    }
  }
  return destinos.length;
}

/** Usuarios vinculados a una lista de empleados. */
export async function usuariosDeEmpleados(tx: Tx, empleadoIds: (string | null | undefined)[]): Promise<string[]> {
  const ids = empleadoIds.filter(Boolean) as string[];
  if (!ids.length) return [];
  return (await varias<{ id: string }>(tx, 'select id from usuarios where empleado_id = any($1) and activo', [ids])).map((x) => x.id);
}
