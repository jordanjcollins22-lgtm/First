"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import mapboxgl from "mapbox-gl";
import { CloudHail, List, Search, Loader2, LocateFixed, Maximize2, Minimize2, X } from "lucide-react";

import { loadStormHouses, saveDoor, searchStormAddress } from "@/lib/actions/partner-schedule-actions";
import { publicEnv } from "@/lib/public-env";
import {
  DOOR_STATUSES,
  doorColor,
  HAIL_STEPS,
  hailColor,
  hailWords,
  HOUSE_MIN_ZOOM,
  inches,
  MAX_BOX_DEG,
  type DoorStatus,
  type HailData,
  type House,
} from "@/lib/storm-map";

import "mapbox-gl/dist/mapbox-gl.css";

type MapHouse = House & { hail: { date: string; mm: number }[] };
type Logged = { status: DoorStatus; note: string };

/** "ALL" = the biggest hail each spot has had since Oct 2020. */
const ALL = "all";
const BEL_AIR: [number, number] = [-76.3483, 39.5359];
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";

const dateLabel = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** The hail a house got in the storm picked (or its biggest ever). */
function hailFor(h: MapHouse, storm: string): number {
  if (storm === ALL) return h.hail.reduce((m, x) => Math.max(m, x.mm), 0);
  return h.hail.find((x) => x.date === storm)?.mm ?? 0;
}

/** The radar's hail squares for one storm, or the biggest per square across all of them. */
function swath(data: HailData, storm: string): GeoJSON.FeatureCollection {
  const best = new Map<string, number>();
  for (const day of data.days) {
    if (storm !== ALL && day.date !== storm) continue;
    for (const [r, c, mm] of day.cells) {
      const k = `${r},${c}`;
      if ((best.get(k) ?? 0) < mm) best.set(k, mm);
    }
  }
  const g = data.grid;
  return {
    type: "FeatureCollection",
    features: [...best].map(([k, mm]) => {
      const [r, c] = k.split(",").map(Number);
      const n = g.north - r * g.dlat;
      const w = g.west + c * g.dlon;
      return {
        type: "Feature",
        properties: { color: hailColor(mm) },
        geometry: { type: "Polygon", coordinates: [[[w, n], [w + g.dlon, n], [w + g.dlon, n - g.dlat], [w, n - g.dlat], [w, n]]] },
      };
    }),
  };
}

export function StormMap({ data, demo }: { data: HailData; demo: boolean }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const housesRef = useRef(new Map<string, MapHouse>());
  const loggedRef = useRef(new Map<string, Logged>());
  const stormRef = useRef<string>(ALL);
  const [storm, setStorm] = useState<string>(ALL);
  const [zoomedOut, setZoomedOut] = useState(true);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState<MapHouse | null>(null);
  const [draft, setDraft] = useState<Logged>({ status: "none", note: "" });
  const [saving, startSaving] = useTransition();
  const [saved, setSaved] = useState<string | null>(null);
  // Field mode (Jordan 2026-12-19, "easy like his paid app"): only hit houses,
  // full screen, find me, a knock list, one tap to log.
  const [hitOnly, setHitOnly] = useState(true);
  const hitOnlyRef = useRef(true);
  const [full, setFull] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [tick, setTick] = useState(0);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<MapHouse[] | null>(null);
  const [searching, startSearch] = useTransition();
  const [searchNote, setSearchNote] = useState<string | null>(null);

  // Storms with at least penny-size hail somewhere in the county, newest first.
  const storms = useMemo(
    () => data.days.filter((d) => d.maxMm >= 19).slice().sort((a, b) => (a.date < b.date ? 1 : -1)),
    [data],
  );

  const houseData = useCallback((): GeoJSON.FeatureCollection => {
    const features: GeoJSON.Feature[] = [];
    for (const h of housesRef.current.values()) {
      const mm = hailFor(h, stormRef.current);
      const logged = loggedRef.current.get(h.key);
      features.push({
        type: "Feature",
        properties: {
          key: h.key,
          fill: hailColor(mm),
          ring: doorColor(logged?.status ?? "none"),
          knocked: logged && logged.status !== "none" ? 1 : 0,
          hit: mm >= 12.7 ? 1 : 0,
        },
        geometry: { type: "Point", coordinates: [h.lng, h.lat] },
      });
    }
    return { type: "FeatureCollection", features };
  }, []);

  const redraw = useCallback(() => {
    const map = mapRef.current;
    if (!map?.isStyleLoaded()) return;
    (map.getSource("houses") as mapboxgl.GeoJSONSource | undefined)?.setData(houseData());
    setTick((t) => t + 1);
  }, [houseData]);

  const fetchView = useCallback(async () => {
    const map = mapRef.current;
    if (!map) return;
    const tooFar = map.getZoom() < HOUSE_MIN_ZOOM;
    setZoomedOut(tooFar);
    if (tooFar) return;
    const b = map.getBounds();
    if (!b) return;
    // Never ask for more than the server allows: trim to the middle of the view.
    const c = b.getCenter();
    const halfLat = Math.min((b.getNorth() - b.getSouth()) / 2, MAX_BOX_DEG / 2);
    const halfLng = Math.min((b.getEast() - b.getWest()) / 2, MAX_BOX_DEG * 0.8);
    setLoading(true);
    const res = await loadStormHouses({
      box: { west: c.lng - halfLng, east: c.lng + halfLng, south: c.lat - halfLat, north: c.lat + halfLat },
      demo,
    });
    setLoading(false);
    if (!res.ok) {
      setProblem(res.message);
      return;
    }
    setProblem(null);
    for (const h of res.houses) housesRef.current.set(h.key, h);
    for (const d of res.doors) loggedRef.current.set(d.key, { status: d.status, note: d.note });
    redraw();
  }, [demo, redraw]);

  useEffect(() => {
    if (!boxRef.current || mapRef.current) return;
    mapboxgl.accessToken = publicEnv.mapboxToken;
    const map = new mapboxgl.Map({
      container: boxRef.current,
      // Esri's aerial photo with street names on top: free, and the same
      // imagery the county's own maps use.
      style: {
        version: 8,
        sources: {
          photo: { type: "raster", tiles: [`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`], tileSize: 256, maxzoom: 19, attribution: "Esri, Maxar" },
          roads: { type: "raster", tiles: [`${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`], tileSize: 256, maxzoom: 19 },
          names: { type: "raster", tiles: [`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`], tileSize: 256, maxzoom: 19 },
        },
        layers: [
          { id: "photo", type: "raster", source: "photo" },
          { id: "roads", type: "raster", source: "roads" },
          { id: "names", type: "raster", source: "names" },
        ],
      },
      center: BEL_AIR,
      zoom: 15.5,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new mapboxgl.GeolocateControl({ trackUserLocation: true, showUserHeading: true }), "top-right");
    mapRef.current = map;
    map.on("load", () => {
      map.addSource("swath", { type: "geojson", data: swath(data, stormRef.current) });
      map.addLayer({ id: "swath", type: "fill", source: "swath", paint: { "fill-color": ["get", "color"], "fill-opacity": 0.4 } });
      map.addSource("houses", { type: "geojson", data: houseData() });
      map.addLayer({
        id: "houses",
        type: "circle",
        source: "houses",
        minzoom: 13.5,
        ...(hitOnlyRef.current ? { filter: ["any", ["==", ["get", "hit"], 1], ["==", ["get", "knocked"], 1]] as mapboxgl.FilterSpecification } : {}),
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 15, 5, 18, 11],
          "circle-color": ["get", "fill"],
          "circle-stroke-color": ["get", "ring"],
          "circle-stroke-width": ["case", ["==", ["get", "knocked"], 1], 4, 1.5],
        },
      });
      map.on("click", "houses", (e) => {
        const key = e.features?.[0]?.properties?.key as string | undefined;
        const h = key ? housesRef.current.get(key) : undefined;
        if (!h) return;
        openHouse(h);
      });
      map.on("mouseenter", "houses", () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "houses", () => (map.getCanvas().style.cursor = ""));
      void fetchView();
    });
    map.on("moveend", () => void fetchView());
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [data, demo, fetchView, houseData]);

  function pickStorm(next: string) {
    setStorm(next);
    stormRef.current = next;
    const map = mapRef.current;
    if (!map?.isStyleLoaded()) return;
    (map.getSource("swath") as mapboxgl.GeoJSONSource | undefined)?.setData(swath(data, next));
    redraw();
    // Show where that storm's hail fell; he zooms in on a street from there.
    const day = data.days.find((d) => d.date === next);
    if (day?.cells.length) {
      const g = data.grid;
      const rows = day.cells.map((c) => c[0]);
      const cols = day.cells.map((c) => c[1]);
      map.fitBounds(
        [
          [g.west + Math.min(...cols) * g.dlon, g.north - (Math.max(...rows) + 1) * g.dlat],
          [g.west + (Math.max(...cols) + 1) * g.dlon, g.north - Math.min(...rows) * g.dlat],
        ],
        { padding: 24, maxZoom: 15.5 },
      );
    }
  }

  function openHouse(h: MapHouse) {
    setOpen(h);
    setSaved(null);
    setDraft(loggedRef.current.get(h.key) ?? { status: "none", note: "" });
  }

  function toggleHitOnly() {
    const next = !hitOnlyRef.current;
    hitOnlyRef.current = next;
    setHitOnly(next);
    mapRef.current?.setFilter("houses", next ? ["any", ["==", ["get", "hit"], 1], ["==", ["get", "knocked"], 1]] : null);
  }

  function toggleFull() {
    setFull((f) => !f);
    setTimeout(() => mapRef.current?.resize(), 50);
  }

  function findMe() {
    if (!navigator.geolocation) return setProblem("This phone can't share its location.");
    navigator.geolocation.getCurrentPosition(
      (pos) => mapRef.current?.flyTo({ center: [pos.coords.longitude, pos.coords.latitude], zoom: 17.5 }),
      () => setProblem("Allow location to find where you are."),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  function search(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    if (!/\d/.test(q)) return setSearchNote("Type the house number and street, like 19 Atwood Rd.");
    setSearchNote(null);
    setFound(null);
    startSearch(async () => {
      const res = await searchStormAddress({ q, demo });
      if (!res.ok) return setSearchNote(res.message);
      if (res.houses.length === 0) return setSearchNote("No Harford County address matches that. Check the number and street.");
      for (const h of res.houses) housesRef.current.set(h.key, h);
      redraw();
      if (res.houses.length === 1) goTo(res.houses[0]);
      else setFound(res.houses);
    });
  }

  function goTo(h: MapHouse) {
    setFound(null);
    setListOpen(false);
    mapRef.current?.flyTo({ center: [h.lng, h.lat], zoom: 18.5 });
    openHouse(h);
  }

  // Houses in what's been loaded that were hit and nobody has knocked yet, biggest hail first.
  const knockList = useMemo(() => {
    void tick;
    const out: (MapHouse & { mm: number })[] = [];
    for (const h of housesRef.current.values()) {
      const mm = hailFor(h, storm);
      const status = loggedRef.current.get(h.key)?.status ?? "none";
      if (mm >= 12.7 && status === "none") out.push({ ...h, mm });
    }
    return out.sort((a, b) => b.mm - a.mm).slice(0, 60);
  }, [tick, storm]);

  const knockedCount = useMemo(() => {
    void tick;
    return [...loggedRef.current.values()].filter((l) => l.status !== "none").length;
  }, [tick]);

  /** One tap on a status saves it (notes save with their own button). */
  function save(status?: DoorStatus) {
    if (!open) return;
    const h = open;
    const logged = { ...draft, status: status ?? draft.status };
    setDraft(logged);
    startSaving(async () => {
      if (!demo) {
        const res = await saveDoor({ key: h.key, address: h.address, lat: h.lat, lng: h.lng, status: logged.status, note: logged.note });
        if (!res.ok) {
          setSaved(res.message);
          return;
        }
      }
      loggedRef.current.set(h.key, logged);
      redraw();
      setSaved(demo ? "Saved on this screen only (preview)." : "Saved.");
      if (!status) setOpen(null);
    });
  }

  const openHail = open ? open.hail : [];

  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-white p-3 shadow-sm">
        <label className="flex items-center gap-2 text-sm font-semibold text-neutral-800">
          <CloudHail className="h-4 w-4" /> Storm
          <select
            value={storm}
            onChange={(e) => pickStorm(e.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm font-normal"
          >
            <option value={ALL}>Biggest hail since Oct 2020</option>
            {storms.map((d) => (
              <option key={d.date} value={d.date}>
                {dateLabel(d.date)}: up to {inches(d.maxMm)}&quot; ({hailWords(d.maxMm)})
              </option>
            ))}
          </select>
        </label>
        <form onSubmit={search} className="mt-3 flex gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Look up an address, like 19 Atwood Rd"
            enterKeyHint="search"
            className="min-w-0 flex-1 rounded-lg border border-neutral-300 px-3 py-2.5 text-base"
          />
          <button type="submit" disabled={searching} aria-label="Search" className="flex items-center gap-1 rounded-lg bg-neutral-900 px-4 font-semibold text-white disabled:opacity-50">
            {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          </button>
        </form>
        {searchNote && <p className="mt-2 text-sm text-red-600">{searchNote}</p>}
        {found && (
          <ul className="mt-2 divide-y divide-neutral-100 rounded-lg border border-neutral-200">
            {found.map((h) => (
              <li key={h.key}>
                <button onClick={() => goTo(h)} className="w-full px-3 py-2.5 text-left text-sm font-semibold text-neutral-900">
                  {h.address}
                  <span className="block text-xs font-normal text-neutral-500">
                    {h.hail.length ? `${h.hail.length} hail ${h.hail.length === 1 ? "storm" : "storms"}, biggest ${inches(Math.max(...h.hail.map((x) => x.mm)))}"` : "No hail since 2020"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-neutral-500">
          {knockedCount > 0 && <strong className="text-neutral-800">{knockedCount} {knockedCount === 1 ? "door" : "doors"} logged. </strong>}
          {storms.length} storms with penny-size hail or bigger hit Harford County since Oct 2020. Hail sizes are NOAA radar estimates.
        </p>
      </div>

      <div className={full ? "fixed inset-0 z-40 bg-black" : "relative overflow-hidden rounded-xl shadow-sm"}>
        <div ref={boxRef} className={full ? "h-full w-full" : "h-[62vh] min-h-[380px] w-full"} />
        <div className="absolute bottom-3 left-3 right-3 flex flex-wrap gap-2">
          <button onClick={findMe} className="flex items-center gap-1.5 rounded-full bg-white px-4 py-2.5 text-sm font-bold text-neutral-900 shadow-lg">
            <LocateFixed className="h-4 w-4" /> Near me
          </button>
          <button onClick={() => setListOpen(true)} className="flex items-center gap-1.5 rounded-full bg-white px-4 py-2.5 text-sm font-bold text-neutral-900 shadow-lg">
            <List className="h-4 w-4" /> Knock list ({knockList.length})
          </button>
          <button
            onClick={toggleHitOnly}
            className="rounded-full px-4 py-2.5 text-sm font-bold shadow-lg"
            style={hitOnly ? { background: "#ef4444", color: "#fff" } : { background: "#fff", color: "#171717" }}
          >
            {hitOnly ? "Hit houses only" : "All houses"}
          </button>
          <button onClick={toggleFull} aria-label={full ? "Exit full screen" : "Full screen"} className="ml-auto rounded-full bg-white p-2.5 text-neutral-900 shadow-lg">
            {full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>
        {(zoomedOut || loading || problem) && (
          <div className="pointer-events-none absolute inset-x-0 top-2 flex justify-center">
            <span className="flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1 text-xs text-white">
              {loading && <Loader2 className="h-3 w-3 animate-spin" />}
              {problem ?? (zoomedOut ? "Zoom in to see each house" : "Loading houses…")}
            </span>
          </div>
        )}
      </div>

      <div className="grid gap-2 rounded-xl bg-white p-3 text-xs text-neutral-700 shadow-sm sm:grid-cols-2">
        <div>
          <p className="mb-1 font-semibold">Circle color = hail at the house</p>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {HAIL_STEPS.map((s) => (
              <span key={s.label} className="flex items-center gap-1">
                <span className="h-3 w-3 rounded-full border border-neutral-300" style={{ background: s.color }} /> {s.label}
              </span>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1 font-semibold">Thick ring = we talked to them</p>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {DOOR_STATUSES.filter((s) => s.value !== "none").map((s) => (
              <span key={s.value} className="flex items-center gap-1">
                <span className="h-3 w-3 rounded-full bg-neutral-200" style={{ border: `3px solid ${s.color}` }} /> {s.label}
              </span>
            ))}
          </div>
        </div>
      </div>
      {saved && !open && <p className="text-center text-sm text-green-700">{saved}</p>}

      {listOpen && (
        <div className="fixed inset-x-0 bottom-0 z-50 max-h-[75vh] overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl sm:mx-auto sm:max-w-lg">
          <div className="flex items-center justify-between">
            <p className="text-lg font-bold text-neutral-900">Knock list</p>
            <button onClick={() => setListOpen(false)} aria-label="Close" className="rounded-lg p-1 text-neutral-500 hover:bg-neutral-100">
              <X className="h-5 w-5" />
            </button>
          </div>
          <p className="text-sm text-neutral-500">Houses on the map that got hail and nobody has knocked yet, biggest hail first.</p>
          {knockList.length === 0 ? (
            <p className="mt-3 text-sm text-neutral-600">Nothing here yet. Move the map to a street that got hit (pick a storm above), then open this again.</p>
          ) : (
            <ul className="mt-3 divide-y divide-neutral-100">
              {knockList.map((h) => (
                <li key={h.key}>
                  <button onClick={() => goTo(h)} className="flex w-full items-center gap-3 py-3 text-left">
                    <span className="h-4 w-4 shrink-0 rounded-full" style={{ background: hailColor(h.mm) }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-neutral-900">{h.address}</span>
                      <span className="block text-xs text-neutral-500">
                        {inches(h.mm)}&quot; hail ({hailWords(h.mm)}){h.yearBuilt ? ` · built ${h.yearBuilt}` : ""}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {open && (
        <div className="fixed inset-x-0 bottom-0 z-50 max-h-[65vh] overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl sm:mx-auto sm:max-w-lg">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-lg font-bold text-neutral-900">{open.address}</p>
              <p className="text-sm text-neutral-500">
                {[open.owner && `Owner on record: ${open.owner}`, open.yearBuilt && `Built ${open.yearBuilt}`].filter(Boolean).join(" · ")}
              </p>
            </div>
            <button onClick={() => setOpen(null)} aria-label="Close" className="rounded-lg p-1 text-neutral-500 hover:bg-neutral-100">
              <X className="h-5 w-5" />
            </button>
          </div>

          <p className="mt-3 text-sm font-semibold text-neutral-800">Hail here</p>
          {openHail.length === 0 ? (
            <p className="text-sm text-neutral-500">No half-inch hail or bigger since Oct 2020.</p>
          ) : (
            <ul className="mt-1 space-y-1 text-sm">
              {openHail.map((x) => (
                <li key={x.date} className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full" style={{ background: hailColor(x.mm) }} />
                  {dateLabel(x.date)}: {inches(x.mm)}&quot; ({hailWords(x.mm)})
                </li>
              ))}
            </ul>
          )}

          <p className="mt-4 text-sm font-semibold text-neutral-800">Did we talk to them? (one tap saves)</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {DOOR_STATUSES.map((s) => (
              <button
                key={s.value}
                onClick={() => save(s.value)}
                disabled={saving}
                className="rounded-full border px-4 py-2.5 text-base font-semibold"
                style={
                  draft.status === s.value
                    ? { borderColor: s.value === "none" ? "#525252" : s.color, background: s.value === "none" ? "#f5f5f5" : s.color, color: s.value === "none" ? "#171717" : "#fff" }
                    : { borderColor: "#d4d4d4", color: "#404040" }
                }
              >
                {s.label}
              </button>
            ))}
          </div>
          <textarea
            value={draft.note}
            onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))}
            placeholder="Notes (who you talked to, roof age, call back Tuesday…)"
            rows={3}
            className="mt-3 w-full rounded-lg border border-neutral-300 p-2 text-sm"
          />
          {saved && <p className={`mt-1 text-sm ${saved.startsWith("Saved") ? "text-green-700" : "text-red-600"}`}>{saved}</p>}
          <button
            onClick={() => save()}
            disabled={saving}
            className="mt-3 w-full rounded-xl bg-neutral-900 py-3 font-bold text-white disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save note and close"}
          </button>
        </div>
      )}
    </div>
  );
}
