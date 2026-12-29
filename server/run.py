#!/usr/bin/env python3
"""Starts the school server:  python3 run.py [port]

It prints the address to type into Aangan (Settings, School server) or into any browser on the same Wi-Fi.
"""
import os, socket, sys

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "aangan.settings")


def address():
    """This computer's address on the local network. No packet is sent."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("10.255.255.255", 1))
            return s.getsockname()[0]
        except OSError:
            return "127.0.0.1"


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    print(f"Aangan is at http://{address()}:{port}", flush=True)
    from waitress import serve
    from aangan.wsgi import application
    serve(application, host="0.0.0.0", port=port, threads=8)


if __name__ == "__main__":
    main()
