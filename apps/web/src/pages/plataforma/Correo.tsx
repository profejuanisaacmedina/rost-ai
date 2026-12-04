import { Mail, Send, ShieldCheck, Zap } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Aviso, Boton, Campo, Cargando, Casilla, cn, Encabezado, Entrada, Tarjeta } from '../../components/ui';
import { api } from '../../lib/api';
import { fechaHora } from '../../lib/formato';
import { useSesion } from '../../lib/sesion';

type Proveedor = 'resend' | 'gmail';

/** Correo saliente: Resend (API key) o Gmail (contraseña de aplicación). */
export default function Correo() {
  const { yo } = useSesion();
  const [d, setD] = useState<{ proveedor: Proveedor; usuario: string; remitente: string; activo: boolean; tiene_clave: boolean; actualizado?: string } | null>(null);
  const [df, setDf] = useState<{ doble_factor: boolean; probado: string | null }>({ doble_factor: false, probado: null });
  const [cambiandoDf, setCambiandoDf] = useState(false);
  const [original, setOriginal] = useState<Proveedor | null>(null);
  const [clave, setClave] = useState('');
  const [para, setPara] = useState(yo?.email ?? '');
  const [msg, setMsg] = useState<{ tipo: 'exito' | 'error' | 'info'; texto: string } | null>(null);
  const [probando, setProbando] = useState(false);

  const cargar = () => api.get('/plataforma/correo').then((r) => {
    setOriginal(r?.proveedor ?? null);
    setD(r ? { ...r, usuario: r.usuario ?? '' } : { proveedor: 'gmail', usuario: '', remitente: '', activo: true, tiene_clave: false });
    setDf({ doble_factor: !!r?.doble_factor, probado: r?.probado ?? null });
  });
  useEffect(() => { cargar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return <Cargando />;
  const cambiaProveedor = original !== d.proveedor;
  const claveGuardada = d.tiene_clave && !cambiaProveedor;

  async function guardar(e: FormEvent) {
    e.preventDefault(); setMsg(null);
    const remitente = d!.proveedor === 'gmail' && !d!.remitente.trim() ? `Rost-AI <${d!.usuario.trim()}>` : d!.remitente;
    try {
      const r = await api.put('/plataforma/correo', { proveedor: d!.proveedor, usuario: d!.usuario || null, clave: clave || undefined, remitente, activo: d!.activo });
      setClave(''); await cargar();
      setMsg({ tipo: 'exito', texto: r.doble_factor_apagado
        ? 'Configuración guardada. El doble factor se apagó: envía un correo de prueba y vuelve a encenderlo.'
        : 'Configuración guardada. Envía un correo de prueba para confirmarla.' });
    } catch (err) { setMsg({ tipo: 'error', texto: (err as Error).message }); }
  }
  async function probar() {
    setProbando(true); setMsg(null);
    const r = await api.post('/plataforma/correo/probar', { para }).catch((e) => ({ ok: false, mensaje: e.message }));
    setMsg(r.ok ? { tipo: 'exito', texto: `Correo de prueba enviado a ${para}. Revisa la bandeja (y la carpeta de spam).` } : { tipo: 'error', texto: r.mensaje });
    if (r.ok) setDf((x) => ({ ...x, probado: new Date().toISOString() }));
    setProbando(false);
  }
  async function cambiarDobleFactor(activo: boolean) {
    if (!activo && !confirm('¿Apagar el doble factor? Los administradores entrarán solo con su contraseña.')) return;
    setCambiandoDf(true); setMsg(null);
    try {
      await api.put('/plataforma/correo/doble-factor', { activo });
      setDf((x) => ({ ...x, doble_factor: activo }));
      setMsg({ tipo: 'exito', texto: activo ? 'Doble factor encendido: los administradores recibirán un código por correo al entrar.' : 'Doble factor apagado.' });
    } catch (err) { setMsg({ tipo: 'error', texto: (err as Error).message }); }
    finally { setCambiandoDf(false); }
  }
  const opcion = (p: Proveedor, titulo: string, texto: string, I: typeof Mail) => (
    <button type="button" onClick={() => setD({ ...d, proveedor: p })}
      className={cn('flex flex-1 items-start gap-3 rounded-xl border p-4 text-left transition', d.proveedor === p ? 'border-blue-500 bg-blue-50 ring-1 ring-blue-500' : 'border-slate-200 hover:border-slate-300')}>
      <I className={cn('mt-0.5 size-5 shrink-0', d.proveedor === p ? 'text-blue-700' : 'text-slate-400')} />
      <span><span className="block font-semibold text-slate-900">{titulo}</span><span className="block text-xs text-slate-600">{texto}</span></span>
    </button>
  );

  return (
    <>
      <Encabezado titulo="Correo saliente" descripcion="Para enviar contraseñas temporales, recuperaciones de contraseña y avisos (solicitudes, visitas)." />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Tarjeta titulo="Cómo se envían los correos">
          <form onSubmit={guardar} className="space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row">
              {opcion('resend', 'Resend', 'Servicio de envío por API. Recomendado para producción, con tu dominio.', Zap)}
              {opcion('gmail', 'Gmail', 'Una cuenta de Gmail con contraseña de aplicación. Ideal para empezar.', Mail)}
            </div>

            {d.proveedor === 'resend' ? (
              <div className="space-y-4">
                <Aviso tipo="info">
                  En <b>resend.com</b>: crea una API key (empieza con <code>re_</code>) y verifica tu dominio en <i>Domains</i>.
                  El remitente debe usar ese dominio, por ejemplo <code>Rost-AI &lt;no-responder@tuempresa.com&gt;</code>.
                </Aviso>
                <Campo etiqueta="API key de Resend" ayuda={claveGuardada ? 'Guardada (cifrada). Déjala vacía para conservarla.' : 'Se guarda cifrada.'}>
                  <Entrada type="password" value={clave} onChange={(e) => setClave(e.target.value)} placeholder="re_…" autoComplete="new-password" required={!claveGuardada} />
                </Campo>
                <Campo etiqueta="Remitente" ayuda="Nombre <correo@tu-dominio-verificado.com>">
                  <Entrada required value={d.remitente} onChange={(e) => setD({ ...d, remitente: e.target.value })} placeholder="Rost-AI <no-responder@tuempresa.com>" />
                </Campo>
              </div>
            ) : (
              <div className="space-y-4">
                <Aviso tipo="info">
                  En la cuenta de Google: activa la <b>verificación en 2 pasos</b> y crea una <b>contraseña de aplicación</b> (Cuenta de Google → Seguridad →
                  Contraseñas de aplicaciones). Son 16 letras; no uses la contraseña normal de la cuenta. Gmail permite unos 500 correos por día.
                </Aviso>
                <Campo etiqueta="Cuenta de Gmail">
                  <Entrada type="email" required value={d.usuario} onChange={(e) => setD({ ...d, usuario: e.target.value })} placeholder="rrhh.empresa@gmail.com" autoComplete="off" />
                </Campo>
                <Campo etiqueta="Contraseña de aplicación" ayuda={claveGuardada ? 'Guardada (cifrada). Déjala vacía para conservarla.' : 'Se guarda cifrada.'}>
                  <Entrada type="password" value={clave} onChange={(e) => setClave(e.target.value)} placeholder="xxxx xxxx xxxx xxxx" autoComplete="new-password" required={!claveGuardada} />
                </Campo>
                <Campo etiqueta="Remitente (opcional)" ayuda="Si lo dejas vacío: Rost-AI <la cuenta de Gmail>. Gmail siempre envía desde esa cuenta.">
                  <Entrada value={d.remitente} onChange={(e) => setD({ ...d, remitente: e.target.value })} placeholder={`Rost-AI <${d.usuario || 'cuenta@gmail.com'}>`} />
                </Campo>
              </div>
            )}
            <Casilla etiqueta="Envío activo" checked={d.activo} onChange={(v) => setD({ ...d, activo: v })} />
            {d.actualizado && <p className="text-xs text-slate-500">Última actualización: {fechaHora(d.actualizado)}</p>}
            <Boton>Guardar</Boton>
          </form>
        </Tarjeta>
        <Tarjeta titulo="Enviar prueba">
          <div className="space-y-3">
            <Campo etiqueta="Enviar a"><Entrada type="email" value={para} onChange={(e) => setPara(e.target.value)} /></Campo>
            <Boton variante="secundario" cargando={probando} onClick={probar} disabled={!para || !d.tiene_clave}><Send className="size-4" />Enviar correo de prueba</Boton>
            {df.probado && <p className="text-xs text-slate-500">Última prueba correcta: {fechaHora(df.probado)}</p>}
          </div>
        </Tarjeta>
        <Tarjeta titulo={<span className="inline-flex items-center gap-2"><ShieldCheck className="size-5 text-blue-700" />Doble factor para administradores</span>} className="lg:col-span-2">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1 text-sm text-slate-600">
              <p>
                El superadministrador y los administradores de cada empresa, además de su contraseña, escriben un código de 6 dígitos que llega a su correo
                (vence en 10 minutos). Pueden recordar su equipo por 30 días. Entrar con el rostro no pide código.
              </p>
              <p className="text-xs text-slate-500">
                Se enciende solo después de una prueba de envío correcta, y se apaga solo si cambias la configuración del correo.
                Si el correo deja de funcionar, apágalo desde la terminal del servidor: <code>tsx src/scripts/doble-factor.ts apagar</code>.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <span className={cn('rounded-full px-2.5 py-1 text-xs font-semibold', df.doble_factor ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600')}>
                {df.doble_factor ? 'Encendido' : 'Apagado'}
              </span>
              {df.doble_factor
                ? <Boton variante="secundario" cargando={cambiandoDf} onClick={() => cambiarDobleFactor(false)}>Apagar</Boton>
                : <Boton cargando={cambiandoDf} onClick={() => cambiarDobleFactor(true)} disabled={!df.probado || !d.activo}>Encender</Boton>}
            </div>
          </div>
          {!df.doble_factor && !df.probado && <p className="mt-3 text-xs text-amber-700">Para encenderlo, primero guarda la configuración y envía un correo de prueba.</p>}
        </Tarjeta>
      </div>
      {msg && <div className="mt-4"><Aviso tipo={msg.tipo}>{msg.texto}</Aviso></div>}
    </>
  );
}
