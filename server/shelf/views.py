import gzip, hashlib, json, mimetypes, os, tempfile
from functools import lru_cache

from django.conf import settings
from django.contrib.auth.decorators import login_required
from django.http import FileResponse, Http404, HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.utils._os import safe_join
from django.core.exceptions import SuspiciousFileOperation
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from .models import Layer
from .packs import MOST, BadPack, read_layer

TYPES = {".webmanifest": "application/manifest+json", ".wasm": "application/wasm", ".woff2": "font/woff2", ".js": "text/javascript", ".webp": "image/webp", ".aangan": "application/zip", ".apk": "application/vnd.android.package-archive"}


@lru_cache(maxsize=64)
def _packed(path, stamp):
    with open(path, "rb") as f:
        return gzip.compress(f.read(), 6, mtime=0)


@require_GET
def site(request, path):
    """The same static site that is on the internet, from this computer's disk."""
    try:
        full = safe_join(settings.WEB, path)
    except SuspiciousFileOperation as e:
        raise Http404 from e
    if os.path.isdir(full):
        if path and not path.endswith("/"):
            return redirect(f"/{path}/")
        full = os.path.join(full, "index.html")
    if not os.path.isfile(full) or os.path.basename(full).startswith("_"):
        raise Http404
    ending, stat = os.path.splitext(full)[1], os.stat(full)
    kind = TYPES.get(ending) or mimetypes.guess_type(full)[0] or "application/octet-stream"
    tag = f'"{stat.st_mtime_ns:x}-{stat.st_size:x}"'
    if request.headers.get("If-None-Match") == tag:
        response = HttpResponse(status=304)
    elif ending in (".html", ".js", ".css", ".json", ".svg", ".wasm") and "gzip" in request.headers.get("Accept-Encoding", ""):
        response = HttpResponse(_packed(full, stat.st_mtime_ns), content_type=kind)
        response["Content-Encoding"] = "gzip"
    else:
        response = FileResponse(open(full, "rb"), content_type=kind)
    response["ETag"], response["Vary"], response["Cache-Control"] = tag, "Accept-Encoding", "no-cache"
    if path.startswith(("content/", "models/")):
        response["Access-Control-Allow-Origin"] = "*"
    return response


def _file(key):
    return settings.MEDIA_ROOT / f"{key}.aangan"


@csrf_exempt  # sent by the apps from other origins; it carries no cookie and nothing is shared before a teacher accepts it
@require_http_methods(["GET", "POST", "OPTIONS"])
def layers(request):
    if request.method == "OPTIONS":
        response = HttpResponse(status=204)
        response["Access-Control-Allow-Headers"], response["Access-Control-Allow-Methods"] = "Content-Type", "GET, POST"
    elif request.method == "GET":
        response = JsonResponse({"layers": [{"id": x.key, "book": x.book, "lang": x.lang, "by": x.by, "pages": x.pages, "recorded": x.recorded, "checked": x.checked, "size": x.size, "sha256": x.sha256, "file": f"api/layers/{x.key}.aangan"} for x in Layer.objects.filter(state=Layer.State.SHARED)]})
    else:
        response = _receive(request)
    response["Access-Control-Allow-Origin"] = "*"
    return response


def _receive(request):
    if int(request.headers.get("Content-Length") or 0) > MOST:
        return JsonResponse({"error": "too large"}, status=413)
    data = request.body
    try:
        layer = read_layer(data)
    except BadPack as e:
        return JsonResponse({"error": str(e)}, status=400)
    old = Layer.objects.filter(key=layer["id"]).first()
    if old and old.state == Layer.State.SHARED:
        return JsonResponse({"error": "already shared"}, status=409)  # what a teacher accepted cannot be changed by a later upload
    settings.MEDIA_ROOT.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=settings.MEDIA_ROOT, delete=False) as f:
        f.write(data)
    os.replace(f.name, _file(layer["id"]))
    pages = layer["pages"].values()
    Layer.objects.update_or_create(key=layer["id"], defaults={
        "book": layer["book"], "title": _titles().get(layer["book"], layer["book"]), "lang": layer["lang"], "by": layer["by"], "state": Layer.State.WAITING,
        "pages": sum(bool(p.get("text")) for p in pages), "recorded": sum(bool(p.get("audio")) for p in pages), "checked": sum(p.get("state") == "checked" for p in pages),
        "size": len(data), "sha256": hashlib.sha256(data).hexdigest()})
    return JsonResponse({"id": layer["id"], "state": Layer.State.WAITING}, status=201)


def _titles():
    try:
        books = json.loads((settings.WEB / "content/catalog.json").read_text("utf-8"))["books"]
    except OSError:
        return {}
    return {b["id"]: b["title"].get("ne") or next(iter(b["title"].values())) for b in books}


@require_GET
def layer_file(request, key):
    layer = get_object_or_404(Layer, key=key)
    if layer.state != Layer.State.SHARED and not request.user.is_authenticated:
        raise Http404
    try:
        response = FileResponse(open(_file(key), "rb"), content_type="application/zip", as_attachment=True, filename=f"{layer.title}-{layer.lang}.aangan")
    except FileNotFoundError as e:
        raise Http404 from e
    response["Access-Control-Allow-Origin"] = "*"
    return response


@login_required
def desk(request):
    names = json.loads((settings.WEB / "data/strings.json").read_text("utf-8"))["en"]
    rows = [(x, names.get(x.lang, x.lang)) for x in Layer.objects.all()]
    return render(request, "shelf/desk.html", {"waiting": [r for r in rows if r[0].state == "waiting"], "done": [r for r in rows if r[0].state != "waiting"]})


@login_required
@require_POST
def decide(request, key):
    layer = get_object_or_404(Layer, key=key)
    if request.POST.get("state") in Layer.State.values:
        layer.state = request.POST["state"]
        layer.save()
    return redirect("desk")
