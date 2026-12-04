import { FileSpreadsheet, Plus, Wallet } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { dinero, NOMBRE_ESTADO, NOMBRE_FRECUENCIA, NOMBRE_TIPO_PLANILLA } from '../../components/Planilla';
import { Aviso, Boton, Campo, Cargando, Encabezado, Entrada, Insignia, Modal, Selector, Tabla, Tarjeta, Td } from '../../components/ui';
import { api, descargar } from '../../lib/api';
import { fechaCorta, hoyISO } from '../../lib/formato';
import { useSesion } from '../../lib/sesion';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const ultimoDia = (a: number, m: number) => new Date(a, m + 1, 0).getDate();
const iso = (a: number, m: number, d: number) => `${a}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Fechas sugeridas: la quincena o el mes en curso, o la partida del décimo que toca. */
function sugerir(tipo: string, frecuencia: string) {
  const h = new Date(); const a = h.getFullYear(), m = h.getMonth(), d = h.getDate();
  if (tipo === 'decimo') {
    // Partidas: 16 dic–15 abr (pago 15 abr), 16 abr–15 ago (15 ago), 16 ago–15 dic (15 dic)
    const partidas = [[iso(a - 1, 11, 16), iso(a, 3, 15), 'primera'], [iso(a, 3, 16), iso(a, 7, 15), 'segunda'], [iso(a, 7, 16), iso(a, 11, 15), 'tercera']];
    const hoy = iso(a, m, d);
    const p = partidas.find(([, hasta]) => hoy <= hasta) ?? [iso(a, 11, 16), iso(a + 1, 3, 15), 'primera'];
    return { desde: p[0], hasta: p[1], fecha_pago: p[1], descripcion: `Décimo tercer mes, ${p[2]} partida ${p[1].slice(0, 4)}` };
  }
  if (frecuencia === 'mensual') return { desde: iso(a, m, 1), hasta: iso(a, m, ultimoDia(a, m)), fecha_pago: iso(a, m, ultimoDia(a, m)), descripcion: `Planilla de ${MESES[m]} ${a}` };
  if (frecuencia === 'quincenal') {
    return d <= 15
      ? { desde: iso(a, m, 1), hasta: iso(a, m, 15), fecha_pago: iso(a, m, 15), descripcion: `Primera quincena de ${MESES[m]} ${a}` }
      : { desde: iso(a, m, 16), hasta: iso(a, m, ultimoDia(a, m)), fecha_pago: iso(a, m, ultimoDia(a, m)), descripcion: `Segunda quincena de ${MESES[m]} ${a}` };
  }
  const lunes = new Date(h); lunes.setDate(d - ((h.getDay() + 6) % 7));
  const dom = new Date(lunes); dom.setDate(lunes.getDate() + 6);
  return { desde: hoyISO(lunes), hasta: hoyISO(dom), fecha_pago: hoyISO(dom), descripcion: `Semana del ${fechaCorta(hoyISO(lunes))}` };
}

export default function Planillas() {
  const { puede } = useSesion();
  const [filas, setFilas] = useState<any[] | null>(null);
  const [nueva, setNueva] = useState(false);
  const [sipe, setSipe] = useState(false);
  useEffect(() => { api.get('/planilla/planillas').then(setFilas); }, []);
  if (!filas) return <Cargando />;
  return (
    <>
      <Encabezado titulo="Planillas" descripcion="Cálculo de salarios, horas extra, descuentos de ley y automáticos, décimo tercer mes y pagos."
        acciones={<>
          <Boton variante="secundario" onClick={() => setSipe(true)}><FileSpreadsheet className="size-4" />Archivo SIPE (CSS)</Boton>
          {puede('planilla.gestionar') && <Boton onClick={() => setNueva(true)}><Plus className="size-4" />Nueva planilla</Boton>}
        </>} />
      <Tarjeta>
        <Tabla columnas={['Planilla', 'Período', 'Pago', 'Estado', 'Personas', 'Ingresos', 'Neto', 'Aporte patronal']} vacio={!filas.length}>
          {filas.map((p) => (
            <tr key={p.id} className="hover:bg-slate-50">
              <Td><Link to={`/planilla/planillas/${p.id}`} className="font-medium text-blue-800 hover:underline">{p.descripcion}</Link>
                <span className="block text-xs text-slate-500">{NOMBRE_TIPO_PLANILLA[p.tipo]} · {NOMBRE_FRECUENCIA[p.frecuencia]}</span></Td>
              <Td className="text-xs">{fechaCorta(p.desde)} – {fechaCorta(p.hasta)}</Td>
              <Td className="text-xs">{fechaCorta(p.fecha_pago)}</Td>
              <Td><Insignia color={NOMBRE_ESTADO[p.estado][1]}>{NOMBRE_ESTADO[p.estado][0]}</Insignia></Td>
              <Td>{p.empleados}</Td>
              <Td className="tabular-nums">{dinero(p.ingresos)}</Td>
              <Td className="font-medium tabular-nums">{dinero(p.neto)}</Td>
              <Td className="tabular-nums text-slate-500">{dinero(p.patronal)}</Td>
            </tr>
          ))}
        </Tabla>
      </Tarjeta>
      {!filas.length && (
        <div className="mt-4"><Aviso tipo="info">
          Antes de la primera planilla: registra el salario y la forma de pago de cada persona (Empleados → pestaña <b>Pago</b>), confirma la ruta ACH de tu banco
          en <Link to="/planilla/entidades" className="underline">Entidades</Link> y revisa las tasas en <Link to="/planilla/configuracion" className="underline">Configuración</Link>.
        </Aviso></div>
      )}
      {nueva && <NuevaPlanilla alCerrar={() => setNueva(false)} />}
      {sipe && <ArchivoSipe alCerrar={() => setSipe(false)} />}
    </>
  );
}

function NuevaPlanilla({ alCerrar }: { alCerrar: () => void }) {
  const nav = useNavigate();
  const [d, setD] = useState({ tipo: 'regular', frecuencia: 'quincenal', ...sugerir('regular', 'quincenal') });
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const cambiar = (tipo: string, frecuencia: string) => setD({ tipo, frecuencia, ...sugerir(tipo, frecuencia) });
  async function enviar(e: FormEvent) {
    e.preventDefault(); setEnviando(true); setError('');
    try { const r = await api.post('/planilla/planillas', d); nav(`/planilla/planillas/${r.id}`); }
    catch (err) { setError((err as Error).message); setEnviando(false); }
  }
  return (
    <Modal abierto titulo="Nueva planilla" alCerrar={alCerrar}>
      <form onSubmit={enviar} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Tipo">
            <Selector value={d.tipo} onChange={(e) => cambiar(e.target.value, e.target.value === 'decimo' ? 'mensual' : d.frecuencia)}>
              <option value="regular">Regular</option><option value="decimo">Décimo tercer mes</option><option value="especial">Especial (ajustes, bonos)</option>
            </Selector>
          </Campo>
          {d.tipo !== 'decimo' && (
            <Campo etiqueta="Frecuencia">
              <Selector value={d.frecuencia} onChange={(e) => cambiar(d.tipo, e.target.value)}>
                <option value="quincenal">Quincenal</option><option value="mensual">Mensual</option><option value="semanal">Semanal</option>
              </Selector>
            </Campo>
          )}
          <Campo etiqueta="Desde"><Entrada type="date" required value={d.desde} onChange={(e) => setD({ ...d, desde: e.target.value })} /></Campo>
          <Campo etiqueta="Hasta"><Entrada type="date" required value={d.hasta} onChange={(e) => setD({ ...d, hasta: e.target.value })} /></Campo>
          <Campo etiqueta="Fecha de pago"><Entrada type="date" required value={d.fecha_pago} onChange={(e) => setD({ ...d, fecha_pago: e.target.value })} /></Campo>
        </div>
        <Campo etiqueta="Descripción"><Entrada required value={d.descripcion} onChange={(e) => setD({ ...d, descripcion: e.target.value })} /></Campo>
        <Aviso tipo="info">
          {d.tipo === 'regular' && <>Se incluye a todas las personas activas con salario y frecuencia <b>{d.frecuencia}</b>. Luego podrás agregar horas extra, bonos, vales y descuentos.</>}
          {d.tipo === 'decimo' && <>Se calcula 1/12 de lo devengado (base de Seguro Social) en las planillas aprobadas del período. Solo trabajadores de planilla; de los descuentos automáticos solo se aplican las pensiones alimenticias.</>}
          {d.tipo === 'especial' && <>Empieza vacía: agrega a las personas y sus montos (bonificaciones, ajustes, pagos atrasados).</>}
        </Aviso>
        {error && <Aviso>{error}</Aviso>}
        <Boton cargando={enviando}><Wallet className="size-4" />Crear y calcular</Boton>
      </form>
    </Modal>
  );
}

/** Archivo .xlsx para la carga masiva de la planilla en el SIPE de la Caja de Seguro Social (25 columnas, A a Y). */
function ArchivoSipe({ alCerrar }: { alCerrar: () => void }) {
  const [mes, setMes] = useState(() => hoyISO().slice(0, 7));
  const [error, setError] = useState('');
  return (
    <Modal abierto titulo="Archivo SIPE (Caja de Seguro Social)" alCerrar={alCerrar}>
      <div className="space-y-4">
        <Campo etiqueta="Mes" ayuda="Se suman las planillas aprobadas o pagadas cuya fecha de pago cae en ese mes.">
          <Entrada type="month" value={mes} onChange={(e) => setMes(e.target.value)} />
        </Campo>
        <Aviso tipo="info">
          Columnas A a Y: tipo y número de documento, Seguro Social, nombre, apellido, sueldo, horas extras, ISR, décimo, vacaciones, comisiones,
          bonificaciones, combustible, dieta, salario en especie, viáticos, gasto de representación (y su ISR y décimo), primas, dividendo,
          participación, gratificación, preaviso e indemnización. Cada concepto indica su columna en Configuración → Conceptos.
        </Aviso>
        {error && <Aviso>{error}</Aviso>}
        <Boton onClick={() => descargar(`/planilla/sipe?mes=${mes}`).then(alCerrar).catch((e) => setError(e.message))}><FileSpreadsheet className="size-4" />Descargar .xlsx</Boton>
      </div>
    </Modal>
  );
}
