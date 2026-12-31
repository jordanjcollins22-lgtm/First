import type { Metadata } from "next";
import "../globals.css";
import { ClarityTag } from "@/components/clarity-tag";

// Its own root layout, like /junk: the Christmas lights sign-up a partner
// sends their customers, with none of the internal app's header or nav.
export const metadata: Metadata = {
  metadataBase: new URL("https://app.jslandscapingmd.com"),
  title: "Christmas lights | Get your price",
  description: "Christmas lights hung, put on a timer and taken down in January. Harford County, MD.",
  robots: { index: false, follow: false },
};

export const viewport = {
  themeColor: "#0d4f5b",
  width: "device-width",
  initialScale: 1,
};

export default function LightsLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-[#0d4f5b]">
        {children}
        <ClarityTag />
      </body>
    </html>
  );
}
