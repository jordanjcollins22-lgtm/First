import type { Metadata } from "next";
import "../globals.css";

// Its own root layout, like /lights and /junk: a public booking page with
// none of the internal app's header or nav.
export const metadata: Metadata = {
  metadataBase: new URL("https://app.jslandscapingmd.com"),
  title: "The Christmas tree that grows overnight",
  description:
    "Your kids plant a tiny real tree at bedtime. By morning it's a full-size Christmas tree. Harford County, MD.",
  openGraph: { images: ["/overnight-tree/hero.jpg"] },
};

export const viewport = {
  themeColor: "#14532d",
  width: "device-width",
  initialScale: 1,
};

export default function OvernightTreeLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-[#14532d]">{children}</body>
    </html>
  );
}
