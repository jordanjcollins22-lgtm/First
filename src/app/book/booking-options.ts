import type { AvailableSlotGroup } from "@/lib/booking-availability";
import type { PublicService } from "@/lib/data/public-booking";
import type { BookingProof } from "@/lib/booking-proof";

/**
 * Everything the booking form needs that the database has to answer for.
 *
 * The page itself is the same HTML for every visitor, so it is prerendered
 * and served from the edge; this is the part that genuinely differs per link
 * and per minute, fetched separately once the page is on screen. Keeping the
 * shape in its own module lets the route handler and the form agree on it
 * without the form importing anything that touches Supabase.
 *
 * The failure cases are values rather than error codes because each one is a
 * different sentence shown to a member of the public, and none of them is a
 * fault they can do anything about.
 */
export type BookingOptions =
  /** No Supabase configured at all — a fresh deployment nobody has set up yet. */
  | { status: "unavailable" }
  /** The ?ref= or ?org= in the link matches nothing, or there was no link. */
  | { status: "unknown-link" }
  /** The link is good, but the business has nobody who can be booked. */
  | { status: "closed" }
  | {
      status: "ok";
      organizationId: string;
      organizationName: string;
      referredByProfileId: string | null;
      services: PublicService[];
      slots: AvailableSlotGroup[];
      /** The notice rule in the client's words, or empty when there is none to state. */
      noticeText: string;
      /** The reviews and news story that back up what the comment said. */
      proof: BookingProof;
      /** The work the person asked about, when the link says. */
      service: string | null;
      /**
       * The photo-quote line in dollars, when the business quotes small jobs
       * from photos; null when it doesn't. Only so the page knows whether to
       * offer the times: the server decides again when it books.
       */
      photoQuoteLine: number | null;
      /** First name of the client whose share link this is, when it is one of ours. */
      friendName: string | null;
    };
