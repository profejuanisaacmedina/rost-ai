// Aviso de versión nueva: si se publica la web mientras la pestaña está abierta, se ofrece recargar.
// Compara el script principal de index.html publicado con el que cargó esta pestaña.

const actual = () => document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]')?.getAttribute('src') ?? null;

async function publicada(): Promise<string | null> {
  try {
    const html = await (await fetch('/', { cache: 'no-store' })).text();
    return html.match(/\/assets\/index-[\w-]+\.js/)?.[0] ?? null;
  } catch { return null; }
}

function mostrarAviso() {
  if (document.getElementById('aviso-version')) return;
  const d = document.createElement('div');
  d.id = 'aviso-version';
  d.setAttribute('role', 'status');
  d.style.cssText = 'position:fixed;bottom:16px;left:50%;transform:translateX(-50%);z-index:9999;display:flex;align-items:center;gap:12px;'
    + 'background:#0f172a;color:#fff;padding:12px 16px;border-radius:8px;font-size:14px;box-shadow:0 10px 25px rgba(0,0,0,.25)';
  d.innerHTML = '<span>Hay una versión nueva de Rost-AI.</span>';
  const b = document.createElement('button');
  b.style.cssText = 'background:#fff;color:#0f172a;border-radius:6px;padding:4px 12px;font-weight:500;cursor:pointer';
  b.textContent = 'Actualizar';
  b.onclick = () => location.reload();
  d.appendChild(b);
  document.body.appendChild(d);
}

export function vigilarVersion() {
  const mia = actual();
  if (!mia || import.meta.env.DEV) return;
  const revisar = async () => { const p = await publicada(); if (p && p !== mia) mostrarAviso(); };
  setInterval(revisar, 5 * 60_000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') revisar(); });
  // Una página vieja que pide un archivo que ya no existe: recargar una vez trae la versión nueva
  window.addEventListener('vite:preloadError', (e) => {
    if (sessionStorage.getItem('rostai.recargado') === mia) return;
    e.preventDefault();
    sessionStorage.setItem('rostai.recargado', mia);
    location.reload();
  });
}
