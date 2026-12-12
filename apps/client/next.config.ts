import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: false,
  transpilePackages: ["@skolopals/ui", "@skolopals/shared"],
  // The learner and tutor portals are their own apps (apps/learner, apps/tutor). Old links,
  // bookmarks and emails to /learner or /tutor here land on the same page there.
  async redirects() {
    const learnerSite = process.env.NEXT_PUBLIC_LEARNER_SITE_URL;
    const tutorSite = process.env.NEXT_PUBLIC_TUTOR_SITE_URL;
    return [
      ...(learnerSite ? [{ source: "/learner/:path*", destination: `${learnerSite}/learner/:path*`, permanent: false }] : []),
      ...(tutorSite ? [{ source: "/tutor/:path*", destination: `${tutorSite}/tutor/:path*`, permanent: false }] : []),
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
