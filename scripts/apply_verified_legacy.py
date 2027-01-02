"""Apply the already-tested lightweight Jekyll release to the existing main
branch without changing the configured Pages source or removing any datasets."""
import argparse, json, os, shutil, subprocess, urllib.request
from pathlib import Path
from build_lightweight_pages import REPO, is_worker, fetch_tree
def api(path):
    req=urllib.request.Request("https://api.github.com/repos/"+REPO+path,headers={
        "Authorization":"Bearer "+os.environ["GH_TOKEN"],"Accept":"application/vnd.github+json",
        "User-Agent":"Matej verified branch release"})
    with urllib.request.urlopen(req,timeout=60) as r:return json.load(r)
def code_tree(entries):
    suffixes=(".html",".htm",".js",".mjs",".css",".svg",".wasm",".webmanifest")
    helpers={"scripts/build_lightweight_pages.py","scripts/pages-data-bridge.js",
             "scripts/legacy_pages_verify.py","scripts/test_lightweight_pages.py","scripts/world-source-map.json","world-source-map.json"}
    return {e["path"]:e["sha"] for e in entries if e["type"]=="blob" and
            ((e["path"].lower().endswith(suffixes) and not e["path"].startswith((".github/","scripts/"))) or e["path"] in helpers)}
def verify_source(tested):
    root=api("/git/commits/"+tested)["tree"]["sha"]
    prior=api("/git/trees/"+root+"?recursive=1")
    if prior.get("truncated"):raise RuntimeError("Incomplete verified source tree")
    before=code_tree(prior["tree"]);now=code_tree(fetch_tree())
    changed=[p for p in set(before)|set(now) if before.get(p)!=now.get(p)]
    if changed:raise RuntimeError("UI source changed after preview; verify again before publishing: "+", ".join(sorted(changed)[:25]))
    print("SOURCE_MATCH",len(before),"verified UI and helper files",flush=True)
def apply(plan,site):
    if Path("_config.yml").exists():raise RuntimeError("Unexpected existing Jekyll config; do not overwrite")
    if not Path(".nojekyll").is_file():raise RuntimeError("Original Pages marker not present; re-check source")
    changed=[]
    for p in plan["selected"]:
        if p.lower().endswith((".html",".htm")) or is_worker(p):
            src=site/p;dest=Path(p)
            if not src.is_file() or not dest.is_file():raise RuntimeError("Missing selected code "+p)
            if src.read_bytes()!=dest.read_bytes():
                shutil.copyfile(src,dest);changed.append(p)
    # Update the user-visible audit to describe the successfully tested
    # release. If a reader sees it on Pages, the new release is public.
    portal=Path("presun-lovable.html")
    old="Nové zdrojové opravy čekají na vyřešení chyby publikování GitHub Pages (5,18 GB dat, nad limitem 1 GB webu)."
    new="Odlehčené vydání prošlo kontrolou všech 98 unikátních adres. Velká data zůstávají v původním repozitáři; některé externí zdroje jsou stále nedostupné."
    text=portal.read_text(encoding="utf-8")
    if old in text:portal.write_text(text.replace(old,new),encoding="utf-8")
    audit=Path("kontrola-jizdnich-radu-2026-12-29.html")
    text=audit.read_text(encoding="utf-8")
    text=text.replace("<strong>Blokuje publikování:</strong>","<strong>Dřívější blokace publikování:</strong>")
    text=text.replace("Opravy jsou uložené v GitHubu, ale není potvrzeno jejich nasazení na veřejný web. Starší zveřejněné verze mohou být stále dostupné. Nutné oddělit publikovaný web od objemných datových souborů bez ztráty dat.",
        "Odlehčené vydání prošlo kontrolou všech 98 unikátních adres; velká data zůstávají v původním repozitáři. Pokud tuto aktualizaci čteš na veřejném webu, nové vydání je nasazené. Úplnost externích jízdních řádů ani GPS tím není zaručena.")
    audit.write_text(text,encoding="utf-8")
    for p in ("presun-lovable.html","kontrola-jizdnich-radu-2026-12-29.html"):
        if p not in changed:changed.append(p)
    for p in ("_radar-data-bridge.js","_pages-build.json"):
        if Path(p).exists():raise RuntimeError("Unexpected existing helper "+p)
        shutil.copyfile(site/p,p);changed.append(p)
    Path("_config.yml").write_text(json.dumps(plan["config"],ensure_ascii=False,indent=2),encoding="utf-8")
    changed.append("_config.yml")
    # Removing a zero-byte publishing marker is reversible in Git. All the
    # timetable/GPS files remain untouched in the original branch.
    subprocess.run(["git","rm","--",".nojekyll"],check=True)
    subprocess.run(["git","add","--sparse","--",*changed],check=True)
    print("LEGACY_PATCH",len(changed),"code/config files, no transit data removed",flush=True)
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--tested-commit",required=True)
    p.add_argument("--plan",type=Path,required=True);p.add_argument("--site",type=Path,required=True)
    a=p.parse_args()
    verify_source(a.tested_commit)
    apply(json.loads(a.plan.read_text()),a.site)
