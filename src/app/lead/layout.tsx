import type { Metadata } from "next";
import "../globals.css";

/**
 * The lead approval page's own root layout, outside the (app) group: opened
 * from a text on the account manager's phone, with no staff navigation.
 */
export const metadata: Metadata = {
  metadataBase: new URL("https://app.jslandscapingmd.com"),
  title: "New lead · JS Landscaping",
  robots: { index: false, follow: false },
};

export const viewport = {
  themeColor: "#0f766e",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
};

export default function LeadLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-background text-foreground">{children}</body>
    </html>
  );
}
