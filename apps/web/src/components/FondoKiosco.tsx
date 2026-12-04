import { ImageUp, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { Aviso, Boton, Tarjeta } from './ui';

/** El administrador carga la foto o el video de fondo de los kioscos (se repite sin fin). */
export default function FondoKiosco() {
  const [vista, setVista] = useState<{ url: string; video: boolean; propio: boolean }>({ url: '/login/rostai-demo.mp4', video: true, propio: false });
  const [msg, setMsg] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(null);
  const [subiendo, setSubiendo] = useState(false);

  const cargar = async () => {
    const r = await fetch('/api/kiosco/dispositivos/fondo', { credentials: 'same-origin' });
    if (!r.ok) { setVista({ url: '/login/rostai-demo.mp4', video: true, propio: false }); return; }
    const tipo = r.headers.get('content-type') ?? '';
    setVista({ url: URL.createObjectURL(await r.blob()), video: tipo.startsWith('video/'), propio: true });
  };
  useEffect(() => { cargar(); }, []);

  async function subir(f: File | undefined) {
    if (!f) return;
    setMsg(null);
    if (!['video/mp4', 'video/webm', 'image/jpeg', 'image/png'].includes(f.type)) return setMsg({ tipo: 'error', texto: 'Usa un video MP4 o WebM, o una imagen JPG o PNG.' });
    if (f.size > 30 * 1024 * 1024) return setMsg({ tipo: 'error', texto: 'El archivo pesa más de 30 MB.' });
    setSubiendo(true);
    try {
      // Se envía el archivo tal cual (no JSON) para admitir videos grandes
      const r = await fetch('/api/kiosco/dispositivos/fondo', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': f.type }, body: f });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Error ${r.status}`);
      setMsg({ tipo: 'exito', texto: 'Fondo actualizado. Los kioscos lo mostrarán al recargar la página.' });
      cargar();
    } catch (e) { setMsg({ tipo: 'error', texto: (e as Error).message }); }
    finally { setSubiendo(false); }
  }
  async function quitar() {
    await api.del('/kiosco/dispositivos/fondo');
    setMsg({ tipo: 'exito', texto: 'Se restauró el video predeterminado de Rost-AI.' });
    cargar();
  }

  return (
    <Tarjeta titulo="Fondo de los kioscos" acciones={<>
      <label className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 ${subiendo ? 'opacity-50' : ''}`}>
        <ImageUp className="size-4" />{subiendo ? 'Subiendo…' : 'Cargar foto o video'}
        <input type="file" accept="video/mp4,video/webm,image/jpeg,image/png" className="hidden" disabled={subiendo} onChange={(e) => { subir(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
      {vista.propio && <Boton tam="sm" variante="secundario" onClick={quitar}><RotateCcw className="size-4" />Usar el predeterminado</Boton>}
    </>}>
      <div className="grid gap-4 md:grid-cols-[360px_1fr]">
        <div className="relative aspect-video overflow-hidden rounded-xl bg-blue-950">
          {vista.video ? <video key={vista.url} src={vista.url} autoPlay muted loop playsInline className="h-full w-full object-cover" />
            : <img src={vista.url} alt="Fondo" className="h-full w-full object-cover" />}
          <div className="absolute inset-0 bg-gradient-to-b from-[#3b46f1]/60 to-[#1d1fa6]/80" />
          <p className="absolute inset-x-0 top-1/3 text-center text-3xl font-bold text-white">8:00 a. m.</p>
        </div>
        <div className="space-y-2 text-sm text-slate-600">
          <p>{vista.propio ? 'Fondo propio de la empresa.' : 'Se usa el video predeterminado de Rost-AI.'}</p>
          <p>Video MP4 o WebM (se repite sin sonido) o imagen JPG o PNG, de hasta 30 MB. Encima se aplica una capa azul para que el reloj y los botones se lean bien.</p>
          {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
        </div>
      </div>
    </Tarjeta>
  );
}
