import { useEffect, useState, type FormEvent } from 'react';
import { Aviso, Boton, Campo, Entrada, PiePagina, Tarjeta } from '../components/ui';
import { api } from '../lib/api';
import { useSesion } from '../lib/sesion';

/** Formulario para cambiar (o crear) la contraseña. `obligatorio`: pantalla completa al primer ingreso. */
export default function CambiarClave({ obligatorio = false }: { obligatorio?: boolean }) {
  const { recargar, salir } = useSesion();
  const [tieneClave, setTieneClave] = useState(true);
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [repetir, setRepetir] = useState('');
  const [error, setError] = useState('');
  const [listo, setListo] = useState(false);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => { api.get('/cuenta/tiene-clave').then((r) => setTieneClave(r.tiene)).catch(() => {}); }, []);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (nueva !== repetir) return setError('Las contraseñas no coinciden.');
    setEnviando(true); setError('');
    try {
      await api.post('/cuenta/clave', { actual: tieneClave ? actual : undefined, nueva });
      setListo(true); setActual(''); setNueva(''); setRepetir(''); setTieneClave(true);
      if (obligatorio) await recargar();
    } catch (err) { setError((err as Error).message); }
    finally { setEnviando(false); }
  }

  const form = (
    <form onSubmit={enviar} className="space-y-4">
      {obligatorio && <Aviso tipo="info">Por seguridad, crea tu propia contraseña antes de continuar.</Aviso>}
      {tieneClave && <Campo etiqueta="Contraseña actual"><Entrada type="password" autoComplete="current-password" required value={actual} onChange={(e) => setActual(e.target.value)} /></Campo>}
      <Campo etiqueta="Nueva contraseña" ayuda="Al menos 10 caracteres, con letras y números.">
        <Entrada type="password" autoComplete="new-password" required value={nueva} onChange={(e) => setNueva(e.target.value)} />
      </Campo>
      <Campo etiqueta="Repite la nueva contraseña"><Entrada type="password" autoComplete="new-password" required value={repetir} onChange={(e) => setRepetir(e.target.value)} /></Campo>
      {error && <Aviso>{error}</Aviso>}
      {listo && !obligatorio && <Aviso tipo="exito">Contraseña actualizada. Se cerraron tus otras sesiones abiertas.</Aviso>}
      <div className="flex gap-2">
        <Boton cargando={enviando}>{tieneClave ? 'Cambiar contraseña' : 'Crear contraseña'}</Boton>
        {obligatorio && <Boton type="button" variante="secundario" onClick={salir}>Salir</Boton>}
      </div>
    </form>
  );

  if (!obligatorio) return <Tarjeta titulo="Contraseña">{form}</Tarjeta>;
  return (
    <div className="flex min-h-full flex-col items-center justify-center bg-gradient-to-br from-blue-950 to-blue-700 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
        <h1 className="mb-4 text-xl font-semibold text-slate-900">Crea tu contraseña</h1>
        {form}
      </div>
      <PiePagina tono="oscuro" className="mt-4" />
    </div>
  );
}
