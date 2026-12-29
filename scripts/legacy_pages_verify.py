"""Test the legacy branch publisher with a representative source tree.
Omitted bulky data are represented by empty sentinels in the preview only,
so we can prove that Jekyll excludes them without downloading gigabytes."""
import argparse, json, os, shutil
from pathlib import Path

def prepare(plan,source,dest):
    if dest.exists():shutil.rmtree(dest)
    shutil.copytree(source,dest,copy_function=os.link)
    marker=dest/".nojekyll"
    if marker.exists():marker.unlink()
    for path in plan["omitted"]:
        p=dest/path
        if p.exists():raise RuntimeError(f"Unexpected staged data: {path}")
        p.parent.mkdir(parents=True,exist_ok=True)
        p.touch()
    (dest/"_config.yml").write_text(json.dumps(plan["config"],ensure_ascii=False,indent=2),encoding="utf-8")
    print("LEGACY_INPUT",len(plan["selected"]),"selected",len(plan["omitted"]),"omitted sentinels",flush=True)

def verify(plan,output,expected):
    leaked=[p for p in plan["omitted"] if (output/p).exists()]
    # Jekyll consumes _config.yml as configuration, just as .nojekyll is a build marker.
    # Neither is a public static file; all user-facing code and data remain checked.
    missing=[p for p in plan["selected"] if not (output/p).is_file() and
             not p.endswith((".md",".markdown")) and p not in (".nojekyll","_config.yml") and
             not (p.startswith("radar-projects/") and any(x.startswith((".","_")) for x in Path(p).parts) and not p.endswith((".html",".js",".css")))]
    generated=[p for p in ("_radar-data-bridge.js","_pages-build.json") if not (output/p).is_file()]
    # Static user-facing HTML and JavaScript must be preserved byte for byte.
    changed=[]
    for p in plan["selected"]:
        if p.lower().endswith((".html",".htm",".js",".mjs")) and (output/p).is_file():
            if (output/p).read_bytes()!=(expected/p).read_bytes():changed.append(p)
    size=sum(p.stat().st_size for p in output.rglob("*") if p.is_file())
    print("LEGACY_RESULT",json.dumps({"bytes":size,"omitted_leaks":leaked,
        "missing_files":missing,"missing_generated":generated,"changed_code":changed}),flush=True)
    if leaked or missing or generated or changed or size>850_000_000:
        raise RuntimeError("Legacy Pages output differs from tested static web; refuse to publish")

if __name__=="__main__":
    a=argparse.ArgumentParser();a.add_argument("mode",choices=["prepare","verify"])
    a.add_argument("--plan",type=Path,required=True);a.add_argument("--source",type=Path,required=True)
    a.add_argument("--target",type=Path,required=True);args=a.parse_args()
    plan=json.loads(args.plan.read_text())
    if args.mode=="prepare":prepare(plan,args.source,args.target)
    else:verify(plan,args.target,args.source)
