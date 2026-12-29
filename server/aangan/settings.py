"""The school server: one computer that gives books, apps and tools to a classroom, with or without internet."""
import os, pathlib, secrets

BASE = pathlib.Path(__file__).resolve().parent.parent
WEB = pathlib.Path(os.environ.get("AANGAN_WEB", BASE.parent / "web"))
DATA = pathlib.Path(os.environ.get("AANGAN_DATA", BASE / "data"))
DATA.mkdir(parents=True, exist_ok=True)


def _secret():
    """Each installation makes its own key the first time it starts."""
    path = DATA / "secret"
    if not path.exists():
        with open(os.open(path, os.O_CREAT | os.O_WRONLY | os.O_TRUNC, 0o600), "w") as f:
            f.write(secrets.token_urlsafe(48))
    return path.read_text()


SECRET_KEY = os.environ.get("AANGAN_SECRET") or _secret()
DEBUG = os.environ.get("AANGAN_DEBUG") == "1"
# On a classroom network the address is whatever the router gives, so it cannot be listed in advance
ALLOWED_HOSTS = os.environ.get("AANGAN_HOSTS", "*").split(",")
INSTALLED_APPS = ["django.contrib.contenttypes", "django.contrib.auth", "django.contrib.sessions", "django.contrib.messages", "shelf"]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]
ROOT_URLCONF = "aangan.urls"
WSGI_APPLICATION = "aangan.wsgi.application"
TEMPLATES = [{"BACKEND": "django.template.backends.django.DjangoTemplates", "APP_DIRS": True, "OPTIONS": {"context_processors": [
    "django.template.context_processors.request", "django.contrib.auth.context_processors.auth", "django.contrib.messages.context_processors.messages"]}}]
DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": DATA / "school.sqlite3"}}
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
AUTH_PASSWORD_VALIDATORS = [{"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"}]
LOGIN_URL, LOGIN_REDIRECT_URL, LOGOUT_REDIRECT_URL = "login", "desk", "home"
LANGUAGE_CODE, TIME_ZONE, USE_TZ = "en", "Asia/Kathmandu", True
MEDIA_ROOT = DATA / "layers"
DATA_UPLOAD_MAX_MEMORY_SIZE = 64 * 1024 * 1024
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
