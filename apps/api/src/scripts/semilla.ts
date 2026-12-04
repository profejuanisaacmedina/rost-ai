// Datos iniciales: superadministrador de la plataforma y una empresa de demostración.
// Muestra las contraseñas temporales UNA sola vez (se piden cambiar al entrar).
//   npm run db:semilla                       (correo del superadmin: admin@rostai.local)
//   npm run db:semilla -- tu@correo.com
import { claveTemporal, hashClave } from '../lib/auth.js';
import { comoSistema, pool, una } from '../lib/db.js';
import { inicializarEmpresa } from '../lib/feriados.js';

const emailSuper = (process.argv[2] || 'admin@rostai.local').toLowerCase();

async function main() {
  const claves: [string, string, string][] = [];
  await comoSistema(async (tx) => {
    if (!(await una(tx, "select 1 from usuarios where rol = 'superadmin'"))) {
      const clave = claveTemporal();
      await tx.query("insert into usuarios (email, nombre, hash, rol, debe_cambiar) values ($1, 'Superadministrador', $2, 'superadmin', true)",
        [emailSuper, await hashClave(clave)]);
      claves.push(['Superadministrador (plataforma)', emailSuper, clave]);
    }

    if (!(await una(tx, "select 1 from empresas where codigo = 'demo'"))) {
      const emp = await una<{ id: string }>(tx, `insert into empresas (codigo, nombre, razon_social, ruc, dv, sector)
        values ('demo', 'Empresa Demo', 'Empresa Demo, S.A.', '155555555-2-2026', '00', 'privado') returning id`);
      const id = emp!.id;
      await inicializarEmpresa(tx, id);
      const prov = await una<{ id: number }>(tx, "select id from provincias where pais = 'PA' and codigo = '08'");
      const sede = await una<{ id: string }>(tx, `insert into dependencias (empresa_id, tipo, codigo, nombre, provincia_id, lugar, edificio, telefonos, correos)
        values ($1, 'sede', 'SEDE-01', 'Sede principal', $2, 'Ciudad de Panamá', 'Edificio principal', '{"+507 200-0000"}', '{"rrhh@demo.com"}') returning id`,
        [id, prov?.id ?? null]);
      const dir = await una<{ id: string }>(tx, "insert into unidades (empresa_id, tipo, nombre) values ($1, 'direccion', 'Dirección Ejecutiva de Administración') returning id", [id]);
      await tx.query("insert into unidades (empresa_id, padre_id, tipo, nombre) values ($1, $2, 'departamento', 'Recursos Humanos'), ($1, $2, 'departamento', 'Tecnología')", [id, dir!.id]);
      void sede;

      const clave = claveTemporal();
      await tx.query("insert into usuarios (empresa_id, email, nombre, hash, rol, debe_cambiar) values ($1, 'admin@demo.com', 'Administrador Demo', $2, 'admin', true)",
        [id, await hashClave(clave)]);
      claves.push(['Administrador de "Empresa Demo"', 'admin@demo.com', clave]);
    }
  });

  if (!claves.length) console.log('Los datos iniciales ya existían. No se cambió nada.');
  else {
    console.log('\nCuentas creadas (anota las contraseñas: no se vuelven a mostrar; se pedirá cambiarlas al entrar):\n');
    for (const [que, email, clave] of claves) console.log(`  ${que}\n    correo: ${email}\n    contraseña temporal: ${clave}\n`);
  }
  await pool.end();
}

main().catch((e) => { console.error('Error:', e.message); process.exit(1); });
