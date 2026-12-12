import Script from "next/script";

import { GOOGLE_ADS_ID } from "@/lib/google-ads";

/** The Google tag for the lights page. Loads only once the Google Ads id is set. */
export function GoogleTag() {
  if (!GOOGLE_ADS_ID) return null;
  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${GOOGLE_ADS_ID}`} />
      <Script id="google-ads-tag">
        {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${GOOGLE_ADS_ID}');`}
      </Script>
    </>
  );
}
