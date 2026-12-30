import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { loginUrlFor } from "@/lib/return-to";

import { env, isSupabaseConfigured } from "@/lib/env";
import { decideAccess } from "@/lib/supabase/auth-guard";

import type { Database } from "./database.types";

/**
 * The paths somebody with no account is meant to reach.
 *
 * Each is a page we send to a customer: a booking form, a proposal, a flyer
 * spot for sale. They live outside the (app) route group and have their own
 * root layout, which is the tell.
 *
 * Kept as a list rather than four conditions because adding a public page
 * means remembering two separate places, and the flyer page proved how that
 * ends: we texted local businesses a link that took them straight to a staff
 * sign-in screen.
 */
// /w is what a printed weed QR opens: a homeowner in their own garden as
// often as a crew member, and a sign-in wall there makes the printed code
// worthless.
// /u is the unsubscribe link in an email. Somebody clicking it does not have
// an account, and a sign-in wall in front of an unsubscribe is how an
// unsubscribe becomes a spam report.
// /quote is a subcontractor's price page: what we want done, the photos,
// and a box for their number. They have no account either.
// /my is a client's own corner. It signs them in itself with an emailed code
// and shows one customer's work, so the staff sign-in wall in front of it
// would bounce exactly the people it is for.
// /mow is the quick mow page from a post's link: address, price, card.
// /careers is the job ad's apply form and video step, for people who don't
// work here yet.
// /review is a Flow Board review page: sample data only, and it 404s
// anywhere but a preview deployment (see review-pages.ts).
// /p is each person's own link to their page. It is not a way in: it shows
// the sign-in form with their email filled in, then sends them to their own
// role page. Signed out, it must reach that form, not the plain sign-in page.
// /stop is the way out of a cold email to a property manager. Same reason as
// /u: they have no account and must never meet a sign-in wall.
// /lights/<partner> is the Christmas lights sign-up a partner sends their
// customers (Dec 5); each sign-up is saved under that partner.
// /booking/<slug> is a partner company's booking page (the roofer, Dec 18);
// /booking/partner checks its own login cookie.
// /lead is a new lead's price and draft reply, texted to the account
// manager for a Yes or No from their phone (lib/data/lead-quote.ts). The
// long random token in the link is the key, like /crew.
// /inventory/pick/<job id> is what the QR on a job's printed Schedule opens:
// the job's pick list in the shop. The random job id is the key, like /crew.
// /files/<token> is a shared case-file folder handed to our lawyer. The
// random token is the key, like /receipt; the page sets noindex.
export const PUBLIC_PREFIXES = ["/login", "/start", "/book", "/proposal", "/r", "/u", "/my", "/tip", "/receipt", "/prep", "/done", "/careers", "/stop", "/privacy", "/rate", "/p", "/crew", "/lead", "/junk", "/lights", "/bid", "/merch", "/detail", "/booking", "/salt", "/weekly", "/files", "/inventory"] as const;

export function isPublic(pathname: string): boolean {
  return PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

/**
 * Whether this request needs us to ask the auth server anything.
 *
 * On a public path the answer changes nothing — decideAccess allows it
 * whoever is asking — so the call was a network round trip to Supabase on
 * every load of a page we hand to customers. The booking page is prerendered
 * and served from the CDN, and then waited on an auth check for a form that
 * has no account behind it.
 *
 * The cost of skipping it is that a session is not refreshed on these
 * requests. That is nothing in practice: a staff member reaches every one of
 * these pages from inside the app, and any page that needs the session
 * refreshes it.
 */
export function needsAuthCheck(pathname: string): boolean {
  return !isPublic(pathname);
}

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  if (!isSupabaseConfigured) {
    return response;
  }

  // Nothing to ask, so nobody is asked. Checked before the client is built,
  // because building it is most of the cost.
  if (!needsAuthCheck(request.nextUrl.pathname)) {
    return response;
  }

  const supabase = createServerClient<Database>(
    env.supabaseUrl,
    env.supabaseAnonKey,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // getUser() calls Supabase's auth server, so it can fail for reasons that
  // have nothing to do with the session — a cold start, a dead spot, a blip at
  // the other end. The error is kept rather than discarded so a failure to ask
  // is never mistaken for an answer.
  let user: unknown = null;
  let error: { status?: number; name?: string; message?: string } | null = null;
  try {
    const result = await supabase.auth.getUser();
    user = result.data.user;
    error = result.error ?? null;
  } catch (thrown) {
    error = {
      name: thrown instanceof Error ? thrown.name : "Error",
      message: thrown instanceof Error ? thrown.message : String(thrown),
    };
  }

  const decision = decideAccess({
    // Public paths returned above, so anything reaching here is guarded.
    isPublicPath: false,
    cookieNames: request.cookies.getAll().map((c) => c.name),
    user,
    error,
  });

  if (decision === "redirect_to_login") {
    // The page they wanted rides along, so signing in lands them on it
    // rather than at the front door.
    const url = request.nextUrl.clone();
    const wanted = loginUrlFor(request.nextUrl.pathname, request.nextUrl.search);
    url.pathname = "/login";
    url.search = wanted.includes("?") ? wanted.slice(wanted.indexOf("?")) : "";
    return NextResponse.redirect(url);
  }

  return response;
}
