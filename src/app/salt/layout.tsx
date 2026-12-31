import type { Metadata } from "next";
import "../globals.css";
import { ClarityTag } from "@/components/clarity-tag";

/**
 * The client's own root layout, outside the (app) group.
 *
 * Without one of these the page renders with no stylesheet at all: the
 * theme, the fonts and every utility class live in globals.css, and only a
 * layout can import it. Same shape as /proposal and /book, for the same
 * reason. No staff navigation, because the person holding this link is a
 * client.
 */
export const metadata: Metadata = {
  metadataBase: new URL("https://app.jslandscapingmd.com"),
  title: "Get on our salting route | JS Landscaping",
  description: "Your instant price for winter salting in Harford County. Book in 2 minutes.",
};

export const viewport = {
  themeColor: "#0A4F5C",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
};

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        {children}
        <ClarityTag />
      </body>
    </html>
  );
}
