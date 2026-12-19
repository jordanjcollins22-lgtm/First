"""Wind damage reports for Harford County, MD (trees, wires, roofs down; measured gusts).

Usage: python -I scripts/pull-harford-wind.py src/lib/data/harford-wind.json /path/to/StormEvents_details-*.csv.gz ...
Free data, no key:
  - NOAA NCEI Storm Events (www.ncei.noaa.gov/pub/data/swdi/stormevents/csvfiles/), the official record.
  - SPC daily storm reports (www.spc.noaa.gov/climo/reports/) for days after the last NCEI report,
    which runs a few months behind.
Why reports and not a gust map: model gust maps (HRRR) badly undercount thunderstorm wind here,
e.g. 7/28/2023 shows 50 mph while the NWS logged 81 mph and hundreds of trees down.
"""
import csv, gzip, io, json, sys, datetime as dt, urllib.request

OUT = sys.argv[1]
KT_TO_MPH = 1.15078

def short(text):
    text = (text or "").strip()
    return text if len(text) <= 160 else text[:157].rsplit(" ", 1)[0] + "..."

# 1. Damage reports
reports = []
for f in sys.argv[2:]:
    for r in csv.DictReader(gzip.open(f, "rt", errors="replace")):
        if r["STATE"] != "MARYLAND" or "HARFORD" not in r["CZ_NAME"]: continue
        if r["EVENT_TYPE"] not in ("Thunderstorm Wind", "High Wind", "Tornado"): continue
        if not r["BEGIN_LAT"]: continue
        ym, day, hhmm = r["BEGIN_YEARMONTH"], int(r["BEGIN_DAY"]), int(r["BEGIN_TIME"])
        offset = int(r["CZ_TIMEZONE"].replace("EST", "").replace("EDT", "") or -5)
        local = dt.datetime(int(ym[:4]), int(ym[4:]), day, hhmm // 100, hhmm % 100)
        mag = float(r["MAGNITUDE"]) if r["MAGNITUDE"] else None
        reports.append({
            "date": local.date().isoformat(),
            "utc": (local - dt.timedelta(hours=offset)).isoformat(),
            "lat": round(float(r["BEGIN_LAT"]), 4), "lng": round(float(r["BEGIN_LON"]), 4),
            "mph": round(mag * KT_TO_MPH) if mag else None,
            "measured": r["MAGNITUDE_TYPE"] in ("MG", "MS"),
            "kind": "Tornado" if r["EVENT_TYPE"] == "Tornado" else "Wind",
            "place": r["BEGIN_LOCATION"].title(),
            "text": short(r["EVENT_NARRATIVE"]),
        })
reports.sort(key=lambda x: x["utc"])

# 2. Recent days from SPC (NCEI lags a few months)
last = dt.date.fromisoformat(reports[-1]["date"]) if reports else dt.date(2020, 1, 1)
day = last + dt.timedelta(days=1)
while day < dt.date.today():
    url = f"https://www.spc.noaa.gov/climo/reports/{day:%y%m%d}_rpts_filtered_wind.csv"
    try:
        rows = list(csv.DictReader(io.StringIO(urllib.request.urlopen(url, timeout=30).read().decode(errors="replace"))))
    except Exception:
        rows = []
    for r in rows:
        if r.get("State") != "MD" or (r.get("County") or "").upper() != "HARFORD": continue
        hhmm = int(r["Time"])
        # SPC days run 12Z to 12Z; times are UTC
        utc = dt.datetime(day.year, day.month, day.day, hhmm // 100, hhmm % 100)
        if hhmm < 1200: utc += dt.timedelta(days=1)
        local = utc - dt.timedelta(hours=5)
        reports.append({
            "date": local.date().isoformat(), "utc": utc.isoformat(),
            "lat": round(float(r["Lat"]), 4), "lng": round(float(r["Lon"]), 4),
            "mph": int(r["Speed"]) if r["Speed"].isdigit() and int(r["Speed"]) < 150 else None,  # SPC lists mph
            "measured": False, "kind": "Wind", "place": r["Location"].title(),
            "text": short(r["Comments"].rsplit("(", 1)[0]),
        })
    day += dt.timedelta(days=1)
reports.sort(key=lambda x: x["utc"])

json.dump({"source": "NOAA NCEI Storm Events + SPC storm reports, Harford County wind and tornado",
           "reports": reports}, open(OUT, "w"), separators=(",", ":"))
print("reports", len(reports), "days", len({r["date"] for r in reports}), "last", reports[-1]["date"])
