import type { NextConfig } from "next";

/** Old links and bookmarks keep working. The wealth-management pages
 *  (overview, holdings, risk, goals, insights) were removed: their links land
 *  on the paper portfolio. The Copilot page is now the AI chat at /home. */
const MOVED: [string, string][] = [
  ...["overview", "holdings", "risk", "goals", "insights"].flatMap((p): [string, string][] => [
    [`/${p}`, "/portfolio"], [`/analysis/${p}`, "/portfolio"],
  ]),
  ["/analysis", "/analysis/swing-lab"],
  ["/research", "/analysis/model-lab"],
  ["/data-quality", "/analysis/data-quality"],
  ["/copilot", "/home"],
  ["/dashboard", "/home"],
];

const nextConfig: NextConfig = {
  // The dev-only badge would sit on the account avatar at the foot of the rail.
  devIndicators: { position: "bottom-right" },
  async redirects() {
    return MOVED.map(([source, destination]) => ({ source, destination, permanent: false }));
  },
};

export default nextConfig;
