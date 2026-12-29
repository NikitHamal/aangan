# Publishing

## The site

`web/` is the whole site. On Cloudflare: Workers & Pages, Create, Pages, connect this repository, project name `aangan-app`, no build command, output folder `web`. Every push to `main` then publishes.

The *Backup site* workflow puts the same folder on GitHub Pages. Turn Pages on once in the repository settings (Source: GitHub Actions) and run it by hand.

The native apps do not use the site: their tool list is built in, and `tools/models.py` says where each file comes from. If the site gets another address, change the `og:image` line in `web/index.html`.

Files must stay under 25 MB each, which is why the larger models are in parts.

## A new version

1. Set `VERSION`, `versionCode` in `android/app/build.gradle.kts`, `version` in `windows/Cargo.toml`, and add to `CHANGELOG.md`.
2. If anything in `web/` that the app shell uses has changed, raise `SHELL` in `web/sw.js`.
3. Run every test in `CONTRIBUTING.md`, and call Habre once from each app with a real key.
4. Build the apps:

```bash
cd android && ./gradlew :app:assembleRelease
```

```bash
cd windows && cargo build --release --target x86_64-pc-windows-gnu && cargo build --release --target i686-pc-windows-gnu
```

5. Put them on the site, with sizes and checksums:

```bash
python3 tools/release.py
```

6. Commit, push, and tag the version.

## The Android key

Phones accept an update only if it is signed with the same key as the installed app. The key is not in this repository. Put its path and password in `android/keystore.properties` (ignored by git):

```
store=/path/to/aangan-release.jks
password=...
alias=aangan
```

Without that file the build uses the debug key, which is fine for trying things and must not be published. Keep two copies of the key. If it is lost, everyone has to uninstall and install again.

## Windows

The programs are single files with no installer. On the first start they add Aangan to the Start menu, so that it can be searched for. They are not code-signed. SmartScreen shows a warning on first start: More info, Run anyway. Signing needs a paid certificate.
