import { createAdminClient } from "@/lib/supabase/admin";
import { log } from "@/lib/log";
import {
  addContactTags,
  contactIdByPhone,
  contactIdsWithTag,
  removeContactTags,
} from "@/lib/ghl/client";
import { ACTIVE_PROJECT_TAG, ACTIVE_JOB_STATUSES } from "@/lib/lead-quote";

/**
 * Keeps HighLevel's "active-project" tag on exactly the clients who have a
 * project going on now (an approved or in-progress job in the app), and
 * takes it off when the job finishes or is cancelled (Jordan, Nov 28).
 *
 * The tag tells the lead machinery that a text or missed call from them is
 * most likely about the work we're doing: Speed to Lead's missed-call reply
 * skips them, and a text only gets a new-lead price when it is about new
 * work. A past client with nothing going on carries no tag and is a lead
 * like anyone else.
 *
 * Run from the every-minute message sweep, every 10 minutes.
 */
export async function syncActiveProjectTags(
  organizationId: string,
): Promise<{ added: number; removed: number; active: number }> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("jobs")
    .select(
      "status, property:properties!inner(customer:customers!inner(id, phone, ghl_contact_id, organization_id))",
    )
    .in("status", [...ACTIVE_JOB_STATUSES])
    .eq("property.customer.organization_id", organizationId);
  if (error) throw new Error(`Could not read active jobs: ${error.message}`);

  type Row = {
    property: {
      customer: {
        id: string;
        phone: string | null;
        ghl_contact_id: string | null;
      };
    };
  };
  const customers = new Map<string, Row["property"]["customer"]>();
  for (const row of (data ?? []) as unknown as Row[])
    customers.set(row.property.customer.id, row.property.customer);

  const wanted = new Set<string>();
  for (const c of customers.values()) {
    let id = c.ghl_contact_id;
    if (!id && c.phone) id = await contactIdByPhone(c.phone).catch(() => null);
    if (id) wanted.add(id);
  }

  const tagged = new Set(await contactIdsWithTag(ACTIVE_PROJECT_TAG));
  let added = 0;
  let removed = 0;
  for (const id of wanted) {
    if (tagged.has(id)) continue;
    await addContactTags(id, [ACTIVE_PROJECT_TAG])
      .then(() => (added += 1))
      .catch((e) =>
        log.warn("active-project.tag-failed", { error: String(e) }),
      );
  }
  for (const id of tagged) {
    if (wanted.has(id)) continue;
    await removeContactTags(id, [ACTIVE_PROJECT_TAG])
      .then(() => (removed += 1))
      .catch((e) =>
        log.warn("active-project.untag-failed", { error: String(e) }),
      );
  }
  if (added || removed)
    log.info("active-project.synced", { added, removed, active: wanted.size });
  return { added, removed, active: wanted.size };
}
