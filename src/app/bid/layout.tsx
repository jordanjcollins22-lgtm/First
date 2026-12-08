import type { Metadata } from "next";
import "../globals.css";

// Its own root layout, like /lights: the bid page a subcontractor opens from
// a text or email, with none of the internal app's header or nav.
export const metadata: Metadata = {
  metadataBase: new URL("https://app.jslandscapingmd.com"),
  title: "Bid request | JS Landscaping",
  description: "A job we're looking for a subcontractor to price.",
  robots: { index: false, follow: false },
};

export const viewport = {
  themeColor: "#0f766e",
  width: "device-width",
  initialScale: 1,
};

export default function BidLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-neutral-100">{children}</body>
    </html>
  );
}
