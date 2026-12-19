"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import mapboxgl from "mapbox-gl";
import { CloudHail, List, Search, Loader2, LocateFixed, Maximize2, Minimize2, Wind, X } from "lucide-react";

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
  WIND_NEAR_MILES,
  WIND_STEPS,
  windColor,
  windMph,
  windNear,
  windWords,
  type DoorStatus,
  type HailData,
  type House,
  type WindData,
  type WindReport,
} from "@/lib/storm-map";

import "mapbox-gl/dist/mapbox-gl.css";

type MapHouse = House & { hail: { date: string; mm: number }[] };
type Logged = { status: DoorStatus; note: string };
type NearReport = WindReport & { miles: number };
/** What the circles show (Jordan 2026-12-19: add wind damage). */
type Mode = "both" | "hail" | "wind";
const MODES: { value: Mode; label: string }[] = [
  { value: "both", label: "Hail + wind" },
  { value: "hail", label: "Hail" },
  { value: "wind", label: "Wind" },
];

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

/** The strongest wind report within a mile of a house, in the storm picked (or ever). */
function windFor(near: NearReport[], storm: string): number {
  let best = 0;
  for (const r of near) {
    if (r.miles > WIND_NEAR_MILES || (storm !== ALL && r.date !== storm)) continue;
    best = Math.max(best, windMph(r));
  }
  return best;
}

/** What a house scores in the current view: its color, and whether it counts as hit. */
function score(mm: number, mph: number, mode: Mode): { fill: string; hit: boolean } {
  const hailHit = mm >= 12.7;
  const windHit = mph > 0;
  if (mode === "hail") return { fill: hailColor(mm), hit: hailHit };
  if (mode === "wind") return { fill: windColor(mph), hit: windHit };
  return { fill: hailHit ? hailColor(mm) : windColor(mph), hit: hailHit || windHit };
}

/** NWS wind reports as map pins, for one storm day or all of them. */
function windPins(wind: WindData, storm: string): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: wind.reports
      .map((r, i) => ({ r, i }))
      .filter(({ r }) => storm === ALL || r.date === storm)
      .map(({ r, i }) => ({
        type: "Feature" as const,
        properties: { i, color: windColor(windMph(r)) },
        geometry: { type: "Point" as const, coordinates: [r.lng, r.lat] },
      })),
  };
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

export function StormMap({ data, wind, demo }: { data: HailData; wind: WindData; demo: boolean }) {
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
  const [mode, setMode] = useState<Mode>("both");
  const modeRef = useRef<Mode>("both");
  const [pin, setPin] = useState<WindReport | null>(null);
  // Wind reports near each house, worked out once per house.
  const nearRef = useRef(new Map<string, NearReport[]>());
  const nearOf = useCallback(
    (h: { key: string; lat: number; lng: number }) => {
      let near = nearRef.current.get(h.key);
      if (!near) {
        near = windNear(wind, h.lat, h.lng);
        nearRef.current.set(h.key, near);
      }
      return near;
    },
    [wind],
  );

  // Storms with at least penny-size hail somewhere in the county, newest first.
  const storms = useMemo(
    () => data.days.filter((d) => d.maxMm >= 19).slice().sort((a, b) => (a.date < b.date ? 1 : -1)),
    [data],
  );
  // Days the NWS logged wind damage in the county, newest first.
  const windDays = useMemo(() => {
    const days = new Map<string, { date: string; count: number; top: WindReport }>();
    for (const r of wind.reports) {
      const d = days.get(r.date);
      if (!d) days.set(r.date, { date: r.date, count: 1, top: r });
      else {
        d.count += 1;
        if (windMph(r) > windMph(d.top)) d.top = r;
      }
    }
    return [...days.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [wind]);

  const houseData = useCallback((): GeoJSON.FeatureCollection => {
    const features: GeoJSON.Feature[] = [];
    for (const h of housesRef.current.values()) {
      const mm = hailFor(h, stormRef.current);
      const mph = windFor(nearOf(h), stormRef.current);
      const { fill, hit } = score(mm, mph, modeRef.current);
      const logged = loggedRef.current.get(h.key);
      features.push({
        type: "Feature",
        properties: {
          key: h.key,
          fill,
          ring: doorColor(logged?.status ?? "none"),
          knocked: logged && logged.status !== "none" ? 1 : 0,
          hit: hit ? 1 : 0,
        },
        geometry: { type: "Point", coordinates: [h.lng, h.lat] },
      });
    }
    return { type: "FeatureCollection", features };
  }, [nearOf]);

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
      map.addSource("wind", { type: "geojson", data: windPins(wind, stormRef.current) });
      map.addLayer({
        id: "wind",
        type: "circle",
        source: "wind",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 5, 16, 9],
          "circle-color": ["get", "color"],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2,
        },
      });
      map.on("click", "wind", (e) => {
        const i = e.features?.[0]?.properties?.i as number | undefined;
        if (i != null && wind.reports[i]) setPin(wind.reports[i]);
      });
      map.on("mouseenter", "wind", () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "wind", () => (map.getCanvas().style.cursor = ""));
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
  }, [data, wind, demo, fetchView, houseData]);

  function pickStorm(next: string) {
    setStorm(next);
    stormRef.current = next;
    const map = mapRef.current;
    if (!map?.isStyleLoaded()) return;
    (map.getSource("swath") as mapboxgl.GeoJSONSource | undefined)?.setData(swath(data, next));
    (map.getSource("wind") as mapboxgl.GeoJSONSource | undefined)?.setData(windPins(wind, next));
    redraw();
    if (next === ALL) return;
    // Show where that storm hit (hail squares and wind reports); he zooms in on a street from there.
    const g = data.grid;
    const lats: number[] = [];
    const lngs: number[] = [];
    for (const c of data.days.find((d) => d.date === next)?.cells ?? []) {
      lats.push(g.north - c[0] * g.dlat, g.north - (c[0] + 1) * g.dlat);
      lngs.push(g.west + c[1] * g.dlon, g.west + (c[1] + 1) * g.dlon);
    }
    for (const r of wind.reports) {
      if (r.date !== next) continue;
      lats.push(r.lat);
      lngs.push(r.lng);
    }
    if (lats.length) {
      map.fitBounds(
        [
          [Math.min(...lngs) - 0.005, Math.min(...lats) - 0.005],
          [Math.max(...lngs) + 0.005, Math.max(...lats) + 0.005],
        ],
        { padding: 24, maxZoom: 15.5 },
      );
    }
  }

  function pickMode(next: Mode) {
    setMode(next);
    modeRef.current = next;
    const map = mapRef.current;
    if (!map?.isStyleLoaded()) return;
    map.setLayoutProperty("swath", "visibility", next === "wind" ? "none" : "visible");
    map.setLayoutProperty("wind", "visibility", next === "hail" ? "none" : "visible");
    if (next === "hail") setPin(null);
    redraw();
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

  // Houses in what's been loaded that were hit and nobody has knocked yet, worst first.
  const knockList = useMemo(() => {
    void tick;
    const out: (MapHouse & { mm: number; mph: number; fill: string })[] = [];
    for (const h of housesRef.current.values()) {
      const mm = hailFor(h, storm);
      const mph = windFor(nearOf(h), storm);
      const { fill, hit } = score(mm, mph, mode);
      const status = loggedRef.current.get(h.key)?.status ?? "none";
      if (hit && status === "none") out.push({ ...h, mm: mode === "wind" ? 0 : mm, mph: mode === "hail" ? 0 : mph, fill });
    }
    // Hail first (the bigger the better), then the strongest wind.
    return out.sort((a, b) => b.mm - a.mm || b.mph - a.mph).slice(0, 60);
  }, [tick, storm, mode, nearOf]);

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
  const openWind = open ? nearOf(open) : [];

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
            <option value={ALL}>Every storm since 2020</option>
            <optgroup label="Hail storms">
              {storms.map((d) => (
                <option key={`h${d.date}`} value={d.date}>
                  {dateLabel(d.date)}: up to {inches(d.maxMm)}&quot; hail ({hailWords(d.maxMm)})
                </option>
              ))}
            </optgroup>
            <optgroup label="Wind storms">
              {windDays.map((d) => (
                <option key={`w${d.date}`} value={d.date}>
                  {dateLabel(d.date)}: {d.count} wind {d.count === 1 ? "report" : "reports"}, top {windWords(d.top)}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <div className="mt-3 flex gap-1 rounded-lg bg-neutral-100 p-1" role="group" aria-label="Show">
          {MODES.map((m) => (
            <button
              key={m.value}
              onClick={() => pickMode(m.value)}
              className="flex flex-1 items-center justify-center gap-1 rounded-md py-2 text-sm font-semibold"
              style={mode === m.value ? { background: "#fff", color: "#171717", boxShadow: "0 1px 2px rgba(0,0,0,.15)" } : { color: "#525252" }}
            >
              {m.value === "wind" ? <Wind className="h-4 w-4" /> : m.value === "hail" ? <CloudHail className="h-4 w-4" /> : null}
              {m.label}
            </button>
          ))}
        </div>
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
                    {` · ${nearOf(h).filter((r) => r.miles <= WIND_NEAR_MILES).length} wind reports within a mile`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {knockedCount > 0 && (
          <p className="mt-2 text-xs font-semibold text-neutral-700">
            {knockedCount} {knockedCount === 1 ? "door" : "doors"} logged
          </p>
        )}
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
          <button onClick={toggleHitOnly} aria-pressed={hitOnly} className="flex items-center gap-1.5 rounded-full bg-white px-4 py-2.5 text-sm font-bold text-neutral-900 shadow-lg">
            <span className={`h-3 w-3 rounded-full border-2 ${hitOnly ? "border-red-500 bg-red-500" : "border-neutral-400"}`} />
            Hit only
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

      <details className="rounded-xl bg-white px-3 py-2 text-xs text-neutral-700 shadow-sm">
        <summary className="cursor-pointer py-1 text-sm font-semibold text-neutral-700">What the colors mean</summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <div>
          {mode !== "wind" && (
            <>
              <p className="mb-1 font-semibold">Circle color = hail at the house</p>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {HAIL_STEPS.map((s) => (
                  <span key={s.label} className="flex items-center gap-1">
                    <span className="h-3 w-3 rounded-full border border-neutral-300" style={{ background: s.color }} /> {s.label}
                  </span>
                ))}
              </div>
            </>
          )}
          {mode !== "hail" && (
            <>
              <p className="mb-1 mt-2 font-semibold first:mt-0">
                {mode === "both" ? "Blue = wind damage within a mile (no hail)" : "Circle color = wind damage within a mile"}
              </p>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {WIND_STEPS.map((s) => (
                  <span key={s.label} className="flex items-center gap-1">
                    <span className="h-3 w-3 rounded-full border border-neutral-300" style={{ background: s.color }} /> {s.label}
                  </span>
                ))}
              </div>
              <p className="mt-1 text-neutral-500">Dots with a white edge = a Weather Service report. Tap one to read it.</p>
            </>
          )}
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
          <p className="text-neutral-500 sm:col-span-2">
            Since 2020: {storms.length} storms with penny-size hail or bigger (NOAA radar estimates) and {wind.reports.length} wind damage reports on {windDays.length} days (National Weather Service).
          </p>
        </div>
      </details>
      {saved && !open && <p className="text-center text-sm text-green-700">{saved}</p>}

      {pin && !open && !listOpen && (
        <div className="fixed inset-x-0 bottom-0 z-50 rounded-t-2xl bg-white p-4 shadow-2xl sm:mx-auto sm:max-w-lg">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-lg font-bold text-neutral-900">
                {windWords(pin)} · {dateLabel(pin.date)}
              </p>
              <p className="text-sm text-neutral-500">Weather Service report near {pin.place}</p>
            </div>
            <button onClick={() => setPin(null)} aria-label="Close" className="rounded-lg p-1 text-neutral-500 hover:bg-neutral-100">
              <X className="h-5 w-5" />
            </button>
          </div>
          {pin.text && <p className="mt-2 text-sm text-neutral-800">{pin.text}</p>}
          <button
            onClick={() => {
              mapRef.current?.flyTo({ center: [pin.lng, pin.lat], zoom: 16.5 });
              setPin(null);
            }}
            className="mt-3 w-full rounded-xl bg-neutral-900 py-3 font-bold text-white"
          >
            Show the houses around it
          </button>
        </div>
      )}

      {listOpen && (
        <div className="fixed inset-x-0 bottom-0 z-50 max-h-[75vh] overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl sm:mx-auto sm:max-w-lg">
          <div className="flex items-center justify-between">
            <p className="text-lg font-bold text-neutral-900">Knock list</p>
            <button onClick={() => setListOpen(false)} aria-label="Close" className="rounded-lg p-1 text-neutral-500 hover:bg-neutral-100">
              <X className="h-5 w-5" />
            </button>
          </div>
          <p className="text-sm text-neutral-500">
            Houses on the map that got {mode === "hail" ? "hail" : mode === "wind" ? "wind damage nearby" : "hail or wind damage nearby"} and nobody has knocked yet, worst first.
          </p>
          {knockList.length === 0 ? (
            <p className="mt-3 text-sm text-neutral-600">Nothing here yet. Move the map to a street that got hit (pick a storm above), then open this again.</p>
          ) : (
            <ul className="mt-3 divide-y divide-neutral-100">
              {knockList.map((h) => (
                <li key={h.key}>
                  <button onClick={() => goTo(h)} className="flex w-full items-center gap-3 py-3 text-left">
                    <span className="h-4 w-4 shrink-0 rounded-full" style={{ background: h.fill }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-neutral-900">{h.address}</span>
                      <span className="block text-xs text-neutral-500">
                        {[
                          h.mm >= 12.7 && `${inches(h.mm)}" hail (${hailWords(h.mm)})`,
                          h.mph > 0 && (h.mph >= 90 ? "tornado nearby" : `${h.mph} mph wind nearby`),
                          h.yearBuilt && `built ${h.yearBuilt}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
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

          <p className="mt-3 text-sm font-semibold text-neutral-800">Wind damage reported nearby (within 2 miles)</p>
          {openWind.length === 0 ? (
            <p className="text-sm text-neutral-500">No Weather Service wind reports within 2 miles since 2020.</p>
          ) : (
            <ul className="mt-1 space-y-2 text-sm">
              {openWind.map((r) => (
                <li key={r.utc + r.lat} className="flex gap-2">
                  <span className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ background: windColor(windMph(r)) }} />
                  <span>
                    <strong>{dateLabel(r.date)}</strong>: {windWords(r)}, {r.miles <= 0.1 ? "right here" : `${r.miles} mi away`}
                    {r.text && <span className="block text-xs text-neutral-500">{r.text}</span>}
                  </span>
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
