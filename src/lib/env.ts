function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(
      `Missing required environment variable: ${name}. Copy .env.example to .env.local and fill it in.`
    );
  }
  return value;
}

export const env = {
  /** An explicit override for the domain links are built from. Only needed
   * when the automatic answer below is wrong. */
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "",
  /** Set by Vercel on every deployment: the project's production domain, which
   * is the custom domain once one is attached. Nothing to configure. */
  productionDomain: process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "",
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  mapboxToken: process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN ?? "",
  rentcastApiKey: process.env.RENTCAST_API_KEY ?? "",
  anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? "",
  twilioAccountSid: process.env.TWILIO_ACCOUNT_SID ?? "",
  twilioAuthToken: process.env.TWILIO_AUTH_TOKEN ?? "",
  twilioPhoneNumber: process.env.TWILIO_PHONE_NUMBER ?? "",
  stripeSecretKey: process.env.STRIPE_SECRET_KEY ?? "",
  /** Needed in the browser to draw Apple Pay, Google Pay and the card form.
   * Public by design: it can only start a payment we have already priced. */
  stripePublishableKey: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "",
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? "",
  /** Printful private token (developers.printful.com > Your tokens). Lets the
   * merch page price an order and place it once the card is paid. */
  printfulApiToken: process.env.PRINTFUL_API_TOKEN ?? "",
  /** Only needed when the Printful account has more than one store. */
  printfulStoreId: process.env.PRINTFUL_STORE_ID ?? "",
  cronSecret: process.env.CRON_SECRET ?? "",
  // Plaid, which reads the business's bank (FNB and most others): balances
  // and transactions, so the cash on hand is never typed. Sandbox for
  // trying it, production for the real bank.
  plaidClientId: process.env.PLAID_CLIENT_ID ?? "",
  plaidSecret: process.env.PLAID_SECRET ?? "",
  plaidEnv: process.env.PLAID_ENV ?? "sandbox",
  // Harford County's ArcGIS REST endpoint: the address layer, or the service
  // or catalog above it, in which case the app finds the layer itself. Unset
  // means the county's public catalog, and discovery does the rest.
  harfordGisUrl: process.env.HARFORD_GIS_URL ?? "",
  // The request USPS's own EDDM map makes for the carrier routes in a ZIP,
  // with {zip} where the ZIP goes. Unset means the request as observed; set
  // it when USPS moves the service.
  uspsEddmRoutesUrl: process.env.USPS_EDDM_ROUTES_URL ?? "",
  livekitApiKey: process.env.LIVEKIT_API_KEY ?? "",
  livekitApiSecret: process.env.LIVEKIT_API_SECRET ?? "",
  livekitUrl: process.env.NEXT_PUBLIC_LIVEKIT_URL ?? "",
  openaiApiKey: process.env.OPENAI_API_KEY ?? "",
  // Where an approved post is handed off to be published — Zapier, Make,
  // Buffer, anything that takes a JSON body. Unset means posts still get a
  // time, they just wait for somebody to press send.
  socialWebhookUrl: process.env.SOCIAL_WEBHOOK_URL ?? "",
  // Google Places, for checking where we come in local results from a given
  // point. Unset means the grid is filled in by hand instead.
  googlePlacesApiKey: process.env.GOOGLE_PLACES_API_KEY ?? "",
  // Which listing is ours. Without it a scan cannot tell us apart from
  // another landscaper with a similar name.
  googlePlaceId: process.env.GOOGLE_PLACE_ID ?? "",
  // Sends our email. Which domains and which addresses are set up in the app
  // rather than here — those change, and a redeploy to add an address is a
  // reason nobody adds the address.
  resendApiKey: process.env.RESEND_API_KEY ?? "",
  // Publishes approved before-and-after posts straight to the business's
  // Facebook Page. A Page access token from Meta's Graph API, with the
  // pages_manage_posts permission, and the numeric id of the Page.
  facebookPageId: process.env.FACEBOOK_PAGE_ID ?? "",
  facebookPageAccessToken: process.env.FACEBOOK_PAGE_ACCESS_TOKEN ?? "",
  // Signs the bounce and complaint notices the email provider posts back.
  // From the webhook's page in the Resend dashboard.
  resendWebhookSecret: process.env.RESEND_WEBHOOK_SECRET ?? "",
  // Mirrors evaluations booked here onto the GoHighLevel calendar. A
  // private integration token from the sub-account's settings, that
  // sub-account's id, and the id of the calendar evaluations go on.
  ghlApiKey: process.env.GHL_API_KEY ?? "",
  ghlLocationId: process.env.GHL_LOCATION_ID ?? "",
  ghlCalendarId: process.env.GHL_CALENDAR_ID ?? "",
  /** A Reddit "script" app's id and secret. Optional: without them the finder reads Reddit's public pages. */
  redditClientId: process.env.REDDIT_CLIENT_ID ?? "",
  redditClientSecret: process.env.REDDIT_CLIENT_SECRET ?? "",
  /** "true" to let texts go out through GoHighLevel's number. Off unless set. */
  ghlTextsEnabled: process.env.GHL_TEXTS_ENABLED === "true",
  // Sends the evaluation emails from the business's own Gmail, so replies
  // land in the inbox the office already reads. The address, and a Google
  // app password for it (two-step verification has to be on).
  gmailUser: process.env.GMAIL_USER ?? "",
  gmailAppPassword: process.env.GMAIL_APP_PASSWORD ?? "",
};

export function assertSupabaseConfigured() {
  required("NEXT_PUBLIC_SUPABASE_URL", env.supabaseUrl);
  required("NEXT_PUBLIC_SUPABASE_ANON_KEY", env.supabaseAnonKey);
}

export function assertMapboxConfigured() {
  required("NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN", env.mapboxToken);
}

export const isSupabaseConfigured = Boolean(env.supabaseUrl && env.supabaseAnonKey);
export const isSupabaseAdminConfigured = Boolean(env.supabaseUrl && env.supabaseServiceRoleKey);
export const isMapboxConfigured = Boolean(env.mapboxToken);
export const isRentcastConfigured = Boolean(env.rentcastApiKey);
export const isAnthropicConfigured = Boolean(env.anthropicApiKey);
export const isTwilioConfigured = Boolean(env.twilioAccountSid && env.twilioAuthToken && env.twilioPhoneNumber);
/**
 * Whether a text can reach a client at all: our own Twilio line, or the
 * number GoHighLevel holds for us, which its API will send from.
 *
 * GoHighLevel's number only when GHL_TEXTS_ENABLED is "true". An automatic
 * reminder went out through it telling a client his Saturday job started
 * "today at 8pm", so texting through it is off until somebody turns it back
 * on on purpose. Off, the app behaves as it does with no text line at all:
 * client reminders skip the text, and team alerts go by email instead.
 */
export const isSmsConfigured = isTwilioConfigured || Boolean(env.ghlApiKey && env.ghlLocationId && env.ghlTextsEnabled);
export const isStripeConfigured = Boolean(env.stripeSecretKey);
/** Whether merch can be priced and drop-shipped through Printful. */
export const isPrintfulConfigured = Boolean(env.printfulApiToken);
/** Reading the bank. Without it the cash on hand is typed in by hand. */
export const isPlaidConfigured = Boolean(env.plaidClientId && env.plaidSecret);
/**
 * Whether the bank being read is the real one.
 *
 * Anything but "production" is Plaid's pretend bank, whose balances are
 * invented. Real marketing money must never be spent against invented
 * cash, so the pulse ignores a sandbox balance and the panel says so.
 */
export const isPlaidLive = env.plaidEnv === "production";
/**
 * Whether a client can pay without leaving our page.
 *
 * The secret key alone is enough to raise a hosted checkout and send them to
 * it. Paying in place, with the wallet sheet their phone already has their
 * card in, also needs the publishable key in the browser.
 */
export const isStripeInPageReady = Boolean(env.stripeSecretKey && env.stripePublishableKey);
export const isLivekitConfigured = Boolean(env.livekitApiKey && env.livekitApiSecret && env.livekitUrl);
/** Sending email at all. Domains and addresses are configured in the app. */
export const isResendConfigured = Boolean(env.resendApiKey);
/** Transcribes voice memos. Without it a memo still records and plays, just untranscribed. */
export const isTranscriptionConfigured = Boolean(env.openaiApiKey);
/** Posting to the Facebook Page on its own. Without it, posts wait to be copied by hand. */
export const isFacebookConfigured = Boolean(env.facebookPageId && env.facebookPageAccessToken);

