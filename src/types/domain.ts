import type { ZoneTag } from "@/lib/zone-types";
import type { CanvasMark } from "@/lib/canvas-marks";
/**
 * Core domain types. Mirrors the Supabase/Postgres schema in
 * supabase/migrations. Keep in sync manually (no codegen for MVP).
 */

/** What a per-unit price multiplies by on a zone. */
export type MeasurementBasis = "area" | "perimeter" | "flat";

export interface Organization {
  id: string;
  name: string;
  slug: string | null;
  /** The master switch for automated client reminders. Off until turned on. */
  client_reminders_enabled?: boolean | null;
  /** The clock quiet hours are read against: the client's, not the server's. */
  reminder_time_zone?: string | null;
  /** First and last hour a client may be written to, in that clock. */
  reminder_quiet_start?: number | null;
  reminder_quiet_end?: number | null;
  crew_cost_per_hour: number | null;
  /** What direct cost is multiplied by to reach the quoted price. */
  price_multiplier: number;
  /** The paid evaluations offered on the estimate; null for the app's defaults (see evaluation-tiers.ts). */
  evaluation_tiers?: unknown;
  /** Overhead, charged on the multiplied figure rather than the raw cost. */
  overhead_percent: number;
  /** Days a month the crew is on a paying job. Not working days: rain,
   * quoting, breakdowns and loading are real and are not on an invoice. */
  billable_days_per_month?: number | null;
  /** Hours on site in one of those days. */
  crew_hours_per_day?: number | null;
  /** How many people go out. Only converts between crew-hours and days. */
  crew_size?: number | null;
  /** "percent" for the old flat markup, "per_diem" for the real overhead. */
  overhead_basis?: string | null;
  /** How the business prints at the top of a document. */
  business_phone?: string | null;
  business_email?: string | null;
  business_address?: string | null;
  business_website?: string | null;
  logo_path?: string | null;
  /** Fewest hours between a booking and the visit. */
  booking_notice_hours?: number | null;
  /** Whether the booking page may offer a visit later today. */
  booking_same_day?: boolean | null;
  /** Where the client-facing pages live, for links built in emails. */
  public_base_url?: string | null;
  /** Whether a finished job gets a tip link at all. */
  tips_enabled?: boolean | null;
  /** What the tip page says about where the money goes. */
  tips_note?: string | null;
  /** Whether the prepaid ice melt form is taking orders. */
  salt_enabled?: boolean | null;
  salt_bag_cost_cents?: number | null;
  salt_pet_bag_cost_cents?: number | null;
  salt_bag_pounds?: number | null;
  salt_sidewalk_pounds?: number | null;
  salt_driveway_pounds?: number | null;
  salt_sidewalk_minutes?: number | null;
  salt_driveway_minutes?: number | null;
  salt_pet_surcharge_cents?: number | null;
  salt_price_both_cents?: number | null;
  salt_price_driveway_cents?: number | null;
  salt_price_sidewalks_cents?: number | null;
  measurement_unit: string;
  measurement_basis: MeasurementBasis;
  /** USPS EDDM Retail postage per piece, dollars. Null until somebody enters it. */
  eddm_postage_per_piece?: number | null;
  /** In-house printing cost per piece, dollars. */
  eddm_print_cost_per_piece?: number | null;
  created_at: string;
  updated_at: string;
}

export interface Customer {
  id: string;
  organization_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  account_manager_id: string | null;
  /** client, lead, supplier, subcontractor, referral_partner or other. */
  contact_type: string;
  source: string | null;
  import_batch: string | null;
  external_id: string | null;
  do_not_contact: boolean;
  tags: string[] | null;
  import_address: string | null;
  pipeline: string | null;
  pipeline_stage: string | null;
  opportunity_value: number | null;
  geocode_attempted_at: string | null;
  geocode_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface Property {
  id: string;
  customer_id: string;
  address: string;
  lat: number;
  lng: number;
  notes: string | null;
  sqft: number | null;
  acreage: number | null;
  created_at: string;
  updated_at: string;
}

export type JobStatus = "estimating" | "quoted" | "approved" | "in_progress" | "completed" | "cancelled";

/** The evaluator's progress on a scheduled evaluation appointment — separate from JobStatus. */
export type EvaluationStatus = "scheduled" | "on_way" | "arrived" | "completed" | "cancelled";

export interface Job {
  id: string;
  property_id: string;
  /** Sequential per organisation, assigned by the database. Null only on rows
   * written before numbering existed. */
  job_number: number | null;
  name: string;
  status: JobStatus;
  assigned_to: string | null;
  source_attractor_wave_id: string | null;
  evaluation_date: string | null;
  /** End of the appointment. Null on rows written before visits had a length —
   * the app falls back to the default duration rather than inventing one. */
  evaluation_end_date: string | null;
  evaluation_status: EvaluationStatus;
  project_start_date: string | null;
  project_end_date: string | null;
  client_notes: string | null;
  budget_range: string | null;
  referred_by_profile_id: string | null;
  /** Somebody said this second job at the address is more work, not a copy. */
  duplicate_cleared_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  completed_at: string | null;
  completed_by: string | null;
  completion_notes: string | null;
  /**
   * Where somebody put this job on the board by hand, and what the board said
   * at the time. Null everywhere it is read off the job, which is nearly
   * everywhere — see lib/pipeline for why the "from" half matters.
   */
  pipeline_override_stage: string | null;
  pipeline_override_status: string | null;
  pipeline_override_from: string | null;
  pipeline_override_at: string | null;
  pipeline_override_by: string | null;
  pipeline_override_note: string | null;
  /** When somebody decided this job was not happening, whether the client
   * clicked decline or said it on the phone. Survives later status changes,
   * which a pipeline override deliberately does not. */
  declined_at?: string | null;
  declined_by?: string | null;
  declined_reason?: string | null;
  /** Set while this job is in dispute — a lawyer, a refusal to pay, a client
   * who is unhappy in a way that has left the ordinary conversation. Resolved
   * records a date rather than clearing, so the history survives. */
  dispute_opened_at: string | null;
  dispute_resolved_at: string | null;
  dispute_kind: string | null;
  dispute_reason: string | null;
  dispute_opened_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AttractorType {
  id: string;
  label: string;
  is_system: boolean;
}

export interface AttractorVariant {
  id: string;
  type_id: string;
  name: string;
}

export type AttractorWaveStatus = "planned" | "ready" | "completed";
export type AttractorGeometryType = "point_radius" | "polygon" | "route" | "zip_list";

export interface LatLng {
  lat: number;
  lng: number;
}

export interface AttractorGeometryPointRadius {
  lat: number;
  lng: number;
  radius_miles: number;
}

export interface AttractorGeometryPolygon {
  points: LatLng[];
}

export interface AttractorGeometryRoute {
  points: LatLng[];
  buffer_miles: number;
}

export interface AttractorGeometryZipList {
  zips: string[];
}

export type AttractorGeometry =
  | AttractorGeometryPointRadius
  | AttractorGeometryPolygon
  | AttractorGeometryRoute
  | AttractorGeometryZipList;

export interface AttractorWave {
  id: string;
  organization_id: string;
  type_id: string;
  variant_id: string | null;
  name: string;
  geometry_type: AttractorGeometryType;
  geometry: AttractorGeometry;
  date_planned: string | null;
  date_completed: string | null;
  quantity_deployed: number | null;
  status: AttractorWaveStatus;
  notes: string | null;
  leads_generated: number | null;
  projects_generated: number | null;
  revenue_generated: number | null;
  created_at: string;
  updated_at: string;
}

export interface BusinessLocation {
  id: string;
  organization_id: string;
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  created_at: string;
  updated_at: string;
}

/** A location's areas reuse the same geometry shapes as attractor waves,
 * minus "route" — a service area isn't a path. */
export type LocationAreaGeometryType = Exclude<AttractorGeometryType, "route">;

export interface LocationArea {
  id: string;
  location_id: string;
  name: string;
  geometry_type: LocationAreaGeometryType;
  geometry: AttractorGeometry;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

/** Role names are freeform now — managed in the "roles" table, not a fixed union. */
export type Role = string;

export interface Profile {
  id: string;
  email: string;
  /** Display name, kept in sync from first/last — what the rest of the app reads. */
  full_name: string | null;
  first_name: string | null;
  last_name: string | null;
  roles: Role[];
  organization_id: string;
  pay_type: "hourly" | "commission" | "both";
  pay_rate_per_hour: number | null;
  commission_pct: number | null;
  affiliate_slug: string | null;
  /** Their own link to their page: app.jslandscapingmd.com/p/<dashboard_slug>. Still asks them to sign in. */
  dashboard_slug?: string | null;
  /** Granted by an admin — gives them their own booking link. */
  is_affiliate: boolean;
  /**
   * Whether they can be booked for an evaluation.
   *
   * Null falls back to the role names, which is what it used to be inferred
   * from entirely. True and false are somebody having decided, and win --
   * because "admin" is a real answer to what somebody is called and no answer
   * at all to whether they visit properties.
   */
  does_evaluations: boolean | null;
  /** The owner has allowed them to change tools, kits and their photos. */
  can_edit_tools?: boolean;
  /** Trying out with us: own tools, meets on site, sees the work and nothing else. */
  trial_crew: boolean;
  phone: string | null;
  /** Licence details only matter for people who drive for the business. */
  drives_for_company: boolean;
  license_number: string | null;
  license_state: string | null;
  license_class: string | null;
  license_expires: string | null;
  created_at: string;
  updated_at: string;
}

/** A named calendar an admin manages, with people assigned to it. */
export interface Calendar {
  id: string;
  organization_id: string;
  name: string;
  color: string;
  description: string | null;
  /** Built in rather than added by the business — the Evaluations calendar
   * the schedule depends on. Editable and staffable, but not deletable. */
  is_system: boolean;
  /** What this calendar sends. Whether a person receives it is still their
   * own choice under Notifications — both have to be on. */
  reminders_enabled: boolean;
  reminder_hours_before: number;
  notify_on_booking: boolean;
  notify_on_change: boolean;
  created_at: string;
  updated_at: string;
}

/** A calendar plus who's on it, for the settings screen. */
export interface CalendarWithMembers extends Calendar {
  memberIds: string[];
}

/** A group the team messages in, not attached to any job. */
export interface TeamChannel {
  id: string;
  organization_id: string;
  name: string;
  description: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type AttachmentKind = "image" | "video" | "audio";

export interface TeamMessage {
  id: string;
  channel_id: string;
  organization_id: string;
  author_profile_id: string | null;
  author_name: string;
  /** Null when the message is only an attachment. */
  body: string | null;
  attachment_path: string | null;
  attachment_kind: AttachmentKind | null;
  attachment_name: string | null;
  /** Filled in after the fact for voice memos. Null means not transcribed —
   * either still running, or transcription isn't configured. */
  transcript: string | null;
  created_at: string;
}

export interface TeamChannelWithMembers extends TeamChannel {
  memberIds: string[];
  lastMessage: TeamMessage | null;
  messageCount: number;
}

/** What a person has opted into being texted about. Everyone manages their
 * own — nothing here is set for them by an admin. */
export interface NotificationPreferences {
  profile_id: string;
  organization_id: string;
  sms_enabled: boolean;
  appointment_reminders: boolean;
  client_messages: boolean;
  proposal_responses: boolean;
  team_messages: boolean;
  walkthrough_requests: boolean;
  schedule_requests: boolean;
  reminder_hours_before: number;
  created_at: string;
  updated_at: string;
}

export type NotificationKind =
  | "appointment_reminders"
  | "client_messages"
  | "proposal_responses"
  | "team_messages"
  | "walkthrough_requests"
  | "schedule_requests"
  // Not a preference anybody sets. There is no column for it and no toggle
  // on the settings screen: the till being broken is not opt-in news.
  | "payments_down"
  // To the owner when the post finder on the laptop stops. Asked for, not a toggle.
  | "finder_stopped"
  // To the owner when a property manager answers a cold email. Asked for, not a toggle.
  | "pm_reply"
  // To the owner when an Indeed applicant couldn't be sent our application link. Asked for, not a toggle.
  | "hiring_alert"
  // The Monday digest to the owner. Switched on and off in Admin › Oversight, not a toggle here.
  | "owner_digest"
  // To the owner: a license, policy or filing coming due, a new-hire item overdue, a payout to approve. Asked for, not a toggle.
  | "compliance_alert";

/** How one person wants to hear about one group. "default" follows their
 * general Team group messages setting. */
export type ChannelNotifyChoice = "default" | "always" | "muted";

export interface ChannelNotificationSetting {
  channelId: string;
  channelName: string;
  choice: ChannelNotifyChoice;
}

export interface CustomRole {
  name: string;
  is_system: boolean;
}

export interface RolePermission {
  role_name: string;
  tab_key: string;
  /**
   * True grants the page, false denies it.
   *
   * Only meaningful for admin. Every other role is denied by having no row at
   * all; an admin is granted by having no row, so saying no needs somewhere to
   * be written down.
   */
  granted?: boolean | null;
}

/** Tools are equipment used to do the work; gear is what the crew wears,
 * lays down, or consumes — PPE, tarps, plywood, water, electrolytes. Both
 * are stocked and reordered identically, so they share one table. */
export type ToolCategory = "tool" | "gear";

export interface Tool {
  id: string;
  organization_id: string;
  name: string;
  category: ToolCategory;
  icon: string;
  cost: number | null;
  /** What we would get back, where somebody disagreed with the default. */
  resale_value: number | null;
  is_rental: boolean;
  active: boolean;
  kits: number[];
  image_path: string | null;
  quantity: number | null;
  storage_location: string | null;
  shop_location: string | null;
  stock_method: "in_stock" | "order_as_needed";
  is_delivered: boolean;
  purchase_url: string | null;
  how_to_url: string | null;
  /** One line on what it is for, printed on the kit checklist. */
  description: string | null;
  /** How many belong in each kit, keyed by kit number. Absent means one. */
  kit_quantities: Record<string, number>;
  reorder_threshold: number | null;
  on_order: boolean;
  not_owned_reason: string | null;
  cost_to_own: number | null;
  created_at: string;
  updated_at: string;
}

export interface Material {
  id: string;
  organization_id: string;
  name: string;
  unit: string;
  coverage_per_unit_sqft: number | null;
  waste_factor_pct: number;
  cost_per_unit: number | null;
  /** What a purchase looks like — pack_size units for pack_cost dollars.
   * cost_per_unit is derived from these whenever both are set. */
  pack_size: number | null;
  pack_cost: number | null;
  active: boolean;
  /** job = used on site and quotable. marketing = door hangers and flyers. */
  category: "job" | "marketing";
  /** material = stock that gets used up. other = a cost with nothing behind
   * it, which is why it never gets a resale value. */
  kind: "material" | "other";
  /** What we would get back, where somebody disagreed with the default. */
  resale_value: number | null;
  description: string | null;
  purchase_url: string | null;
  quantity_on_hand: number | null;
  reorder_threshold: number | null;
  on_order: boolean;
  storage_location: string | null;
  shop_location: string | null;
  stock_method: "in_stock" | "order_as_needed";
  is_delivered: boolean;
  image_path: string | null;
  can_store: boolean;
  storage_alternative: string | null;
  storage_requirements: string | null;
  storage_cost: number | null;
  /** What this material comes in — the evaluator is only asked when these exist. */
  type_options: string[];
  color_options: string[];
  created_at: string;
  updated_at: string;
}

export interface ServiceToolLink {
  service_type_id: string;
  tool_id: string;
}

export interface ServiceMaterialRule {
  id: string;
  service_type_id: string;
  material_id: string;
  match_field: string | null;
  match_value: string | null;
  created_at: string;
}

export interface OverheadExpense {
  id: string;
  organization_id: string;
  name: string;
  amount: number;
  note: string | null;
  created_at: string;
  updated_at: string;
}

/** What a service's price multiplies by. "count" uses the Quantity the
 * evaluator enters on the zone (how many bushes), "flat" charges once. */
export type PricingBasis = "area" | "perimeter" | "count" | "flat";

export interface ServicePricing {
  organization_id: string;
  service_type_id: string;
  name: string;
  status: "active" | "pending" | "denied";
  requested_by: string | null;
  requested_note: string | null;
  cogs: number | null;
  cost: number | null;
  cost_unit: string;
  pricing_basis: PricingBasis;
  estimated_hours: number | null;
  minutes_per_sqft: number | null;
  crew_size: number;
  how_to: string | null;
  /** What a client is told this service covers, on the proposal. Blank falls
   * back to the built-in wording; anything typed on the zone itself beats
   * both, because that was written standing in the garden. */
  scope_template: string | null;
  /** Our own crew, or a local business we partner with. */
  performed_by: "own" | "partner";
  /** The partner's trading name, as a client would see it on their truck. */
  partner_name: string | null;
  updated_at: string;
}

export interface CanvasDesignRow {
  id: string;
  job_id: string;
  address: string;
  image_path: string | null;
  image_x: number;
  image_y: number;
  image_scale: number;
  image_rotation: number;
  /** Compass degrees at the top of the satellite photo. 0 is north-up. */
  image_bearing?: number;
  /** Whether a person has said the house is the right way round. */
  orientation_confirmed?: boolean;
  image_real_width_feet: number | null;
  /** Whether the image was uploaded by the user (vs. fetched from satellite). */
  image_uploaded?: boolean;
  /** Where the satellite photo was taken from: {lng, lat, zoom, bearing, request, kept}. */
  image_geo?: unknown;
  /** Notes pinned to points on the picture. */
  marks?: CanvasMark[];
  locked: boolean;
  property_line: { x: number; y: number }[];
  house_outline: { x: number; y: number }[];
  zones: unknown[];
  created_at: string;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// Journey Dashboard — admin-only map of how each role (or the client) moves
// through the system. Steps are data so new roles/branches can be added
// without touching code; see supabase/migrations/0047_journey_dashboard.sql.
// ---------------------------------------------------------------------------

export type JourneyStepType = "human" | "automated" | "human_approval" | "customer_action" | "system_action";

export interface Journey {
  id: string;
  organization_id: string;
  role_key: string;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface JourneyStep {
  id: string;
  journey_id: string;
  step_key: string;
  order_index: number;
  label: string;
  step_type: JourneyStepType;
  role_label: string | null;
  inputs: string[];
  outputs: string[];
  automations: string[];
  next_steps: string[];
  clicks: number;
  manual_inputs: number;
  customer_comms: number;
  internal_comms: number;
  texts: number;
  emails: number;
  calls: number;
  est_minutes: number | null;
  is_built: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

/** A day of the week (0 = Sunday .. 6 = Saturday) someone works, and the hours
 * they're available that day. No row for a day = not available that day. */
export interface WeeklyAvailability {
  id: string;
  organization_id: string;
  profile_id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  created_at: string;
  updated_at: string;
}

/** A specific date someone is off (vacation, sick, etc). start_time/end_time both
 * null means the whole day; both set means only that window is blocked. */
export interface DayOff {
  id: string;
  organization_id: string;
  profile_id: string;
  date: string;
  start_time: string | null;
  end_time: string | null;
  reason: string | null;
  created_at: string;
}

export type ProposalStatus = "needs_approval" | "sent" | "accepted" | "declined";

/** One work area as it appeared on the proposal at the moment it was generated. */
export interface ProposalZoneSnapshot {
  zoneName: string;
  /**
   * What the area is: zone type, subtype, and what it is becoming
   * (lib/zone-types). Optional: older proposals have it read off their words.
   */
  zoneTag?: ZoneTag | null;
  serviceLabel: string;
  scopeText: string;
  photoPaths: string[];
  /** Outline in the same fixed canvas coordinate space as site_image_transform. */
  points: { x: number; y: number }[];
  /** What the area was priced from (service and answers), so a rebuild keeps a price set on it while nothing about it changed. */
  facts?: string;
  /** More outlines that are part of this one line: the other salting areas at the house. */
  shapes?: { x: number; y: number }[][];
  color: string;
  /**
   * What this area cost at the moment the proposal was generated, in cents.
   *
   * Snapshotted rather than recomputed, for the same reason the scope text is:
   * a client trimming an area off next week must see the price they were
   * quoted move, not today's rate card. Optional because proposals generated
   * before this existed have no such number, and inventing one would be worse
   * than admitting we cannot re-price them.
   */
  priceCents?: number | null;
  /**
   * Whether that price came off the rate card rather than out of somebody's
   * head. A hand-entered price is a judgement — difficult access, a favour, a
   * number agreed on the phone — which is exactly why dropping a neighbouring
   * area must not silently re-derive it.
   */
  priceDerived?: boolean;
  /**
   * Who turns up for this area: our own crew, or a partner business.
   *
   * Snapshotted with everything else, so a client is told who was coming as
   * of when the proposal was written rather than whatever the rate card says
   * today. Optional because proposals generated before this existed have no
   * such field, and those default to our own crew.
   */
  performedBy?: "own" | "partner";
  partnerName?: string | null;
  /**
   * The services this area was priced from, with the forward pricing
   * equation, when the account manager approved it that way: each service's
   * quantity and its material or direct cost. Kept so the price can be seen
   * again line by line, and the crew's hours checked against it.
   */
  lines?: { key: string; quantity: number; materialCents: number; note?: string | null }[];
}

/** How the reference photo sits under the drawn zones — same transform the
 * live canvas board uses (translate to x/y, rotate, then draw centered at
 * the image's own natural size x scale). */
export interface ProposalSiteImageTransform {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  canvasWidth: number;
  canvasHeight: number;
}

export type MessageChannel = "internal" | "external";
export type MessageAuthorType = "team" | "client";

/** One message in a job's conversation — "internal" is team-only, "external"
 * is shared with the client on the proposal page too. */
export interface JobMessage {
  id: string;
  job_id: string;
  organization_id: string;
  channel: MessageChannel;
  author_type: MessageAuthorType;
  author_profile_id: string | null;
  author_name: string;
  /** What the client was looking at when they wrote — an area of their
   * proposal, or the proposal itself. Null on anything the office sends. */
  reference_label?: string | null;
  reference_kind?: string | null;
  /** How it reached the client: on their page only, by email, or by text.
   * Null on team notes and on messages from before this was recorded. */
  sent_via?: "app" | "email" | "sms" | null;
  body: string;
  created_at: string;
}

export type DiscountKind = "percentage" | "amount";

/** A reusable discount an account manager can apply to a proposal — picked
 * from a list instead of typed by hand each time. */
export interface Discount {
  id: string;
  organization_id: string;
  name: string;
  kind: DiscountKind;
  value: number;
  created_at: string;
  updated_at: string;
}

/** A client-facing proposal generated from a job's site map — price and scope
 * are frozen at generate time (see the migration for why). */
export interface JobProposal {
  id: string;
  /** What the number was built from: hours, crew, travel, materials, costs. Null on proposals built before it existed. */
  estimate?: import("@/lib/job-estimate").JobEstimate | null;
  /** More than one way to do the job, each with its price; read with readOptions. Null for a single price. */
  options?: unknown;
  job_id: string;
  organization_id: string;
  token: string;
  status: ProposalStatus;
  total_cost: number | null;
  discount_id: string | null;
  discount_kind: DiscountKind | null;
  discount_value: number | null;
  discount_amount: number;
  discount_reason: string | null;
  scope_snapshot: ProposalZoneSnapshot[];
  site_image_path: string | null;
  site_image_transform: ProposalSiteImageTransform | null;
  /** AI-generated recommendation text based on evaluator notes and selections. */
  recommended_scope: string | null;
  generated_at: string;
  approved_at: string | null;
  sent_at: string | null;
  responded_at: string | null;
  client_response_note: string | null;
  /** Set when the office closed it, on the board or after a call, rather
   * than the client pressing Decline. `office_declined_from` is the mark:
   * what it said before, kept so the decline can be taken back. Who did it
   * is kept when known. */
  office_declined_by?: string | null;
  office_declined_from?: "needs_approval" | "sent" | null;
  /** How long it stands once sent, 7 or 14 days, and the moment that runs out. */
  valid_days?: number;
  expires_at?: string | null;
  /** How the client chose to pay after accepting. Null means they have
   * accepted but not chosen yet, which is a job waiting on them, not on us. */
  payment_path: "full" | "plan" | "plan_no_discount" | null;
  payment_path_at: string | null;
  /** The work day the client picked for themselves, YYYY-MM-DD. Distinct
   * from jobs.project_start_date, which the office also writes: a day they
   * chose is a promise, a day we moved them to is a conversation we owe. */
  client_chosen_day: string | null;
  client_chosen_day_at: string | null;
  /** The Stripe Checkout we raised when they chose how to pay. */
  checkout_session_id: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export type InvoiceStatus = "open" | "paid" | "void" | "uncollectible";

/** A real Stripe invoice, sent automatically the moment a client accepts a
 * proposal — Stripe hosts the payment page and PDF; this is our record of
 * it plus paid/void status kept in sync by the Stripe webhook. */
export interface Invoice {
  id: string;
  organization_id: string;
  job_id: string;
  proposal_id: string | null;
  amount: number;
  status: InvoiceStatus;
  stripe_customer_id: string | null;
  stripe_invoice_id: string | null;
  hosted_invoice_url: string | null;
  invoice_pdf: string | null;
  sent_at: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
  /** The client asked to pay this way rather than by card. */
  pay_by: "cash" | "check" | null;
  pay_by_requested_at: string | null;
  collected_by: string | null;
  collected_note: string | null;
}

/** A payment to a team member. Amount is what was actually agreed, which may
 * differ from what their pay structure suggests — bonuses, advances, and
 * corrections all land here. */
export interface TeamPayment {
  id: string;
  organization_id: string;
  profile_id: string;
  amount: number;
  status: "pending" | "paid";
  method: "cash" | "check" | "transfer" | "other" | null;
  /** The work period this covers, when it's for a stretch of days. */
  period_start: string | null;
  period_end: string | null;
  hours: number | null;
  paid_at: string | null;
  note: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/** Money in or out that isn't a Stripe invoice or a payroll run — a cash job,
 * a check, a materials run, a subcontractor. Both directions share one shape
 * because the only real difference between them is the sign. */
export type LedgerDirection = "in" | "out";

export type LedgerIncomeCategory = "job_payment" | "deposit" | "other_income";
export type LedgerExpenseCategory =
  | "materials"
  | "subcontractor"
  | "fuel"
  | "equipment"
  | "permit"
  | "processing_fees"
  | "other_expense";
export type LedgerCategory = LedgerIncomeCategory | LedgerExpenseCategory;

export interface LedgerEntry {
  id: string;
  organization_id: string;
  direction: LedgerDirection;
  category: LedgerCategory;
  amount: number;
  occurred_on: string;
  method: "cash" | "check" | "transfer" | "card" | "other" | null;
  /** Who paid or was paid. Free text — a supplier isn't a customer. */
  party: string | null;
  job_id: string | null;
  note: string | null;
  /** When the money actually moved. Null is a bill still to pay. */
  paid_on: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * A photo taken on site.
 *
 * Before/during/after are the three stages of a piece of work. 'during' is the
 * one that cannot be recovered later — what the ground looked like once it was
 * open, how deep the base went — which is why it counts. 'issue' is not a
 * stage: it is the problem found on site nobody wants to argue about later.
 */
export type JobPhotoKind = "before" | "during" | "after" | "issue";

/** The three stages every zone has to show before a job can be signed off. */
export const REQUIRED_STAGES = ["before", "during", "after"] as const;
export type JobPhotoStage = (typeof REQUIRED_STAGES)[number];

export interface JobPhoto {
  id: string;
  job_id: string;
  organization_id: string;
  /** Path inside the private job-photos bucket. */
  path: string;
  kind: JobPhotoKind;
  /** The zone this documents, or null when it is about the job as a whole. */
  zone_id: string | null;
  /** The zone's name when the photo was taken, so a deleted zone's photos can
   * still say what they were of. */
  zone_name: string | null;
  caption: string | null;
  uploaded_by: string | null;
  created_at: string;
}

/**
 * One visit to a job.
 *
 * A job is a list of these rather than a single start and end, because work
 * pauses — weather, a back-ordered material, a crew pulled onto something
 * urgent — and a job that takes three separate trips had nowhere to say so.
 */
export type WorkSessionStatus = "scheduled" | "in_progress" | "paused" | "done" | "cancelled";

export interface JobWorkSession {
  id: string;
  job_id: string;
  organization_id: string;
  starts_on: string;
  ends_on: string;
  status: WorkSessionStatus;
  /** Why this visit exists. */
  purpose: string | null;
  /** Why it stopped — the thing everyone has forgotten by the following week. */
  pause_reason: string | null;
  /** Set when the visit exists to work a ticket. */
  ticket_id: string | null;
  /** What to load for this visit: kit numbers, loose tool ids, material names. */
  kits: number[];
  tool_ids: string[];
  materials: string[];
  /** Straight to the site with their own tools: no shop stop, no loadout. */
  meet_on_site?: boolean;
  /** Given to a subcontractor rather than our crew, with the link to their crew sheet. */
  subcontractor_id?: string | null;
  crew_token?: string | null;
  sub_picked_up_at?: string | null;
  sub_on_way_at?: string | null;
  sub_arrived_at?: string | null;
  sub_finished_at?: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Something to go back for: a callback, a warranty fix, a snag.
 *
 * Kept against the original job rather than opened as a new one, so a
 * property's history reads as what actually happened.
 */
export type TicketStatus = "open" | "scheduled" | "resolved" | "closed";
export type TicketSeverity = "low" | "normal" | "urgent";
export type TicketCause =
  | "workmanship"
  | "material_failure"
  | "design"
  | "weather"
  | "client_change"
  | "unknown";

export interface JobTicket {
  id: string;
  job_id: string;
  organization_id: string;
  title: string;
  /** What it was. */
  detail: string | null;
  /** Why it happened. Separate from detail because the fault and the cause are
   * different questions, and the cause is the half that stops being recorded
   * when they share a box. */
  cause: TicketCause | null;
  severity: TicketSeverity;
  status: TicketStatus;
  /** Whether the business ate the cost. The question every callback ends on. */
  billable: boolean;
  resolution: string | null;
  /** What changes so it cannot happen again. */
  prevention?: string | null;
  resolved_at: string | null;
  opened_by: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * The account manager's walk of the job before the crew packs up.
 *
 * Sign-off used to be the crew's own call, which made the client the first
 * person to find a problem. A snag caught while the tools are still out costs
 * ten minutes; the same snag found next week costs a trip.
 *
 * A rejected walkthrough is followed by another one after the fix, so the
 * record is a sequence rather than a single verdict.
 */
export type WalkthroughStatus = "requested" | "approved" | "rejected" | "cancelled";

export interface JobWalkthrough {
  id: string;
  job_id: string;
  organization_id: string;
  requested_by: string | null;
  requested_at: string;
  requested_note: string | null;
  status: WalkthroughStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  /** What the manager saw. On a rejection this is the punch list. */
  review_notes: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Somebody on a job's crew.
 *
 * jobs.assigned_to held one person, which is not what a crew is. This is the
 * roster; assigned_to is now a projection of it — the lead — kept in step by
 * trigger so every existing query that filters on assignment still works.
 */
export interface JobCrewMember {
  id: string;
  job_id: string;
  organization_id: string;
  profile_id: string;
  /** The one who answers for the job. At most one per job. */
  is_lead: boolean;
  added_by: string | null;
  created_at: string;
}
