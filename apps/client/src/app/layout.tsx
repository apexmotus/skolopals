import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import { NavigationProgress } from "@skolopals/ui/navigation-progress";
import "@skolopals/ui/globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-plus-jakarta",
  subsets: ["latin"],
});

// Only a fallback in the font stack (--font-sans), so it isn't preloaded on every page.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  preload: false,
});

/** Absolute base for social previews; falls back to the dev server locally. */
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3001";

const title = "Skolopals Tutoring Centre · Damonsville, Brits";
const description =
  "Affordable after-school tutoring, homework support and reading intervention for Grade R to Grade 12, " +
  "following the CAPS curriculum. Damonsville, Brits, North West.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: title,
    template: "%s · Skolopals",
  },
  description,
  applicationName: "Skolopals",
  openGraph: {
    type: "website",
    siteName: "Skolopals",
    title,
    description,
    url: "/",
    images: [
      {
        url: "/images/og.png",
        width: 1200,
        height: 630,
        alt: "Skolopals",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: ["/images/og.png"],
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${plusJakartaSans.variable} ${inter.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <NavigationProgress />
        {children}
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
