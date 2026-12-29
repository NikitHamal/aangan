# School server

One computer gives a whole classroom the site, books, apps and models over local Wi-Fi. No internet is needed after this folder has been copied to it.

```bash
pip install -r requirements.txt
```

```bash
python3 run.py
```

The first start asks for a teacher's name and password, then prints an address such as `http://192.168.1.10:8000`.

- **Browsers** open that address.
- **The Android and Windows apps** take it in Settings, School server.
- **Teachers** open `/desk/` there to accept or refuse pages that were sent from Studio. Nothing sent is visible to others before that.

Everything it keeps is in `data/` (or the folder in `AANGAN_DATA`): one SQLite file and the accepted packs. Copy that folder to make a backup.

Browsers allow the microphone only on https or on the server's own computer, so for recording and reading aloud in class use the Android or Windows app.

The server is made for a trusted local network. Do not put it on the internet as it is.

Tests: `python3 manage.py test`
