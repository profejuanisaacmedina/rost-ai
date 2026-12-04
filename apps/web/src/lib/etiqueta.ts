// Etiqueta (gafete) del visitante con un código QR, impresa desde el navegador en cualquier impresora
// (de etiquetas o de papel). El QR codifica "RV:<id>": al escanearlo en «Salida por QR» se registra su salida.
import QRCode from 'qrcode'
import { fechaCorta, hora12 } from './formato'

export const PREFIJO_QR = 'RV:'

export interface DatosEtiqueta {
  id: string
  nombres: string
  apellidos?: string | null
  numero_documento: string
  area?: string | null
  persona_visitada?: string | null
  sede?: string | null
  entrada: string
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** Abre la ventana de impresión con la etiqueta (100 × 62 mm, el tamaño común de las impresoras de etiquetas). */
export async function imprimirEtiqueta(v: DatosEtiqueta, organizacion: string) {
  const ventana = window.open('', 'etiqueta', 'width=520,height=420')
  if (!ventana) throw new Error('El navegador bloqueó la ventana de impresión: permite las ventanas emergentes de este sitio.')
  const qr = await QRCode.toDataURL(`${PREFIJO_QR}${v.id}`, { margin: 0, width: 360, errorCorrectionLevel: 'M' })
  ventana.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Etiqueta de visita</title>
<style>
  @page { size: 100mm 62mm; margin: 0 }
  * { box-sizing: border-box; margin: 0; padding: 0 }
  body { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: #0a1450 }
  .e { width: 100mm; height: 62mm; padding: 4mm 4.5mm; display: flex; gap: 4mm; page-break-after: always }
  .d { flex: 1; min-width: 0; display: flex; flex-direction: column }
  .org { font-size: 8.5pt; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: #1d3fd8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
  .vis { margin-top: 1mm; display: inline-block; align-self: flex-start; background: #0a1450; color: #fff; font-size: 8pt; font-weight: 700; padding: .4mm 2mm; border-radius: 1mm; letter-spacing: .12em }
  .n { margin-top: 2mm; font-size: 15pt; font-weight: 800; line-height: 1.1; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical }
  .f { margin-top: auto; font-size: 8.5pt; line-height: 1.45 }
  .f b { font-weight: 600 }
  .q { width: 30mm; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; font-size: 6.5pt; color: #475569 }
  .q img { width: 30mm; height: 30mm; image-rendering: pixelated }
  .marca { margin-top: 1.5mm; font-weight: 700; color: #0a1450 }
</style></head><body>
<div class="e">
  <div class="d">
    <p class="org">${esc(organizacion)}${v.sede ? ` · ${esc(v.sede)}` : ''}</p>
    <span class="vis">VISITANTE</span>
    <p class="n">${esc(v.nombres)} ${esc(v.apellidos)}</p>
    <div class="f">
      <p>Documento: <b>${esc(v.numero_documento)}</b></p>
      ${v.area ? `<p>Área: <b>${esc(v.area)}</b></p>` : ''}
      ${v.persona_visitada ? `<p>Visita a: <b>${esc(v.persona_visitada)}</b></p>` : ''}
      <p>Entrada: <b>${esc(fechaCorta(v.entrada))}, ${esc(hora12(v.entrada))}</b></p>
    </div>
  </div>
  <div class="q"><img src="${qr}" alt="QR"><p>Escanee al salir</p><p class="marca">Rost-AI</p></div>
</div>
</body></html>`)
  ventana.document.close()
  // La ventana hereda la política de seguridad (sin scripts en línea): se imprime desde aquí cuando el QR está listo
  await ventana.document.querySelector('img')?.decode().catch(() => {})
  ventana.focus()
  ventana.print()
  setTimeout(() => ventana.close(), 500)
}
