"""Arranque en contenedor: escucha en IPv6 (red privada de Fly, rost-bio.internal) y en IPv4 a la vez.

uvicorn con --host :: abre un socket solo-IPv6; aquí se abre uno de doble pila y se le entrega.
"""
import os
import socket

import uvicorn

PUERTO = int(os.environ.get("PUERTO", "8790"))

s = socket.socket(socket.AF_INET6, socket.SOCK_STREAM)
s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
s.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
s.bind(("::", PUERTO))
s.listen(128)
s.set_inheritable(True)

uvicorn.run("servicio:app", fd=s.fileno(), log_level="warning")
