"""
Rost-AI · Servicio biométrico (reconocimiento facial en el servidor)

Modelos (OpenCV Zoo, uso comercial permitido):
  - YuNet  (detección de rostro + 5 puntos)  · licencia MIT
  - SFace  (vector facial de 128 dimensiones) · licencia Apache 2.0

Este servicio es interno: solo lo llama la API de Rost-AI (127.0.0.1) con un token.
No guarda nada: recibe imágenes, devuelve por cada una el rostro detectado, su
postura (giro / inclinación), calidad y vector facial normalizado.
"""
import base64
import os
import threading
from pathlib import Path

import cv2
import numpy as np
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

AQUI = Path(__file__).parent
MODELOS = AQUI / "modelos"
DETECTOR = MODELOS / "face_detection_yunet_2023mar.onnx"
RECONOCEDOR = MODELOS / "face_recognition_sface_2021dec.onnx"
MODELO_ID = "sface-2021dec"

TOKEN = os.environ.get("BIOMETRIA_TOKEN", "")
PUNTAJE_MIN = 0.80          # confianza mínima de detección
OTRO_ROSTRO_REL = 0.45      # un segundo rostro cuenta si mide al menos 45 % del principal
MAX_IMAGENES = 12
MAX_BYTES = 800_000

if not DETECTOR.exists() or not RECONOCEDOR.exists():
    raise SystemExit("Faltan los modelos. Ejecuta: npm run bio:instalar")

_detector = cv2.FaceDetectorYN.create(str(DETECTOR), "", (320, 320), PUNTAJE_MIN, 0.3, 20)
_reconocedor = cv2.FaceRecognizerSF.create(str(RECONOCEDOR), "")
_candado = threading.Lock()  # los modelos de OpenCV no son seguros entre hilos

app = FastAPI(title="Rost-AI biometría", docs_url=None, redoc_url=None)


class Solicitud(BaseModel):
    imagenes: list[str] = Field(max_length=MAX_IMAGENES)


def _decodificar(dato: str):
    if "," in dato[:40]:
        dato = dato.split(",", 1)[1]
    try:
        crudo = base64.b64decode(dato, validate=True)
    except Exception:
        return None
    if len(crudo) > MAX_BYTES:
        return None
    return cv2.imdecode(np.frombuffer(crudo, np.uint8), cv2.IMREAD_COLOR)


def _postura(cara):
    """Giro e inclinación a partir de los 5 puntos de YuNet (imagen SIN espejo).
    giro: 0 = de frente; sube cuando la persona gira a SU izquierda.
    inclinacion: sube al mirar hacia abajo."""
    ojo_a, ojo_b = cara[4:6], cara[6:8]
    nariz = cara[8:10]
    boca = (cara[10:12] + cara[12:14]) / 2
    centro_ojos = (ojo_a + ojo_b) / 2
    dist_ojos = float(np.linalg.norm(ojo_b - ojo_a)) or 1.0
    giro = float((nariz[0] - centro_ojos[0]) / dist_ojos)
    alto = float(boca[1] - centro_ojos[1]) or 1.0
    inclinacion = float((nariz[1] - centro_ojos[1]) / alto)
    return giro, inclinacion


def _analizar(img):
    h, w = img.shape[:2]
    with _candado:
        _detector.setInputSize((w, h))
        _, caras = _detector.detect(img)
        if caras is None or len(caras) == 0:
            return {"estado": "sin_rostro"}
        caras = sorted(caras, key=lambda c: c[2] * c[3], reverse=True)
        principal = caras[0]
        otros = [c for c in caras[1:] if c[2] >= principal[2] * OTRO_ROSTRO_REL]
        if otros:
            return {"estado": "varios_rostros", "rostros": 1 + len(otros)}
        alineada = _reconocedor.alignCrop(img, principal)
        vector = _reconocedor.feature(alineada).flatten().astype(np.float64)
    norma = np.linalg.norm(vector) or 1.0
    gris = cv2.cvtColor(alineada, cv2.COLOR_BGR2GRAY)
    giro, inclinacion = _postura(principal)
    return {
        "estado": "ok",
        "puntaje": round(float(principal[14]), 3),
        "caja": [round(float(x), 1) for x in principal[:4]],
        "tamano": round(float(principal[2] / w), 3),
        "giro": round(giro, 4),
        "inclinacion": round(inclinacion, 4),
        "nitidez": round(float(cv2.Laplacian(gris, cv2.CV_64F).var()), 1),
        "brillo": round(float(gris.mean()), 1),
        "vector": [round(float(x), 6) for x in (vector / norma)],
    }


@app.get("/salud")
def salud():
    return {"ok": True, "modelo": MODELO_ID}


@app.post("/analizar")
def analizar(sol: Solicitud, x_token: str = Header(default="")):
    if not TOKEN or x_token != TOKEN:
        raise HTTPException(status_code=401, detail="Token inválido")
    resultados = []
    for dato in sol.imagenes:
        img = _decodificar(dato)
        resultados.append({"estado": "imagen_invalida"} if img is None else _analizar(img))
    return {"modelo": MODELO_ID, "resultados": resultados}
