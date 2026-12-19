"""Validate the generated, compressed timetable before publishing it."""
import base64,gzip,json,sys,math
from pathlib import Path
from road_shapes import valid_shape, shape_matches_stops
p=Path(__file__).with_name("data.js")
d=json.loads(gzip.decompress(base64.b64decode(json.loads(p.read_text().strip().removeprefix("window.RJ_DATA_GZ=").removesuffix(";")))))
assert len(d["dates"])==len(d["starts"]) and d["trips"],"missing dataset"
shapes=d.get("shapes",[]);counts={"train":0,"bus":0};seen=set()
assert all(valid_shape(s) for s in shapes), "Invalid coordinate or distance in shared map geometry"
for t in d["trips"]:
    assert t["type"]=="bus",("radar contains non-bus trip",t["name"])
    assert len(t["stops"])>=2
    assert t["stops"][0][1]<=t["stops"][-1][2]
    for day in t["days"]:
        assert 0<=day<len(d["starts"])
        key=(t["source"],t["id"],day)
        assert key not in seen,("duplicate trip id and date",key)
        seen.add(key);counts[t["type"]]+=1
    if "shapeRef" in t:
        assert 0<=t["shapeRef"]<len(shapes)
        assert shape_matches_stops(shapes[t["shapeRef"]],t["stops"]),("route geometry not aligned to stops",t["id"])
    if t.get("shape"):
        assert shape_matches_stops(t["shape"],t["stops"]),("invalid inline route geometry",t["id"])
    for s in t["stops"]:
        assert len(s)==6 and s[1]<=s[2]
        if s[3]:
            assert len(s[3])==2 and all(math.isfinite(x) for x in s[3]) and 30<=s[3][0]<=75 and -20<=s[3][1]<=50
    if t["source"]=="reservation" and t["type"]=="bus":
        assert t["stops"][0][0]!=t["stops"][-1][0],("ambiguous loop",t["id"])
print("Verified dated trip records",counts,"shared shapes",len(shapes))
