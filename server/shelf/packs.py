"""Reading what a phone sends. Nothing in the file is trusted: names, sizes and types are all checked."""
import io, json, re, zipfile

KEY = re.compile(r"[\w-]{1,40}\Z", re.ASCII)
MOST = 64 * 1024 * 1024


class BadPack(ValueError):
    pass


def read_layer(data):
    """The layer's own description, or BadPack."""
    if len(data) > MOST:
        raise BadPack("too large")
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            if len(z.infolist()) > 400 or any(i.compress_type != zipfile.ZIP_STORED for i in z.infolist()):
                raise BadPack("not a pack")
            if z.getinfo("layer.json").file_size > 2_000_000:
                raise BadPack("too large")
            layer, names = json.loads(z.read("layer.json")), set(z.namelist())
            for name in names:
                if name not in ("layer.json", "book.aangan") and not re.fullmatch(r"p\d{2,3}\.wav", name):
                    raise BadPack("unknown file " + name[:40])
    except (zipfile.BadZipFile, KeyError, UnicodeDecodeError, json.JSONDecodeError) as e:
        raise BadPack("not a pack") from e
    if not isinstance(layer, dict) or layer.get("format") != 1 or layer.get("kind") != "layer":
        raise BadPack("not a layer")
    for key, most in (("id", 40), ("book", 40), ("lang", 40), ("by", 60)):
        value = layer.get(key)
        if not isinstance(value, str) or not value.strip() or len(value) > most:
            raise BadPack(key)
    if not KEY.match(layer["id"]) or not KEY.match(layer["book"]):
        raise BadPack("id")
    if layer.get("consent") is not True:
        raise BadPack("consent")
    pages = layer.get("pages")
    if not isinstance(pages, dict) or not all(str(n).isdigit() and isinstance(p, dict) for n, p in pages.items()):
        raise BadPack("pages")
    return layer
