import { Droplet, Printer, Star } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { FotoProtegida } from '../../components/Compartidos';
import { LogoEmpresa } from '../../components/Layout';
import { Aviso, Boton, Cargando, Encabezado } from '../../components/ui';
import { api } from '../../lib/api';
import { fechaCorta } from '../../lib/formato';
import { Evaluaciones } from '../../components/Evaluaciones';

/** Carné digital: logo, foto, datos generales, tipo de sangre, alergias y QR para calificar la atención. */
export default function MiCarnet() {
  const [c, setC] = useState<any>(null);
  const [qr, setQr] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    api.get('/carnet/mio').then(async (x) => {
      setC(x);
      setQr(await QRCode.toDataURL(x.url_publica, { margin: 1, width: 360, errorCorrectionLevel: 'M', color: { dark: '#0f172a', light: '#ffffff' } }));
    }).catch((e) => setError(e.message));
  }, []);
  if (error) return <Aviso>{error}</Aviso>;
  if (!c) return <Cargando />;

  return (
    <>
      <Encabezado titulo="Mi carné digital" descripcion="Muéstralo para identificarte. Con el código QR, las personas que atiendes pueden calificar tu atención."
        acciones={<Boton variante="secundario" onClick={() => window.print()}><Printer className="size-4" />Imprimir o guardar PDF</Boton>} />
      <div className="grid items-start gap-8 lg:grid-cols-[380px_1fr]">
        {/* Carné (formato vertical, se imprime solo) */}
        <article className="carnet mx-auto w-full max-w-[380px] overflow-hidden rounded-3xl bg-white shadow-xl ring-1 ring-slate-200 print:shadow-none">
          <header className="flex items-center justify-between gap-3 bg-gradient-to-r from-blue-900 to-blue-700 px-5 py-4 text-white">
            <div className="min-w-0">
              <p className="truncate text-lg font-bold leading-tight">{c.empresa}</p>
              <p className="text-xs text-blue-100">Carné de identificación</p>
            </div>
            {c.tiene_logo ? <div className="rounded-lg bg-white p-1.5"><LogoEmpresa className="h-10 max-w-28 object-contain" /></div>
              : <img src="/marca/rostai-icono.webp" alt="" className="size-12 rounded-lg bg-white object-contain p-0.5" />}
          </header>
          <div className="flex flex-col items-center px-6 pb-6 pt-5">
            <FotoProtegida ruta={c.tiene_foto ? `/empleados/${c.id}/foto` : null} alt={`Foto de ${c.nombres}`} className="size-36 rounded-2xl ring-4 ring-blue-100" />
            {qr && <a href={c.url_publica} target="_blank" rel="noreferrer" title="Abrir la página pública"><img src={qr} alt="Código QR para calificar la atención" className="mt-3 size-36" /></a>}
            <p className="text-[11px] text-slate-500">Escanea para calificar mi atención</p>
            <h2 className="mt-3 text-center text-xl font-bold leading-tight text-slate-900">{c.nombres} {c.apellidos}</h2>
            <p className="text-center text-sm font-medium text-blue-800">{c.cargo ?? 'Colaborador'}</p>
            <dl className="mt-4 grid w-full grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <div><dt className="text-[11px] uppercase tracking-wide text-slate-400">Cédula</dt><dd className="font-medium">{c.cedula}</dd></div>
              <div><dt className="text-[11px] uppercase tracking-wide text-slate-400">Código</dt><dd className="font-medium">{c.codigo ?? '—'}</dd></div>
              <div className="col-span-2"><dt className="text-[11px] uppercase tracking-wide text-slate-400">Área</dt><dd className="font-medium">{[c.unidad, c.dependencia].filter(Boolean).join(' · ') || '—'}</dd></div>
              {c.fecha_ingreso && <div><dt className="text-[11px] uppercase tracking-wide text-slate-400">Ingreso</dt><dd className="font-medium">{fechaCorta(c.fecha_ingreso)}</dd></div>}
            </dl>
            <div className="mt-4 grid w-full grid-cols-[auto_1fr] items-start gap-3 rounded-xl bg-rose-50 p-3 text-sm">
              <div className="flex flex-col items-center rounded-lg bg-white px-3 py-1.5 ring-1 ring-rose-200">
                <Droplet className="size-4 text-rose-600" /><span className="text-lg font-bold text-rose-700">{c.tipo_sangre || '—'}</span>
              </div>
              <div><p className="text-[11px] font-semibold uppercase tracking-wide text-rose-700">Alergias</p><p className="text-slate-700">{c.alergias || 'Ninguna registrada'}</p></div>
            </div>
          </div>
        </article>

        <div className="no-imprimir space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="flex items-center gap-2 text-sm font-semibold text-slate-700"><Star className="size-4 text-amber-500" />Calificación de mi atención</p>
            <p className="mt-1 text-3xl font-semibold text-slate-900">{c.evaluaciones?.promedio ?? '—'} <span className="text-base font-normal text-slate-500">de 5 · {c.evaluaciones?.total ?? 0} evaluaciones</span></p>
          </div>
          <Aviso tipo="info">
            El código QR abre una página pública con tu nombre, cargo, área y foto, donde se puede calificar la atención.
            Tu tipo de sangre y alergias solo aparecen en este carné, no en la página pública. Si pierdes el carné, pide a RRHH un QR nuevo.
          </Aviso>
          <Evaluaciones empleadoId={c.id} propio />
        </div>
      </div>
    </>
  );
}
