# The .aangan file, version 1

A ZIP file without compression (pictures and sound are already compressed), so every platform can read it with a few lines of code.

## A book

```
book.json
p01.webp, p02.webp …
```

`book.json` has `format` (1), `kind` (`book`), `id`, `title` by language, `langs`, `level`, `theme`, `credits`, `licence`, `source`, and `pages`: each with `image`, its size `w` and `h`, and `text` by language. A language code is ISO 639-3 when there is no two-letter code: `thl` Dangaura Tharu, `thr` Rana Tharu, `dty` Doteli, `ne`, `en`.

## A layer: a language that someone added

```
layer.json
p01.wav …        recordings, if any: 16 kHz, 16 bit, one channel
book.aangan      only for a lesson that is not in the catalogue
```

`layer.json` has `format` (1), `kind` (`layer`), `id`, `book`, `lang`, `by` (the speaker), `consent` (must be `true`), and `pages` by page number: `text`, `state` (`draft` or `checked`), `checkedBy`, `audio`.

A reader must refuse a file when the format is newer than it knows, consent is missing, a name has a path in it, or a size is beyond its limits. `server/shelf/packs.py` has the full list of checks. A page counts as checked only if the checker is not the speaker.

New fields may be added within version 1; readers ignore what they do not know. Anything that changes the meaning of an old field needs version 2.
