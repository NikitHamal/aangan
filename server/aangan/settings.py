"""The school server: one computer that gives the app and its tools to a classroom, with or without internet. It stores nothing."""
import os, pathlib, secrets

WEB = pathlib.Path(os.environ.get("AANGAN_WEB", pathlib.Path(__file__).resolve().parents[2] / "web"))
SECRET_KEY = secrets.token_urlsafe(48)  # nothing is signed, so a new key at each start does no harm
DEBUG = os.environ.get("AANGAN_DEBUG") == "1"
# On a classroom network the address is whatever the router gives, so it cannot be listed in advance
ALLOWED_HOSTS = os.environ.get("AANGAN_HOSTS", "*").split(",")
INSTALLED_APPS = ["shelf"]
MIDDLEWARE = ["django.middleware.security.SecurityMiddleware", "django.middleware.common.CommonMiddleware", "django.middleware.clickjacking.XFrameOptionsMiddleware"]
ROOT_URLCONF = "aangan.urls"
WSGI_APPLICATION = "aangan.wsgi.application"
DATABASES = {}
LANGUAGE_CODE, TIME_ZONE, USE_TZ = "en", "Asia/Kathmandu", True
