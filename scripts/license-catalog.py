"""Regenerate the reviewed npm inventory and browser notices for this lockfile.

Requires Python 3.11+, PyYAML, curl and a clean frozen pnpm install. Network
access is opt-in. Only locked npm tarballs are fetched, without running scripts.
This tool inventories evidence. It cannot grant permissions or make legal decisions.
"""
import argparse
import base64
import collections
import concurrent.futures
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import tarfile
from urllib.parse import quote

import yaml


ROOT = Path(__file__).resolve().parents[1]
MODULES = ROOT / "node_modules"
STORE = MODULES / ".pnpm"
RECORD = ROOT / "licenses" / "sbom.cdx.json"
NOTICES = ROOT / "public" / "licenses" / "DEPENDENCIES.txt"
LOCK = ROOT / "pnpm-lock.yaml"
PACKAGE = ROOT / "package.json"
TARGETS = ("dependencies", "optionalDependencies")
NOTICE = re.compile(r"^(copying|licen[cs]e|notice|copyright|oss[_-]licenses?|third[_-]?party|patents?|unlicen[cs]e)([^a-zA-Z/].*|s)?$", re.I)


def text(data):
    return data.decode("utf-8-sig").replace("\r\n", "\n").replace("\r", "\n")


def file_text(path):
    return text(path.read_bytes())


def package_url(key):
    if not re.fullmatch(r"(@[A-Za-z0-9._-]+/)?[A-Za-z0-9._-]+@[.A-Za-z0-9_-]+", key):
        raise ValueError("Non-registry resolution requires manual review")
    name, version = key.rsplit("@", 1)
    return "https://registry.npmjs.org/" + name + "/-/" + name.split("/")[-1] + "-" + version + ".tgz"


def wanted(name):
    return NOTICE.match(name) or name == "package.json" or name.lower().startswith("readme")


def package_evidence(key, integrity, fetch):
    name, version = key.rsplit("@", 1)
    stem = key.replace("/", "+")
    url = package_url(key)
    for folder in sorted(STORE.glob(stem + "*")):
        if folder.name != stem and not folder.name.startswith(stem + "_"):
            continue
        base = folder / "node_modules" / name
        if not (base / "package.json").is_file():
            continue
        return {p.name: p.read_bytes() for p in base.iterdir() if p.is_file() and wanted(p.name)}
    if not fetch:
        raise ValueError("Missing package " + key + ". Install first or supply --fetch-missing for other platforms.")
    result = subprocess.run(
        ["curl", "--disable", "--fail", "--silent", "--show-error", "--proto", "=https",
         "--retry", "2", "--max-time", "180", url], check=True, stdout=subprocess.PIPE,
    )
    if hashlib.sha512(result.stdout).digest() != integrity:
        raise ValueError("npm tarball integrity mismatch for " + key)
    with tarfile.open(fileobj=io.BytesIO(result.stdout), mode="r:gz") as archive:
        return {entry.name.split("/")[-1]: archive.extractfile(entry).read()
                for entry in archive if entry.isfile() and entry.name.count("/") == 1
                and entry.size < 8_000_000 and wanted(entry.name.split("/")[-1])}


def license_evidence(key, files):
    metadata = json.loads(text(files["package.json"]))
    if metadata["name"] + "@" + metadata["version"] != key:
        raise ValueError("Unexpected package identity for " + key)
    license_id = metadata.get("license")
    if isinstance(license_id, dict):
        license_id = license_id["type"]
    evidence = sorted(n for n in files if NOTICE.match(n))
    if key == "combine-errors@3.0.3":
        # The release README explicitly declares MIT. No license field is present.
        if not any("\nMIT" in text(files[f]) for f in files if f.lower().startswith("readme")):
            raise ValueError("Recheck combine-errors")
        license_id = "MIT"
        evidence = ["Readme.md"]
    if not isinstance(license_id, str) or license_id in ("UNLICENSED", "UNKNOWN"):
        raise ValueError("Review license for " + key)
    if not evidence and key.startswith(("@img/sharp-libvips-", "isarray@")):
        evidence = [n for n in files if n.lower().startswith("readme")]
    return license_id, evidence


def purl(key):
    return "pkg:npm/" + quote(key.rsplit("@", 1)[0], safe="/") + "@" + key.rsplit("@", 1)[1]


def canonical(key):
    return key.split("(", 1)[0]


def generate(fetch):
    package = json.loads(file_text(PACKAGE))
    lock = yaml.load(file_text(LOCK), Loader=getattr(yaml, "CSafeLoader", yaml.SafeLoader))
    keys = sorted(lock["packages"])
    snapshots = lock["snapshots"]
    roots = lock["importers"]["."]
    if sorted(canonical(k) for k in snapshots) != keys:
        raise ValueError("Review peer resolution changes before regenerating the inventory")

    def initial(category):
        return [name + "@" + spec["version"] for name, spec in roots[category].items()]

    def children(key):
        return [name + "@" + version for category in TARGETS
                for name, version in snapshots[key].get(category, {}).items()]

    def closure(category):
        pending, seen = initial(category), set()
        while pending:
            key = pending.pop()
            if key not in seen:
                seen.add(key)
                pending.extend(children(key))
        return {canonical(k) for k in seen}

    runtime = closure("dependencies")
    development = closure("devDependencies")
    if runtime | development != set(keys):
        raise ValueError("Unreachable dependency in lockfile")
    direct = {canonical(k) for group in ("dependencies", "devDependencies") for k in initial(group)}
    hashes = {}
    for key in keys:
        value = lock["packages"][key]["resolution"]
        if not value.get("integrity", "").startswith("sha512-") or "tarball" in value:
            raise ValueError("Review nonstandard package " + key)
        hashes[key] = base64.b64decode(value["integrity"][7:], validate=True)
    by_key = {canonical(k): k for k in snapshots}
    notices = collections.defaultdict(set)

    def include(title, body):
        content = "\n".join(line.rstrip() for line in body.strip().splitlines())
        if not content or "\x00" in content:
            raise ValueError("Review notice " + title)
        notices[content].add(title)

    components = []
    app_id = package["name"] + "@" + package["version"]
    dependencies = [{"ref": app_id, "dependsOn": sorted(purl(k) for k in direct)}]
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        results = pool.map(lambda key: package_evidence(key, hashes[key], fetch), keys)
        for key, files in zip(keys, results):
            name, version = key.rsplit("@", 1)
            license_id, evidence = license_evidence(key, files)
            node = snapshots[by_key[key]]
            optional = bool(node.get("optional"))
            scope = ("optional" if optional else "required") if key in runtime else "excluded"
            # Native platform packages are installed separately. Their own files
            # carry the complete platform-specific notices and bundled licenses.
            for notice in evidence:
                if key not in runtime and not key.startswith("serwist@"):
                    continue
                if notice == "THIRD-PARTY-NOTICES.txt" and key.startswith("@next/safe-image-optimization-"):
                    continue
                if notice.lower().startswith("readme"):
                    if key.startswith("isarray@"):
                        include(key + " / " + notice, text(files[notice]).split("(MIT)")[-1])
                    continue
                include(key + " / " + notice, text(files[notice]))
            props = {
                "direct": key in direct, "runtime-graph": key in runtime,
                "development-graph": key in development, "optional": optional,
                "license-evidence": ", ".join(evidence) or "package.json (no root license file)",
            }
            components.append({
                "type": "library", "bom-ref": purl(key), "purl": purl(key),
                **({"group": name.split("/")[0]} if "/" in name else {}),
                "name": name.split("/")[-1], "version": version, "scope": scope,
                "licenses": [{"expression": license_id}],
                "hashes": [{"alg": "SHA-512", "content": hashes[key].hex()}],
                "externalReferences": [{"type": "distribution", "url": package_url(key)}],
                "properties": [{"name": "choirspace:" + k, "value": str(v).lower() if isinstance(v, bool) else v}
                               for k, v in props.items()],
            })
            dependencies.append({"ref": purl(key),
                                 "dependsOn": sorted({purl(canonical(k)) for k in children(by_key[key])})})

    # Nested modules and optional resources that a package-level scanner misses.
    for module, pattern in [("next", "dist/compiled/**/*LICENSE*"), ("pdfjs-dist", "**/LICENSE*")]:
        directory = MODULES / module
        for path in sorted(directory.glob(pattern)):
            if path.is_file() and path.parent != directory:
                include(module + "@" + package["dependencies"][module] + " / " + path.relative_to(directory).as_posix(), file_text(path))
    zlib = STORE / "pako@1.0.11/node_modules/pako/lib/zlib/deflate.js"
    header = file_text(zlib).split("// (C) ", 1)[1].split("\n\n", 1)[0]
    include("pako@1.0.11 / zlib source terms", "// (C) " + header)
    include("alphaTab / libvorbis", file_text(ROOT / "public/licenses/Xiph-COPYING.txt"))
    include("FreePats Upright Piano KW / CC0-1.0", file_text(ROOT / "public/licenses/CC0-1.0.txt"))
    include("alphaTab / Bravura", file_text(ROOT / "public/alphatab/font/Bravura-OFL.txt"))
    include("additional integrated libraries", file_text(ROOT / "licenses/ADDITIONAL.txt"))
    start = [
        "Choirspace · notices for the web application and its dependencies",
        "See /licenses/SOURCES.txt for source code, modifications and credits.",
        "Identical texts are grouped. Entries include optional components.",
        "Check each installed native or development package before redistributing binaries.",
        "Where the JSZip license gives a choice, this distribution selects MIT.",
    ]
    blocks = ["\n".join(start)]
    for body, titles in sorted(notices.items(), key=lambda item: min(item[1])):
        blocks.append("=====\n" + "\n".join(sorted(titles)) + "\n\n" + body)
    output = ("\n\n".join(blocks) + "\n").encode()
    report = {
        "bomFormat": "CycloneDX", "specVersion": "1.6", "version": 1,
        "metadata": {
            "component": {"type": "application", "bom-ref": app_id, "name": package["name"],
                          "version": package["version"], "licenses": [{"license": {"id": package["license"]}}]},
            "properties": [
                {"name": "choirspace:lock-sha256", "value": hashlib.sha256(file_text(LOCK).encode()).hexdigest()},
                {"name": "choirspace:notices-sha256", "value": hashlib.sha256(output).hexdigest()},
            ],
        },
        "components": components, "dependencies": dependencies,
    }
    print(f"{len(keys)} packages, {len(runtime)} reachable from regular dependencies, "
          f"{len(development - runtime)} development-only. Review all changes before distribution.")
    return {RECORD: (json.dumps(report, indent=2, ensure_ascii=False) + "\n").encode(), NOTICES: output}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch-missing", action="store_true", help="Download missing locked packages from npm")
    parser.add_argument("--write", action="store_true", help="Replace the two generated inventory files")
    args = parser.parse_args()
    for path, content in generate(args.fetch_missing).items():
        if args.write:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(content)
        elif not path.exists() or file_text(path).encode() != content:
            raise SystemExit("Review and regenerate " + path.relative_to(ROOT).as_posix())
