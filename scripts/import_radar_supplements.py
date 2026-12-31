"""Refresh extra documented GTFS sources for existing maps."""
import json
from pathlib import Path
import nove_radary as importer

importer.ROOT = Path("public-extra-gtfs/supplements")
importer.CFG = json.loads((importer.ROOT / "sources.json").read_text())
if __name__ == "__main__":
    importer.main()
