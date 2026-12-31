import type { Metadata } from "next";
import "../globals.css";
import { ClarityTag } from "@/components/clarity-tag";

/** Public root layout for the merch page: no staff navigation, same shape as /tip. */
export const metadata: Metadata = {
  metadataBase: new URL("https://app.jslandscapingmd.com"),
  title: "JS Landscaping merch",
  description: "Crew hoodies, tees and hats, printed and shipped at cost.",
};

export const viewport = {
  themeColor: "#0f766e",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
};

export default function MerchLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        {children}
        <ClarityTag />
      </body>
    </html>
  );
}
