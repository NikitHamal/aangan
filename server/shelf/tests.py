from django.test import SimpleTestCase


class SchoolServer(SimpleTestCase):
    def test_site(self):
        for path, kind in (("/", "text/html"), ("/app/", "text/html"), ("/js/app.js", "text/javascript"), ("/models/models.json", "application/json")):
            r = self.client.get(path)
            self.assertEqual((r.status_code, r["Content-Type"].split(";")[0]), (200, kind))
        self.assertEqual(self.client.get("/models/models.json")["Access-Control-Allow-Origin"], "*")
        self.assertEqual(self.client.get("/js/app.js", headers={"accept-encoding": "gzip"})["Content-Encoding"], "gzip")
        for path in ("/../server/manage.py", "/%2e%2e/server/manage.py", "/_headers", "/none"):
            self.assertEqual(self.client.get(path).status_code, 404, path)

    def test_the_article_service_stays_out_of_the_school_network(self):
        for bad in ("", "file:///etc/passwd", "http://127.0.0.1/", "http://localhost/", "http://192.168.1.1/", "http://10.0.0.1/", "http://[::1]/", "https://example.com:8443/"):
            self.assertEqual(self.client.get("/api/page", {"u": bad}).status_code, 400, bad)
        self.assertEqual(self.client.get("/api/page", {"u": "https://example.com/"}, headers={"sec-fetch-site": "cross-site"}).status_code, 403)
