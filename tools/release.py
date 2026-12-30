#!/usr/bin/env python3
"""Puts the apps on the site: python3 tools/release.py [folder version]

Copies the signed APK and the two Windows programs into web/downloads and writes downloads.json with their sizes and SHA-256.
With a folder, it takes a release's files from there: .github/workflows/pages.yml does that each time the site is published.
Without one, it takes the apps built here: docs/release.md.
"""
import hashlib, json, pathlib, shutil, sys

root = pathlib.Path(__file__).parents[1]
out = root / "web/downloads"
builds = {
    "android": (root / "android/app/build/outputs/apk/release/app-release.apk", "aangan.apk"),
    "windows": (root / "windows/target/x86_64-pc-windows-gnu/release/aangan.exe", "aangan-x64.exe"),
    "windows32": (root / "windows/target/i686-pc-windows-gnu/release/aangan.exe", "aangan-x86.exe"),
}
version = (root / "VERSION").read_text().strip()
if len(sys.argv) == 3:
    folder, version = pathlib.Path(sys.argv[1]), sys.argv[2]
    builds = {name: (folder / to, to) for name, (_, to) in builds.items()}
out.mkdir(exist_ok=True)
about = {"version": version}
for name, (built, to) in builds.items():
    if not built.is_file():
        sys.exit(f"{built} is missing")
    data = built.read_bytes()
    if len(data) > 25_000_000:
        sys.exit(f"{to} is larger than the 25 MB that Cloudflare Pages allows")
    shutil.copyfile(built, out / to)
    about[name] = {"file": to, "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}
    print(f"{to}  {len(data) / 1e6:.1f} MB")
(out / "downloads.json").write_text(json.dumps(about, indent=1) + "\n")
