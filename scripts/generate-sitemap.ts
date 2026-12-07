/**
 * Regenerates public/sitemap.xml using the same route filters as vite.config.ts.
 * Run: npx tsx scripts/generate-sitemap.mts
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { blogArticles } from "../src/data/blogArticles.ts";
import { saasTools, BEST_OF_LISTS, TOOL_CATEGORIES } from "../src/data/saasTools.ts";
import { STATIC_PRODUCTS, HUB_SLUGS } from "../src/data/staticProductData.ts";
import { prefersToolCanonical, resolveGhostSlugPath } from "../src/data/catalogCanonical.ts";

const SITE_URL = "https://thesynlab.com";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

const staticRoutes = [
  "/",
  "/about",
  "/contact",
  "/privacy",
  "/terms",
  "/disclosure",
  "/blog",
  "/guides",
  "/glossary",
  "/products",
  "/tools",
  "/tools/compare",
  "/tools/compatibility",
  "/tools/compatibility-checker",
  "/tools/roi-calculator",
  "/tools/stack-builder",
  "/tools/budget-calculator",
  "/scoring-hub",
  "/hub/ai-tools",
  "/hubs",
  "/hub/intelligent-home",
  "/hub/hybrid-office",
  "/hub/ai-workflow",
  "/compare",
  "/stack-builder",
  "/decision-studio",
  "/workflows",
  "/alternatives",
  "/stack-quiz",
  "/tools/stack-quiz",
  "/tco-calculator",
  "/tools/tco-calculator",
  "/vendor-risk-checker",
  "/tools/vendor-risk-checker",
  "/workflow-blueprint",
  "/tools/workflow-blueprint",
  "/trust-index",
  "/my-stack",
  "/widgets",
  "/report/state-of-saas-trust-2026",
  "/editorial",
  "/methodology",
  "/how-we-make-money",
  "/ad-compliance",
  "/vendor-program",
  "/ai/stack-architect",
];

const NOINDEX_ROUTES = new Set([
  "/forum",
  "/community/setups",
  "/community/leaderboard",
  "/products/watchlist",
  "/search",
  "/tasks",
  "/my-stack",
  "/widgets",
  "/tools/find",
  "/tools/hub-builder",
  "/tools/compatibility-leaderboard",
  "/tools/automations",
  "/admin",
  "/profile",
  "/settings",
  "/auth",
]);

const CANONICAL_ALIASES: Record<string, string> = {
  "/tools/compare": "/compare",
  "/tools/stack-builder": "/stack-builder",
  "/tools/tco-calculator": "/tco-calculator",
  "/tools/vendor-risk-checker": "/vendor-risk-checker",
  "/tools/workflow-blueprint": "/workflow-blueprint",
  "/tools/stack-quiz": "/stack-quiz",
  "/tools/compatibility-checker": "/tools/compatibility",
  "/tools/vendor-risk": "/vendor-risk-checker",
  "/tools/quiz": "/stack-quiz",
};

const STUB_REDIRECTS: Record<string, string> = {
  "/vs": "/compare",
  "/tool": "/tools",
  "/recipes": "/workflows",
  "/scores": "/scoring-hub",
  "/report": "/report/state-of-saas-trust-2026",
};

const LEGACY_URL_REDIRECTS: Record<string, string> = {
  "/hub/ai_workflow": "/hub/ai-workflow",
  "/hub/intelligent_home": "/hub/intelligent-home",
  "/hub/hybrid_office": "/hub/hybrid-office",
};

const isProductAlternativesRoute = (route: string) =>
  /^\/products\/[^/]+\/alternatives$/.test(route);
const isProductVsRoute = (route: string) =>
  /^\/products\/[^/]+-vs-[^/]+$/.test(route);
const normalizeUrlSlug = (slug: string) => slug.replace(/_/g, "-");

const PREFERRED_COMPARE_PAIRS: [string, string][] = [
  ["clickup", "todoist"],
  ["clickup", "asana"],
  ["clickup", "notion"],
  ["todoist", "asana"],
  ["todoist", "notion"],
  ["asana", "notion"],
  ["notion", "confluence"],
  ["slack", "discord"],
  ["slack", "teams"],
  ["zapier", "make"],
  ["teams", "discord"],
  ["confluence", "clickup"],
  ["prowritingaid", "grammarly"],
  ["clickup", "zapier"],
  ["clickup", "make"],
  ["todoist", "canva"],
  ["todoist", "github"],
  ["todoist", "grammarly"],
  ["todoist", "confluence"],
  ["todoist", "prowritingaid"],
  ["asana", "canva"],
  ["asana", "github"],
  ["asana", "grammarly"],
  ["asana", "confluence"],
  ["asana", "prowritingaid"],
  ["notion", "canva"],
  ["notion", "github"],
  ["notion", "grammarly"],
  ["notion", "prowritingaid"],
  ["canva", "github"],
  ["canva", "grammarly"],
  ["canva", "confluence"],
  ["canva", "prowritingaid"],
  ["github", "grammarly"],
  ["github", "confluence"],
  ["github", "prowritingaid"],
  ["grammarly", "confluence"],
  ["confluence", "prowritingaid"],
];

const vsPairKey = (a: string, b: string) => [a, b].sort().join("\0");
const comparePairMap = new Map<string, [string, string]>();
for (const [a, b] of PREFERRED_COMPARE_PAIRS) {
  comparePairMap.set(vsPairKey(a, b), [a, b]);
}

const indexableProducts = STATIC_PRODUCTS.filter(
  (p) => !prefersToolCanonical(normalizeUrlSlug(p.productSlug))
);
const productRoutes = indexableProducts.map(
  (p) => `/products/${normalizeUrlSlug(p.productSlug)}`
);
const productAltRoutes = indexableProducts
  .filter((p) => p.alternativeSlugs.length > 0)
  .map((p) => `/products/${normalizeUrlSlug(p.productSlug)}/alternatives`);
const hubRoutes = Object.keys(HUB_SLUGS)
  .filter((slug) => !LEGACY_URL_REDIRECTS[`/hub/${slug}`])
  .map((slug) => `/hub/${normalizeUrlSlug(slug)}`);

const staticSlugSet = new Set(
  STATIC_PRODUCTS.map((p) => normalizeUrlSlug(p.productSlug))
);
const isLiveCompareSlug = (slug: string) =>
  staticSlugSet.has(slug) && !resolveGhostSlugPath(slug);

for (const product of STATIC_PRODUCTS) {
  const a = normalizeUrlSlug(product.productSlug);
  if (!isLiveCompareSlug(a)) continue;
  for (const rawAlt of product.alternativeSlugs) {
    const b = normalizeUrlSlug(rawAlt);
    if (!isLiveCompareSlug(b) || a === b) continue;
    const key = vsPairKey(a, b);
    if (!comparePairMap.has(key)) {
      comparePairMap.set(key, a <= b ? [a, b] : [b, a]);
    }
  }
}

const vsRoutes = Array.from(comparePairMap.values()).map(
  ([a, b]) => `/vs/${a}-vs-${b}`
);

const prerenderRoutes = Array.from(
  new Set([
    ...staticRoutes,
    ...blogArticles.map((article) => `/blog/${article.slug}`),
    ...saasTools.flatMap((tool) => [
      `/tool/${tool.slug}`,
      `/tool/${tool.slug}/alternatives`,
    ]),
    ...productRoutes,
    ...productAltRoutes,
    ...vsRoutes,
    ...hubRoutes,
    ...Object.keys(BEST_OF_LISTS).map((useCase) => `/best/${useCase}`),
    ...Object.keys(TOOL_CATEGORIES).map(
      (category) => `/hub/ai-tools/${category}`
    ),
  ])
);

const underscoreOffenders = prerenderRoutes.filter((r) => r.includes("_"));
if (underscoreOffenders.length > 0) {
  throw new Error(
    `[seo-guard] Underscore in routes:\n  ${underscoreOffenders.join("\n  ")}`
  );
}

const sitemapRoutes = prerenderRoutes
  .filter(
    (r) =>
      !NOINDEX_ROUTES.has(r) &&
      !isProductAlternativesRoute(r) &&
      !isProductVsRoute(r) &&
      !Object.keys(CANONICAL_ALIASES).includes(r) &&
      !LEGACY_URL_REDIRECTS[r] &&
      !STUB_REDIRECTS[r]
  )
  .sort((a, b) => a.localeCompare(b));

const offenders = sitemapRoutes.filter(
  (r) =>
    isProductVsRoute(r) ||
    isProductAlternativesRoute(r) ||
    NOINDEX_ROUTES.has(r) ||
    r === "/my-stack" ||
    r.startsWith("/widget/")
);
if (offenders.length > 0) {
  throw new Error(
    `[seo-guard] Sitemap offenders:\n  ${offenders.join("\n  ")}`
  );
}

const today = new Date().toISOString().slice(0, 10);
const urlEntries = sitemapRoutes.map((route) => {
  const loc = `${SITE_URL}${route}`;
  let priority = "0.7";
  let changefreq = "monthly";
  let lastmod = today;

  if (route === "/") {
    priority = "1.0";
    changefreq = "weekly";
  } else if (route.startsWith("/blog/")) {
    const article = blogArticles.find((a) => route === `/blog/${a.slug}`);
    if (article) lastmod = (article.updatedAt || article.publishedAt || today).slice(0, 10);
    priority = "0.8";
    changefreq = "weekly";
  } else if (
    route.startsWith("/tool/") ||
    route.startsWith("/products/") ||
    route.startsWith("/vs/")
  ) {
    priority = "0.8";
    changefreq = "weekly";
  } else if (route.startsWith("/hub/") || route.startsWith("/best/")) {
    priority = "0.8";
  } else if (route.startsWith("/report/")) {
    priority = "0.9";
  } else if (route === "/compare") {
    priority = "0.8";
  }

  return `  <url><loc>${loc}</loc><lastmod>${lastmod}</lastmod><changefreq>${changefreq}</changefreq><priority>${priority}</priority></url>`;
});

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urlEntries.join("\n")}
</urlset>
`;

const urlsTxt = sitemapRoutes.map((r) => `${SITE_URL}${r}`).join("\n") + "\n";

const sitemapPath = path.join(root, "public", "sitemap.xml");
const urlsPath = path.join(root, "public", "sitemap-urls.txt");
await fs.writeFile(sitemapPath, xml, "utf8");
await fs.writeFile(urlsPath, urlsTxt, "utf8");

const counts = {
  total: sitemapRoutes.length,
  products: sitemapRoutes.filter((r) => r.startsWith("/products/")).length,
  tools: sitemapRoutes.filter((r) => r.startsWith("/tool/")).length,
  vs: sitemapRoutes.filter((r) => r.startsWith("/vs/")).length,
  blog: sitemapRoutes.filter((r) => r.startsWith("/blog/")).length,
  hubs: sitemapRoutes.filter((r) => r.startsWith("/hub")).length,
};

console.log(`Wrote ${sitemapPath}`);
console.log(`Wrote ${urlsPath}`);
console.log(JSON.stringify(counts, null, 2));
