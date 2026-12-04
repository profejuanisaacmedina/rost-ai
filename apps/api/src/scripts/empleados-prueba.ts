// Empleados de prueba: 10 personas ficticias repartidas en distintas unidades, con cargo, jornada,
// salario, cuenta y tipo de sangre, para probar asistencia, planilla, carné y documentos.
//   npm run semilla:prueba                 (empresa "demo")
//   npm run semilla:prueba -- mi-empresa
//   npm run semilla:prueba -- demo --borrar   (quita los empleados de prueba)
// Los datos son inventados: la cédula usa la serie 8-999-9xxxx y se marcan con datos.prueba = true.
import { cifrar } from '../lib/cifrado.js';
import { comoSistema, pool, una, varias } from '../lib/db.js';

const codigoEmpresa = (process.argv.slice(2).find((a) => !a.startsWith('--')) || 'demo').toLowerCase();
const borrar = process.argv.includes('--borrar');

const UNIDADES_EXTRA = ['Finanzas', 'Operaciones', 'Atención al Cliente'];
const PERSONAS = [
  { nombres: 'María Fernanda', apellidos: 'Castillo Ruiz', sexo: 'F', unidad: 'Recursos Humanos', cargo: 'Analista de Recursos Humanos', salario: 1350, sangre: 'O+', nac: '1990-03-14', ingreso: '2021-02-01' },
  { nombres: 'Carlos Alberto', apellidos: 'Pérez Batista', sexo: 'M', unidad: 'Recursos Humanos', cargo: 'Asistente de planilla', salario: 980, sangre: 'A+', nac: '1995-07-22', ingreso: '2023-05-15' },
  { nombres: 'Ana Lucía', apellidos: 'Rodríguez Vega', sexo: 'F', unidad: 'Tecnología', cargo: 'Desarrolladora de software', salario: 2100, sangre: 'B+', nac: '1992-11-03', ingreso: '2020-08-10' },
  { nombres: 'Luis Enrique', apellidos: 'González Herrera', sexo: 'M', unidad: 'Tecnología', cargo: 'Técnico de soporte', salario: 1100, sangre: 'O-', nac: '1998-01-29', ingreso: '2024-01-08' },
  { nombres: 'Gabriela', apellidos: 'Sánchez Morales', sexo: 'F', unidad: 'Finanzas', cargo: 'Contadora', salario: 1800, sangre: 'AB+', nac: '1988-05-17', ingreso: '2019-03-04' },
  { nombres: 'Jorge Iván', apellidos: 'Martínez Quintero', sexo: 'M', unidad: 'Finanzas', cargo: 'Auxiliar contable', salario: 950, sangre: 'A-', nac: '1997-09-09', ingreso: '2025-02-17' },
  { nombres: 'Rosa Elena', apellidos: 'Jiménez Ortega', sexo: 'F', unidad: 'Operaciones', cargo: 'Supervisora de operaciones', salario: 1600, sangre: 'O+', nac: '1985-12-01', ingreso: '2018-06-11' },
  { nombres: 'Pedro José', apellidos: 'Núñez Cedeño', sexo: 'M', unidad: 'Operaciones', cargo: 'Operador de logística', salario: 850, sangre: 'B-', nac: '1999-04-25', ingreso: '2024-09-02' },
  { nombres: 'Daniela', apellidos: 'Vargas Pinzón', sexo: 'F', unidad: 'Atención al Cliente', cargo: 'Recepcionista', salario: 800, sangre: 'O+', nac: '2000-08-13', ingreso: '2025-06-16' },
  { nombres: 'Ricardo Antonio', apellidos: 'Herrera Domínguez', sexo: 'M', unidad: 'Dirección Ejecutiva de Administración', cargo: 'Director administrativo', salario: 3500, sangre: 'A+', nac: '1978-02-20', ingreso: '2016-01-04', vip: true },
];

async function main() {
  await comoSistema(async (tx) => {
    const emp = await una<{ id: string }>(tx, 'select id from empresas where codigo = $1', [codigoEmpresa]);
    if (!emp) throw new Error(`No existe la empresa "${codigoEmpresa}".`);
    if (borrar) {
      const r = await tx.query("delete from empleados where empresa_id = $1 and datos->>'prueba' = 'true' and not exists (select 1 from planilla_empleados pe where pe.empleado_id = empleados.id)", [emp.id]);
      console.log(`Se quitaron ${r.rowCount} empleados de prueba (los que aparecen en planillas se conservan).`);
      return;
    }
    // Unidades: las que falten cuelgan de la primera dirección
    const dir = await una<{ id: string }>(tx, "select id from unidades where empresa_id = $1 and tipo = 'direccion' order by creado limit 1", [emp.id]);
    for (const n of UNIDADES_EXTRA) {
      if (!(await una(tx, 'select 1 from unidades where empresa_id = $1 and nombre = $2', [emp.id, n]))) {
        await tx.query("insert into unidades (empresa_id, padre_id, tipo, nombre) values ($1, $2, 'departamento', $3)", [emp.id, dir?.id ?? null, n]);
      }
    }
    const unidades = await varias<{ id: string; nombre: string }>(tx, 'select id, nombre from unidades where empresa_id = $1', [emp.id]);
    const deps = await varias<{ id: string }>(tx, 'select id from dependencias where empresa_id = $1 and activo order by creado', [emp.id]);
    const jornada = await una<{ id: string }>(tx, "select id from jornadas where empresa_id = $1 and activo order by (tipo = 'diurna') desc, creado limit 1", [emp.id]);
    const banco = await una<{ id: string }>(tx, "select id from entidades where empresa_id = $1 and tipo = 'banco' order by (nombre = 'Banco General') desc, nombre limit 1", [emp.id]);

    let nuevos = 0;
    for (const [i, p] of PERSONAS.entries()) {
      const cedula = `8-999-9${String(i + 1).padStart(4, '0')}`;
      if (await una(tx, 'select 1 from empleados where empresa_id = $1 and cedula = $2', [emp.id, cedula])) continue;
      let cargo = await una<{ id: string }>(tx, "select id from catalogo_items where empresa_id = $1 and tipo = 'cargo' and nombre = $2", [emp.id, p.cargo]);
      if (!cargo) cargo = await una(tx, "insert into catalogo_items (empresa_id, tipo, nombre) values ($1, 'cargo', $2) returning id", [emp.id, p.cargo]);
      const unidad = unidades.find((u) => u.nombre === p.unidad) ?? unidades[0];
      const correo = `${p.nombres.split(' ')[0]}.${p.apellidos.split(' ')[0]}`.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase() + '@prueba.rostai';
      const e = await una<{ id: string }>(tx, `
        insert into empleados (empresa_id, codigo, cedula, nombres, apellidos, sexo, fecha_nacimiento, correo, cargo, cargo_id, unidad_id, dependencia_id,
                               jornada_id, fecha_ingreso, estado, nacionalidad, estado_civil, seguro_social, vip, datos)
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'activo', 'Panameña', 'soltero', $15, $16, '{"prueba": true}') returning id`,
        [emp.id, `PRUEBA-${String(i + 1).padStart(2, '0')}`, cedula, p.nombres, p.apellidos, p.sexo, p.nac, correo, p.cargo, cargo!.id, unidad.id,
          deps[i % Math.max(1, deps.length)]?.id ?? null, jornada?.id ?? null, p.ingreso, `90-${String(800000 + i)}`, p.vip ?? false]);
      await tx.query('insert into empleado_salud (empleado_id, empresa_id, datos) values ($1, $2, $3)',
        [e!.id, emp.id, cifrar(JSON.stringify({ tipo_sangre: p.sangre, alergias: i % 3 === 0 ? 'Ninguna conocida' : '' }))]);
      await tx.query(`insert into empleado_pago (empleado_id, empresa_id, tipo_trabajador, tipo_salario, salario, frecuencia, forma_pago, banco_id, tipo_cuenta, cuenta)
        values ($1, $2, 'planilla', 'fijo', $3, 'quincenal', $4, $5, $6, $7)`,
        [e!.id, emp.id, p.salario, i === 8 ? 'cheque' : 'ach', i === 8 ? null : banco?.id ?? null, i === 8 ? null : 'ahorro', i === 8 ? null : cifrar(`0400000000${String(i + 1).padStart(2, '0')}`)]);
      nuevos++;
    }
    // Responsables de las unidades nuevas (para avisos de visitas y el organigrama)
    for (const [unidad, ced] of [['Finanzas', '8-999-90005'], ['Operaciones', '8-999-90007'], ['Atención al Cliente', '8-999-90009']]) {
      await tx.query(`update unidades u set responsable_id = coalesce(u.responsable_id, e.id) from empleados e
        where u.empresa_id = $1 and u.nombre = $2 and e.empresa_id = $1 and e.cedula = $3`, [emp.id, unidad, ced]);
    }
    console.log(`Empresa "${codigoEmpresa}": ${nuevos} empleados de prueba creados (${PERSONAS.length - nuevos} ya existían).`);
    console.log('Cédulas 8-999-90001 a 8-999-90010 · códigos PRUEBA-01 a PRUEBA-10 · salario quincenal; PRUEBA-09 cobra con cheque; PRUEBA-10 es VIP.');
    console.log('Para registrar su rostro y darles acceso, ábrelos en Empleados.');
  });
  await pool.end();
}

main().catch(async (e) => { console.error((e as Error).message); await pool.end(); process.exit(1); });
