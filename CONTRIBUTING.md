# Contributing

## The most useful help is not code

- **You speak Tharu, Doteli or another language of Sudurpashchim:** add a language to a book in Studio, or tell us which words are wrong.
- **You teach class 1 to 3:** tell us which theme a book belongs to, and what your class did with it.

Never submit text in a home language that a machine wrote, or a recording without the speaker's consent.

## Code

Read [AGENTS.md](AGENTS.md) for the rules and [docs/architecture.md](docs/architecture.md) for the shape. A change in behaviour or look goes into all three apps in one pull request.

## Tests

| part | command |
|---|---|
| Shared files are in step | `python3 tools/sync.py --check` |
| Web app, in Chromium with Playwright | `node tests/web.cjs` |
| School server, in a browser | `node tests/school.cjs` |
| School server | `python3 server/manage.py test` from `server/` |
| Native core, four models | `python3 core/tests/run.py build/core/aangan-core models` |
| Word list | `node core/tests/words.mjs build/core/aangan-words models/keys/lex_ne.tsv` |
| Android | `./gradlew :app:testReleaseUnitTest :app:lintRelease` from `android/` |
| Windows logic and screens, on any system | `cargo test --release` from `windows/` |

`python3 tools/models.py models` lays out the models for the core tests.

## Commits

Say what changed for a reader, in one plain line. Name AI tools that helped with a `Co-Authored-By` line.
