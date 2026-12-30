# Aangan

Point a phone at a page. Aangan reads it aloud, translates it between Nepali and English, and explains any word you tap. It runs on the web, Android and Windows, and reads and listens without internet once its tools are downloaded.

Built for the UDAAN Provincial Hackathon, Sudurpashchim, problem ED-03: *How might we make curriculum-aligned digital educational content more accessible through Nepali and local languages?*

The curriculum already exists, on paper and in PDFs. Many students cannot use it alone: the Nepali of a textbook is hard for a child who speaks something else at home, the English one is hard for almost everyone, and nobody is there to ask in the evening. Aangan makes the pages they already have speak, in the language they need.

## Try it

| | |
|---|---|
| Web (GitHub Pages) | https://nikithamal.github.io/aangan/ |
| Try the four models on one page | https://nikithamal.github.io/aangan/demo/ |
| 1-tap sample page | https://nikithamal.github.io/aangan/app/#/demo/water-cycle |
| Android 5 or later | https://nikithamal.github.io/aangan/downloads/aangan.apk |
| Windows 7 or later, 64 bit | https://nikithamal.github.io/aangan/downloads/aangan-x64.exe |
| Windows, 32 bit | https://nikithamal.github.io/aangan/downloads/aangan-x86.exe |

[docs/demo.md](docs/demo.md) is a five-minute walk through everything, starting with the offline 1-tap curriculum demo.

## What it does

- **Instant 1-tap curriculum demo.** Open three preloaded Nepal curriculum sample pages (Grade 5 Science, Grade 6 Social Studies, Grade 6 Mathematics) directly from the home screen with offline word-by-word read-aloud highlighting, tap-to-explain meanings, and side-by-side Nepali/English translation—no camera or model download required.
- **Brings any page in.** Scan a book page after page, or open a photo, a PDF, a web article, or text that you write, paste or speak.
- **Reads it to you.** Each word lights as it is said, on the text and on the picture.
- **Translates in one tap.** Auto-detects Nepali or English and puts the translation directly under each paragraph over the internet via MyMemory, so translating needs a connection. On the web it asks once, before any text leaves the device. The sample pages carry their translations with them and show them offline.
- **Explains words.** Tap one for its meaning, keep it, and Aangan asks about it again after a day, then after longer.
- **Listens.** Read a sentence back and see which words were heard. There is no grade.
- **Dedicated note-taking & Nepali writing.** Full-screen note editor with built-in Roman-to-Nepali transliteration (`hamro gaun` -> हाम्रो गाउँ) or voice dictation.
- **Works in the background.** Reading and translating a whole book go on while you do something else, and can be paused or cancelled.
- **Has a teacher to call, if you want one.** Habre, a red panda, speaks Nepali first (switching to another language when asked), opens your pages, finds the news, listens to you read, points at the words and works on a board. This part is optional and uses Google Gemini with an adult's own free key: [docs/teacher.md](docs/teacher.md).

## The tools

Nothing comes with the app. Each on-device tool downloads when it is first needed and then runs on the device's own processor.

| | does | download |
|---|---|---|
| Glyph OCR | reads printed pages | 8.2 MB |
| Sakhiya Lite (1 MB model) | speaks Nepali and English (includes full pronunciation frontend & lexicon) | 7.5 MB |
| Sakhiya Laya Bi (5 MB model) | richer Nepali and English voice (includes full pronunciation frontend & lexicon) | 11.2 MB |
| Shrota | writes spoken Nepali, follows reading aloud | 30.6 MB |
| TransliterationLM | Roman letters to Nepali | 7.2 MB |
| Dictionary | Nepali and English words | 0.6 MB |

Translation runs online via MyMemory; there is no offline translator. The on-device models are small models made in Nepal. Where each came from, its licence and its limits: [MODELS.md](MODELS.md).

The Android and Windows apps need no server of ours. The list of tools and the small data files are inside them, and they download the models straight from public Hugging Face repositories.

## What it does not do

- It covers Nepali and English. It has nothing for Doteli, Tharu or the other languages of the province, and does not pretend to: no model we have knows them, and a machine's guess is worse than none.
- Translation, page reading and speech make mistakes. The original always stays in view, and any paragraph can be corrected.
- It has not been used in a classroom yet. [docs/validation.md](docs/validation.md) says what has to be checked, and what would make us change course.

## How it is made

```
spec/       what all three apps share: strings, icons, sample pages, the tool list's settings
core/       the models' engines in C++, and the logic that all three run, in JavaScript
web/        the site and the web app: plain HTML, CSS and JavaScript, no build step
android/    Kotlin and Compose
windows/    Rust, drawn by its own small interface kit
tools/      lists the models, builds the dictionary and fonts, puts releases on the site
tests/      tests of the web app, and a stand-in for the Gemini service
docs/       design, architecture, plans
```

[docs/architecture.md](docs/architecture.md) explains how the parts fit and why each was chosen.

## Run and host

The web app uses relative paths and has no build step. Any static file server works:

```bash
python3 -m http.server 8000 -d web
```

With the optional article proxy function:

```bash
node tests/serve.cjs 8000
```

### Hosting on GitHub Pages

The repository includes `.github/workflows/pages.yml` and `web/.nojekyll` to publish `web/` automatically on every push to `main`:

1. Fork or clone this repository on GitHub.
2. Open **Settings -> Pages** and set **Source** to **GitHub Actions**.
3. Push to `main` (or trigger **GitHub Pages** under **Actions**). The site publishes at `https://<owner>.github.io/<repo>/`.

See [docs/release.md](docs/release.md) for full hosting and release details.

### Native builds

Android (JDK 17 or later, Android SDK 36, NDK 27.2):

```bash
cd android && ./gradlew :app:assembleRelease
```

Windows, from Linux (Rust 1.77.2, mingw-w64) or on Windows itself:

```bash
cd windows && cargo build --release --target x86_64-pc-windows-gnu
```

Tests and contribution guidelines are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits and licences

- Code: [MIT](LICENSE).
- Models, dictionary and libraries: [MODELS.md](MODELS.md) and [core/third_party/README.md](core/third_party/README.md). The voice is synthetic, **Voice by Sakhiya**, and noncommercial, so Aangan is free to use and may not be sold.
- What existed before the hackathon and which AI tools were used: [DISCLOSURE.md](DISCLOSURE.md).
