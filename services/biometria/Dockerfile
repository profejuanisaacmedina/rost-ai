# Servicio de biometría de Rost-AI para Fly.io (app rost-bio). Solo en la red privada de Fly: sin IP pública.
FROM python:3.12-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libglib2.0-0 && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
# Modelos de OpenCV Zoo, verificados con su huella SHA-256
RUN python - <<'PY'
import hashlib, pathlib, urllib.request
base = 'https://github.com/opencv/opencv_zoo/raw/main/models/'
modelos = {
    'face_detection_yunet_2023mar.onnx': ('face_detection_yunet/', '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4'),
    'face_recognition_sface_2021dec.onnx': ('face_recognition_sface/', '0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79'),
}
d = pathlib.Path('modelos'); d.mkdir()
for nombre, (carpeta, huella) in modelos.items():
    datos = urllib.request.urlopen(base + carpeta + nombre, timeout=120).read()
    assert hashlib.sha256(datos).hexdigest() == huella, f'Huella incorrecta: {nombre}'
    (d / nombre).write_bytes(datos)
PY
COPY servicio.py arrancar.py .
USER nobody
EXPOSE 8790
# Escucha en IPv6 (la red privada de Fly) y en IPv4 a la vez: ver arrancar.py
CMD ["python", "arrancar.py"]
