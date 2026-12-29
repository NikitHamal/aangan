#!/usr/bin/env python3
"""Builds the book packs from Let's Read (The Asia Foundation).

  content.py fetch    downloads texts and pictures into cache/ (skips what is there)
  content.py build    writes web/content: one .aangan pack per book, covers and catalog.json

books.json is the hand-made part: which books, which pages line up in every language, and the
curriculum theme each book fits. The texts are human translations and are not reworded; only
broken letters from old fonts and stray spaces are repaired (see clean()).
"""
import concurrent.futures, warnings, hashlib, html, io, json, pathlib, re, sys, unicodedata, urllib.request, zipfile

HERE = pathlib.Path(__file__).parent
CACHE, OUT = HERE / "cache", HERE.parent.parent / "web" / "content"
API = "https://www.letsreadasia.org/api/v5/book/preview/language/{lang}/book/{id}"
LANGS = {"thl": 4652254699192320, "thr": 5298500700995584, "ne": 6198363926036480, "en": 4846240843956224}
LICENCES = {"CC-BY-4.0", "CC-BY-NC-4.0", "CC-BY-NC-SA-4.0"}
FIRST = "603230"  # Kailari: a Tharu story drawn in the style of Tharu wall painting

# हाम्रो सेरोफेरो, classes 1 to 3 (Curriculum Development Centre, 2076)
THEMES = [
    (1, "म र मेरो परिवार", "Me and my family"), (2, "हाम्रो दैनिक जीवन", "Our daily life"),
    (3, "हाम्रो समुदाय", "Our community"), (4, "हाम्रो विद्यालय", "Our school"),
    (5, "हाम्रा वरपरका जीवजन्तु", "Animals around us"), (6, "हाम्रो वातावरण", "Our environment"),
    (7, "मेरो सिर्जना", "My creations"), (8, "हाम्रो संस्कृति", "Our culture"),
    (9, "सञ्चार, प्रविधि र बजार", "Communication, technology and market"), (10, "हाम्रो वरपरको संसार", "The world around us"),
]


def get(url, path):
    if path.exists():
        return path.read_bytes()
    request = urllib.request.Request(url, headers={"User-Agent": "aangan-content/1"})
    with urllib.request.urlopen(request, timeout=60) as r:
        data = r.read()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return data


def clean(text):
    text = re.sub(r"<br\s*/?>|</p>|</div>", "\n", text or "")
    text = unicodedata.normalize("NFC", html.unescape(re.sub(r"<[^>]+>", "", text)))
    text = text.replace("«", "्र").replace("ाै", "ौ").replace("ाे", "ो")
    text = re.sub("[\u200b\ufeff]", "", text).replace("\u00a0", " ")
    text = re.sub("\u200c(?=[\u093a-\u094f\u0901-\u0903])", "", text)
    return "\n".join(line for line in (re.sub(r"[ \t]+", " ", l).strip() for l in text.split("\n")) if line)


def load(book_id):
    """The four editions of a book, by language, with the longest text when a page number repeats."""
    editions = {}
    for code, lang in LANGS.items():
        path = CACHE / book_id / f"{code}.json"
        if not path.exists():
            continue
        data = json.loads(path.read_text())
        if not data:
            continue
        pages = {}
        for p in data["pages"]:
            text = clean(p.get("extractedLongContentValue"))
            if p["pageNum"] not in pages or len(text) > len(pages[p["pageNum"]][0]):
                pages[p["pageNum"]] = (text, p["imageServingUrl"] + "=w960" if p.get("imageServingUrl") else p["imageUrl"])
        editions[code] = (data, pages)
    return editions


def fetch():
    books = json.loads((HERE / "books.json").read_text())
    def texts(job):
        book, code, lang = job
        path = CACHE / book["id"] / f"{code}.json"
        try:
            get(API.format(lang=lang, id=book["id"]), path)
        except urllib.error.HTTPError as e:
            if e.code != 404: raise
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("null")
    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        list(pool.map(texts, [(b, c, l) for b in books for c, l in LANGS.items()]))
        jobs = []
        for b in books:
            editions = load(b["id"])
            jobs += [(editions["ne"][1][n][1], CACHE / b["id"] / f"{n:02d}.img") for n in b["pages"] if n in editions["ne"][1]]
            jobs.append((editions["ne"][0]["coverImageServingUrl"] + "=w960", CACHE / b["id"] / "cover.img"))
        list(pool.map(lambda j: get(*j), jobs))


def picture(path, width, quality):
    from PIL import Image
    warnings.simplefilter("ignore")
    image = Image.open(path).convert("RGB")
    if image.width > width:
        image = image.resize((width, round(image.height * width / image.width)), Image.LANCZOS)
    out = io.BytesIO()
    image.save(out, "WEBP", quality=quality, method=6)
    return out.getvalue(), image.width, image.height


def names(data, role):
    return [p["name"].strip() for p in (data.get("collaboratorsByRole") or {}).get(role) or []]


def pack(book):
    # An edition that does not state an open licence is left out
    editions = {c: e for c, e in load(book["id"]).items() if e[0]["license"] in LICENCES}
    langs = [c for c in LANGS if c in editions]
    if "ne" not in langs or not {"thl", "thr"} & set(langs):
        return None
    main = editions["en"][0] if "en" in editions else editions["ne"][0]
    licences = {editions[c][0]["license"] for c in langs}
    licence = max(licences, key=len)  # the strictest name is also the longest
    pages, files = [], []
    for n in book["pages"]:
        text = {c: editions[c][1][n][0] for c in langs if n in editions[c][1] and editions[c][1][n][0]}
        if text and not ("ne" in text and text.keys() & {"thl", "thr"}):
            continue
        source = CACHE / book["id"] / f"{n:02d}.img"
        if not source.exists():
            continue
        data, w, h = picture(source, 900, 60)
        name = f"p{len(pages) + 1:02d}.webp"
        files.append((name, data))
        pages.append({"image": name, "w": w, "h": h, "text": text})
    # A language is offered only when every page with words has them
    whole = [c for c in langs if all(c in p["text"] for p in pages if p["text"])]
    short = book["id"][:8]
    manifest = {
        "format": 1, "kind": "book", "id": short,
        "title": {c: clean(editions[c][0]["name"]) for c in whole},
        "level": min(4, max(1, int(main["readingLevel"] or 1))), "theme": book["theme"], "langs": whole, "licence": licence,
        "source": f"https://www.letsreadasia.org/book/{book['id']}",
        "credits": {
            "authors": names(main, "AUTHOR"), "illustrators": names(main, "ILLUSTRATOR"),
            "publishers": names(main, "PUBLISHER"),
            "translators": {c: [t.strip() for t in editions[c][0].get("contributingUsers") or []] for c in whole if c != "en"},
            "note": clean(main.get("notes")),
        },
        "pages": [{**p, "text": {c: p["text"][c] for c in whole if c in p["text"]}} for p in pages],
    }
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as z:
        for name, data in [("book.json", json.dumps(manifest, ensure_ascii=False, separators=(",", ":")).encode()), *files]:
            z.writestr(zipfile.ZipInfo(name, (2026, 12, 29, 0, 0, 0)), data)
    data = out.getvalue()
    (OUT / "books" / f"{short}.aangan").write_bytes(data)
    cover, w, h = picture(CACHE / book["id"] / "cover.img", 360, 62)
    (OUT / "covers" / f"{short}.webp").write_bytes(cover)
    return {
        **{k: manifest[k] for k in ("id", "title", "level", "theme", "langs", "licence")},
        "pages": len(pages), "cover": f"covers/{short}.webp", "coverW": w, "coverH": h,
        "file": f"books/{short}.aangan", "size": len(data), "sha256": hashlib.sha256(data).hexdigest(),
    }, manifest


def build():
    for folder in ("books", "covers"):
        (OUT / folder).mkdir(parents=True, exist_ok=True)
    with concurrent.futures.ProcessPoolExecutor() as pool:
        done = [d for d in pool.map(pack, json.loads((HERE / "books.json").read_text())) if d]
    done.sort(key=lambda d: (not d[0]["id"].startswith(FIRST), d[0]["level"], d[0]["title"]["ne"]))
    catalog = {
        "format": 1, "themes": [{"id": i, "ne": ne, "en": en} for i, ne, en in THEMES], "books": [d[0] for d in done],
    }
    (OUT / "catalog.json").write_text(json.dumps(catalog, ensure_ascii=False, separators=(",", ":")))
    lines = ["# Books and their licences", "",
             "Every book comes from [Let's Read](https://www.letsreadasia.org), The Asia Foundation. Texts are the published human translations, page by page. "
             "Pictures are resized and saved as WebP; broken letters from old fonts are repaired. Nothing else is changed. "
             "The packs are free to use without charge; licences marked NC do not allow selling them.", "",
             "Written by `tools/content/content.py build`.", "", "| Book | Languages | Written by | Drawn by | Translated by | Licence |", "|---|---|---|---|---|---|"]
    for _, m in done:
        c = m["credits"]
        who = "; ".join(f"{k}: {', '.join(v)}" for k, v in c["translators"].items() if v)
        lines.append(f"| [{m['title'].get('en') or m['title']['ne']}]({m['source']}) | {', '.join(m['langs'])} | {', '.join(c['authors']) or 'not stated'} | "
                     f"{', '.join(c['illustrators']) or 'not stated'} | {who or 'not stated'} | {m['licence']} |")
    (HERE.parent.parent / "CONTENT-LICENCES.md").write_text("\n".join(lines) + "\n")
    size = sum(d[0]["size"] for d in done)
    print(len(done), "books,", sum(d[0]["pages"] for d in done), "pages,", round(size / 1e6, 1), "MB;",
          sum("thr" in d[0]["langs"] for d in done), "with Rana Tharu,", sum("en" in d[0]["langs"] for d in done), "with English")


if __name__ == "__main__":
    {"fetch": fetch, "build": build}[sys.argv[1]]()
