# Publishing

## The site

`web/` is the whole site and uses relative paths throughout so it works both at a root domain and under a repository subpath such as `https://<owner>.github.io/aangan/`.

### GitHub Pages (primary)

`.github/workflows/pages.yml` deploys `web/` automatically on every push to `main` (and on manual `workflow_dispatch`). `web/.nojekyll` disables Jekyll processing so all static assets serve as-is.

To enable on a fork or new repository:

1. Open **Settings -> Pages** and set **Source** to **GitHub Actions**.
2. Push to `main` or run the **GitHub Pages** workflow under **Actions**.
3. If the repository owner or name changes, update the `og:image` URL in `web/index.html`.

### Cloudflare Pages (optional, for `/api/page`)

For server-side web article fetching (`/api/page` via `functions/`), Cloudflare Pages can also serve `web/`: Workers & Pages -> Create -> Pages -> connect this repository, no build command, output folder `web`. Files stay under 25 MB each, which is why the larger models are split into parts.

The native apps do not depend on the site: their tool list is built in, and `tools/models.py` says where each file comes from.

## A new version

1. Raise `VERSION` (such as 1.0.1), `versionCode` in `android/app/build.gradle.kts`, `version` in `windows/Cargo.toml`, and add to `CHANGELOG.md`.
2. If anything in `web/` that the app shell uses has changed, raise `SHELL` in `web/sw.js`.
3. Run every test in `CONTRIBUTING.md`, and call Habre once from each app with a real key.
4. Commit and push to `main`. That publishes it: there is nothing to build, copy or tag by hand.

## What the push does

`.github/workflows/release.yml` builds the signed Android app and both Windows programs. When `VERSION` on `main` is a number that is not out yet, it makes the release `v<VERSION>` with `aangan.apk`, `aangan-x64.exe`, `aangan-x86.exe` and `SHA256SUMS.txt`, takes the notes from `CHANGELOG.md`, marks it as the latest and publishes the site again.

- A push that keeps the same `VERSION` publishes no apps. A release that is out is never changed or added to.
- Other branches only build. Their files are under **Actions**, on the run.
- `.github/workflows/pages.yml` fetches the newest release's files each time it publishes the site, so every download button and link gives the latest release. The copies in `web/downloads` in this repository are used only where there is no release yet, such as on a fork, and on Cloudflare Pages.

To build the apps yourself, and put them in `web/downloads` for one of those:

```bash
cd android && ./gradlew :app:assembleRelease
cd ../windows && cargo build --release --target x86_64-pc-windows-gnu && cargo build --release --target i686-pc-windows-gnu
cd .. && python3 tools/release.py
```

## The Android key

Phones accept an update only if it is signed with the same key as the installed app. The key is not in this repository. In CI, it is supplied via repository secrets (`AANGAN_KEYSTORE_B64`, `AANGAN_PASSWORD`, `AANGAN_ALIAS`). For local release builds, put its path and password in `android/keystore.properties` (ignored by git):

```
store=/path/to/aangan-release.jks
password=...
alias=aangan
```

Without that file the build uses the debug key, which is fine for trying things and must not be published. Keep two copies of the key. If it is lost, everyone has to uninstall and install again.

## Windows

The programs are single files with no installer. On the first start they add Aangan to the Start menu, so that it can be searched for.
