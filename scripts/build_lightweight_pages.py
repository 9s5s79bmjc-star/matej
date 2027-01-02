"""Build only deployable web files from the original repository. Never delete
or move source data. Use a sparse checkout to avoid downloading gigabytes of
historic feeds. The runtime bridge requests the real current public data."""
import argparse, datetime, json, os, re, shutil, subprocess, urllib.request
from pathlib import Path

REPO = "9s5s79bmjc-star/matej"
DATA = re.compile(r"\.(json|jsonl|geojson|gz|zip|csv|tsv|txt|pb|pbf|bin|parquet|xml)$", re.I)
MAX_DATA = 1_000_000
MAX_SITE = 850_000_000
HELPERS = ("scripts/build_lightweight_pages.py", "scripts/pages-data-bridge.js",
           "scripts/test_lightweight_pages.py", "scripts/legacy_pages_verify.py", "scripts/world-source-map.json")
BRIDGE = '<script src="/matej/_radar-data-bridge.js"></script>'
WORLD_SOURCES = json.loads(Path(__file__).with_name("world-source-map.json").read_text(encoding="utf-8"))
WORLD_ALIAS_PATHS = set(WORLD_SOURCES.values())
RETIRED_PORTALS = {"radary-lovable.html", "nove-radary/index.html",
                   "coach-world-radar/README.md"}  # Jekyll readme-index must not recreate retired index.html

def public_path(p):
    return WORLD_SOURCES.get(p, p)

def internalize_source(p, raw):
    # Preserve the source's directory so relative Worker/GTFS URLs are unchanged.
    if p == "britanie-radar.html":
        raw = raw.replace("./britanie-coach-radar.html?", "./world-source-britanie-coach-radar.html?")
    if p == "nocni-radar.html":
        raw = raw.replace("./coach-world-radar/?", "./coach-world-radar/world-source.html?")
    return raw


def git(*args):
    return subprocess.check_output(["git", *args], text=True).strip()

def fetch_tree():
    sha = git("rev-parse", "HEAD^{tree}")
    token = os.environ.get("GH_TOKEN")
    if not token:
        raise RuntimeError("GH_TOKEN is required to fetch tree metadata")
    url = f"https://api.github.com/repos/{REPO}/git/trees/{sha}?recursive=1"
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}",
        "Accept":"application/vnd.github+json","User-Agent":"Matej lightweight Pages build"})
    with urllib.request.urlopen(req,timeout=60) as r:
        tree=json.load(r)
    if tree.get("truncated"):
        raise RuntimeError("Incomplete tree; refuse to publish")
    return tree["tree"]

def select(entries):
    selected, omitted = [], []
    for e in entries:
        if e["type"]!="blob": continue
        p=e["path"]
        if p in WORLD_ALIAS_PATHS or p in RETIRED_PORTALS: continue
        if p.startswith((".github/","scripts/")) or any(x in (".git","node_modules") for x in Path(p).parts):
            continue
        if e.get("mode")=="120000":
            raise RuntimeError(f"Unexpected symlink in public source: {p}")
        # Atomic feed downloads can leave tracked temporary files. They are
        # not deployable assets, and Jekyll filters them out of branch builds.
        # Leave them in the source repository; never stage or serve them.
        if p.lower().endswith(".tmp"):
            continue
        if DATA.search(p) and e["size"]>MAX_DATA and not p.startswith("nove-radary/"):
            omitted.append(e); continue
        selected.append(e)
    size=sum(e["size"] for e in selected)
    if size>MAX_SITE-10_000_000:
        raise RuntimeError(f"Selected source files too large: {size} bytes")
    return selected, omitted

def sparse(selected):
    # Anchor every literal path; escape gitignore pattern metacharacters.
    def pattern(p):
        return "/" + re.sub(r"([\\*?\[\]!# ])", r"\\\1",p)
    paths=[e["path"] for e in selected]+list(HELPERS)+sorted(WORLD_ALIAS_PATHS)
    subprocess.run(["git","sparse-checkout","set","--no-cone","--stdin"],
        input="\n".join(pattern(p) for p in paths)+"\n",text=True,check=True)

def inject_html(raw):
    if BRIDGE in raw or '<script src="/matej/_radar-data-bridge.js?' in raw: return raw
    # Synchronous and before any application code. Preserve the document doctype.
    m=re.search(r"<head\b[^>]*>",raw,re.I)
    if m: return raw[:m.end()]+BRIDGE+raw[m.end():]
    m=re.search(r"<!doctype[^>]*>",raw,re.I)
    if m: return raw[:m.end()]+BRIDGE+raw[m.end():]
    return BRIDGE+raw

def is_worker(p):
    return p.lower().endswith((".js",".mjs")) and re.search(r"worker(?:[-._/a-z0-9]*)\.m?js$",p,re.I)

def inject_worker(raw,bridge):
    # Keep a top-level use strict directive effective.
    m=re.match(r'(\ufeff?\s*(?:(?://[^\n]*\n|/\*[\s\S]*?\*/)\s*)*[\'"]use strict[\'"]\s*;)',raw)
    if m: return raw[:m.end()]+"\n"+bridge+"\n"+raw[m.end():]
    return bridge+"\n"+raw

def build(selected,omitted,out,bridge):
    if out.exists(): shutil.rmtree(out)
    out.mkdir(parents=True)
    for e in selected:
        p=e["path"]; src=Path(p); dest=out/public_path(p)
        if not src.is_file(): raise RuntimeError(f"Missing selected file: {p}")
        dest.parent.mkdir(parents=True,exist_ok=True)
        if p.lower().endswith((".html",".htm")):
            dest.write_text(inject_html(internalize_source(p, src.read_text(encoding="utf-8-sig"))),encoding="utf-8")
        elif is_worker(p):
            dest.write_text(inject_worker(src.read_text(encoding="utf-8-sig"),bridge),encoding="utf-8")
        else: shutil.copyfile(src,dest)
    (out/"_radar-data-bridge.js").write_text(bridge,encoding="utf-8")
    (out/".nojekyll").touch()
    size=sum(p.stat().st_size for p in out.rglob("*") if p.is_file())
    if size>MAX_SITE: raise RuntimeError(f"Built site exceeds safe size: {size} bytes")
    meta={"commit":git("rev-parse","HEAD"),"size_bytes":size,"included_files":len(selected),
          "remote_data_files":len(omitted),"remote_data_bytes":sum(e["size"] for e in omitted),
          "remote_probe":min(omitted,key=lambda e:e["size"])["path"] if omitted else None,
          "built_at":datetime.datetime.now(datetime.timezone.utc).isoformat(),
          "data_mode":"current public raw data; local small snapshots when unavailable"}
    (out/"_pages-build.json").write_text(json.dumps(meta,indent=2),encoding="utf-8")
    for p in ("index.html","presun-lovable.html","kontrola-jizdnich-radu-2026-12-29.html"):
        if not (out/p).exists(): raise RuntimeError(f"Required page missing: {p}")
    print("BUILD_RESULT",json.dumps(meta),flush=True)


def write_legacy_plan(selected,omitted,dest):
    # Jekyll normally ignores underscore-prefixed files; explicitly include
    # every selected small data file and the two generated helper files.
    included=["_radar-data-bridge.js","_pages-build.json"]
    # Exact exclusions are authoritative in Jekyll 3.x. Broad extension globs
    # cannot be overridden by per-file includes. Use a future-proof directory
    # glob only when it matches no selected local fallback file.
    excluded={e["path"] for e in omitted} | set(WORLD_SOURCES) | RETIRED_PORTALS
    kept=[public_path(e["path"]) for e in selected]
    from collections import defaultdict
    groups=defaultdict(list)
    for e in omitted:
        p=Path(e["path"])
        suffix=next((x for x in (".jsonl.gz",".json.gz",".csv.gz",".gz",".json",".zip",".csv",".txt",".jsonl",".geojson") if p.name.lower().endswith(x)),None)
        if suffix and str(p.parent)!=".":groups[(str(p.parent),suffix)].append(e["path"])
    for (folder,suffix),members in groups.items():
        if len(members)<2:continue
        if not any(p.startswith(folder+"/") and p.lower().endswith(suffix) for p in kept):
            excluded.add(folder+"/*"+suffix)
    config={"include":included,"exclude":["scripts",".github","node_modules","**/*.tmp",*sorted(excluded)],"markdown":"kramdown"}
    plan={"config":config,"selected":kept,
          "omitted":sorted({e["path"] for e in omitted} | set(WORLD_SOURCES) | RETIRED_PORTALS)}
    dest.write_text(json.dumps(plan,ensure_ascii=False),encoding="utf-8")

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--out",type=Path,required=True)
    parser.add_argument("--tree-json",type=Path,help="Use supplied tree metadata for local verification")
    parser.add_argument("--no-sparse",action="store_true",help="Use existing checkout")
    parser.add_argument("--legacy-plan",type=Path,help="Write the legacy Pages configuration and data selection metadata")
    args=parser.parse_args()
    # Read helper before updating sparse checkout.
    bridge=Path("scripts/pages-data-bridge.js").read_text(encoding="utf-8")
    entries=json.loads(args.tree_json.read_text())["tree"] if args.tree_json else fetch_tree()
    selected,omitted=select(entries)
    print("SELECTED",len(selected),"OMITTED_DATA",len(omitted),flush=True)
    if not args.no_sparse: sparse(selected)
    build(selected,omitted,args.out,bridge)
    if args.legacy_plan:
        write_legacy_plan(selected,omitted,args.legacy_plan)
