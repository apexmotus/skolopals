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

export const metadata: Metadata = {
  title: {
    default: "Skolopals Learners",
    template: "%s · Skolopals Learners",
  },
  description: "Your Skolopals classes, reports and resources.",
  applicationName: "Skolopals Learners",
  robots: {
    index: false,
    follow: false,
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
