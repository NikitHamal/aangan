# Aangan आँगन

A child who speaks Tharu at home meets Nepali textbooks on the first day of school. Aangan is a set of picture books that starts in the language of home and crosses, one step at a time, into the language of school.

It is made for early-grade classrooms (classes 1 to 3) in Kailali and Kanchanpur, for speakers of Dangaura Tharu and Rana Tharu. Teachers can add Doteli, or any other language, themselves.

Built for UDAAN Provincial Hackathon, Sudurpashchim, problem ED-03: *How might we make curriculum-aligned digital educational content more accessible through Nepali and local languages?*

## Try it

| | |
|---|---|
| Web | https://aangan-app.pages.dev |
| Android 5 or later, 4.7 MB | https://aangan-app.pages.dev/downloads/aangan.apk |
| Windows 7 or later, 64 bit, 6.6 MB | https://aangan-app.pages.dev/downloads/aangan-x64.exe |
| Windows 32 bit, 6.8 MB | https://aangan-app.pages.dev/downloads/aangan-x86.exe |

A five-minute walk through the whole product is in [docs/demo.md](docs/demo.md).

## What it does

**The bridge.** Every page has the same sentence in two languages. Step 1 shows the home language. Step 2 puts it first with Nepali under it. Step 3 swaps them. Step 4 is Nepali alone. Practice made from the book itself moves the child up a step, or back down.

**The library.** 75 parallel books and 1,061 pages: 68 in Dangaura Tharu, 16 in Rana Tharu, all 75 in Nepali, 72 in English. All texts were written or translated by people. Books are listed under the ten themes of हाम्रो सेरोफेरो, the class 1 to 3 curriculum.

**The studio.** A teacher or parent adds a language to a book, or makes a lesson from a textbook page, by typing or by recording a speaker. The speaker gives consent first. A second person has to check a page before it can be shared. The result is one file that passes from phone to phone.

**Four small Nepali models, on the device.**

| | what a child or teacher gets | download |
|---|---|---|
| Sakhiya | hears the Nepali line, each word lit as it is said | 7.5 MB |
| Shrota | reads the line aloud and sees which words were heard | 30.6 MB |
| Glyph | photographs a textbook page and gets its text | 8.2 MB |
| TransliterationLM | types `hamro gaun`, gets हाम्रो गाउँ | 7.2 MB |

Nothing comes with the app. Books and models download when someone asks for them, and then work without internet. No account, no tracking, and a child's voice never leaves the device.

**One school connection.** The [school server](server/README.md) serves books, apps and models to a classroom over local Wi-Fi with no internet, and collects the pages teachers make.

## What it does not do

- It never makes up Tharu, Doteli or any other home language with a machine, and never synthesises speech in them. If no person has written a page, the page says so.
- It gives no marks for reading aloud. The listening model was trained on adults and has not been measured on children or on Tharu-accented Nepali.
- It has not been used in a classroom yet. [docs/validation.md](docs/validation.md) says what has to be checked, with whom, and what would make us change course.

## How it is made

```
spec/       what all three apps must do the same: strings, icons, learning rules, test answers
core/       speech, listening, page reading and typing in C++, one interface for Android and Windows
web/        the site and the web app: plain HTML, CSS and JavaScript, no build step
android/    Kotlin and Compose
windows/    Rust, drawn by its own small interface kit
server/     the school server: Django
tools/      builds the books, fonts, icons and model list
tests/      tests of the web app and the school server in a browser
docs/       design, rules, formats and plans
```

[docs/architecture.md](docs/architecture.md) explains how the parts fit and why each was chosen.

## Run it

The web app needs only a file server:

```bash
python3 -m http.server 8000 -d web
```

The school server:

```bash
pip install -r server/requirements.txt && python3 server/run.py
```

Android (JDK 17 or later, Android SDK 36, NDK 27.2):

```bash
cd android && ./gradlew :app:assembleRelease
```

Windows, from Linux (Rust 1.77.2, mingw-w64) or on Windows itself:

```bash
cd windows && cargo build --release --target x86_64-pc-windows-gnu
```

Tests are listed in [CONTRIBUTING.md](CONTRIBUTING.md), publishing in [docs/release.md](docs/release.md).

## Credits and licences

- Code: [MIT](LICENSE).
- Books: Let's Read, The Asia Foundation, and the authors, artists and translators named in [CONTENT-LICENCES.md](CONTENT-LICENCES.md). Creative Commons; some do not allow selling.
- Paintings on the front page and in the introduction: Mitthu Tharu and others, from the same books.
- Models: [MODELS.md](MODELS.md). Speech is synthetic, **Voice by Sakhiya**, and noncommercial.
- What existed before the hackathon and which AI tools were used: [DISCLOSURE.md](DISCLOSURE.md).

Because of the book and voice licences, Aangan is free to use and may not be sold.
