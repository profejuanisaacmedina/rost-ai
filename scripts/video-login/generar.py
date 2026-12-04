"""
Genera el video de fondo del inicio de sesión (apps/web/public/login/rostai-demo.mp4):
una simulación animada de Rost-AI en 4 escenas que se repiten sin corte.
  1. Tablero de RRHH (indicadores que suben y gráfico)
  2. Marcación con reconocimiento facial
  3. Flujo de aprobación de una solicitud
  4. Asistente de RRHH (chat)

Requisitos (fuera del proyecto): pip install pillow imageio imageio-ffmpeg
Uso: python scripts/video-login/generar.py
"""
import math
from pathlib import Path

import imageio.v2 as imageio
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

RAIZ = Path(__file__).resolve().parents[2]
SALIDA = RAIZ / 'apps' / 'web' / 'public' / 'login'
W, H, FPS = 1280, 800, 30
ESCENA = 4.0          # segundos por escena
FUNDIDO = 0.6         # segundos de transición
N_ESCENAS = 4

FUENTES = Path('C:/Windows/Fonts')
def fuente(peso: str, tam: int):
    archivo = {'r': 'segoeui.ttf', 'sb': 'seguisb.ttf', 'b': 'segoeuib.ttf'}[peso]
    try:
        return ImageFont.truetype(str(FUENTES / archivo), tam)
    except OSError:
        return ImageFont.load_default()

AZUL_OSC = (23, 37, 84)
AZUL = (29, 78, 216)
AZUL_CLARO = (219, 234, 254)
FONDO = (241, 245, 249)
BLANCO = (255, 255, 255)
TINTA = (15, 23, 42)
GRIS = (100, 116, 139)
BORDE = (226, 232, 240)
VERDE = (5, 150, 105)
VERDE_CLARO = (209, 250, 229)
AMBAR = (217, 119, 6)
AMBAR_CLARO = (254, 243, 199)


def suave(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def tramo(t: float, a: float, b: float) -> float:
    return suave((t - a) / (b - a)) if b > a else float(t >= b)


def tarjeta(d: ImageDraw.ImageDraw, caja, radio=16, relleno=BLANCO, borde=BORDE):
    d.rounded_rectangle(caja, radio, fill=relleno, outline=borde, width=1)


def marco(menu_activo: int) -> Image.Image:
    """Ventana de la aplicación: barra lateral azul y área de contenido."""
    img = Image.new('RGB', (W, H), FONDO)
    d = ImageDraw.Draw(img)
    for y in range(H):  # degradado vertical de la barra lateral
        k = y / H
        d.line([(0, y), (240, y)], fill=(int(23 + 7 * k), int(37 + 21 * k), int(84 + 54 * k)))
    d.text((32, 30), 'Rost-AI', font=fuente('b', 26), fill=BLANCO)
    d.text((32, 64), 'Empresa Demo', font=fuente('r', 14), fill=(191, 219, 254))
    items = ['Inicio', 'Marcar asistencia', 'Solicitudes', 'Asistente de RRHH', 'Empleados', 'Marcaciones', 'Consulta con IA']
    for i, t in enumerate(items):
        y = 120 + i * 46
        if i == menu_activo:
            d.rounded_rectangle((16, y - 8, 224, y + 30), 10, fill=(59, 79, 160))
        d.ellipse((34, y + 4, 44, y + 14), fill=(147, 197, 253) if i == menu_activo else (96, 125, 190))
        d.text((58, y - 1), t, font=fuente('sb' if i == menu_activo else 'r', 16), fill=BLANCO if i == menu_activo else (191, 219, 254))
    return img


# ---------------------------------------------------------------- Escena 1: tablero
def escena_tablero(t: float) -> Image.Image:
    img = marco(0)
    d = ImageDraw.Draw(img)
    d.text((280, 34), 'Hola, Ana', font=fuente('b', 30), fill=TINTA)
    d.text((280, 76), 'Empresa Demo · lunes 23 de noviembre', font=fuente('r', 16), fill=GRIS)
    kpis = [('EMPLEADOS ACTIVOS', 248, AZUL, AZUL_CLARO), ('PRESENTES AHORA', 231, VERDE, VERDE_CLARO),
            ('TARDANZAS HOY', 7, AMBAR, AMBAR_CLARO), ('SOLICITUDES', 12, AZUL, AZUL_CLARO)]
    for i, (titulo, valor, color, fondo) in enumerate(kpis):
        x = 280 + i * 245
        tarjeta(d, (x, 120, x + 225, 230))
        d.rounded_rectangle((x + 18, 140, x + 58, 180), 10, fill=fondo)
        d.ellipse((x + 30, 152, x + 46, 168), fill=color)
        d.text((x + 72, 140), titulo, font=fuente('sb', 12), fill=GRIS)
        n = int(round(valor * tramo(t, 0.2 + i * 0.15, 1.6 + i * 0.15)))
        d.text((x + 72, 160), f'{n}', font=fuente('b', 38), fill=TINTA)
    # Gráfico de barras
    tarjeta(d, (280, 255, 820, 740))
    d.text((304, 275), 'Entradas de los últimos 14 días', font=fuente('sb', 18), fill=TINTA)
    alturas = [0.72, 0.8, 0.77, 0.86, 0.4, 0.15, 0.82, 0.88, 0.9, 0.84, 0.92, 0.38, 0.12, 0.95]
    for i, a in enumerate(alturas):
        x = 314 + i * 35
        h = 360 * a * tramo(t, 0.6 + i * 0.06, 1.8 + i * 0.06)
        d.rounded_rectangle((x, 700 - h, x + 22, 700), 5, fill=AZUL)
        d.text((x + 3, 708), f'{10 + i}', font=fuente('r', 12), fill=GRIS)
    # Presencia por dependencia
    tarjeta(d, (840, 255, 1240, 740))
    d.text((864, 275), 'Presencia por dependencia', font=fuente('sb', 18), fill=TINTA)
    deps = [('Sede principal', 0.94), ('Sucursal Chiriquí', 0.88), ('Sucursal Colón', 0.91), ('Planta David', 0.79), ('Oficina Santiago', 0.97)]
    for i, (n, p) in enumerate(deps):
        y = 330 + i * 78
        d.text((864, y), n, font=fuente('sb', 15), fill=(51, 65, 85))
        d.text((1180, y), f'{int(p * 100 * tramo(t, 1.0, 2.6))} %', font=fuente('r', 14), fill=GRIS)
        d.rounded_rectangle((864, y + 30, 1216, y + 42), 6, fill=(226, 232, 240))
        d.rounded_rectangle((864, y + 30, 864 + max(12, 352 * p * tramo(t, 1.0 + i * 0.1, 2.6 + i * 0.1)), y + 42), 6, fill=AZUL)
    return img


# ---------------------------------------------------------------- Escena 2: marcación con rostro
def escena_marcar(t: float) -> Image.Image:
    img = marco(1)
    d = ImageDraw.Draw(img)
    d.text((280, 34), 'Marcar asistencia', font=fuente('b', 30), fill=TINTA)
    d.text((280, 76), 'Mira de frente, mueve la cabeza y vuelve al frente', font=fuente('r', 16), fill=GRIS)
    # Visor de la cámara
    cx, cy = 600, 430
    vis = Image.new('RGB', (420, 540), (17, 24, 39))
    vd = ImageDraw.Draw(vis)
    for y in range(540):
        k = y / 540
        vd.line([(0, y), (420, y)], fill=(int(30 + 25 * k), int(41 + 20 * k), int(59 + 30 * k)))
    giro = math.sin(t * 2.4) * 22 * (1 - tramo(t, 3.0, 3.4))
    vd.ellipse((130 + giro, 120, 290 + giro, 330), fill=(203, 213, 225))       # rostro
    vd.ellipse((60 + giro * 0.4, 340, 360 + giro * 0.4, 620), fill=(148, 163, 184))  # hombros
    vd.ellipse((175 + giro * 1.3, 205, 191 + giro * 1.3, 217), fill=(71, 85, 105))
    vd.ellipse((229 + giro * 1.3, 205, 245 + giro * 1.3, 217), fill=(71, 85, 105))
    vis = vis.filter(ImageFilter.GaussianBlur(1.2))
    vd = ImageDraw.Draw(vis)
    for k in range(0, 360, 8):  # óvalo punteado
        a = math.radians(k)
        x, y = 210 + 130 * math.cos(a), 235 + 165 * math.sin(a)
        vd.ellipse((x - 2, y - 2, x + 2, y + 2), fill=(255, 255, 255))
    ys = 80 + (math.sin(t * 3) * 0.5 + 0.5) * 300  # línea de escaneo
    vd.rectangle((70, ys, 350, ys + 3), fill=(96, 165, 250))
    mascara = Image.new('L', (420, 540), 0)
    ImageDraw.Draw(mascara).rounded_rectangle((0, 0, 420, 540), 28, fill=255)
    img.paste(vis, (cx - 210, cy - 300), mascara)
    pasos = ['Mira de frente', 'Gira a tu IZQUIERDA', 'Mira hacia ARRIBA', 'Vuelve al frente']
    paso = min(3, int(t / 0.8))
    if t < 3.2:
        d.ellipse((cx - 30, cy + 170, cx + 30, cy + 230), fill=AZUL)
        d.text((cx - 9, cy + 180), ['◉', '←', '↑', '◉'][paso], font=fuente('b', 28), fill=BLANCO)
        texto = pasos[paso]
        ancho = d.textlength(texto, font=fuente('b', 22))
        d.text((cx - ancho / 2, cy + 252), texto, font=fuente('b', 22), fill=(30, 58, 138))
        for i in range(5):
            d.ellipse((cx - 50 + i * 22, cy + 296, cx - 38 + i * 22, cy + 308), fill=AZUL if i <= paso + 1 else BORDE)
    # Resultado
    a = tramo(t, 3.1, 3.5)
    if a > 0:
        capa = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        cd = ImageDraw.Draw(capa)
        cd.rounded_rectangle((900, 300, 1220, 560), 20, fill=(255, 255, 255, int(255 * a)), outline=(209, 250, 229, int(255 * a)), width=2)
        cd.ellipse((1025, 330, 1095, 400), fill=(5, 150, 105, int(255 * a)))
        cd.line([(1043, 366), (1056, 380), (1078, 350)], fill=(255, 255, 255, int(255 * a)), width=7)
        cd.text((960, 418), 'Entrada registrada', font=fuente('b', 22), fill=(15, 23, 42, int(255 * a)))
        cd.text((1003, 452), '08:02', font=fuente('b', 44), fill=(30, 58, 138, int(255 * a)))
        cd.text((958, 515), 'Foto y ubicación guardadas', font=fuente('r', 15), fill=(100, 116, 139, int(255 * a)))
        img = Image.alpha_composite(img.convert('RGBA'), capa).convert('RGB')
    return img


# ---------------------------------------------------------------- Escena 3: flujo de aprobación
def escena_flujo(t: float) -> Image.Image:
    img = marco(2)
    d = ImageDraw.Draw(img)
    d.text((280, 34), 'Solicitud #128 · Vacaciones', font=fuente('b', 30), fill=TINTA)
    d.text((280, 76), 'Del 21 al 25 de diciembre · 5 días · saldo disponible: 18 días', font=fuente('r', 16), fill=GRIS)
    nodos = [('Empleado', 'Solicita'), ('Jefe inmediato', 'Aprueba'), ('Director', 'Aprueba'), ('Analista RRHH', 'Aplica al saldo'), ('Resultado', 'Aprobada')]
    for i, (n, s) in enumerate(nodos):
        x = 280 + i * 192
        hecho = tramo(t, 0.3 + i * 0.6, 0.6 + i * 0.6)
        actual = 0.3 + i * 0.6 - 0.6 <= t < 0.3 + i * 0.6
        fondo = tuple(int(BLANCO[k] + (VERDE_CLARO[k] - BLANCO[k]) * hecho) for k in range(3))
        borde = VERDE if hecho > 0.5 else (AMBAR if actual else BORDE)
        d.rounded_rectangle((x, 160, x + 168, 250), 14, fill=fondo, outline=borde, width=3 if actual or hecho > 0.5 else 1)
        d.text((x + 16, 180), n, font=fuente('b', 17), fill=(6, 95, 70) if hecho > 0.5 else TINTA)
        d.text((x + 16, 212), s, font=fuente('r', 14), fill=GRIS)
        if hecho > 0.5:
            d.ellipse((x + 136, 172, x + 156, 192), fill=VERDE)
            d.line([(x + 141, 182), (x + 145, 186), (x + 151, 177)], fill=BLANCO, width=3)
        if i < 4:
            d.line([(x + 172, 205), (x + 188, 205)], fill=(148, 163, 184), width=3)
            d.polygon([(x + 188, 199), (x + 194, 205), (x + 188, 211)], fill=(148, 163, 184))
    tarjeta(d, (280, 290, 1240, 740))
    d.text((304, 310), 'Historial', font=fuente('sb', 18), fill=TINTA)
    eventos = [('Juan Medina', 'Creó la solicitud', 0.3), ('Jorge Pérez · Jefe inmediato', 'Aprobó: "De acuerdo, buen descanso"', 0.9),
               ('Diana Ríos · Directora', 'Aprobó', 1.5), ('Rita Gómez · Analista de vacaciones', 'Aplicó 5 días al saldo de vacaciones y cerró', 2.1)]
    for i, (quien, que, t0) in enumerate(eventos):
        a = tramo(t, t0, t0 + 0.35)
        if a <= 0:
            continue
        y = 360 + i * 82 + (1 - a) * 18
        col = tuple(int(255 - (255 - c) * a) for c in TINTA)
        d.ellipse((310, y + 6, 324, y + 20), fill=VERDE if i else AZUL)
        d.text((342, y), quien, font=fuente('sb', 17), fill=col)
        d.text((342, y + 28), que, font=fuente('r', 15), fill=tuple(int(255 - (255 - c) * a) for c in GRIS))
    a = tramo(t, 2.8, 3.2)
    if a > 0:
        d.rounded_rectangle((1010, 310, 1220, 350), 20, fill=VERDE_CLARO)
        d.text((1035, 316), 'Aprobada y aplicada', font=fuente('sb', 16), fill=(6, 95, 70))
    return img


# ---------------------------------------------------------------- Escena 4: asistente (chat)
def escena_chat(t: float) -> Image.Image:
    img = marco(3)
    d = ImageDraw.Draw(img)
    d.text((280, 34), 'Asistente de RRHH', font=fuente('b', 30), fill=TINTA)
    d.text((280, 76), 'Responde al instante con tus datos y las políticas de la empresa', font=fuente('r', 16), fill=GRIS)
    tarjeta(d, (280, 120, 1240, 740), relleno=(248, 250, 252))
    mensajes = [
        ('yo', '¿Cuántos días de vacaciones me quedan?', 0.2),
        ('bot', 'Tienes 18 días disponibles. Acumulaste 92 días\ndesde tu ingreso y ya usaste 74.', 0.9),
        ('yo', 'Quiero pedir del 21 al 25 de diciembre', 1.9),
        ('bot', 'Son 5 días hábiles. Te preparé la solicitud de\nvacaciones: revísala y envíala con un clic.', 2.6),
    ]
    y = 150
    for quien, texto, t0 in mensajes:
        a = tramo(t, t0, t0 + 0.3)
        lineas = texto.split('\n')
        alto = 26 * len(lineas) + 26
        if a > 0:
            ancho = max(d.textlength(l, font=fuente('r', 17)) for l in lineas) + 36
            x = 1210 - ancho if quien == 'yo' else 340
            dy = (1 - a) * 14
            relleno = AZUL if quien == 'yo' else BLANCO
            d.rounded_rectangle((x, y + dy, x + ancho, y + alto + dy), 18, fill=relleno, outline=None if quien == 'yo' else BORDE)
            for k, l in enumerate(lineas):
                d.text((x + 18, y + 12 + k * 26 + dy), l, font=fuente('r', 17), fill=BLANCO if quien == 'yo' else TINTA)
            if quien == 'bot':
                d.ellipse((296, y + dy, 330, y + 34 + dy), fill=AZUL_CLARO)
                d.text((305, y + 4 + dy), 'R', font=fuente('b', 18), fill=AZUL)
        elif t0 - 0.6 < t < t0 and quien == 'bot':  # "escribiendo…"
            for k in range(3):
                f = 0.5 + 0.5 * math.sin(t * 9 + k)
                d.ellipse((352 + k * 18, y + 16, 362 + k * 18, y + 26), fill=tuple(int(148 + 60 * f) for _ in range(3)))
        y += alto + 24
    a = tramo(t, 3.0, 3.3)
    if a > 0:
        d.rounded_rectangle((340, y, 620, y + 44), 12, fill=AZUL_CLARO)
        d.text((360, y + 10), 'Abrir la solicitud sugerida', font=fuente('sb', 16), fill=(30, 64, 175))
    d.rounded_rectangle((300, 680, 1220, 724), 12, fill=BLANCO, outline=BORDE)
    d.text((320, 690), 'Escribe tu mensaje…', font=fuente('r', 16), fill=(148, 163, 184))
    return img


ESCENAS = [escena_tablero, escena_marcar, escena_flujo, escena_chat]


def cuadro(segundo: float) -> np.ndarray:
    total = ESCENA * N_ESCENAS
    s = segundo % total
    i = int(s // ESCENA)
    t = s - i * ESCENA
    img = ESCENAS[i](t)
    # Fundido con la escena siguiente al final de cada una (la última funde con la primera: bucle sin corte)
    if t > ESCENA - FUNDIDO:
        a = suave((t - (ESCENA - FUNDIDO)) / FUNDIDO)
        sig = ESCENAS[(i + 1) % N_ESCENAS](0.0)
        img = Image.blend(img, sig, a)
    return np.asarray(img)


def main():
    SALIDA.mkdir(parents=True, exist_ok=True)
    total = int(ESCENA * N_ESCENAS * FPS)
    destino = SALIDA / 'rostai-demo.mp4'
    with imageio.get_writer(str(destino), fps=FPS, codec='libx264', quality=7, pixelformat='yuv420p',
                            macro_block_size=8, ffmpeg_params=['-movflags', '+faststart', '-preset', 'slow']) as w:
        for k in range(total):
            w.append_data(cuadro(k / FPS))
    Image.fromarray(cuadro(2.5)).save(SALIDA / 'rostai-demo.jpg', quality=82)
    print(f'Video: {destino} ({destino.stat().st_size / 1024:.0f} KB, {total} cuadros)')


if __name__ == '__main__':
    main()
