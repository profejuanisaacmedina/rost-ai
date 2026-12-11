// Página pública del código QR de un documento firmado: confirma quién lo firmó, cuándo y si el archivo es el original.
import { FileSearch, Loader2, ShieldAlert, ShieldCheck, ShieldX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PiePagina } from '../components/ui';

const fechaHora = (s: string) => new Date(s).toLocaleString('es-PA', { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' });

async function sha256(archivo: File): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', await archivo.arrayBuffer());
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export default function Verificar() {
  const codigo = decodeURIComponent(window.location.pathname.split('/')[2] ?? '');
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState('');
  const [archivo, setArchivo] = useState<{ nombre: string; igual: boolean } | null>(null);
  useEffect(() => {
    fetch(`/api/publico/firma/${encodeURIComponent(codigo)}`)
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? 'No se pudo verificar.'); setD(j); })
      .catch((e) => setError(e.message));
  }, [codigo]);

  async function comparar(f: File | undefined) {
    if (!f || !d) return;
    setArchivo({ nombre: f.name, igual: (await sha256(f)) === d.huella });
  }

  const anulado = !!d?.anulado;
  return (
    <div className="flex min-h-full flex-col bg-gradient-to-b from-[#3b46f1] to-[#1d1fa6] px-4 pt-8">
      <div className="mx-auto w-full max-w-lg overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex items-center gap-3 border-b border-slate-100 px-6 py-4">
          <img src="/marca/rostai-icono.webp" alt="" className="size-10 object-contain" />
          <div><p className="font-semibold text-slate-900">Verificación de documento</p><p className="text-xs text-slate-500">Código {codigo}</p></div>
        </div>
        {error ? (
          <div className="flex flex-col items-center gap-3 p-8 text-center">
            <ShieldX className="size-14 text-rose-600" />
            <p className="text-lg font-semibold text-slate-900">No verificado</p>
            <p className="text-slate-600">{error}</p>
            <p className="text-xs text-slate-500">Revisa que el código coincida con el impreso en el documento.</p>
          </div>
        ) : !d ? <div className="grid h-60 place-items-center"><Loader2 className="size-7 animate-spin text-blue-700" /></div> : (
          <div className="space-y-5 p-6">
            <div className={`flex items-start gap-3 rounded-xl p-4 ${anulado ? 'bg-rose-50' : 'bg-emerald-50'}`}>
              {anulado ? <ShieldAlert className="size-8 shrink-0 text-rose-600" /> : <ShieldCheck className="size-8 shrink-0 text-emerald-600" />}
              <div>
                <p className={`text-lg font-semibold ${anulado ? 'text-rose-800' : 'text-emerald-800'}`}>{anulado ? 'Documento anulado' : 'Documento auténtico'}</p>
                <p className="text-sm text-slate-700">{anulado
                  ? `Este documento ya no es válido desde el ${fechaHora(d.anulado)}${d.motivo_anulacion ? `: ${d.motivo_anulacion}` : ''}.`
                  : `Fue emitido y firmado ${d.tipo === 'digital' ? 'digitalmente ' : ''}en Rost-AI por ${d.empresa}.`}</p>
              </div>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-slate-500">Documento</dt><dd className="font-medium text-slate-900">{d.titulo}</dd>
              {d.titular && <><dt className="text-slate-500">A nombre de</dt><dd>{d.titular}</dd></>}
              <dt className="text-slate-500">Emitido por</dt><dd>{d.empresa}</dd>
              <dt className="text-slate-500">Firmado por</dt><dd>{d.firmante_nombre}{d.firmante_cargo ? <span className="text-slate-500"> · {d.firmante_cargo}</span> : null}</dd>
              <dt className="text-slate-500">Fecha de firma</dt><dd>{fechaHora(d.firmado)}</dd>
            </dl>
            <div className="rounded-xl border border-slate-200 p-4">
              <p className="flex items-center gap-2 text-sm font-medium text-slate-800"><FileSearch className="size-4 text-blue-700" />¿El archivo que recibiste es el original?</p>
              <p className="mt-1 text-xs text-slate-500">Selecciona el archivo (PDF o Word) que te entregaron. Se compara aquí mismo, en tu equipo: el archivo no se envía a ningún lado.</p>
              <label className="mt-3 inline-flex cursor-pointer items-center rounded-lg bg-blue-700 px-3 py-2 text-sm font-medium text-white hover:bg-blue-800">
                Comparar archivo
                <input type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="hidden" onChange={(e) => comparar(e.target.files?.[0])} />
              </label>
              {archivo && (
                <p className={`mt-3 text-sm font-medium ${archivo.igual ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {archivo.igual ? `✓ «${archivo.nombre}» es idéntico al documento firmado.` : `✗ «${archivo.nombre}» no coincide: fue modificado o es otro documento.`}
                </p>
              )}
              <p className="mt-3 break-all text-[11px] text-slate-400">Huella SHA-256: {d.huella}</p>
            </div>
          </div>
        )}
      </div>
      <PiePagina tono="oscuro" className="mt-auto pt-6" />
    </div>
  );
}
