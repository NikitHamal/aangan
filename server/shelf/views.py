import gzip, ipaddress, mimetypes, os, socket, urllib.parse, urllib.request
from functools import lru_cache

from django.conf import settings
from django.http import FileResponse, Http404, HttpResponse
from django.shortcuts import redirect
from django.utils._os import safe_join
from django.core.exceptions import SuspiciousFileOperation
from django.views.decorators.http import require_GET

TYPES = {".webmanifest": "application/manifest+json", ".wasm": "application/wasm", ".woff2": "font/woff2", ".js": "text/javascript", ".webp": "image/webp", ".apk": "application/vnd.android.package-archive"}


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
    if ending == ".html" or path.startswith(("js/", "engine/")):  # lets the translator use every core
        response["Cross-Origin-Opener-Policy"], response["Cross-Origin-Embedder-Policy"] = "same-origin", "require-corp"
    response["ETag"], response["Vary"], response["Cache-Control"] = tag, "Accept-Encoding", "no-cache"
    if path.startswith(("models/", "engine/onnx/")):
        response["Access-Control-Allow-Origin"] = "*"
    return response


def _public(url):
    """Only real web addresses: this computer sits inside a school network, and nobody outside should reach that through it."""
    if url.scheme not in ("http", "https") or url.port or not url.hostname:
        return False
    try:
        return all(ipaddress.ip_address(x[4][0]).is_global for x in socket.getaddrinfo(url.hostname, 443))
    except (OSError, ValueError):
        return False


class _Careful(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return super().redirect_request(req, fp, code, msg, headers, newurl) if _public(urllib.parse.urlsplit(newurl)) else None


@require_GET
def article(request):
    """Fetches an article for the app. functions/api/page.js does the same on Cloudflare."""
    if request.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin":
        return HttpResponse("This service is for Aangan only", status=403)
    address = request.GET.get("u", "")
    try:
        if not _public(urllib.parse.urlsplit(address)):
            return HttpResponse("Bad address", status=400)
        ask = urllib.request.Request(address, headers={"User-Agent": "Mozilla/5.0 (compatible; AanganReader/1.0)", "Accept": "text/html,application/pdf,application/rss+xml,application/xml", "Accept-Language": "ne,en;q=0.8"})
        with urllib.request.build_opener(_Careful).open(ask, timeout=12) as r:
            kind, body = r.headers.get("Content-Type", ""), r.read(20_000_001)
    except (OSError, ValueError):
        return HttpResponse("No answer", status=502)
    if len(body) > 20_000_000 or not kind.startswith(("text/html", "application/xhtml", "application/pdf", "text/plain", "text/xml", "application/rss+xml", "application/xml")):
        return HttpResponse("Not an article", status=502)
    response = HttpResponse(body, content_type=kind)
    response["Content-Disposition"], response["Content-Security-Policy"] = "attachment", "default-src 'none'; sandbox"
    return response
