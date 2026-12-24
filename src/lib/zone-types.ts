/**
 * Zone types: what an area of the property is made of.
 *
 * A zone is an area of the job (Zone 1, Zone 2, ...). Its type and subtype say
 * what that area is, so it is named the same way on every job:
 * "Zone 2: Landscape bed, mulch", never "side bed". Beds of different
 * materials are different zones, and a zone being changed from one material
 * to another names both: "Zones 3-4: Landscape bed, rock becoming mulch".
 *
 * The same tree is what pricing, technician training and marketing hang off
 * (see the zone system proposal), so the ids here are stable: append, never
 * rename.
 *
 * Step 1 only tags zones. Nothing here changes a price.
 */

export type ZoneTypeId = "hard-surface" | "landscape-bed" | "lawn" | "structure";

export interface ZoneSubtype {
  id: string;
  /** Lower case, as it reads after the type: "Landscape bed, mulch". */
  label: string;
}

export interface ZoneTypeDef {
  id: ZoneTypeId;
  /** Singular, as it reads in a zone's name. */
  label: string;
  /** The colour a zone of this type is drawn in when it has none of its own. */
  color: string;
  subtypes: ZoneSubtype[];
}

export const ZONE_TYPES: ZoneTypeDef[] = [
  {
    id: "hard-surface",
    label: "Hard surface",
    color: "#6b7280",
    subtypes: [
      { id: "asphalt", label: "asphalt" },
      { id: "concrete", label: "concrete" },
      { id: "pavers", label: "pavers" },
      { id: "brick", label: "brick" },
      { id: "flagstone", label: "flagstone" },
      { id: "gravel", label: "gravel" },
    ],
  },
  {
    id: "landscape-bed",
    label: "Landscape bed",
    color: "#92400e",
    subtypes: [
      { id: "mulch", label: "mulch" },
      { id: "rock", label: "rock" },
      { id: "dirt", label: "dirt" },
      { id: "ground-cover", label: "ground cover" },
    ],
  },
  {
    id: "lawn",
    label: "Lawn",
    color: "#16a34a",
    subtypes: [
      { id: "tall-fescue", label: "tall fescue" },
      { id: "bluegrass", label: "Kentucky bluegrass" },
      { id: "clover", label: "clover" },
      { id: "mixed", label: "mixed" },
      { id: "bare", label: "bare patch" },
    ],
  },
  {
    id: "structure",
    label: "Structure",
    color: "#2563eb",
    subtypes: [
      { id: "house-wall", label: "house wall" },
      { id: "roofline", label: "roofline" },
      { id: "gutters", label: "gutters" },
      { id: "fence", label: "fence" },
      { id: "deck", label: "deck" },
    ],
  },
];

/** What an area is: its type, what it is made of, and what it is becoming. */
export interface ZoneTag {
  type: ZoneTypeId;
  /** Null when the type is known but the material is not yet. */
  subtype: string | null;
  /** The subtype it is being changed to, when the work changes the material. */
  becoming?: string | null;
}

export function zoneTypeById(id: string | null | undefined): ZoneTypeDef | undefined {
  return ZONE_TYPES.find((t) => t.id === id);
}

function subtypeLabel(type: ZoneTypeDef, id: string | null | undefined): string | null {
  if (!id) return null;
  return type.subtypes.find((s) => s.id === id)?.label ?? null;
}

/** A tag read back from saved JSON, or null when it does not fit the tree. */
export function readZoneTag(raw: unknown): ZoneTag | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const type = zoneTypeById(typeof r.type === "string" ? r.type : null);
  if (!type) return null;
  const subtype = typeof r.subtype === "string" && subtypeLabel(type, r.subtype) ? r.subtype : null;
  const becoming = typeof r.becoming === "string" && subtypeLabel(type, r.becoming) ? r.becoming : null;
  return { type: type.id, subtype, ...(becoming && becoming !== subtype ? { becoming } : {}) };
}

/** "Landscape bed, rock becoming mulch", or "Lawn" when the material is unknown. */
export function zoneTagLabel(tag: ZoneTag): string {
  const type = zoneTypeById(tag.type);
  if (!type) return "";
  const now = subtypeLabel(type, tag.subtype);
  const next = subtypeLabel(type, tag.becoming);
  if (now && next && now !== next) return `${type.label}, ${now} becoming ${next}`;
  if (now) return `${type.label}, ${now}`;
  if (next) return `${type.label}, ${next}`;
  return type.label;
}

/**
 * The zone's name on the job: "Zone 1: Lawn, tall fescue", or for a run of
 * zones that are the same thing, "Zones 3-4: Landscape bed, rock becoming mulch".
 */
export function zoneTitle(numbers: number | [number, number], tag: ZoneTag | null): string {
  const [from, to] = typeof numbers === "number" ? [numbers, numbers] : numbers;
  const head = from === to ? `Zone ${from}` : `Zones ${from}-${to}`;
  return tag ? `${head}: ${zoneTagLabel(tag)}` : head;
}

function sameTag(a: ZoneTag | null, b: ZoneTag | null): boolean {
  if (!a || !b) return false;
  return a.type === b.type && a.subtype === b.subtype && (a.becoming ?? null) === (b.becoming ?? null);
}

/**
 * Zones in order, with neighbours that are the same thing named as one run:
 * [mulch, rock->mulch, rock->mulch, lawn] -> Zone 1, Zones 2-3, Zone 4.
 */
export function zoneRuns(tags: (ZoneTag | null)[]): { from: number; to: number; tag: ZoneTag | null; title: string }[] {
  const runs: { from: number; to: number; tag: ZoneTag | null; title: string }[] = [];
  tags.forEach((tag, index) => {
    const number = index + 1;
    const last = runs[runs.length - 1];
    if (last && sameTag(last.tag, tag)) {
      last.to = number;
      last.title = zoneTitle([last.from, last.to], tag);
      return;
    }
    runs.push({ from: number, to: number, tag, title: zoneTitle(number, tag) });
  });
  return runs;
}

// ---------------------------------------------------------------------------
// Reading a tag off what a zone already says
//
// Zones drawn before this existed carry no tag, and many proposals are typed
// by hand with a free-text service label. Their tag is read off the service
// and its answers first (exact), then off the words (best guess). An explicit
// tag on the zone always wins over either.
// ---------------------------------------------------------------------------

export interface ZoneTagSource {
  /** An explicit tag saved on the zone. Wins over everything else. */
  zoneTag?: unknown;
  serviceTypeId?: string | null;
  values?: Record<string, string> | null;
  serviceLabel?: string | null;
  zoneName?: string | null;
}

const BED_MATERIAL: Record<string, string> = { Mulch: "mulch", Rock: "rock" };

const SOFT_WASH_SURFACE: Record<string, ZoneTag> = {
  House: { type: "structure", subtype: "house-wall" },
  Fence: { type: "structure", subtype: "fence" },
  Deck: { type: "structure", subtype: "deck" },
  Patio: { type: "hard-surface", subtype: null },
  Sidewalk: { type: "hard-surface", subtype: "concrete" },
  Walkway: { type: "hard-surface", subtype: null },
  "Retaining Wall": { type: "hard-surface", subtype: null },
};

function fromService(typeId: string, values: Record<string, string>): ZoneTag | null {
  switch (typeId) {
    case "landscape-bed": {
      const subtype = BED_MATERIAL[values.material] ?? null;
      const before = BED_MATERIAL[values.existingMaterial] ?? null;
      // A rock bed getting mulch is a rock bed becoming mulch: the crew pull
      // the rock first, and it is priced and taught as a change.
      if (before && subtype && before !== subtype) return { type: "landscape-bed", subtype: before, becoming: subtype };
      return { type: "landscape-bed", subtype };
    }
    case "plant-bush-removal":
    case "plant-installation":
    case "trimming":
    case "landscape-cleanup":
      return { type: "landscape-bed", subtype: null };
    case "grading":
      return { type: "landscape-bed", subtype: "dirt" };
    case "lawn-care":
    case "leaf-seasonal-cleanup":
      return { type: "lawn", subtype: null };
    case "lawn-restoration":
      return { type: "lawn", subtype: values.condition === "Bare" ? "bare" : null };
    case "salting":
      return { type: "hard-surface", subtype: null };
    case "soft-washing":
      return SOFT_WASH_SURFACE[values.surface] ?? { type: "hard-surface", subtype: null };
    default:
      return null;
  }
}

/** Ordered: the first rule whose words appear wins. */
const WORD_RULES: { test: RegExp; tag: ZoneTag }[] = [
  { test: /\brock\b.*\bbecoming\b.*\bmulch\b|\brock\b.*\bto\b.*\bmulch\b/, tag: { type: "landscape-bed", subtype: "rock", becoming: "mulch" } },
  { test: /\bmulch\b.*\bbecoming\b.*\brock\b|\bmulch\b.*\bto\b.*\brock\b/, tag: { type: "landscape-bed", subtype: "mulch", becoming: "rock" } },
  { test: /gutter|downspout/, tag: { type: "structure", subtype: "gutters" } },
  { test: /roofline|\bpeak\b|icicle|gable/, tag: { type: "structure", subtype: "roofline" } },
  { test: /christmas|holiday light|permanent light/, tag: { type: "structure", subtype: null } },
  { test: /\bfenc|\bgate\b/, tag: { type: "structure", subtype: "fence" } },
  { test: /\bdeck\b/, tag: { type: "structure", subtype: "deck" } },
  { test: /paver/, tag: { type: "hard-surface", subtype: "pavers" } },
  { test: /flagstone/, tag: { type: "hard-surface", subtype: "flagstone" } },
  { test: /gravel|millings/, tag: { type: "hard-surface", subtype: "gravel" } },
  { test: /asphalt|blacktop/, tag: { type: "hard-surface", subtype: "asphalt" } },
  { test: /concrete|sidewalk/, tag: { type: "hard-surface", subtype: "concrete" } },
  { test: /salt|snow|plow|driveway|parking|walkway/, tag: { type: "hard-surface", subtype: null } },
  { test: /mulch/, tag: { type: "landscape-bed", subtype: "mulch" } },
  { test: /\brock\b|river stone|decorative stone/, tag: { type: "landscape-bed", subtype: "rock" } },
  { test: /ground cover|\bivy\b|pachysandra|liriope/, tag: { type: "landscape-bed", subtype: "ground-cover" } },
  { test: /regrade|grading|topsoil|\bfill\b/, tag: { type: "landscape-bed", subtype: "dirt" } },
  { test: /fescue/, tag: { type: "lawn", subtype: "tall-fescue" } },
  { test: /bluegrass/, tag: { type: "lawn", subtype: "bluegrass" } },
  { test: /clover/, tag: { type: "lawn", subtype: "clover" } },
  { test: /lawn|\bsod\b|\bseed|aerat|mow|pasture|leaf|leaves/, tag: { type: "lawn", subtype: null } },
  { test: /\bbed\b|\bbeds\b|bush|shrub|hedge|plant|trim|weed|overgrowth|cleanup|cutback|ornamental grass|perennial/, tag: { type: "landscape-bed", subtype: null } },
];

function fromWords(...texts: (string | null | undefined)[]): ZoneTag | null {
  const text = texts.filter(Boolean).join(" ").toLowerCase();
  if (!text.trim()) return null;
  const hit = WORD_RULES.find((rule) => rule.test.test(text));
  return hit ? { ...hit.tag } : null;
}

/**
 * The zone's tag: the one saved on it, else read off its service and answers,
 * else off its service label and name. Null when nothing says.
 */
export function zoneTagFor(source: ZoneTagSource): ZoneTag | null {
  const saved = readZoneTag(source.zoneTag);
  if (saved) return saved;
  if (source.serviceTypeId) {
    const exact = fromService(source.serviceTypeId, source.values ?? {});
    if (exact) {
      // The service knows the type; the words may still know the material.
      if (!exact.subtype) {
        const guess = fromWords(source.serviceLabel, source.zoneName);
        if (guess && guess.type === exact.type && guess.subtype) return { ...exact, subtype: guess.subtype };
      }
      return exact;
    }
  }
  // The label says what the work is; the name and scope only help when it
  // doesn't, or to say what a known type is made of.
  const byLabel = fromWords(source.serviceLabel);
  if (byLabel) {
    if (byLabel.subtype) return byLabel;
    const byName = fromWords(source.zoneName);
    return byName && byName.type === byLabel.type && byName.subtype ? byName : byLabel;
  }
  // Not the scope text: it names neighbouring things ("along the fence") far
  // more often than what the area is, so a guess off it is worse than none.
  return fromWords(source.zoneName);
}
