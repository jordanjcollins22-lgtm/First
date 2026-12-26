import { e164, firstNameOf, type AdLeadInput } from "@/lib/ad-leads";
import { handleAdLead } from "@/lib/data/ad-lead-autopilot";
import { log } from "@/lib/log";
import { partnerLabel } from "@/lib/partner-lights";

export interface PartnerLightsInput {
  partner: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  isTest?: boolean;
}

/** The sign-up as a lead, under the partner whose link it came from. */
export function partnerLead(input: PartnerLightsInput, id: string): AdLeadInput {
  const label = partnerLabel(input.partner);
  return {
    source: input.isTest ? "test" : "partner",
    externalId: `partner:${input.partner}:${id}`,
    formName: `Christmas lights - partner link (${label})`,
    campaignName: `partner:${input.partner}`,
    submittedAt: new Date().toISOString(),
    name: input.name,
    firstName: firstNameOf(input.name),
    phone: e164(input.phone),
    email: input.email,
    address: input.address,
    answers: { partner: label },
    isTest: Boolean(input.isTest),
  };
}

/**
 * One sign-up from a partner's lights link (Jordan, Dec 5: "when they fill
 * out all that info, the process takes off and starts building proposals").
 * The ad-lead autopilot runs on it: Harford check, county measurements,
 * proposal with the satellite map, HighLevel contact tagged with the
 * partner. The first text is held for a YES from Jordan or Jace (texted to
 * them with the draft and the proposal link) instead of going out by itself.
 */
export async function handlePartnerLights(input: PartnerLightsInput, id: string): Promise<void> {
  const result = await handleAdLead(partnerLead(input, id), { approveFirst: true });
  if (!result.ok) log.error("partner-lights.autopilot_failed", new Error(result.error));
}
