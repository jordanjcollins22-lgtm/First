"""Pull NOAA MRMS daily max hail (MESH) over Harford County, MD.

Usage: python -I scripts/pull-harford-hail.py src/lib/data/harford-hail.json 2020-10-15 2026-12-19
Needs: pip install eccodes eccodeslib numpy. Free data, no key: noaa-mrms-pds on AWS Open Data.
"""
import gzip, json, os, sys, datetime as dt, urllib.request, concurrent.futures as cf
import numpy as np, eccodes

BUCKET = "https://noaa-mrms-pds.s3.amazonaws.com/CONUS/MESH_Max_1440min_00.50"
LAT0, LAT1, LON0, LON1 = 39.36, 39.74, -76.58, -76.07   # Harford County box
OUT = sys.argv[1]
start = dt.date.fromisoformat(sys.argv[2]); end = dt.date.fromisoformat(sys.argv[3])

def fetch(day):
    stamp = day.strftime("%Y%m%d")
    for t in ("120000", "120200", "115800", "120400", "121000"):
        url = f"{BUCKET}/{stamp}/MRMS_MESH_Max_1440min_00.50_{stamp}-{t}.grib2.gz"
        try:
            raw = urllib.request.urlopen(url, timeout=60).read()
            return day, gzip.decompress(raw)
        except Exception:
            continue
    return day, None

def crop(data):
    gid = eccodes.codes_new_from_message(data)
    try:
        ni = eccodes.codes_get(gid, "Ni"); nj = eccodes.codes_get(gid, "Nj")
        la1 = eccodes.codes_get(gid, "latitudeOfFirstGridPointInDegrees")
        lo1 = eccodes.codes_get(gid, "longitudeOfFirstGridPointInDegrees")
        di = eccodes.codes_get(gid, "iDirectionIncrementInDegrees")
        dj = eccodes.codes_get(gid, "jDirectionIncrementInDegrees")
        vals = eccodes.codes_get_values(gid).reshape(nj, ni)
    finally:
        eccodes.codes_release(gid)
    if lo1 > 180: lo1 -= 360
    # rows go north -> south
    j0 = int((la1 - LAT1) / dj); j1 = int((la1 - LAT0) / dj) + 1
    i0 = int((LON0 - lo1) / di); i1 = int((LON1 - lo1) / di) + 1
    sub = vals[j0:j1, i0:i1]
    return sub, (la1 - j0 * dj, lo1 + i0 * di, dj, di)

days = []
d = start
while d <= end:
    days.append(d); d += dt.timedelta(days=1)

result = {"source": "NOAA MRMS MESH 24h max (12Z-12Z)", "box": [LAT0, LAT1, LON0, LON1], "grid": None, "days": []}
missing = 0
with cf.ThreadPoolExecutor(16) as ex:
    for day, data in ex.map(fetch, days):
        if data is None:
            missing += 1; continue
        sub, grid = crop(data)
        result["grid"] = result["grid"] or {"north": round(grid[0], 4), "west": round(grid[1], 4), "dlat": grid[2], "dlon": grid[3], "rows": sub.shape[0], "cols": sub.shape[1]}
        hit = np.argwhere(sub >= 12.7)   # half-inch hail or bigger
        # Isolated squares and cold-season "hail" are radar noise, not storms.
        if len(hit) < 10 or sub.max() > 100 or not 3 <= (day - dt.timedelta(days=1)).month <= 10: continue
        storm = day - dt.timedelta(days=1)   # 12Z file = the afternoon before
        cells = [[int(j), int(i), round(float(sub[j, i]), 1)] for j, i in hit]
        result["days"].append({"date": storm.isoformat(), "maxMm": round(float(sub.max()), 1), "cells": cells})
        print(storm, len(cells), round(float(sub.max()) / 25.4, 2), "in", flush=True)
result["days"].sort(key=lambda x: x["date"])
json.dump(result, open(OUT, "w"), separators=(",", ":"))
print("missing", missing, "storm days", len(result["days"]))
