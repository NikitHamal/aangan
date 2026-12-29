#!/usr/bin/env python3
"""Starts the school server:  python3 run.py [port]

The first start makes the database and asks for the teacher's name and password. It then prints the address to type
into Aangan (Settings, School server) or into any browser on the same Wi-Fi.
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
    import django
    from django.core.management import call_command
    django.setup()
    call_command("migrate", verbosity=0)
    from django.contrib.auth import get_user_model
    if not get_user_model().objects.exists() and sys.stdin.isatty():
        print("Make the teacher's sign-in:")
        call_command("createsuperuser")
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    print(f"Aangan is at http://{address()}:{port}", flush=True)
    from waitress import serve
    from aangan.wsgi import application
    serve(application, host="0.0.0.0", port=port, threads=8, max_request_body_size=65 * 1024 * 1024)


if __name__ == "__main__":
    main()
