import type { Metadata } from "next";
import "../globals.css";

/**
 * Apex Shine Mobile Detailing's client pages. Their own black-and-gold brand,
 * not the landscaping company's, and no staff navigation.
 */
export const metadata: Metadata = {
  metadataBase: new URL("https://app.jslandscapingmd.com"),
  title: "Apex Shine Mobile Detailing | Your Quote",
  description: "Cleaner cars. Anywhere.",
  robots: { index: false, follow: false },
};

export const viewport = {
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
};

export default function DetailLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-black">{children}</body>
    </html>
  );
}
