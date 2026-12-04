import { Building2, Camera, Crosshair, FileSpreadsheet, Mail, MapPin, Pencil, Phone, Plus, Users } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { FotoProtegida, Mapa, UbicacionCampos } from '../../components/Compartidos';
import { Aviso, Boton, Campo, Cargando, Casilla, Encabezado, Entrada, Indicador, Insignia, Modal, Selector } from '../../components/ui';
import { api, imagenComoDataUrl, ubicacion } from '../../lib/api';
import { useSesion } from '../../lib/sesion';
import CargaEstructura from './CargaEstructura';

const TIPOS: Record<string, string> = { sede: 'Sede', sucursal: 'Sucursal', instalacion: 'Instalación', oficina: 'Oficina', otro: 'Otro' };

export default function Dependencias() {
  const { puede } = useSesion();
  const [filas, setFilas] = useState<any[] | null>(null);
  const [editando, setEditando] = useState<any | null>(null);
  const [version, setVersion] = useState(0);
  const [cargando, setCargando] = useState(false);
  const cargar = () => api.get('/estructura/dependencias').then(setFilas);
  useEffect(() => { cargar(); }, []);
  if (!filas) return <Cargando />;
  const total = filas.reduce((s, d) => s + d.trabajadores, 0);

  return (
    <>
      <Encabezado titulo="Dependencias" descripcion="Sedes, sucursales e instalaciones con su ubicación, contactos y geocerca."
        acciones={puede('estructura.gestionar') && <>
          <Boton variante="secundario" onClick={() => setCargando(true)}><FileSpreadsheet className="size-4" />Cargar desde Excel</Boton>
          <Boton onClick={() => setEditando({})}><Plus className="size-4" />Nueva dependencia</Boton>
        </>} />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Indicador titulo="Dependencias activas" valor={filas.filter((d) => d.activo).length} icono={<Building2 className="size-5" />} />
        <Indicador titulo="Trabajadores asignados" valor={total} color="emerald" icono={<Users className="size-5" />} />
        <Indicador titulo="Con geocerca" valor={filas.filter((d) => d.geocerca_activa).length} color="amber" icono={<MapPin className="size-5" />} />
        <Indicador titulo="Promedio por dependencia" valor={filas.length ? Math.round(total / filas.length) : 0} color="slate" icono={<Users className="size-5" />} />
      </div>
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {filas.map((d) => (
          <article key={d.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <FotoProtegida key={`${d.id}${version}`} ruta={d.tiene_foto ? `/estructura/dependencias/${d.id}/foto` : null} alt={d.nombre} className="h-36 w-full" />
            <div className="space-y-2 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-slate-900">{d.nombre}</h3>
                  <p className="text-xs text-slate-500">{TIPOS[d.tipo]}{d.codigo ? ` · ${d.codigo}` : ''}{d.padre ? ` · de ${d.padre}` : ''}</p>
                </div>
                {!d.activo ? <Insignia>Inactiva</Insignia> : d.geocerca_activa && <Insignia color="ambar">Geocerca {d.radio_m} m</Insignia>}
              </div>
              <p className="text-sm text-slate-600">{[d.edificio, d.piso && `Piso ${d.piso}`, d.local && `Local ${d.local}`, d.lugar, d.corregimiento, d.distrito, d.provincia].filter(Boolean).join(', ') || 'Sin ubicación'}</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                {d.telefonos?.[0] && <span className="inline-flex items-center gap-1"><Phone className="size-3" />{d.telefonos[0]}</span>}
                {d.correos?.[0] && <span className="inline-flex items-center gap-1"><Mail className="size-3" />{d.correos[0]}</span>}
              </div>
              <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-800"><Users className="size-4" />{d.trabajadores} trabajadores</span>
                {puede('estructura.gestionar') && <Boton tam="sm" variante="fantasma" onClick={() => setEditando(d)}><Pencil className="size-3.5" />Editar</Boton>}
              </div>
            </div>
          </article>
        ))}
      </div>
      <CargaEstructura entidad="dependencias" abierto={cargando} alCerrar={() => setCargando(false)} alTerminar={cargar} />
      {editando && <FormDependencia dep={editando} todas={filas} alCerrar={(ok) => { setEditando(null); if (ok) { cargar(); setVersion((v) => v + 1); } }} />}
    </>
  );
}

function FormDependencia({ dep, todas, alCerrar }: { dep: any; todas: any[]; alCerrar: (ok: boolean) => void }) {
  const nueva = !dep.id;
  const [d, setD] = useState({
    tipo: dep.tipo ?? 'sede', codigo: dep.codigo ?? '', nombre: dep.nombre ?? '', padre_id: dep.padre_id ?? '',
    provincia_id: dep.provincia_id ?? null, distrito_id: dep.distrito_id ?? null, corregimiento_id: dep.corregimiento_id ?? null,
    lugar: dep.lugar ?? '', edificio: dep.edificio ?? '', piso: dep.piso ?? '', local: dep.local ?? '', direccion: dep.direccion ?? '',
    lat: dep.lat ?? '', lng: dep.lng ?? '', geocerca_activa: dep.geocerca_activa ?? false, radio_m: dep.radio_m ?? 200,
    telefonos: (dep.telefonos ?? []).join(', '), correos: (dep.correos ?? []).join(', '), ruc: dep.ruc ?? '', razon_comercial: dep.razon_comercial ?? '',
    activo: dep.activo ?? true,
  });
  const [foto, setFoto] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const set = (k: keyof typeof d) => (e: { target: { value: string } }) => setD({ ...d, [k]: e.target.value });
  const lista = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true); setError('');
    const datos = {
      ...d, padre_id: d.padre_id || null, codigo: d.codigo || null,
      lat: d.lat === '' ? null : Number(d.lat), lng: d.lng === '' ? null : Number(d.lng), radio_m: Number(d.radio_m),
      telefonos: lista(d.telefonos), correos: lista(d.correos),
    };
    try {
      const id = nueva ? (await api.post('/estructura/dependencias', datos)).id : (await api.put(`/estructura/dependencias/${dep.id}`, datos), dep.id);
      if (foto) await api.post(`/estructura/dependencias/${id}/foto`, { foto: await imagenComoDataUrl(foto, 1400) });
      alCerrar(true);
    } catch (err) { setError((err as Error).message); }
    finally { setEnviando(false); }
  }

  async function aqui() {
    const p = await ubicacion();
    if (p) setD({ ...d, lat: p.lat.toFixed(6), lng: p.lng.toFixed(6) });
    else setError('No se pudo obtener la ubicación de este dispositivo.');
  }

  return (
    <Modal abierto ancho="xl" titulo={nueva ? 'Nueva dependencia' : `Editar ${dep.nombre}`} alCerrar={() => alCerrar(false)}>
      <form onSubmit={enviar} className="space-y-6">
        <section className="grid gap-4 sm:grid-cols-4">
          <Campo etiqueta="Nombre" className="sm:col-span-2"><Entrada required value={d.nombre} onChange={set('nombre')} /></Campo>
          <Campo etiqueta="Tipo"><Selector value={d.tipo} onChange={set('tipo')}>{Object.entries(TIPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selector></Campo>
          <Campo etiqueta="Código"><Entrada value={d.codigo} onChange={set('codigo')} /></Campo>
          <Campo etiqueta="Depende de" className="sm:col-span-2">
            <Selector value={d.padre_id} onChange={set('padre_id')}><option value="">— (principal)</option>{todas.filter((x) => x.id !== dep.id).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</Selector>
          </Campo>
          <Campo etiqueta="RUC"><Entrada value={d.ruc} onChange={set('ruc')} /></Campo>
          <Campo etiqueta="Razón comercial"><Entrada value={d.razon_comercial} onChange={set('razon_comercial')} /></Campo>
        </section>
        <section>
          <h4 className="mb-3 text-sm font-semibold text-slate-800">Ubicación</h4>
          <div className="grid gap-4 sm:grid-cols-3">
            <UbicacionCampos valor={d} onChange={(v) => setD({ ...d, ...v })} />
            <Campo etiqueta="Lugar, barriada o calle"><Entrada value={d.lugar} onChange={set('lugar')} /></Campo>
            <Campo etiqueta="Edificio"><Entrada value={d.edificio} onChange={set('edificio')} /></Campo>
            <div className="grid grid-cols-2 gap-3">
              <Campo etiqueta="Piso"><Entrada value={d.piso} onChange={set('piso')} /></Campo>
              <Campo etiqueta="Local / oficina"><Entrada value={d.local} onChange={set('local')} /></Campo>
            </div>
            <Campo etiqueta="Referencias" className="sm:col-span-3"><Entrada value={d.direccion} onChange={set('direccion')} /></Campo>
          </div>
        </section>
        <section>
          <h4 className="mb-3 text-sm font-semibold text-slate-800">Coordenadas y geocerca</h4>
          <div className="grid gap-4 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
            <Campo etiqueta="Latitud"><Entrada type="number" step="any" value={d.lat} onChange={set('lat')} /></Campo>
            <Campo etiqueta="Longitud"><Entrada type="number" step="any" value={d.lng} onChange={set('lng')} /></Campo>
            <Campo etiqueta="Radio permitido (m)"><Entrada type="number" min={20} max={5000} value={d.radio_m} onChange={set('radio_m')} /></Campo>
            <Boton type="button" variante="secundario" onClick={aqui}><Crosshair className="size-4" />Usar mi ubicación</Boton>
          </div>
          <div className="mt-3"><Casilla etiqueta="Exigir que los empleados de esta dependencia marquen dentro del radio" checked={d.geocerca_activa} onChange={(v) => setD({ ...d, geocerca_activa: v })} /></div>
          {d.lat !== '' && d.lng !== '' && !Number.isNaN(Number(d.lat)) && <div className="mt-3"><Mapa lat={Number(d.lat)} lng={Number(d.lng)} alto={220} /></div>}
        </section>
        <section className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Teléfonos" ayuda="Separados por coma"><Entrada value={d.telefonos} onChange={set('telefonos')} /></Campo>
          <Campo etiqueta="Correos de contacto" ayuda="Separados por coma"><Entrada value={d.correos} onChange={set('correos')} /></Campo>
          <Campo etiqueta="Foto del lugar">
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50">
              <Camera className="size-4" />{foto ? foto.name : 'Elegir imagen (JPG o PNG)'}
              <input type="file" accept="image/jpeg,image/png" className="hidden" onChange={(e) => setFoto(e.target.files?.[0] ?? null)} />
            </label>
          </Campo>
          <div className="flex items-end pb-2"><Casilla etiqueta="Dependencia activa" checked={d.activo} onChange={(v) => setD({ ...d, activo: v })} /></div>
        </section>
        {error && <Aviso>{error}</Aviso>}
        <div className="flex gap-2">
          <Boton cargando={enviando}>{nueva ? 'Crear dependencia' : 'Guardar cambios'}</Boton>
          <Boton type="button" variante="secundario" onClick={() => alCerrar(false)}>Cancelar</Boton>
        </div>
      </form>
    </Modal>
  );
}
