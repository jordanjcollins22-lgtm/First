import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import { listTools } from "./tools";
import { listMaterials } from "./materials";
import { listServicePricing } from "./service-pricing";
import {
  listCustomFieldOptions,
  type CustomFieldOptions,
} from "./custom-field-options";
import { listBusinessLocations } from "./locations";
import { getCurrentOrganization } from "./organizations";
import { listProfiles } from "./team";
import { blendedCrewRateCents, type Markup } from "@/lib/job-costing";
import { overheadPerCrewHourCents } from "@/lib/data/per-diem";
import { saltSettingsFrom, type SaltSettings } from "@/lib/salt";
import { withRealCosts } from "@/lib/material-costs";
import { supplierPriceList } from "@/lib/data/estimate-catalog";
import type {
  MeasurementBasis,
  Material,
  ServiceMaterialRule,
  ServicePricing,
  ServiceToolLink,
  Tool,
} from "@/types/domain";

export interface CanvasCatalog {
  tools: Tool[];
  materials: Material[];
  serviceTools: ServiceToolLink[];
  serviceMaterialRules: ServiceMaterialRule[];
  servicePricing: ServicePricing[];
  customFieldOptions: CustomFieldOptions;
  /** Business location names from the Project Data map — the same places
   * Inventory's "Stored at" picker offers. */
  storageLocations: string[];
  /** The business's pricing unit and what a per-unit price multiplies by. */
  measurementUnit: string;
  measurementBasis: MeasurementBasis;
  /**
   * What one crew-hour costs, in whole cents. Zero when nobody has set a rate
   * yet, which prices every hour of labour at nothing -- visibly wrong rather
   * than quietly guessed.
   */
  crewCostPerHourCents: number;
  /** How direct cost becomes the price a client is quoted. */
  markup: Markup;
  /**
   * What a salting area is priced from: the salt route's own settings, so
   * an order costs the same off the site map as off the salt page. Left out
   * of hand-made catalogs, which get the defaults.
   */
  salt?: SaltSettings;
}

/**
 * Cached per request. Nine reads of tables that change when somebody edits the
 * price list, asked once per job being priced -- so a page costing twelve jobs
 * asked for the same catalog twelve times.
 */
export const getCanvasCatalog = cache(
  async function getCanvasCatalog(): Promise<CanvasCatalog> {
    const supabase = await createClient();
    const [
      tools,
      materials,
      servicePricing,
      customFieldOptions,
      organization,
      serviceToolsRes,
      serviceMaterialsRes,
      businessLocations,
      profiles,
      perCrewHourCents,
    ] = await Promise.all([
      listTools(),
      listMaterials(),
      listServicePricing(),
      listCustomFieldOptions(),
      getCurrentOrganization(),
      supabase.from("service_tools").select("*"),
      supabase.from("service_materials").select("*"),
      listBusinessLocations().catch(() => []),
      // Labour is most of the cost of most jobs, so the rate cannot come from a
      // manual figure while the Team page shows a blended one off real pay.
      listProfiles().catch(() => []),
      // What an hour of work owes the overhead, from what the bank says the
      // business costs to keep open. Null when there is nothing to spread, or
      // when the business has chosen the flat percentage instead.
      overheadPerCrewHourCents().catch(() => null),
    ]);

    if (serviceToolsRes.error) throw serviceToolsRes.error;
    if (serviceMaterialsRes.error) throw serviceMaterialsRes.error;

    // A material switched off in the inventory list is still what a rate card
    // rule puts on a job (mulch on a mulch bed), so it is priced while a rule
    // uses it. And a blank cost is read off the supplier price list, so a
    // material kept only for its coverage still costs what it really costs.
    const rules = (serviceMaterialsRes.data ??
      []) as unknown as ServiceMaterialRule[];
    const listedIds = new Set(materials.map((m) => m.id));
    const ruledOff = [...new Set(rules.map((r) => r.material_id))].filter(
      (id) => !listedIds.has(id),
    );
    const [{ data: offRows }, priceList] = await Promise.all([
      ruledOff.length > 0
        ? supabase
            .from("materials")
            .select("*")
            .in("id", ruledOff)
            .eq("category", "job")
        : Promise.resolve({ data: [] as unknown[] }),
      supplierPriceList(supabase, organization.id).catch(() => []),
    ]);
    const pricedMaterials = withRealCosts(
      [...materials, ...((offRows ?? []) as unknown as Material[])],
      priceList,
    );

    return {
      tools,
      materials: pricedMaterials,
      servicePricing,
      customFieldOptions,
      storageLocations: businessLocations.map((location) => location.name),
      crewCostPerHourCents: blendedCrewRateCents(
        profiles.map((profile) => ({
          payType: profile.pay_type,
          ratePerHour: profile.pay_rate_per_hour,
        })),
        organization.crew_cost_per_hour,
      ),
      markup: {
        multiplier: organization.price_multiplier ?? 1,
        overheadPercent: organization.overhead_percent ?? 0,
        overheadPerCrewHourCents: perCrewHourCents,
      },
      measurementUnit: organization.measurement_unit || "sq ft",
      measurementBasis:
        organization.measurement_basis === "perimeter" ||
        organization.measurement_basis === "flat"
          ? organization.measurement_basis
          : "area",
      serviceTools: (serviceToolsRes.data ??
        []) as unknown as ServiceToolLink[],
      serviceMaterialRules: (serviceMaterialsRes.data ??
        []) as unknown as ServiceMaterialRule[],
      salt: saltSettingsFrom(
        organization as unknown as Record<string, unknown>,
      ),
    };
  },
);
