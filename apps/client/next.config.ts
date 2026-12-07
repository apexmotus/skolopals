import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: false,
  transpilePackages: ["@skolopals/ui", "@skolopals/shared"],
  // The learner portal is its own app (apps/learner, learners.skolopalsedu.co.za). Old links and
  // bookmarks to /learner here land on the same page there.
  async redirects() {
    const learnerSite = process.env.NEXT_PUBLIC_LEARNER_SITE_URL;
    if (!learnerSite) return [];
    return [{ source: "/learner/:path*", destination: `${learnerSite}/learner/:path*`, permanent: false }];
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
