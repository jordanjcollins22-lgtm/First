/**
 * Roofing requests our system pulled from local Facebook groups (Dec 7, 2026
 * sweep of 64 groups). Town and need only: no names, links or contact info.
 * Most are older posts and many were already handled, so this shows the kind
 * of demand we find, not open leads. Shown on the demo schedule page only.
 */
const R = (town: string, ...needs: string[]) => needs.map((need) => ({ town, need }));

export const SAMPLE_ROOF_REQUESTS: { town: string; need: string }[] = [
  ...R("Harford County", "Roof blew off in a storm", "Roof leak, needs someone ASAP", "Roof replacement", "Flashing and chimney repair", "Shingle patch on a townhouse", "Metal roof", "New roof", "Roofer recommendation", "Roofer recommendation", "Roofer recommendation", "Roofer recommendation", "Roofer recommendation", "Roofer recommendation", "Ceiling bubbling (likely leak)", "Roofer request", "Vent pipe boot", "Shingles", "Porch roof, 32x11", "Elderly mother's roof", "Roofer request", "Soffit and roofline"),
  ...R("Abingdon", "Roofer + gutters", "Leak above the garage", "Looking for a roofing company", "Leaking shingles", "Quotes to replace roof", "Missing shingles + drip edge", "Leak, wants an inspection", "Shingles blew off, insurance dispute", "New roof quote", "HOA roof replacement", "Townhouse roof", "Townhouse roof", "Roofer request", "Flashing", "New shingles over existing", "Roofing + siding"),
  ...R("Joppatowne", "Leaking shingles, roofer ASAP", "Porch roof", "Patio roof", "Roofer request", "Roofer request"),
  ...R("Joppa", "Tarped roof, paying cash"),
  ...R("Edgewood", "Roof + chimney inspection ASAP", "Need a roofer ASAP", "Licensed roofer", "New roof (HOA)", "Mobile home roof"),
  ...R("Belcamp", "Storm damage"),
  ...R("Riverside", "Roofer request"),
  ...R("Forest Hill", "Roof replacement"),
  ...R("Bel Air", "Ceiling / roof leak", "In-laws' roof leak", "Commercial EPDM roof", "Steep roof with skylights", "Roofing + waterproofing", "Looking for a good roofer"),
  ...R("Jarrettsville", "Storm blew off ~12 ridge caps", "Inspection / replacement", "Porch roof dent", "Pipe flashing", "Vent pipe boot", "Shed roof", "Roofer request"),
  ...R("Havre de Grace", "Shingles after a storm", "Storm damage to a parent's roof", "Tarp on the roof", "Roof leak", "Roof leak", "Roof leak", "Leaking roof", "Replace roof", "12x24 roof replaced", "Mobile home roof", "Wind shingle damage", "Metal roof", "Roofer request", "Roofer request"),
  ...R("Aberdeen", "Senior wants a roof evaluation", "Opening under the roof"),
  ...R("Pylesville", "Paint an aluminum roof", "Wood shake roof"),
];
