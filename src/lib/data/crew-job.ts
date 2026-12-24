import { jobTime, type JobTime } from "@/lib/capacity";
import { zoneTagFor, type ZoneTag } from "@/lib/zone-types";
import { BUDGET_TECHS, crewPay, readSetPay, type CrewPay } from "@/lib/crew-pay";
import { CREW_SPLIT, LABOR_PER_TECH_HOUR } from "@/lib/hiring/positions";
import { hazardLines, pickVisit, workOnly } from "@/lib/crew-route";
import { readCrewMap, type CrewMap } from "@/lib/crew-map-areas";
import { addonLines, readAddons } from "@/lib/proposal-addons";
import { createAdminClient } from "@/lib/supabase/admin";
import { dateKeyIn } from "@/lib/time-zone";
import type {
  ProposalSiteImageTransform,
  ProposalZoneSnapshot,
} from "@/types/domain";

export interface CrewZone {
  zoneName: string;
  /** What the area is (zone type and subtype), saved or read off its words. Null for add-ons. */
  zoneTag: ZoneTag | null;
  serviceLabel: string;
  scopeText: string;
  /** What to do and what to bring, from the proposal's own lines. Never prices. */
  details: string[];
  photoPaths: string[];
  /** Where the evaluator tapped each photo (0 to 1 across and down), keyed by photo path: which bush, which plant. */
  photoTaps: Record<string, { x: number; y: number }[]>;
  points: { x: number; y: number }[];
  shapes?: { x: number; y: number }[][];
  color: string;
  /** This area's share of the crew's pay, in cents (null for an add-on, whose pay the office sets). */
  payCents: number | null;
  /** Tech-hours this area is budgeted for (null for an add-on or a partner's area). */
  budgetedHours: number | null;
}

export interface CrewJob {
  jobId: string;
  title: string;
  clientName: string;
  address: string;
  lat: number | null;
  lng: number | null;
  status: string;
  notes: string | null;
  zones: CrewZone[];
  siteImagePath: string | null;
  siteImageTransform: ProposalSiteImageTransform | null;
  /** The visit the crew is on (today's, else the next one): what's left to do there. */
  leftToDo: string | null;
  visitDay: string | null;
  /** Warnings picked out of what's left and the project notes. */
  hazards: string[];
  /** The parts of the lot the crew works, when no site map was drawn. */
  crewMap: CrewMap | null;
  /** What the job pays the crew (38% of the labor, never materials). Never the client's price. */
  pay: CrewPay | null;
  /** First names of the people assigned to the job, the lead first. */
  crew: string[];
  /** Budgeted and productive hours, and the time on site for the crew assigned. */
  time: JobTime | null;
}

type Line = { note?: string | null; materialCents?: number | null };

/**
 * One job as the crew sees it: where, what, the map and the photos.
 *
 * Read with the service key, because the person opening it has no login, so
 * this picks its fields by hand and leaves out the client's money: no
 * totals, no area prices, no invoices, no phone or email. The one number it
 * does work out is the crew's own pay (38% of the labor, never materials). The scope comes from
 * the signed proposal where there is one, else the latest proposal.
 */
type ProposalRow = { status: string | null; scope_snapshot: unknown };
const chosenOf = <T extends ProposalRow>(list: T[] | null) =>
  (list ?? []).find((p) => p.status === "accepted") ?? (list ?? [])[0] ?? null;

/**
 * Which of these photo paths are really in storage. A path whose file is gone
 * would show the crew a broken picture, so it is left out. Listed folder by
 * folder (one call per job folder); a path that starts with a slash ships with
 * the site and is kept. If storage can't be read, every path is kept and the
 * page hides any that fail to load.
 */
async function storedPhotos(
  admin: ReturnType<typeof createAdminClient>,
  paths: string[],
): Promise<Set<string>> {
  const keep = new Set(
    paths.filter((p) => p.startsWith("/") || p.startsWith("https://")),
  );
  const dirs = new Map<string, string[]>();
  for (const p of paths) {
    if (p.startsWith("/") || p.startsWith("https://")) continue;
    const cut = p.lastIndexOf("/");
    const dir = cut < 0 ? "" : p.slice(0, cut);
    dirs.set(dir, [...(dirs.get(dir) ?? []), p]);
  }
  for (const [dir, list] of dirs) {
    const { data, error } = await admin.storage
      .from("canvas-images")
      .list(dir, { limit: 1000 });
    if (error || !data) {
      list.forEach((p) => keep.add(p));
      continue;
    }
    const names = new Set(data.map((f) => f.name));
    for (const p of list)
      if (names.has(p.slice(dir.length ? dir.length + 1 : 0))) keep.add(p);
  }
  return keep;
}

/**
 * The crew's own marked-up picture of a job, when the office has made one:
 * the house photo with every light run drawn on it, the same picture that is
 * on the printed job sheet. Kept beside the job's photos as
 * "<job id>/crew-layout.jpg". A proposal's site map only marks each area with
 * a dot, which tells a crew where but not what goes where.
 */
export async function loadCrewLayout(jobId: string): Promise<string | null> {
  try {
    const { data } = await createAdminClient().storage.from("canvas-images").list(jobId, { search: "crew-layout", limit: 10 });
    const file = (data ?? []).find((f) => /^crew-layout\.(jpg|png|webp)$/.test(f.name));
    if (!file) return null;
    // The file is replaced in place when the layout changes: its time keeps phones from showing the old one.
    const stamp = file.updated_at ? `?v=${Date.parse(file.updated_at) || ""}` : "";
    return `${jobId}/${file.name}${stamp}`;
  } catch {
    return null;
  }
}

/** Tech-hours a share of the crew's pool pays for: the labor it came from at $95 a tech-hour. */
function techHours(payCents: number): number {
  return Math.round((payCents / CREW_SPLIT / 100 / LABOR_PER_TECH_HOUR) * 10) / 10;
}

/** First names of the people on a job's crew, the lead first. Empty when nobody is assigned or it can't be read. */
async function loadCrewNames(admin: ReturnType<typeof createAdminClient>, jobId: string): Promise<string[]> {
  try {
    const { data } = await admin
      .from("job_crew")
      .select("is_lead, created_at, profiles!job_crew_profile_id_fkey(first_name, full_name)")
      .eq("job_id", jobId)
      .order("is_lead", { ascending: false })
      .order("created_at", { ascending: true });
    return ((data ?? []) as unknown as { profiles: { first_name: string | null; full_name: string | null } | null }[]).map(
      (r) => r.profiles?.first_name || (r.profiles?.full_name ?? "").split(/\s+/)[0] || "Technician",
    );
  } catch {
    return [];
  }
}

export async function loadCrewJob(jobId: string): Promise<CrewJob | null> {
  const admin = createAdminClient();
  const { data: job } = await admin
    .from("jobs")
    .select(
      "id, name, status, client_notes, properties(address, lat, lng, customers(name))",
    )
    .eq("id", jobId)
    .maybeSingle();
  if (!job) return null;

  const { data: proposals } = await admin
    .from("job_proposals")
    .select(
      "status, scope_snapshot, site_image_path, site_image_transform, created_at, options, total_cost, estimate",
    )
    .eq("job_id", jobId)
    .order("created_at", { ascending: false });
  const { data: visits } = await admin
    .from("job_work_sessions")
    .select("starts_on, ends_on, purpose")
    .eq("job_id", jobId)
    .is("subcontractor_id", null)
    .not("status", "in", "(cancelled,done)")
    .order("starts_on", { ascending: true });
  const visit = pickVisit(
    (visits ?? []) as {
      starts_on: string;
      ends_on: string;
      purpose: string | null;
    }[],
    dateKeyIn(new Date()),
  );

  const taps = await loadPhotoTaps(jobId);
  const stored = await storedPhotos(
    admin,
    (Array.isArray(chosenOf(proposals)?.scope_snapshot)
      ? (chosenOf(proposals)!.scope_snapshot as { photoPaths?: string[] }[])
      : []
    ).flatMap((z) => z.photoPaths ?? []),
  );
  const real = (paths: string[] | undefined) =>
    (paths ?? []).filter((p) => stored.has(p));

  const list = proposals ?? [];
  const chosen = list.find((p) => p.status === "accepted") ?? list[0] ?? null;

  const place = (
    job as unknown as {
      properties: {
        address: string;
        lat: number | null;
        lng: number | null;
        customers: { name: string } | null;
      } | null;
    }
  ).properties;
  const snapshot = (Array.isArray(chosen?.scope_snapshot)
    ? chosen?.scope_snapshot
    : []) as unknown as (ProposalZoneSnapshot & { lines?: Line[] })[];

  const materials = areaMaterials(snapshot, chosen?.estimate);
  const setPay = readSetPay(chosen?.options);
  const pay = crewPay(
    snapshot.map((z, i) => ({
      priceCents: z.priceCents,
      materialsCents: materials[i],
      performedBy: z.performedBy,
      setCents: setPay.get(z.zoneName) ?? null,
    })),
    chosen?.total_cost != null
      ? Math.round(Number(chosen.total_cost) * 100)
      : null,
  );

  const crew = await loadCrewNames(admin, jobId);

  return {
    jobId,
    title: cleanTitle(job.name ?? "", place?.address ?? ""),
    clientName: place?.customers?.name ?? "",
    address: place?.address ?? "",
    lat: place?.lat ?? null,
    lng: place?.lng ?? null,
    status: job.status ?? "",
    notes: job.client_notes ?? null,
    leftToDo: workOnly(visit?.purpose),
    visitDay: visit?.starts_on ?? null,
    hazards: hazardLines(visit?.purpose, job.client_notes),
    crewMap: readCrewMap(chosen?.options),
    pay,
    crew,
    time: jobTime(pay?.budgetTechHours, crew.length, BUDGET_TECHS),
    zones: [
      ...snapshot.map((z, i) => ({
        zoneName: z.zoneName,
        zoneTag: zoneTagFor({
          zoneTag: z.zoneTag,
          serviceLabel: z.serviceLabel,
          zoneName: z.zoneName,
        }),
        serviceLabel: z.serviceLabel,
        scopeText: z.scopeText,
        details: (z.lines ?? [])
          .map((l) => (l.note ?? "").trim())
          .filter(Boolean),
        photoPaths: real(z.photoPaths),
        photoTaps: tapsFor(real(z.photoPaths), taps),
        points: z.points ?? [],
        shapes: z.shapes,
        color: z.color,
        payCents: pay ? pay.areaCents[i] : null,
        budgetedHours: pay && pay.areaCents[i] > 0 ? techHours(pay.areaCents[i]) : null,
      })),
      // Add-ons the client ticked when they signed (Christmas lights, say), so
      // the crew sees them as part of the job. No outline: they are not an area.
      ...(chosen?.status === "accepted"
        ? readAddons(chosen.options).filter((a) => a.chosen)
        : []
      ).map((a) => ({
        zoneName: a.name,
        zoneTag: null,
        serviceLabel: a.name,
        scopeText: addonLines(a).join("\n"),
        details: [] as string[],
        photoPaths: [] as string[],
        photoTaps: {},
        points: [] as { x: number; y: number }[],
        shapes: undefined,
        color: "#c0392b",
        payCents: null,
        budgetedHours: null,
      })),
    ],
    siteImagePath: chosen?.site_image_path ?? null,
    siteImageTransform:
      (chosen?.site_image_transform as unknown as ProposalSiteImageTransform | null) ??
      null,
  };
}

type EstimateMaterials = {
  costs?: { materialsCents?: number } | null;
  salting?: { materialCents?: number; treatments?: number }[] | null;
} | null;

/**
 * What each area's materials cost us, in cents, so the crew is never paid on them.
 *
 * An area priced line by line carries its own material costs. Salt comes off
 * the estimate's salting rows (cost per application times applications),
 * shared over the salting areas. Any other materials the estimate counted,
 * where the areas carry none, are shared over the areas by price.
 */
export function areaMaterials(
  zones: {
    priceCents?: number | null;
    serviceLabel?: string;
    lines?: Line[];
  }[],
  rawEstimate: unknown,
): number[] {
  const est = (
    rawEstimate && typeof rawEstimate === "object" ? rawEstimate : null
  ) as EstimateMaterials;
  const own = zones.map((z) =>
    (z.lines ?? []).reduce(
      (s, l) => s + Math.max(0, Number(l.materialCents) || 0),
      0,
    ),
  );

  const isSalt = zones.map((z) => /salt/i.test(z.serviceLabel ?? ""));
  const saltCents = (est?.salting ?? []).reduce(
    (s, r) =>
      s +
      Math.max(0, Number(r.materialCents) || 0) *
        Math.max(1, Number(r.treatments) || 1),
    0,
  );
  const saltAreas = isSalt.filter(Boolean).length;
  const out = own.map(
    (c, i) =>
      c + (isSalt[i] && saltAreas ? Math.round(saltCents / saltAreas) : 0),
  );

  const lined = own.reduce((s, c) => s + c, 0);
  const rest = Math.max(0, Number(est?.costs?.materialsCents) || 0);
  if (!lined && rest) {
    const total = zones.reduce((s, z) => s + Math.max(0, z.priceCents ?? 0), 0);
    if (total)
      zones.forEach(
        (z, i) =>
          (out[i] += Math.round(
            (rest * Math.max(0, z.priceCents ?? 0)) / total,
          )),
      );
  }
  return out;
}

/** "1792 Cosner Road, Forest Hill, ..., Retaining wall repair" reads as "Retaining wall repair". */
export function cleanTitle(name: string, address: string): string {
  let title = name.trim();
  if (address && title.startsWith(address)) title = title.slice(address.length);
  else {
    const street = address.split(",")[0];
    if (street && title.startsWith(street))
      title = title.replace(/^[^,]*(,[^,]*)?,\s*/, "");
  }
  title = title.replace(/^[\s,—-]+/, "").trim();
  return title || "Project";
}

type Tap = { x: number; y: number };

/**
 * The taps the evaluator put on the zone photos, by photo path. They live on
 * the site plan (canvas_designs), not the proposal snapshot, so they are read
 * from there; a photo is the same file in both.
 */
async function loadPhotoTaps(jobId: string): Promise<Map<string, Tap[]>> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("canvas_designs")
    .select("zones")
    .eq("job_id", jobId)
    .limit(1)
    .maybeSingle();
  return readPhotoTaps(data?.zones);
}

export function readPhotoTaps(zones: unknown): Map<string, Tap[]> {
  const out = new Map<string, Tap[]>();
  if (!Array.isArray(zones)) return out;
  for (const zone of zones) {
    const markers = (zone as { service?: { photoMarkers?: unknown } } | null)
      ?.service?.photoMarkers;
    if (!markers || typeof markers !== "object") continue;
    for (const [path, points] of Object.entries(
      markers as Record<string, unknown>,
    )) {
      if (!Array.isArray(points)) continue;
      const good = points.filter(
        (p): p is Tap =>
          !!p &&
          typeof (p as Tap).x === "number" &&
          typeof (p as Tap).y === "number" &&
          (p as Tap).x >= 0 &&
          (p as Tap).x <= 1 &&
          (p as Tap).y >= 0 &&
          (p as Tap).y <= 1,
      );
      if (good.length) out.set(path, good);
    }
  }
  return out;
}

export function tapsFor(
  paths: string[],
  taps: Map<string, Tap[]>,
): Record<string, Tap[]> {
  const out: Record<string, Tap[]> = {};
  for (const path of paths) {
    const t = taps.get(path);
    if (t) out[path] = t;
  }
  return out;
}
