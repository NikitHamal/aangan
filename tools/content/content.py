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
NOT_STORY = re.compile("फाउन्डेसन|फाउन्डेशन|फाउण्डेशन|प्रतिलिपि|थर्ड स्टोरी|प्रकाशकीय|स्मार्ट ?द्वारा|समर्थित|©|Author:|धन्यवाद! बिन्दीया")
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


def load(book_id, join=False):
    """The openly licensed editions of a book: {language: (data, {picture address: text})}.

    Page numbers cannot be used to line editions up: some count the cover and front matter and some
    do not. Every edition of a book points at the same picture files, so the picture is the key.
    With join, a page that has words but no picture is read with the page before it.
    """
    editions = {}
    for code in LANGS:
        path = CACHE / book_id / f"{code}.json"
        data = json.loads(path.read_text()) if path.exists() else None
        if not data or data["license"] not in LICENCES:
            continue
        pages, last = {}, None
        for p in sorted(data["pages"], key=lambda p: p["pageNum"]):
            key, text = p.get("imageServingUrl") or p["imageUrl"], clean(p.get("extractedLongContentValue"))
            if key:
                if len(text) >= len(pages.get(key, "")):
                    pages[key] = text
                last = key
            elif join and last:
                pages[last] += "\n" + text
        editions[code] = (data, pages)
    return editions


def align(editions):
    """The languages worth keeping and the pictures that have words in all of them, or in none."""
    langs = list(editions)
    if "ne" not in langs or not {"thl", "thr"} & set(langs):
        return [], []
    order = list(editions["ne"][1])
    def split():
        keep = [k for k in order if len({bool(editions[c][1].get(k)) for c in langs}) == 1]
        # Copyright, sponsor and publisher pages move to the credits; pictures after the last words go
        keep = [k for k in keep if not NOT_STORY.search(editions["ne"][1][k])]
        while keep and not editions["ne"][1][keep[-1]]:
            keep.pop()
        return keep
    # An English edition that skips part of the story is left out
    story = [k for k in order[2:-2] if len(editions["ne"][1][k]) >= 20 and any(editions[c][1].get(k) for c in langs if c in ("thl", "thr"))]
    if "en" in langs and not all(editions["en"][1].get(k) for k in story):
        langs.remove("en")
    # One edition with many holes should not cost the others their pages
    for c in ("thr", "en", "thl"):
        words = [k for k in order if editions["ne"][1][k]]
        if c in langs and sum(bool(editions[c][1].get(k)) for k in words) < 0.8 * len(words):
            langs.remove(c)
    if not {"thl", "thr"} & set(langs):
        return [], []
    return langs, split()


def picture_file(book_id, address):
    return CACHE / book_id / (hashlib.sha1(address.encode()).hexdigest()[:12] + ".img")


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
            editions = load(b["id"], b.get("join"))
            jobs += [(k + "=w960" if "googleusercontent" in k else k, picture_file(b["id"], k)) for k in align(editions)[1]]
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
    editions = load(book["id"], book.get("join"))
    langs, keys = align(editions)
    if not langs:
        return None
    main = editions["en" if "en" in langs else "ne"][0]
    licence = max({editions[c][0]["license"] for c in langs}, key=len)  # the strictest name is also the longest
    pages, files = [], []
    for key in keys:
        data, w, h = picture(picture_file(book["id"], key), 900, 60)
        name = f"p{len(pages) + 1:02d}.webp"
        files.append((name, data))
        pages.append({"image": name, "w": w, "h": h, "text": {c: editions[c][1][key] for c in langs if editions[c][1][key]}})
    short = book["id"][:8]
    manifest = {
        "format": 1, "kind": "book", "id": short,
        "title": {c: clean(editions[c][0]["name"]) for c in langs},
        "level": min(4, max(1, int(main["readingLevel"] or 1))), "theme": book["theme"], "langs": langs, "licence": licence,
        "source": f"https://www.letsreadasia.org/book/{book['id']}",
        "credits": {
            "authors": names(main, "AUTHOR"), "illustrators": names(main, "ILLUSTRATOR"),
            "publishers": names(main, "PUBLISHER"),
            "translators": {c: [t.strip() for t in editions[c][0].get("contributingUsers") or []] for c in langs if c != "en"},
            "note": clean(main.get("notes")),
        },
        "pages": pages,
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
