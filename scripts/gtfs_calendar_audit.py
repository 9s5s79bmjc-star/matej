"""Audit real GTFS service dates without generating future vehicle positions."""
import collections
import datetime as dt
from bisect import bisect_left, bisect_right

WEEKDAYS=("monday","tuesday","wednesday","thursday","friday","saturday","sunday")
def calendar_audit(rows, route_ids, today, trip_ids=None):
    horizon=max(today+dt.timedelta(days=93),dt.date(2027,3,31))
    days=[today+dt.timedelta(days=i) for i in range((horizon-today).days+1)]
    keys=[d.strftime("%Y%m%d") for d in days]
    date_idx={d:i for i,d in enumerate(keys)}
    weekdays=[sum(1<<i for i,d in enumerate(days) if d.weekday()==w) for w in range(7)]
    service=collections.defaultdict(int)
    for r in rows("calendar.txt"):
        sid=r.get("service_id")
        if not sid:continue
        start,end=r.get("start_date",""),r.get("end_date","")
        if len(start)!=8 or len(end)!=8 or not start.isdigit() or not end.isdigit() or start>end:continue
        lo=bisect_left(keys,start);hi=bisect_right(keys,end)
        if lo>=hi:continue
        week=0
        for w,name in enumerate(WEEKDAYS):
            if r.get(name)=="1":week|=weekdays[w]
        service[sid]|=week&((1<<hi)-(1<<lo))
    for r in rows("calendar_dates.txt"):
        sid=r.get("service_id");i=date_idx.get(r.get("date"))
        if not sid or i is None:continue
        if r.get("exception_type")=="1":service[sid]|=1<<i
        elif r.get("exception_type")=="2":service[sid]&=~(1<<i)
    templates=collections.Counter()
    for r in rows("trips.txt"):
        sid=r.get("service_id")
        if r.get("route_id") in route_ids and (trip_ids is None or r.get("trip_id") in trip_ids) and service.get(sid,0):templates[sid]+=1
    counts=[0]*len(days)
    for sid,n in templates.items():
        mask=service[sid]
        while mask:
            bit=mask&-mask;counts[bit.bit_length()-1]+=n;mask^=bit
    return {"scope":"published service dates for eligible GTFS trips; not stop-time validation or bookings",
            "horizon":horizon.isoformat(),"active_through":next((days[i].isoformat() for i in reversed(range(len(days))) if counts[i]),None),
            "daily_trip_templates":{d.isoformat():n for d,n in zip(days,counts)},
            "templates":sum(templates.values())}

def combine_audits(reports):
    totals=collections.Counter()
    for r in reports:totals.update(r["daily_trip_templates"])
    dates=sorted(totals)
    return {"scope":"published source-calendar trip templates; may overlap; not reservations",
        "horizon":max((r["horizon"] for r in reports),default=None),
        "active_through":next((d for d in reversed(dates) if totals[d]),None),
        "daily_trip_templates":{d:totals[d] for d in dates},
        "templates":sum(r["templates"] for r in reports)}
class NoCurrentTrips(ValueError):
    def __init__(self,message,calendar):
        super().__init__(message)
        self.calendar=calendar

def write_calendar_index(base, refreshed_ids):
    """Combine small per-source reports; failed imports retain the previous proof, explicitly labelled."""
    import json
    from pathlib import Path
    base=Path(base)
    reports=[]
    for p in sorted(base.glob("*-calendar.json")):
        try:
            data=json.loads(p.read_text(encoding="utf-8"))
            for entry in data.get("sources", []):
                entry=dict(entry)
                entry["checked"]=data.get("generated")
                if entry.get("id") not in refreshed_ids:entry["status"]="retained"
                reports.append(entry)
        except (ValueError,OSError) as exc:print("Calendar report skipped",p,exc,flush=True)
    target=base/"calendar-index.json"
    tmp=target.with_suffix(".tmp")
    tmp.write_text(json.dumps({"generated":dt.datetime.now(dt.timezone.utc).isoformat(),"sources":reports},ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    tmp.replace(target)
