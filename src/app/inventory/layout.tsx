import type { Metadata } from "next";
import "../globals.css";

/**
 * The pick page's own root layout, outside the (app) group, like /crew: the
 * person holding the printed Schedule is in the shop with no login.
 */
export const metadata: Metadata = {
  metadataBase: new URL("https://app.jslandscapingmd.com"),
  title: "Pick list · JS Landscaping",
  robots: { index: false, follow: false },
};

export const viewport = {
  themeColor: "#0f766e",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
};

export default function InventoryLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-background text-foreground">{children}</body>
    </html>
  );
}
