// Worker de Rost-AI en rost.mytics-ai.com: sirve la web (apps/web/dist) y reenvía /api/* a la API en Fly.io.
// Web y API quedan en el mismo dominio: la cookie de sesión y la protección CSRF funcionan igual que en local.
interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
  API_ORIGEN: string;      // https://rost-api.fly.dev
  PROXY_SECRETO: string;   // wrangler secret put PROXY_SECRETO (el mismo que en Fly)
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);

    const h = new Headers(req.headers);
    // Lo que el cliente envíe en estos encabezados se descarta: los pone solo el Worker
    for (const k of ['x-rostai-proxy', 'x-rostai-ip', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-real-ip']) h.delete(k);
    h.set('x-rostai-proxy', env.PROXY_SECRETO);
    h.set('x-rostai-ip', req.headers.get('cf-connecting-ip') ?? '');
    h.set('x-forwarded-host', url.host);
    h.set('x-forwarded-proto', 'https');
    const destino = new URL(url.pathname + url.search, env.API_ORIGEN);
    try {
      return await fetch(destino, { method: req.method, headers: h, body: ['GET', 'HEAD'].includes(req.method) ? undefined : req.body, redirect: 'manual' });
    } catch {
      return Response.json({ error: 'El servidor no está disponible en este momento. Intenta de nuevo en unos segundos.' }, { status: 502 });
    }
  },
};
