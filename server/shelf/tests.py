import io, json, zipfile
from tempfile import TemporaryDirectory
from pathlib import Path

from django.contrib.auth.models import User
from django.test import TestCase, override_settings


def pack(files=(), how=zipfile.ZIP_STORED, **change):
    layer = {"format": 1, "kind": "layer", "id": "l1", "book": "603230bd", "lang": "dty", "by": "Speaker", "consent": True,
             "pages": {"0": {"text": "x", "audio": True, "state": "checked", "checkedBy": "Other"}, "1": {"text": "y"}}} | change
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", how) as z:
        z.writestr("layer.json", json.dumps(layer))
        for name in files:
            z.writestr(name, b"RIFF")
    return out.getvalue()


class SchoolServer(TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        change = override_settings(MEDIA_ROOT=Path(folder.name))
        change.enable()
        self.addCleanup(change.disable)

    def send(self, data):
        return self.client.post("/api/layers", data, content_type="application/zip")

    def test_site(self):
        for path, kind in (("/", "text/html"), ("/app/", "text/html"), ("/js/app.js", "text/javascript"), ("/content/catalog.json", "application/json")):
            r = self.client.get(path)
            self.assertEqual((r.status_code, r["Content-Type"].split(";")[0]), (200, kind))
        self.assertEqual(self.client.get("/content/catalog.json")["Access-Control-Allow-Origin"], "*")
        self.assertEqual(self.client.get("/js/app.js", headers={"accept-encoding": "gzip"})["Content-Encoding"], "gzip")
        for path in ("/../server/manage.py", "/%2e%2e/server/manage.py", "/_headers", "/none"):
            self.assertEqual(self.client.get(path).status_code, 404, path)

    def test_a_layer_is_shared_only_after_a_teacher_accepts(self):
        self.assertEqual(self.send(pack(["p01.wav"])).status_code, 201)
        self.assertEqual(self.client.get("/api/layers").json(), {"layers": []})
        self.assertEqual(self.client.get("/api/layers/l1.aangan").status_code, 404)
        self.assertEqual(self.client.post("/desk/l1/", {"state": "shared"}).status_code, 302)
        self.assertEqual(self.client.get("/api/layers").json(), {"layers": []}, "signing in is needed")
        self.client.force_login(User.objects.create_user("teacher"))
        self.assertContains(self.client.get("/desk/"), "2 written, 1 recorded, 1 checked")
        self.client.post("/desk/l1/", {"state": "shared"})
        self.client.logout()
        self.assertEqual(self.client.get("/api/layers").json()["layers"][0]["id"], "l1")
        self.assertEqual(b"".join(self.client.get("/api/layers/l1.aangan").streaming_content), pack(["p01.wav"]))
        self.assertEqual(self.send(pack()).status_code, 409, "an accepted layer stays as it was accepted")

    def test_what_is_refused(self):
        for bad in (b"", b"PK", pack(["../x.wav"]), pack(["p01.exe"]), pack(how=zipfile.ZIP_DEFLATED), pack(consent=False), pack(id="../x"), pack(id="a\n"), pack(by=""), pack(pages=[]), pack(kind="book")):
            self.assertEqual(self.send(bad).status_code, 400)
