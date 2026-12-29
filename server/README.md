# School server

One computer gives a whole classroom the site, the apps and every tool over local Wi-Fi. No internet is needed after this folder has been copied to it. It has no accounts and stores nothing.

```bash
pip install -r requirements.txt
```

```bash
python3 run.py
```

It prints an address such as `http://192.168.1.10:8000`.

- **Browsers** open that address.
- **The Android and Windows apps** take it in Settings, School server.

With internet, the server also fetches web articles for the browser app (`/api/page`). It refuses addresses inside the school network.

Browsers allow the camera and microphone only on https or on the server's own computer. For live scanning and speaking in class, use the Android or Windows app. Photos and files work everywhere.

The server is made for a trusted local network. Do not put it on the internet as it is.

Tests: `python3 manage.py test`
