#!/usr/bin/env python3
"""Puts the built apps on the site: python3 tools/release.py

Copies the signed APK and the two Windows programs into web/downloads and writes downloads.json with their sizes and SHA-256.
Build them first: docs/release.md.
"""
import hashlib, json, pathlib, shutil, sys

root = pathlib.Path(__file__).parents[1]
out = root / "web/downloads"
builds = {
    "android": (root / "android/app/build/outputs/apk/release/app-release.apk", "aangan.apk"),
    "windows": (root / "windows/target/x86_64-pc-windows-gnu/release/aangan.exe", "aangan-x64.exe"),
    "windows32": (root / "windows/target/i686-pc-windows-gnu/release/aangan.exe", "aangan-x86.exe"),
}
out.mkdir(exist_ok=True)
about = {"version": (root / "VERSION").read_text().strip()}
for name, (built, to) in builds.items():
    if not built.is_file():
        sys.exit(f"{built.relative_to(root)} is not built")
    data = built.read_bytes()
    if len(data) > 25_000_000:
        sys.exit(f"{to} is larger than the 25 MB that Cloudflare Pages allows")
    shutil.copyfile(built, out / to)
    about[name] = {"file": to, "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}
    print(f"{to}  {len(data) / 1e6:.1f} MB")
(out / "downloads.json").write_text(json.dumps(about, indent=1) + "\n")
