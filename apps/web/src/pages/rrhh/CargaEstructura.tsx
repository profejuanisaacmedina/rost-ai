import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { useState } from 'react';
import { Aviso, Boton, cn, Insignia, Modal } from '../../components/ui';
import { api } from '../../lib/api';
import { numero } from '../../lib/formato';

type FilaCarga = { fila: number; nombre: string; codigo: string; tipo: string; superior: string; accion: 'crear' | 'actualizar' | 'error'; errores: string[]; avisos: string[] };
type Resultado = { guardado: boolean; columnas: string[]; resumen: { crear: number; actualizar: number; con_errores: number }; filas: FilaCarga[] };

const leerArchivo = (f: File) => new Promise<string>((ok, mal) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = mal; r.readAsDataURL(f); });

const TEXTOS = {
  dependencias: {
    titulo: 'Cargar dependencias desde Excel', una: 'dependencia', varias: 'dependencias', superior: 'Depende de',
    ayuda: <>Columnas: <b>Nombre</b>, Código, Tipo, Depende de, Provincia, Distrito, Corregimiento, dirección, teléfonos, correos, coordenadas y geocerca.
      La hoja <b>Ubicaciones</b> de la plantilla trae los nombres de provincias, distritos y corregimientos.</>,
  },
  unidades: {
    titulo: 'Cargar organigrama desde Excel', una: 'unidad', varias: 'unidades', superior: 'Unidad superior',
    ayuda: <>Columnas: <b>Nombre</b>, Código, Tipo (Dirección, Departamento, Sección), <b>Unidad superior</b> (nombre o código) y las cédulas del responsable y de la secretaría.
      El orden de las filas no importa.</>,
  },
} as const;

/** Carga de dependencias u organigrama desde Excel: vista previa con errores por fila y luego la carga. */
export default function CargaEstructura({ entidad, abierto, alCerrar, alTerminar }: { entidad: 'dependencias' | 'unidades'; abierto: boolean; alCerrar: () => void; alTerminar: () => void }) {
  const t = TEXTOS[entidad];
  const [archivo, setArchivo] = useState<{ nombre: string; datos: string } | null>(null);
  const [res, setRes] = useState<Resultado | null>(null);
  const [error, setError] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  const [filtro, setFiltro] = useState<'todas' | 'error'>('todas');

  function cerrar() { setArchivo(null); setRes(null); setError(''); setFiltro('todas'); alCerrar(); }

  async function enviar(datos: string, confirmar: boolean) {
    setTrabajando(true); setError('');
    try {
      const r: Resultado = await api.post(`/carga-estructura/${entidad}/importar`, { archivo: datos, confirmar });
      setRes(r);
      setFiltro(r.resumen.con_errores && !confirmar ? 'error' : 'todas');
      if (confirmar) alTerminar();
    } catch (e) { setError((e as Error).message); }
    finally { setTrabajando(false); }
  }
  async function elegir(f?: File) {
    if (!f) return;
    if (f.size > 10_000_000) return setError('El archivo pesa más de 10 MB.');
    const datos = await leerArchivo(f);
    setArchivo({ nombre: f.name, datos }); setRes(null);
    await enviar(datos, false);
  }

  const r = res?.resumen;
  const validas = r ? r.crear + r.actualizar : 0;
  const filas = res?.filas.filter((f) => filtro === 'todas' || f.accion === 'error') ?? [];
  return (
    <Modal abierto={abierto} alCerrar={cerrar} titulo={t.titulo} ancho="xl">
      <div className="space-y-4">
        {!res?.guardado && (
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center">
            <FileSpreadsheet className="size-9 shrink-0 text-emerald-700" />
            <div className="flex-1 text-sm text-slate-600">
              <p>{t.ayuda}</p>
              <p className="mt-1 text-xs text-slate-500">Si ya existe (mismo código o, sin código, mismo nombre) se actualiza; si no, se crea. Antes de guardar verás qué pasará con cada fila.</p>
            </div>
            <div className="flex shrink-0 gap-2">
              <a href={`/api/carga-estructura/${entidad}/plantilla`}><Boton variante="secundario" tam="sm"><Download className="size-3.5" />Plantilla</Boton></a>
              <label className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-800', trabajando && 'pointer-events-none opacity-60')}>
                <Upload className="size-3.5" />{archivo ? 'Otro archivo' : 'Elegir archivo'}
                <input type="file" accept=".xlsx" className="hidden" disabled={trabajando} onChange={(e) => { elegir(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
            </div>
          </div>
        )}
        {trabajando && <p className="text-sm text-slate-500">{res ? 'Guardando…' : 'Revisando el archivo…'}</p>}
        {error && <Aviso>{error}</Aviso>}

        {res && r && (
          <>
            {res.guardado ? (
              <Aviso tipo="exito">
                <span className="inline-flex items-center gap-1.5 font-semibold"><CheckCircle2 className="size-4" />Carga terminada.</span>{' '}
                {numero(r.crear)} {t.varias} nuevas y {numero(r.actualizar)} actualizadas.
                {r.con_errores > 0 && ` ${numero(r.con_errores)} filas con errores no se cargaron.`}
              </Aviso>
            ) : (
              <div className="grid gap-3 sm:grid-cols-3">
                <Cifra titulo="Nuevas" valor={r.crear} color="text-emerald-700" />
                <Cifra titulo="Se actualizan" valor={r.actualizar} color="text-blue-700" />
                <Cifra titulo="Con errores (no se cargan)" valor={r.con_errores} color={r.con_errores ? 'text-rose-700' : 'text-slate-400'} />
              </div>
            )}
            <div className="flex items-center gap-2 text-sm">
              <span className="text-slate-500">Archivo: <b className="text-slate-700">{archivo?.nombre}</b> · {numero(res.filas.length)} filas</span>
              {r.con_errores > 0 && (
                <div className="ml-auto flex gap-1">
                  {(['error', 'todas'] as const).map((k) => (
                    <button key={k} onClick={() => setFiltro(k)} className={cn('rounded-md px-2.5 py-1 text-xs font-medium', filtro === k ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-100')}>
                      {k === 'error' ? 'Solo errores' : 'Todas'}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="max-h-[50vh] overflow-auto rounded-lg border border-slate-200">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr><th className="px-3 py-2">Fila</th><th className="px-3 py-2">Nombre</th><th className="px-3 py-2">Código</th><th className="px-3 py-2">Tipo</th>
                    <th className="px-3 py-2">{t.superior}</th><th className="px-3 py-2">Resultado</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filas.map((f) => (
                    <tr key={f.fila} className={f.accion === 'error' ? 'bg-rose-50/60' : undefined}>
                      <td className="px-3 py-2 text-slate-500">{f.fila}</td>
                      <td className="px-3 py-2 font-medium">{f.nombre || '—'}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-600">{f.codigo || '—'}</td>
                      <td className="px-3 py-2 text-slate-600">{f.tipo || '—'}</td>
                      <td className="px-3 py-2 text-slate-600">{f.superior || '—'}</td>
                      <td className="px-3 py-2">
                        {f.accion === 'error' ? <Insignia color="rojo">Error</Insignia> : f.accion === 'crear' ? <Insignia color="verde">{res.guardado ? 'Creada' : 'Nueva'}</Insignia> : <Insignia color="azul">{res.guardado ? 'Actualizada' : 'Actualizar'}</Insignia>}
                        {f.errores.map((x) => <p key={x} className="mt-1 text-xs text-rose-700">{x}</p>)}
                        {f.avisos.map((x) => <p key={x} className="mt-1 flex items-start gap-1 text-xs text-amber-700"><AlertTriangle className="mt-0.5 size-3 shrink-0" />{x}</p>)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end gap-2">
              {res.guardado ? <Boton onClick={cerrar}>Listo</Boton> : (
                <>
                  <Boton variante="secundario" onClick={cerrar}>Cancelar</Boton>
                  <Boton cargando={trabajando} disabled={!validas} onClick={() => enviar(archivo!.datos, true)}>
                    Cargar {numero(validas)} {validas === 1 ? t.una : t.varias}{r.con_errores ? ` (se omiten ${numero(r.con_errores)} con errores)` : ''}
                  </Boton>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

function Cifra({ titulo, valor, color }: { titulo: string; valor: number; color: string }) {
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <p className="text-xs text-slate-500">{titulo}</p>
      <p className={cn('text-2xl font-bold', color)}>{numero(valor)}</p>
    </div>
  );
}
