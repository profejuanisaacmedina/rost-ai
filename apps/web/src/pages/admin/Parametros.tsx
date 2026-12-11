import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { SelectorPais } from '../../components/Telefono';
import { Aviso, Boton, Campo, Cargando, Encabezado, Entrada, Tarjeta } from '../../components/ui';
import { api } from '../../lib/api';
import { useSesion } from '../../lib/sesion';

const ZONAS = ['America/Panama', 'America/Bogota', 'America/Costa_Rica', 'America/Guatemala', 'America/El_Salvador', 'America/Tegucigalpa',
  'America/Managua', 'America/Mexico_City', 'America/Lima', 'America/Caracas', 'America/Santo_Domingo', 'America/Santiago',
  'America/Argentina/Buenos_Aires', 'America/New_York', 'Europe/Madrid'];

/** Parámetros laborales de la empresa: cambian entre países, por eso los define el administrador. */
export default function Parametros() {
  const { recargar } = useSesion();
  const [d, setD] = useState<any>(null);
  const [msg, setMsg] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null);
  useEffect(() => { api.get('/empresa/parametros').then(setD); }, []);
  if (!d) return <Cargando />;
  const n = (k: string) => ({ type: 'number', value: d[k], onChange: (e: { target: { value: string } }) => setD({ ...d, [k]: e.target.value }) });

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    const num = (k: string) => Number(d[k]);
    try {
      await api.put('/empresa/parametros', {
        vacaciones_dias: num('vacaciones_dias'), vacaciones_meses: num('vacaciones_meses'), incapacidad_dias_anuales: num('incapacidad_dias_anuales'), permisos_horas_anuales: num('permisos_horas_anuales'),
        fuero_maternidad_meses: num('fuero_maternidad_meses'), fuero_paternidad_meses: num('fuero_paternidad_meses'), fuero_sindical_meses: num('fuero_sindical_meses'),
        gravidez_prenatal_semanas: num('gravidez_prenatal_semanas'),
        gravidez_posnatal_semanas: num('gravidez_posnatal_semanas'), paternidad_dias: num('paternidad_dias'), paternidad_base_legal: d.paternidad_base_legal ?? '',
        pais: d.pais, zona_horaria: d.zona_horaria,
      });
      setMsg({ tipo: 'exito', texto: 'Parámetros guardados. Los saldos se recalculan con estos valores.' });
      recargar();
    } catch (err) { setMsg({ tipo: 'error', texto: (err as Error).message }); }
  }
  const porAnio = Math.round((Number(d.vacaciones_dias) * 12 / Number(d.vacaciones_meses || 1)) * 10) / 10;

  return (
    <>
      <Encabezado titulo="Parámetros laborales" descripcion="Valores que dependen del país y de la política de la empresa. Valídalos con Asesoría Legal." />
      <form onSubmit={guardar} className="space-y-6">
        <Tarjeta titulo="País y horario">
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo etiqueta="País de la empresa" ayuda="Se usa como país predeterminado de teléfonos y residencia."><SelectorPais valor={d.pais} onChange={(p) => setD({ ...d, pais: p })} /></Campo>
            <Campo etiqueta="Zona horaria" ayuda="La hora de las marcaciones siempre la pone el servidor en esta zona.">
              <select value={d.zona_horaria} onChange={(e) => setD({ ...d, zona_horaria: e.target.value })} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                {[...new Set([d.zona_horaria, ...ZONAS])].map((z) => <option key={z} value={z}>{z}</option>)}
              </select>
            </Campo>
          </div>
        </Tarjeta>
        <Tarjeta titulo="Vacaciones">
          <div className="grid gap-4 sm:grid-cols-3">
            <Campo etiqueta="Días de vacaciones"><Entrada {...n('vacaciones_dias')} min={0} max={60} step="0.5" required /></Campo>
            <Campo etiqueta="Por cada (meses trabajados)"><Entrada {...n('vacaciones_meses')} min={1} max={24} required /></Campo>
            <div className="flex items-end pb-2 text-sm text-slate-600">Equivale a <b className="mx-1">{porAnio}</b> días por año.</div>
          </div>
          <p className="mt-2 text-xs text-slate-500">Ejemplos: Panamá 30 días por cada 11 meses · Colombia 15 días hábiles por cada 12 meses · Costa Rica 14 días por cada 12 meses (50 semanas). Valor inicial: {d.predeterminados.vacaciones_dias} por cada {d.predeterminados.vacaciones_meses}.</p>
        </Tarjeta>
        <Tarjeta titulo="Permisos y tardanzas">
          <div className="grid gap-4 sm:grid-cols-3">
            <Campo etiqueta="Horas por año"><Entrada {...n('permisos_horas_anuales')} min={0} max={2000} step="0.5" required /></Campo>
            <div className="flex items-end pb-2 text-sm text-slate-600 sm:col-span-2">Equivale a <b className="mx-1">{Math.round((Number(d.permisos_horas_anuales) / 8) * 100) / 100}</b> días de 8 horas. Se reinician cada 1 de enero.</div>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Se descuentan los permisos y las tardanzas justificadas que RRHH aplica al saldo; si una tardanza se marca para descuento en nómina, no toca el saldo.
            Valor inicial: {d.predeterminados.permisos_horas_anuales} horas (18 días de 8 horas). Validar con Asesoría Legal y el reglamento interno.
          </p>
        </Tarjeta>
        <Tarjeta titulo="Salud: enfermedad, gravidez y paternidad">
          <div className="space-y-5">
            <div>
              <p className="mb-2 text-sm font-semibold text-slate-800">Licencia por enfermedad (incapacidad común)</p>
              <div className="grid gap-4 sm:grid-cols-3">
                <Campo etiqueta="Días por año"><Entrada {...n('incapacidad_dias_anuales')} min={0} max={365} required /></Campo>
                <div className="flex items-end pb-2 text-sm text-slate-600 sm:col-span-2">Se reinician cada 1 de enero: los días no usados no se acumulan.</div>
              </div>
              <p className="mt-1 text-xs text-slate-500">Panamá: 18 días por año calendario por enfermedad; validar con Asesoría Legal. Se descuentan al aplicar la solicitud de "Licencia por enfermedad".</p>
            </div>
            <div>
              <p className="mb-2 text-sm font-semibold text-slate-800">Incapacidad por gravidez (maternidad)</p>
              <div className="grid gap-4 sm:grid-cols-3">
                <Campo etiqueta="Semanas antes del parto"><Entrada {...n('gravidez_prenatal_semanas')} min={0} max={52} required /></Campo>
                <Campo etiqueta="Semanas después del parto"><Entrada {...n('gravidez_posnatal_semanas')} min={0} max={52} required /></Campo>
                <div className="flex items-end pb-2 text-sm text-slate-600">Total: <b className="mx-1">{(Number(d.gravidez_prenatal_semanas) + Number(d.gravidez_posnatal_semanas)) * 7}</b> días ({Number(d.gravidez_prenatal_semanas) + Number(d.gravidez_posnatal_semanas)} semanas).</div>
              </div>
              <p className="mt-1 text-xs text-slate-500">Panamá: 14 semanas (6 antes y 8 después del parto), Código de Trabajo, art. 107. Se aplica como límite de la solicitud "Incapacidad por gravidez".</p>
            </div>
            <div>
              <p className="mb-2 text-sm font-semibold text-slate-800">Licencia o incapacidad por paternidad</p>
              <div className="grid gap-4 sm:grid-cols-3">
                <Campo etiqueta="Días" ayuda="0 = sin licencia"><Entrada {...n('paternidad_dias')} min={0} max={120} required /></Campo>
                <Campo etiqueta="Ley o base legal" className="sm:col-span-2">
                  <Entrada value={d.paternidad_base_legal ?? ''} onChange={(e) => setD({ ...d, paternidad_base_legal: e.target.value })} placeholder="Ej.: Ley 27 de 2017 o la ley vigente" />
                </Campo>
              </div>
              <p className="mt-1 text-xs text-slate-500">La Ley 27 de 2017 otorga 3 días hábiles. Si una ley más reciente amplía este derecho, indica aquí los días y el número de ley: se aplica como límite de la solicitud "Licencia de paternidad".</p>
            </div>
          </div>
        </Tarjeta>
        <Tarjeta titulo="Duración de los fueros (meses)">
          <div className="grid gap-4 sm:grid-cols-3">
            <Campo etiqueta="Maternidad (tras el reintegro)"><Entrada {...n('fuero_maternidad_meses')} min={0} max={60} required /></Campo>
            <Campo etiqueta="Paternidad" ayuda="0 = sin fuero"><Entrada {...n('fuero_paternidad_meses')} min={0} max={60} required /></Campo>
            <Campo etiqueta="Sindical"><Entrada {...n('fuero_sindical_meses')} min={0} max={60} required /></Campo>
          </div>
          <p className="mt-2 text-xs text-slate-500">Al registrar un fuero en el expediente, la fecha final se propone con estos valores.</p>
        </Tarjeta>
        <Aviso tipo="info">
          Los días u horas permitidos para <b>permisos, duelo, maternidad, paternidad, licencias y misiones</b> se definen en cada tipo de solicitud:{' '}
          <Link to="/rrhh/procesos" className="font-medium underline">Procesos y flujos</Link> → Editar → Límite.
        </Aviso>
        {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
        <Boton>Guardar parámetros</Boton>
      </form>
    </>
  );
}
