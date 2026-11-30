"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type PointerEvent as ReactPointerEvent } from "react";
import { useRouter } from "next/navigation";
import mapboxgl from "mapbox-gl";
import { Camera, Check, ListChecks, Loader2, MapPin, PencilLine, Plus, RotateCcw, Sprout, Sun, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { removeIntakePhoto } from "@/lib/actions/evaluation-intake-actions";
import { flagMapPhoto, recordMapTapped, submitTapPreEval } from "@/lib/actions/tap-estimate-actions";
import { sendOrKeep } from "@/lib/offline/outbox-send";
import { publicEnv } from "@/lib/public-env";
import { isHeic, shrinkImage } from "@/lib/shrink-image";
import {
  areaForPoint,
  cleanOutline,
  MAX_PHOTOS_PER_SPOT,
  MAX_SPOTS,
  outlineAreaSqft,
  choicesForSpot,
  regionsFor,
  SPOT_NOW,
  type TapSpot,
} from "@/lib/tap-estimate";
import { groundToPicture, pointInRing, satelliteUrl, type LngLat, type LotData } from "@/lib/lot-map";
import { cn } from "@/lib/utils";

import "mapbox-gl/dist/mapbox-gl.css";

// `key` is local only, so a photo that finishes uploading lands on the right
// spot even if spots before it were removed meanwhile.
type LocalSpot = TapSpot & { key: string };

/** Unsent spots, per link, in this browser. Never trusted: the server checks every spot it is sent. */
const draftKey = (token: string) => `tap-map-draft:${token}`;

function readDraft(token: string): TapSpot[] {
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(draftKey(token));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((s): s is TapSpot => Boolean(s) && typeof s.lng === "number" && typeof s.lat === "number" && Array.isArray(s.choices) && Array.isArray(s.photos))
      : [];
  } catch {
    return [];
  }
}

function writeDraft(token: string, spots: LocalSpot[]): void {
  try {
    if (spots.length === 0) window.localStorage.removeItem(draftKey(token));
    else window.localStorage.setItem(draftKey(token), JSON.stringify(spots.map(({ lng, lat, choices, photos, here, wants, outline }) => ({ lng, lat, choices, photos, here, wants, outline }))));
  } catch {
    // A browser that won't store it just starts over next time.
  }
}

function forgetDraft(token: string): void {
  try {
    window.localStorage.removeItem(draftKey(token));
  } catch {
    // Nothing to do.
  }
}

// Ignore finger jitter smaller than this, in screen pixels, while drawing.
const DRAW_STEP_PX = 4;

/** "About 240 sq ft": to the nearest ten once it's big enough that the units don't matter. */
function aboutSqft(sqft: number): string {
  const n = sqft >= 100 ? Math.round(sqft / 10) * 10 : Math.round(sqft);
  return `About ${n.toLocaleString("en-US")} sq ft`;
}

/** The property line's colour: bright enough to read on any satellite photo. */
const LOT_LINE = "#a3e635";

/** A ring that ends where it starts, as GeoJSON wants. */
function closedRing(ring: LngLat[]): LngLat[] {
  const [first, last] = [ring[0], ring[ring.length - 1]];
  return first[0] === last[0] && first[1] === last[1] ? ring : [...ring, first];
}

function outlinesData(spots: LocalSpot[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: spots.flatMap((s): GeoJSON.Feature[] =>
      s.outline ? [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [s.outline] } }] : []
    ),
  };
}

function pathData(points: LngLat[]): GeoJSON.Feature {
  return { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: points } };
}

export interface TapMapProps {
  token: string;
  home: LngLat;
  lot: LotData | null;
  /** Spots already sent, to change. */
  initialSpots: TapSpot[];
  photoUrls: Record<string, string>;
  /** Their first name, to greet them straight from the details page. */
  firstName: string | null;
  estimateHref: string;
  /** The newest aerial covering the property (the county's, where there is one), shown over Mapbox's. */
  imagery?: { tileUrl: string; maxLevel: number; name: string; bounds: [number, number, number, number] } | null;
}

export function TapMap({ token, home, lot, initialSpots, photoUrls, firstName, estimateHref, imagery = null }: TapMapProps) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const markersRef = useRef<mapboxgl.Marker[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const regions = useMemo(() => regionsFor(lot), [lot]);

  // Spots marked on an earlier visit and not sent yet come back, so the
  // reminder text's link (or a reopened tab) carries on rather than starting over.
  const [startSpots] = useState<TapSpot[]>(() => (initialSpots.length > 0 ? initialSpots : readDraft(token)));
  const [step, setStep] = useState<"intro" | "map">(startSpots.length > 0 ? "map" : "intro");
  const [spots, setSpots] = useState<LocalSpot[]>(() => startSpots.map((s) => ({ ...s, key: crypto.randomUUID() })));
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [uploading, setUploading] = useState(0);
  const [urls, setUrls] = useState<Record<string, string>>(photoUrls);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  // Drawing round the open spot to show how big it is. Optional: the sheet
  // hides while they draw and comes back when they lift their finger.
  const [drawing, setDrawing] = useState(false);
  const [drawError, setDrawError] = useState<string | null>(null);
  // The path being dragged, in screen pixels for the jitter check and
  // lng/lat to keep; a ref, not state, so a fast finger doesn't re-render.
  const drawRef = useRef<{ pointerId: number; last: [number, number]; points: LngLat[] } | null>(null);
  // Read by the map's load handler, which is bound once.
  const spotsRef = useRef(spots);
  useEffect(() => {
    spotsRef.current = spots;
    // Answered spots only, kept in this browser until they're sent.
    writeDraft(token, spots.filter((s) => s.choices.length > 0));
  }, [spots, token]);

  // Read inside the map's click handler, which is bound once.
  // What they told us about the photo, if anything: one tap, then a thank-you.
  const [photoFlag, setPhotoFlag] = useState<"outdated" | "wrong_property" | null>(null);
  function flagPhoto(kind: "outdated" | "wrong_property") {
    setPhotoFlag(kind);
    void flagMapPhoto({ token, kind, photo: imagery?.name ?? null }).catch(() => {});
  }
  const tappedRef = useRef(false);
  const openKeyRef = useRef(openKey);
  useEffect(() => {
    openKeyRef.current = openKey;
  }, [openKey]);

  const openIndex = spots.findIndex((s) => s.key === openKey);
  const openSpot = openIndex >= 0 ? spots[openIndex] : null;
  // A tap past the property line: said gently, since the line is the county's
  // and can be off, but most often it's the neighbour's grass.
  const openOutside = Boolean(openSpot && lot?.ring && lot.ring.length >= 4 && !pointInRing([openSpot.lng, openSpot.lat], lot.ring));
  // What is there now, once they've said: the second question shows only its wants.
  const openNow = openSpot?.here ? (SPOT_NOW.find((n) => n.value === openSpot.here) ?? null) : null;

  useEffect(() => {
    if (step !== "map" || !containerRef.current || mapRef.current) return;
    mapboxgl.accessToken = publicEnv.mapboxToken;
    const map = new mapboxgl.Map({
      container: containerRef.current,
      // The newest aerial on top, where there is one: Mapbox's photos can be
      // years old, and a client should mark the yard they have now. Mapbox's
      // satellite stays underneath for anywhere it doesn't reach.
      style: imagery
        ? {
            version: 8,
            sources: {
              base: { type: "raster", url: "mapbox://mapbox.satellite", tileSize: 256 },
              aerial: { type: "raster", tiles: [imagery.tileUrl], tileSize: 256, maxzoom: imagery.maxLevel, bounds: imagery.bounds, attribution: imagery.name },
            },
            layers: [
              { id: "base", type: "raster", source: "base" },
              { id: "aerial", type: "raster", source: "aerial" },
            ],
          }
        : "mapbox://styles/mapbox/satellite-streets-v12",
      center: home,
      zoom: 19,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    });
    map.touchZoomRotate.disableRotation();
    mapRef.current = map;

    map.on("load", () => {
      // Their property line from the county, so "the back bed" has a frame.
      // Drawn bold, with the neighbours dimmed, so they can tell at a glance
      // which house is theirs before they tap anything.
      if (lot?.ring?.length) {
        const ring = closedRing(lot.ring);
        const world: LngLat[] = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
        map.addSource("lot-mask", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [world, ring] } } });
        map.addLayer({ id: "lot-mask", type: "fill", source: "lot-mask", paint: { "fill-color": "#000000", "fill-opacity": 0.35 } });
        map.addSource("lot", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } } });
        map.addLayer({ id: "lot-halo", type: "line", source: "lot", paint: { "line-color": "#000000", "line-width": 7, "line-opacity": 0.45 } });
        map.addLayer({ id: "lot-line", type: "line", source: "lot", paint: { "line-color": LOT_LINE, "line-width": 3.5 } });
        const bounds = ring.reduce((b, p) => b.extend(p), new mapboxgl.LngLatBounds(ring[0], ring[0]));
        map.fitBounds(bounds, { padding: 48, maxZoom: 20, duration: 0 });
      }
      // What they drew round, so they can see the size they gave matches the bed.
      map.addSource("outlines", { type: "geojson", data: outlinesData(spotsRef.current) });
      map.addLayer({ id: "outlines-fill", type: "fill", source: "outlines", paint: { "fill-color": "#facc15", "fill-opacity": 0.3 } });
      map.addLayer({ id: "outlines-line", type: "line", source: "outlines", paint: { "line-color": "#facc15", "line-width": 2.5 } });
      // The line following their finger while they draw.
      map.addSource("draw-path", { type: "geojson", data: pathData([]) });
      map.addLayer({ id: "draw-path-line", type: "line", source: "draw-path", paint: { "line-color": "#facc15", "line-width": 3 } });
    });

    map.on("click", (e) => {
      // Finish the open spot before starting another.
      if (openKeyRef.current) return;
      const key = crypto.randomUUID();
      // The first tap of this visit, once, for the admin Funnel page.
      if (!tappedRef.current) {
        tappedRef.current = true;
        void recordMapTapped(token).catch(() => {});
      }
      setError(null);
      setSpots((prev) => (prev.length >= MAX_SPOTS ? prev : [...prev, { key, lng: e.lngLat.lng, lat: e.lngLat.lat, choices: [], photos: [] }]));
      setOpenKey(key);
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [step, home, lot, token, imagery]);

  // The numbered pins, redrawn whenever the spots change. Tapping one opens it.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    for (const m of markersRef.current) m.remove();
    markersRef.current = spots.map((spot, i) => {
      const el = document.createElement("button");
      el.type = "button";
      el.setAttribute("aria-label", `Spot ${i + 1}`);
      el.textContent = String(i + 1);
      el.className = cn(
        "flex size-9 items-center justify-center rounded-full border-[3px] border-white bg-primary text-base font-bold text-white shadow-lg",
        spot.key === openKey && "size-11 ring-4 ring-primary/50"
      );
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!openKeyRef.current) setOpenKey(spot.key);
      });
      return new mapboxgl.Marker({ element: el }).setLngLat([spot.lng, spot.lat]).addTo(map);
    });
  }, [spots, openKey, step]);

  // The drawn outlines, redrawn whenever the spots change.
  useEffect(() => {
    const source = mapRef.current?.getSource("outlines") as mapboxgl.GeoJSONSource | undefined;
    source?.setData(outlinesData(spots));
  }, [spots]);

  // Keep the open spot in view above the sheet, which covers the bottom of the
  // map; while drawing the sheet is away, so the spot sits in the middle.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const spot = spots.find((s) => s.key === openKey);
    if (!spot && lot?.ring?.length) {
      // Done with a spot: back to the whole property, ready for the next tap.
      const ring = closedRing(lot.ring);
      const bounds = ring.reduce((b, p) => b.extend(p), new mapboxgl.LngLatBounds(ring[0], ring[0]));
      map.fitBounds(bounds, { padding: 48, maxZoom: 20 });
      return;
    }
    const bottom = spot && !drawing ? map.getContainer().clientHeight * 0.6 : 0;
    map.easeTo({ center: spot ? [spot.lng, spot.lat] : undefined, padding: { top: 0, left: 0, right: 0, bottom } });
    // Only when a spot opens or closes or drawing starts or stops, not on every change to it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey, drawing]);

  // The map mustn't pan under a finger that's drawing.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (drawing) map.dragPan.disable();
    else map.dragPan.enable();
  }, [drawing]);

  function updateSpot(key: string, change: (spot: LocalSpot) => LocalSpot) {
    setSpots((prev) => prev.map((s) => (s.key === key ? change(s) : s)));
  }

  /**
   * The first question: what is there now. Picking it starts the wants
   * over, since they are only the ones that fit. Where there is only one
   * thing to want (water: fixed), or nothing to ask (not sure), it is
   * answered at once.
   */
  function pickHere(value: string) {
    if (!openKey) return;
    const now = SPOT_NOW.find((n) => n.value === value);
    if (!now) return;
    const wants = now.wants.length === 1 ? [now.wants[0].value] : [];
    updateSpot(openKey, (s) => ({ ...s, here: value, wants, choices: choicesForSpot(value, wants) ?? [] }));
  }

  /** Back to the first question, keeping nothing of the second. */
  function changeHere() {
    if (!openKey) return;
    updateSpot(openKey, (s) => ({ ...s, here: undefined, wants: undefined, choices: [] }));
  }

  /** The second question: what they want there. More than one is fine. */
  function toggleWant(value: string) {
    if (!openKey) return;
    updateSpot(openKey, (s) => {
      if (!s.here) return s;
      const before = s.wants ?? [];
      const wants = before.includes(value) ? before.filter((w) => w !== value) : [...before, value];
      return { ...s, wants, choices: choicesForSpot(s.here, wants) ?? [] };
    });
  }

  function startDrawing() {
    setDrawError(null);
    setDrawing(true);
  }

  function stopDrawing() {
    drawRef.current = null;
    (mapRef.current?.getSource("draw-path") as mapboxgl.GeoJSONSource | undefined)?.setData(pathData([]));
    setDrawing(false);
  }

  function clearOutline() {
    if (!openKey) return;
    setDrawError(null);
    updateSpot(openKey, (s) => {
      const rest = { ...s };
      delete rest.outline;
      return rest;
    });
  }

  // The point under a finger or the mouse, on the map.
  function pointAt(e: ReactPointerEvent<HTMLDivElement>): { px: [number, number]; lngLat: LngLat } | null {
    const map = mapRef.current;
    if (!map) return null;
    const box = map.getContainer().getBoundingClientRect();
    const px: [number, number] = [e.clientX - box.left, e.clientY - box.top];
    const { lng, lat } = map.unproject(px);
    return { px, lngLat: [lng, lat] };
  }

  function onDrawDown(e: ReactPointerEvent<HTMLDivElement>) {
    // One finger draws; a second one landing is ignored rather than jumping the line.
    if (drawRef.current) return;
    const at = pointAt(e);
    if (!at) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrawError(null);
    drawRef.current = { pointerId: e.pointerId, last: at.px, points: [at.lngLat] };
  }

  function onDrawMove(e: ReactPointerEvent<HTMLDivElement>) {
    const path = drawRef.current;
    if (!path || path.pointerId !== e.pointerId) return;
    const at = pointAt(e);
    if (!at || Math.hypot(at.px[0] - path.last[0], at.px[1] - path.last[1]) < DRAW_STEP_PX) return;
    path.last = at.px;
    path.points.push(at.lngLat);
    (mapRef.current?.getSource("draw-path") as mapboxgl.GeoJSONSource | undefined)?.setData(pathData(path.points));
  }

  function onDrawUp(e: ReactPointerEvent<HTMLDivElement>) {
    const path = drawRef.current;
    if (!path || path.pointerId !== e.pointerId) return;
    drawRef.current = null;
    (mapRef.current?.getSource("draw-path") as mapboxgl.GeoJSONSource | undefined)?.setData(pathData([]));
    // A tap, not a drag: nothing drawn yet, so let them start again quietly.
    if (path.points.length < 3) return;
    const outline = cleanOutline(path.points, home);
    if (!outline || !openKey) {
      setDrawError("We couldn't make out that shape. Try drawing one loop round the area.");
      return;
    }
    updateSpot(openKey, (s) => ({ ...s, outline }));
    setDrawing(false);
  }

  function removeOpenSpot() {
    const spot = openSpot;
    setSpots((prev) => prev.filter((s) => s.key !== openKey));
    setOpenKey(null);
    // Their photos come off the form too, so the evaluator isn't left with
    // pictures of a spot nobody asked about.
    for (const path of spot?.photos ?? []) removeIntakePhoto({ token, path }).catch(() => {});
  }

  async function addPhotos(files: FileList | null) {
    const spot = openSpot;
    if (!spot || !files) return;
    setError(null);
    // The form keeps photos by part of the yard; this spot's part, from the lot.
    const area = areaForPoint([spot.lng, spot.lat], regions) ?? "whole";
    for (const file of Array.from(files).slice(0, MAX_PHOTOS_PER_SPOT - spot.photos.length)) {
      setUploading((n) => n + 1);
      try {
        const small = await shrinkImage(file, 1600, 0.8).catch(() => file);
        if (isHeic(small)) {
          setError("This phone saved that photo in a format we can't open. Try taking it again with the camera.");
          break;
        }
        const type = small.type || (/\.png$/i.test(small.name) ? "image/png" : /\.webp$/i.test(small.name) ? "image/webp" : "image/jpeg");
        const sent = await sendOrKeep({ kind: "intake-photo", scope: `intake:${token}`, label: "Photo of a spot", blob: small, type, args: { token, area } });
        if (sent.status === "refused") {
          setError(sent.message);
          break;
        }
        if (sent.status === "kept") {
          setError("No signal right now. That photo will send by itself once you're back online.");
          continue;
        }
        const path = String(sent.result.path);
        setUrls((prev) => ({ ...prev, [path]: String(sent.result.url) }));
        updateSpot(spot.key, (s) => ({ ...s, photos: [...s.photos, path] }));
      } catch {
        setError("That photo didn't upload. Check your signal and try again.");
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  /** The answered spot's sheet straight to the price: one tap, not "Done" and then a second button. */
  function seeMyPrice() {
    setOpenKey(null);
    send();
  }

  function send() {
    setError(null);
    // Only spots with an answer: one tapped and left blank is not a request.
    const ready = spotsRef.current.filter((s) => s.choices.length > 0);
    if (ready.length === 0) return setError("Tap a spot and pick what you want there first.");
    startTransition(async () => {
      const result = await submitTapPreEval({
        token,
        spots: ready.map(({ lng, lat, choices, photos, outline, here, wants }) => ({ lng, lat, choices, photos, ...(outline ? { outline } : {}), ...(here ? { here, wants: wants ?? [] } : {}) })),
      });
      if (!result.ok) setError(result.error);
      else {
        forgetDraft(token);
        router.push(estimateHref);
      }
    });
  }

  if (step === "intro") {
    const [lng, lat] = home;
    const view = { center: [lng, lat] as LngLat, zoom: 19, bearing: 0, width: 640, height: 420 };
    const picture = satelliteUrl(view);
    // Their property line on the picture, so the first thing they see is which house is theirs.
    const lotPoints = lot?.ring?.length ? closedRing(lot.ring).map((p) => groundToPicture(view, p).map((n) => n.toFixed(1)).join(",")).join(" ") : null;
    const steps = [
      { icon: MapPin, title: "Tap a spot", text: "Beds, lawn, trees, anything on your property." },
      { icon: ListChecks, title: "Pick what you want", text: "Fresh mulch, new plants, cleanup and more." },
      { icon: Camera, title: "Add a photo if you like", text: "It helps us price it right the first time." },
    ];
    return (
      <div className="min-h-dvh bg-background">
        <div className="relative h-64 w-full overflow-hidden bg-muted sm:h-72">
          {/* A satellite picture of their own property: they see it's theirs before they start. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={picture} alt="Your property from above" className="absolute inset-0 h-full w-full object-cover" />
          {lotPoints && (
            <svg viewBox="0 0 640 420" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full" aria-hidden>
              <polygon points={lotPoints} fill="none" stroke="#000" strokeOpacity={0.45} strokeWidth={7} strokeLinejoin="round" />
              <polygon points={lotPoints} fill={LOT_LINE} fillOpacity={0.12} stroke={LOT_LINE} strokeWidth={3.5} strokeLinejoin="round" />
            </svg>
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-background" />
          <span className="absolute left-1/2 top-[42%] flex size-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-4 border-white bg-primary text-primary-foreground shadow-lg">
            <Sprout className="size-6" />
          </span>
          <span className="absolute left-4 top-4 rounded-full bg-black/55 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-white">
            Step 3 of 4 · Your yard
          </span>
        </div>
        <div className="mx-auto -mt-8 flex max-w-md flex-col gap-5 px-5 pb-10">
          <div className="relative rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h1 className="text-2xl font-bold leading-tight text-balance">
              {firstName ? `${firstName}, show us what you'd like done` : "Show us what you'd like done"}
            </h1>
            <p className="mt-2 text-muted-foreground">
              Tap the spot you want done, pick what you want, and your price shows up right away. About a minute.
            </p>
          </div>
          <ul className="flex flex-col gap-3">
            {steps.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex items-start gap-3 rounded-xl border border-border bg-card p-3.5">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Icon className="size-5" />
                </span>
                <span>
                  <span className="block font-semibold">{title}</span>
                  <span className="block text-sm text-muted-foreground">{text}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Sun className="size-4 shrink-0 text-primary" /> Tip: it&apos;s easiest standing in your yard, but anywhere works.
          </p>
          <Button size="xl" className="w-full" onClick={() => setStep("map")}>
            Start on my property
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-dvh overflow-hidden">
      {/* mapbox-gl.css sets position: relative on the map element, so it can't be the absolute one. */}
      <div className="absolute inset-0">
        <div ref={containerRef} className="h-full w-full" />
      </div>

      {drawing && (
        // Over the map while drawing, so a drag draws instead of panning. touch-none
        // stops the phone scrolling or zooming the page under the finger.
        <div
          className="absolute inset-0 cursor-crosshair touch-none"
          onPointerDown={onDrawDown}
          onPointerMove={onDrawMove}
          onPointerUp={onDrawUp}
          onPointerCancel={onDrawUp}
        />
      )}

      {/* Out of the way while a spot is open: the sheet asks its own question, and the spot sits where this was. */}
      <div className={cn("pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-black/70 to-transparent px-5 pb-10 pt-5 text-center text-white", openSpot && !drawing && "hidden")}>
        <h1 className="text-2xl font-bold drop-shadow">
          {drawing ? "Draw round the area with your finger" : isPending ? "Pricing your spots" : spots.length === 0 ? "Tap where you want work done" : "Anything else? Tap another spot"}
        </h1>
        {drawing && <p className="mt-1 text-base drop-shadow">One loop round the edge is plenty. It doesn&apos;t have to be neat.</p>}
        {!drawing && lot?.ring?.length ? (
          <p className="mt-1 flex items-center justify-center gap-1.5 text-sm font-medium drop-shadow">
            <span className="inline-block h-0.5 w-5 rounded-full" style={{ background: LOT_LINE }} /> Your property is outlined in green
          </p>
        ) : null}
        {/* When the photo is from, and a quiet way to say it's wrong. One tap,
            nothing to fill in, and the map carries on as it was. */}
        {!drawing && (
          <p className="mt-1 text-xs text-white/85 drop-shadow">
            {imagery ? imagery.name.replace(/aerial photo/i, "photo") : "Satellite photo, date unknown"}
            {photoFlag ? (
              <span className="ml-1.5 font-semibold">· Thanks, we&apos;ll check it.</span>
            ) : (
              <>
                {" · "}
                <button type="button" className="pointer-events-auto underline underline-offset-2" onClick={() => flagPhoto("outdated")}>
                  Not up to date?
                </button>
                {" · "}
                <button type="button" className="pointer-events-auto underline underline-offset-2" onClick={() => flagPhoto("wrong_property")}>
                  Not my property?
                </button>
              </>
            )}
          </p>
        )}
      </div>

      {drawing ? (
        <div className="absolute inset-x-0 bottom-0 flex flex-col gap-2 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {drawError && <p className="rounded-lg bg-card px-4 py-2 text-center text-sm font-medium text-destructive shadow">{drawError}</p>}
          <Button type="button" size="xl" variant="secondary" className="w-full shadow-lg" onClick={stopDrawing}>
            <X className="size-6" />
            Never mind
          </Button>
        </div>
      ) : openSpot ? (
        <div className="absolute inset-x-0 bottom-0 flex max-h-[72%] flex-col gap-4 overflow-y-auto rounded-t-2xl bg-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[0_-8px_30px_rgba(0,0,0,0.25)]">
          {!openNow ? (
            <>
              <p className="text-lg font-bold">Spot {openIndex + 1}: what&apos;s here now?</p>
              <div className="flex flex-wrap gap-2">
                {SPOT_NOW.map((now) => (
                  <button
                    key={now.value}
                    type="button"
                    onClick={() => pickHere(now.value)}
                    className="flex h-12 items-center rounded-full border-2 border-border bg-card px-4 text-base font-medium transition-colors"
                  >
                    {now.label}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-lg font-bold">
                  Spot {openIndex + 1}: {openNow.wants.length > 0 ? "what do you want here?" : "we'll take a look"}
                </p>
                <button type="button" onClick={changeHere} className="shrink-0 text-sm font-medium text-primary underline underline-offset-2">
                  Change
                </button>
              </div>
              <p className="-mt-3 text-sm text-muted-foreground">Here now: {openNow.label.toLowerCase()}</p>
              {openNow.wants.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {openNow.wants.map((want) => {
                    const on = (openSpot.wants ?? []).includes(want.value);
                    return (
                      <button
                        key={want.value}
                        type="button"
                        onClick={() => toggleWant(want.value)}
                        className={cn(
                          "flex h-12 items-center gap-1.5 rounded-full border-2 px-4 text-base font-medium transition-colors",
                          on ? "border-primary! bg-primary text-primary-foreground" : "border-border bg-card"
                        )}
                      >
                        {on && <Check className="size-4" />}
                        {want.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {(openSpot.photos.length > 0 || uploading > 0) && (
            <div className="flex flex-wrap gap-2">
              {openSpot.photos.map((path) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={path} src={urls[path]} alt="" className="size-20 rounded-lg bg-muted object-cover" />
              ))}
              {uploading > 0 && (
                <span className="flex size-20 items-center justify-center rounded-lg bg-muted">
                  <Loader2 className="size-6 animate-spin text-muted-foreground" />
                </span>
              )}
            </div>
          )}

          <input ref={fileInputRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => addPhotos(e.target.files)} />
          {openNow && openSpot.photos.length < MAX_PHOTOS_PER_SPOT && (
            <Button type="button" size="lg" variant="secondary" disabled={uploading > 0} onClick={() => fileInputRef.current?.click()}>
              <Camera className="size-5" />
              {openSpot.photos.length === 0 ? "Take a photo" : "Add another photo"}
            </Button>
          )}

          {!openNow ? null : openSpot.outline ? (
            <div className="flex items-center gap-2 rounded-lg bg-muted px-4 py-2">
              <PencilLine className="size-5 shrink-0 text-muted-foreground" />
              <span className="flex-1 font-medium">{aboutSqft(outlineAreaSqft(openSpot.outline) ?? 0)}</span>
              <Button type="button" size="sm" variant="ghost" onClick={startDrawing}>
                <RotateCcw className="size-4" />
                Redo
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={clearOutline}>
                Clear
              </Button>
            </div>
          ) : (
            <Button type="button" size="lg" variant="secondary" onClick={startDrawing}>
              <PencilLine className="size-5" />
              Show how big (optional)
            </Button>
          )}

          {openOutside && (
            <p className="rounded-lg bg-amber-100 px-4 py-2 text-sm font-medium text-amber-900">
              This spot is outside your green line. If it isn&apos;t your property, tap the bin to remove it.
            </p>
          )}

          {error && <p className="text-center text-sm font-medium text-destructive">{error}</p>}

          <div className="flex gap-3">
            <Button
              type="button"
              size="xl"
              variant="outline"
              className="px-5"
              disabled={uploading > 0}
              onClick={removeOpenSpot}
              aria-label="Remove this spot"
            >
              <Trash2 className="size-6" />
            </Button>
            <Button
              type="button"
              size="xl"
              className="flex-1"
              disabled={openSpot.choices.length === 0 || uploading > 0 || isPending}
              onClick={seeMyPrice}
            >
              {isPending ? (
                <>
                  <Loader2 className="size-6 animate-spin" /> Working out your price
                </>
              ) : openSpot.choices.length > 0 ? (
                "See my price"
              ) : openNow ? (
                "Pick at least one"
              ) : (
                "Pick what's here"
              )}
            </Button>
          </div>
          {/* The price is the next step; more spots are the side road. Most
              people want one thing done, and the old "Done" here led to a
              second button they never pressed. */}
          {openSpot.choices.length > 0 && spots.length < MAX_SPOTS && (
            <button
              type="button"
              disabled={uploading > 0 || isPending}
              onClick={() => setOpenKey(null)}
              className="-mt-1 flex items-center justify-center gap-1.5 text-base font-medium text-primary underline underline-offset-4"
            >
              <Plus className="size-4" /> Add another spot first
            </button>
          )}
        </div>
      ) : (
        <div className="absolute inset-x-0 bottom-0 flex flex-col gap-2 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {error && <p className="rounded-lg bg-card px-4 py-2 text-center text-sm font-medium text-destructive shadow">{error}</p>}
          <Button type="button" size="xl" className="w-full shadow-lg" disabled={spots.length === 0 || isPending} onClick={send}>
            {isPending ? (
              <>
                <Loader2 className="size-6 animate-spin" /> Working out your price
              </>
            ) : spots.length === 0 ? (
              "Tap the map to start"
            ) : (
              `See my price (${spots.length} ${spots.length === 1 ? "spot" : "spots"})`
            )}
          </Button>
        </div>
      )}
    </div>
  );
}
