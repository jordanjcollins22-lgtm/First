import type { Metadata } from "next";
import "../globals.css";
import { ClarityTag } from "@/components/clarity-tag";

// Its own root layout, like /book: a public page for JS Junk Removal, with
// none of the internal app's header or nav.
export const metadata: Metadata = {
  metadataBase: new URL("https://app.jslandscapingmd.com"),
  title: "JS Junk Removal | Get your price",
  description: "Junk removal in Harford County, MD. Send a few photos and get your price by text.",
};

export const viewport = {
  themeColor: "#0d4f5b",
  width: "device-width",
  initialScale: 1,
};

export default function JunkLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-[#0d4f5b]">
        {children}
        <ClarityTag />
      </body>
    </html>
  );
}
