"""Synchronize internal world-map source views from canonical maintenance pages."""
import json
from pathlib import Path
from build_lightweight_pages import WORLD_SOURCES, RETIRED_PORTALS, inject_html, internalize_source

for source, target in WORLD_SOURCES.items():
    origin=Path(source)
    if not origin.is_file():
        raise RuntimeError("Missing canonical source: "+source)
    dest=Path(target)
    dest.parent.mkdir(parents=True,exist_ok=True)
    text=inject_html(internalize_source(source,origin.read_text(encoding="utf-8-sig")))
    dest.write_text(text,encoding="utf-8")
root_map=Path("world-source-map.json")
root_map.write_text(Path("scripts/world-source-map.json").read_text(encoding="utf-8"),encoding="utf-8")
config_path=Path("_config.yml")
config=json.loads(config_path.read_text(encoding="utf-8"))
config["exclude"]=sorted(set(config.get("exclude",[])) | set(WORLD_SOURCES) | RETIRED_PORTALS)
config_path.write_text(json.dumps(config,ensure_ascii=False,indent=2),encoding="utf-8")
