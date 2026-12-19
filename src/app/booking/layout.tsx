import type { Metadata } from "next";
import "../globals.css";

/**
 * Partner companies' booking pages (the roofer first). Their own name and
 * logo, not the landscaping company's, and no staff navigation.
 */
export const metadata: Metadata = {
  metadataBase: new URL("https://app.jslandscapingmd.com"),
  title: "Book a time",
  robots: { index: false, follow: false },
};

export const viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
};

export default function ScheduleLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-neutral-100">{children}</body>
    </html>
  );
}
