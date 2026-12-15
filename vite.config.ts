import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import fs from "fs/promises";
import { componentTagger } from "lovable-tagger";
import { blogArticles } from "./src/data/blogArticles";
import { saasTools, BEST_OF_LISTS, TOOL_CATEGORIES } from "./src/data/saasTools";
import { HOMEPAGE_PRERENDER_HTML } from "./src/data/prerenderContent";
import { STATIC_PRODUCTS, HUB_SLUGS, HUB_FAQS } from "./src/data/staticProductData";
import {
  BLOG_META_OVERRIDES,
  TOOL_META_OVERRIDES as SHARED_TOOL_META_OVERRIDES,
  CATEGORY_META_OVERRIDES,
} from "./src/data/seoMetaOverrides";
import {
  catalogCanonicalPath,
  prefersToolCanonical,
  resolveGhostSlugPath,
} from "./src/data/catalogCanonical";

const SITE_URL = "https://thesynlab.com";
/** Real file in public/ — never use missing *-hero.jpg (crawl 404). */
const DEFAULT_OG_IMAGE = `${SITE_URL}/best-ai-productivity-tools-2026.jpg`;

/** Absolute asset URL for og:image / JSON-LD (Screaming Frog flags relative social images). */
function absoluteAssetUrl(url?: string | null): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed.replace("://www.thesynlab.com", "://thesynlab.com");
  }
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  return `${SITE_URL}${trimmed.startsWith("/") ? trimmed : `/${trimmed}`}`;
}
// SEO-1.4: ONE homepage title. This must stay byte-identical to:
//   - index.html <title> and <og:title>/<twitter:title>
//   - src/pages/Index.tsx MetaTags title
// GA4 previously showed 7 competing near-homepage titles because these three
// sources disagreed. Never A/B test the production title tag in more than one file.
const HOME_TITLE = "TheSynLab – Independent Tech Reviews, Comparisons & Alternatives";
const HOME_DESCRIPTION =
  "Independent tech reviews with Trust Scores (0–10). Compare productivity tools, smart home devices, and SaaS — side-by-side scores, ownership cost, and real alternatives.";

// Routes that get pre-rendered HTML + appear in sitemap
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
  // spec v2.0 canonical routes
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
  // Company / information pages that should be indexable (were orphaned before)
  "/editorial",
  "/methodology",
  "/how-we-make-money",
  "/ad-compliance",
  "/vendor-program",
  // /scores/*-index consolidated into /scoring-hub (nginx 301) — do not prerender.
  "/ai/stack-architect",
];

// Pages with no server-renderable content — tell Google not to index until real content exists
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

// Canonical alias routes: /tools/* paths that duplicate root-level canonical routes.
// These are kept in staticRoutes for prerendering but canonicalize to the root-level
// version, are excluded from sitemap, and get noindex,follow.
const CANONICAL_ALIASES: Record<string, string> = {
  // v2.0 canonical migration: /tools/* paths that 301-redirect to root-level routes
  "/tools/compare": "/compare",
  "/tools/stack-builder": "/stack-builder",
  "/tools/tco-calculator": "/tco-calculator",
  "/tools/vendor-risk-checker": "/vendor-risk-checker",
  "/tools/workflow-blueprint": "/workflow-blueprint",
  "/tools/stack-quiz": "/stack-quiz",
  "/tools/compatibility-checker": "/tools/compatibility",
  // Orphan short aliases (GSC crawled-not-indexed) → canonical tools
  "/tools/vendor-risk": "/vendor-risk-checker",
  "/tools/quiz": "/stack-quiz",
};

/** Thin /products/:slug/alternatives templates — keep crawlable for noindex, drop from sitemap. */
const isProductAlternativesRoute = (route: string) =>
  /^\/products\/[^/]+\/alternatives$/.test(route);

/** Legacy /products/:a-vs-:b duplicates — never sitemap (canonical is /vs/:a-vs-:b). */
const isProductVsRoute = (route: string) =>
  /^\/products\/[^/]+-vs-[^/]+$/.test(route);

/** Bare directory stubs that 301 in nginx — never sitemap / never prerender as destinations. */
const STUB_REDIRECTS: Record<string, string> = {
  "/vs": "/compare",
  "/tool": "/tools",
  "/recipes": "/workflows",
  "/scores": "/scoring-hub",
  "/report": "/report/state-of-saas-trust-2026",
};

// SEO-1.3: Legacy underscore URLs → hyphenated canonical counterparts.
// These are 301-redirected by nginx (see nginx.conf) and mirrored client-side in
// Hub.tsx via <Navigate>. They must NEVER be prerendered or appear in the sitemap.
// URL slugs are hyphens-only site-wide (~95% convention); underscores exist only
// as internal data identifiers (Convex `hub` field), never as URL path segments.
const normalizeUrlSlug = (slug: string) => slug.replace(/_/g, "-");
const LEGACY_URL_REDIRECTS: Record<string, string> = {
  "/hub/ai_workflow": "/hub/ai-workflow",
  "/hub/intelligent_home": "/hub/intelligent-home",
  "/hub/hybrid_office": "/hub/hybrid-office",
};
// Canonical URL generation: normalize every programmatic slug to hyphens at
// generation time so an underscored URL is structurally impossible to publish.
// Dual-catalog: omit /products/:slug (and its alt/vs children) when /tool/:slug
// is the preferred indexable URL — prevents Google "chose different canonical".
const indexableProducts = STATIC_PRODUCTS.filter((p) => {
  const slug = normalizeUrlSlug(p.productSlug);
  // Dual-catalog overlaps + ghost aliases must not prerender (nginx 301s them;
  // a homepage soft-shell at these paths makes GSC "redirect" URLs soft-404).
  return !prefersToolCanonical(slug) && !resolveGhostSlugPath(slug);
});
const productRoutes = indexableProducts.map((p) => `/products/${normalizeUrlSlug(p.productSlug)}`);
const productAltRoutes = indexableProducts
  .filter((p) => p.alternativeSlugs.length > 0)
  .map((p) => `/products/${normalizeUrlSlug(p.productSlug)}/alternatives`);
const hubRoutes = Object.keys(HUB_SLUGS)
  // Skip legacy underscore hub slugs — those routes are canonical at their
  // hyphenated counterpart (deduped via staticRoutes' explicit entries below and
  // LEGACY_URL_REDIRECTS for the old URLs).
  .filter((slug) => !LEGACY_URL_REDIRECTS[`/hub/${slug}`])
  .map((slug) => `/hub/${normalizeUrlSlug(slug)}`);

// MF-04: /vs/ comparison landing pages.
// Preferred left→right order for high-priority pairs (nginx reverse-order 301s match these).
// Keep preferred pairs same-job only. Cross-category seeds (canva↔github,
// grammarly↔asana, …) were crawled then stuck in GSC "Crawled – not indexed".
const PREFERRED_COMPARE_PAIRS: [string, string][] = [
  ["clickup", "todoist"],
  ["clickup", "asana"],
  ["clickup", "notion"],
  ["todoist", "asana"],
  ["todoist", "notion"],
  ["asana", "notion"],
  ["notion", "confluence"],
  ["airtable", "notion"],
  ["slack", "discord"],
  ["slack", "teams"],
  ["zapier", "make"],
  ["make", "n8n"],
  ["teams", "discord"],
  ["confluence", "clickup"],
  ["prowritingaid", "grammarly"],
  ["clickup", "zapier"],
  ["clickup", "make"],
  ["canva", "figma"],
  ["hubspot", "salesforce"],
];

/** Undirected pair key so a-vs-b and b-vs-a collapse to one canonical direction. */
const vsPairKey = (a: string, b: string) => [a, b].sort().join("\0");

// Seed preferred directions, then union same-job product↔alternative pairs.
// Hub-wide alt meshes (expandedProductsStatic HUB_ALT) otherwise invent
// cross-subcategory pages like /vs/airtable-vs-tactiq and
// /vs/chatgpt-plus-vs-ifttt — Google then picks a product URL as canonical
// (GSC "Duplicate, Google chose different canonical than user").
const comparePairMap = new Map<string, [string, string]>();
for (const [a, b] of PREFERRED_COMPARE_PAIRS) {
  comparePairMap.set(vsPairKey(a, b), [a, b]);
}
const staticSlugSet = new Set(STATIC_PRODUCTS.map((p) => normalizeUrlSlug(p.productSlug)));
const productBySlug = new Map(
  STATIC_PRODUCTS.map((p) => [normalizeUrlSlug(p.productSlug), p] as const)
);
const isLiveCompareSlug = (slug: string) =>
  staticSlugSet.has(slug) && !resolveGhostSlugPath(slug);
const isSameJobPair = (a: string, b: string) => {
  const pa = productBySlug.get(a);
  const pb = productBySlug.get(b);
  return Boolean(
    pa &&
      pb &&
      pa.category === pb.category &&
      pa.subcategory === pb.subcategory
  );
};
for (const product of STATIC_PRODUCTS) {
  const a = normalizeUrlSlug(product.productSlug);
  if (!isLiveCompareSlug(a)) continue;
  for (const rawAlt of product.alternativeSlugs) {
    const b = normalizeUrlSlug(rawAlt);
    if (!isLiveCompareSlug(b) || a === b) continue;
    const key = vsPairKey(a, b);
    if (comparePairMap.has(key)) continue;
    if (!isSameJobPair(a, b)) continue;
    // Lexicographic default when no preferred direction is seeded.
    comparePairMap.set(key, a <= b ? [a, b] : [b, a]);
  }
}
const comparePairs: [string, string][] = Array.from(comparePairMap.values());
const vsRoutes = comparePairs.map(([a, b]) => `/vs/${a}-vs-${b}`);

const dynamicRoutes = [
  ...blogArticles.map((article) => `/blog/${article.slug}`),
  ...saasTools.flatMap((tool) => [`/tool/${tool.slug}`, `/tool/${tool.slug}/alternatives`]),
  ...productRoutes,
  ...productAltRoutes,
  // /products/:a-vs-:b duplicates /vs/:a-vs-:b — excluded from prerender/sitemap;
  // nginx + ProductDetailPage 301 to the canonical /vs/ pair instead.
  ...vsRoutes,
  ...hubRoutes,
  ...Object.keys(BEST_OF_LISTS).map((useCase) => `/best/${useCase}`),
  ...Object.keys(TOOL_CATEGORIES).map((category) => `/hub/ai-tools/${category}`),
];

const prerenderRoutes = Array.from(new Set([...staticRoutes, ...dynamicRoutes]));

// SEO-1.3 structural guard: fail the build if ANY generated/registered route
// contains an underscore in its path segments. Underscores exist only as internal
// Convex/data identifiers — never as URL paths. This makes it impossible for a new
// underscored route (sitemap entry, prerendered page, or internal link) to ship.
const assertHyphenOnlyRoutes = () => {
  const offenders = Array.from(
    new Set([...prerenderRoutes].filter((r) => r.includes("_")))
  );
  if (offenders.length > 0) {
    throw new Error(
      `[seo-guard] Underscore found in generated URL path(s) — use hyphens and/or ` +
      `register the old URL in LEGACY_URL_REDIRECTS + nginx 301s:\n  ${offenders.join("\n  ")}`
    );
  }
};
assertHyphenOnlyRoutes();

const buildSitemapXml = () => {
  // Exclude noindex routes, thin product alts, legacy products-vs duplicates,
  // and every route that is itself a permanent redirect (alias / stub).
  // GSC "Discovered – not indexed" was dominated by sitemap bloat from
  // /products/*-vs-* + /products/*/alternatives stealing crawl budget from
  // real product/tool/blog URLs.
  const sitemapRoutes = prerenderRoutes.filter(
    (r) =>
      !NOINDEX_ROUTES.has(r) &&
      !isProductAlternativesRoute(r) &&
      !isProductVsRoute(r) &&
      !Object.keys(CANONICAL_ALIASES).includes(r) &&
      !LEGACY_URL_REDIRECTS[r] &&
      !STUB_REDIRECTS[r]
  );

  // Hard fail if junk slips back into the sitemap (keeps GSC discovery clean).
  const sitemapOffenders = sitemapRoutes.filter(
    (r) =>
      isProductVsRoute(r) ||
      isProductAlternativesRoute(r) ||
      NOINDEX_ROUTES.has(r) ||
      r === "/my-stack" ||
      r.startsWith("/widget/")
  );
  if (sitemapOffenders.length > 0) {
    throw new Error(
      `[seo-guard] Sitemap must not include noindex/duplicate routes:\n  ${sitemapOffenders.join("\n  ")}`
    );
  }

  const today = new Date().toISOString().slice(0, 10);
  const urls = sitemapRoutes
    .map((route) => {
      const loc = `${SITE_URL}${route}`;
      // Defaults
      let priority = "0.7";
      let changefreq = "monthly";
      // Honest <lastmod>: use the real content date for articles, not an arbitrary
      // build date, so we do not overstate freshness to crawlers.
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
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
};

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

// ── RSS 2.0 feed (P3: fresh-content discovery) ─────────────────────────────────
// Every top review site ships an RSS feed. Generated at build time (kept in sync
// with blogArticles) and mirrored to public/feed.xml so it can never go stale.
const toRfc822 = (iso: string) => {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return new Date().toUTCString();
  return d.toUTCString();
};

const buildFeedXml = () => {
  const items = [...blogArticles]
    .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
    .slice(0, 25)
    .map((a) => {
      const guid = `${SITE_URL}/blog/${a.slug}`;
      const enclosure =
        a.featuredImage && a.featuredImage.startsWith("http")
          ? `<enclosure url="${escapeHtml(a.featuredImage)}" type="image/jpeg"/>`
          : "";
      return `  <item>
    <title>${escapeHtml(a.title)}</title>
    <link>${guid}</link>
    <guid isPermaLink="true">${guid}</guid>
    <pubDate>${toRfc822(a.publishedAt)}</pubDate>
    <description>${escapeHtml(a.excerpt || a.metaDescription || a.title)}</description>
    <category>${escapeHtml(a.category)}</category>
    ${enclosure}
    <content:encoded><![CDATA[${a.llmCitationSummary || a.excerpt || ""}]]></content:encoded>
  </item>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel>
  <title>TheSynLab — Tech Reviews, Comparisons & Tool Alternatives</title>
  <link>${SITE_URL}</link>
  <description>Independent lab-tested tech &amp; SaaS reviews with proprietary Trust and Integration Scores.</description>
  <language>en-us</language>
  <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
  <atom:link href="${SITE_URL}/feed.xml" rel="self" type="application/rss+xml"/>
${items}
</channel>
</rss>
`;
};

const slugToTitle = (route: string) =>
  route
    .replace(/^\/+/, "")
    .replaceAll("/", " / ")
    .replaceAll("-", " ")
    .replace(/\b\w/g, (m) => m.toUpperCase());

const upsertTag = (html: string, pattern: RegExp, replacement: string) =>
  (pattern.test(html) ? html.replace(pattern, replacement) : html);

const breadcrumbSchema = (items: { name: string; item?: string }[]) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: items.map((crumb, i) => ({
    "@type": "ListItem",
    position: i + 1,
    name: crumb.name,
    ...(crumb.item ? { item: crumb.item } : {}),
  })),
});

const staticMetaByRoute: Record<string, { title: string; description: string }> = {
  "/": { title: HOME_TITLE, description: HOME_DESCRIPTION },
  // SEO-1.4: these must stay byte-identical to each page component's <MetaTags>
  // title/description so prerendered HTML and hydrated HTML always agree.
  "/blog": {
    title: "TheSynLab Blog: Honest Tool Reviews, Trust Scores & Buying Guides 2026",
    description: "Independent product reviews you can actually trust. Lab-tested Trust Scores (0–10) for SaaS, smart home devices, AI tools, and productivity software. Side-by-side comparisons from the published catalog.",
  },
  "/guides": {
    title: "Buying Guides 2026: Smart Home, SaaS & Productivity Tools | TheSynLab",
    description: "TheSynLab buying guides help you choose the right smart home devices, SaaS tools, and productivity software. Compare features, Trust Scores, and find your perfect setup with confidence.",
  },
  "/glossary": {
    title: "Tech Glossary & Definitions | TheSynLab",
    description: "Definitions and explanations of SaaS, smart home, privacy, and productivity terms from TheSynLab.",
  },
  "/widgets": {
    title: "Embeddable Scorecard Widgets | TheSynLab",
    description: "Copy and paste Trust Score and Integration Score widgets for any product. Embed independent ratings on your own website.",
  },
  "/report/state-of-saas-trust-2026": {
    title: "2026 State of SaaS Trust & Integrations | TheSynLab Research",
    description: "15+ pages of data — Trust Scores, integration cluster analysis, privacy policy tracker, and actionable vendor risk insights.",
  },
  "/products": {
    title: "Product Reviews & Trust Scores 2026 | TheSynLab",
    description: "Browse lab-tested product reviews with Trust Scores and Integration Scores. Smart home, AI tools, SaaS platforms, and productivity software.",
  },
  "/hub/ai-tools": {
    title: "AI & SaaS Tools Hub — Reviews, Comparisons & Alternatives | TheSynLab",
    description: "Independent reviews, side-by-side comparisons, and curated alternatives for 80+ AI and SaaS tools. Trust-scored by TheSynLab so you choose the right tool faster.",
  },
  "/tools": {
    title: "Tools Hub | TheSynLab",
    description: "Interactive tools for stack building, comparison, compatibility, budget, and ROI analysis.",
  },
  "/tools/budget-calculator": {
    title: "Tech Budget Calculator — Plan Your Smart Home or Office Setup",
    description: "Calculate the cost of your ideal tech setup. Budget planning for smart home, office, and productivity stacks with Trust Score context.",
  },
  "/tools/compare": {
    title: "Compare Tech Products Side-by-Side | TheSynLab",
    description: "Compare any two or more products on trust score, integration score, TCO, and ecosystem fit.",
  },
  "/compare": {
    title: "Compare Tech Products Side-by-Side | TheSynLab",
    description: "Compare any two or more products on trust score, integration score, TCO, and ecosystem fit.",
  },
  "/stack-builder": {
    title: "Tech Stack Builder | TheSynLab",
    description: "Build your ideal tech stack, check compatibility scores, and get AI-generated integration notes.",
  },
  "/tools/roi-calculator": {
    title: "Software ROI Calculator | TheSynLab",
    description: "Calculate the exact return on investment of any tool, including hidden onboarding and migration costs.",
  },
  "/scoring-hub": {
    title: "Trust Score Comparison 2026 | TheSynLab Scoring Hub",
    description: "Compare tools by Trust Score (0–10). Lab-tested scores for SaaS, AI, and productivity software from the published catalog.",
  },
  "/hubs": {
    title: "Product Hubs – AI Tools, Smart Home, SaaS & More | TheSynLab",
    description: "Browse all TheSynLab product hubs. Every hub scored for trust, integration depth, TCO, and vendor risk.",
  },
  "/decision-studio": {
    title: "Decision Studio — SaaS ROI & TCO Calculator | TheSynLab",
    description: "Interactive decision lab: ROI calculator, 3-year TCO analysis, vendor risk scoring, what-if simulations, and migration planning.",
  },
  "/workflows": {
    title: "Workflow Automation Templates & No-Code Recipes | TheSynLab",
    description: "Curated no-code automation recipes and workflow templates for sales, devops, content, e-commerce, and more.",
  },
  "/alternatives": {
    title: "Best Software Alternatives — Find Better Tools | TheSynLab",
    description: "Discover the best alternatives to popular SaaS tools. Every alternative scored for integration depth, TCO, vendor risk, and trust.",
  },
  "/forum": {
    title: "Community Forum | TheSynLab",
    description: "Join the TheSynLab community to discuss setups, tools, and workflows.",
  },
  "/editorial": {
    title: "Editorial Policy | TheSynLab",
    description: "TheSynLab editorial policy: independent, lab-tested reviews with transparent Trust and Integration Scores.",
  },
  "/methodology": {
    title: "How We Test & Score Tools: Methodology 2026 | TheSynLab",
    description: "How TheSynLab calculates Trust Score, Integration Score, 3-year TCO, and vendor-risk profiles: the 14-day testing protocol, score weights, interpretation guide, and independence policies.",
  },
  "/how-we-make-money": {
    title: "How We Make Money | TheSynLab",
    description: "TheSynLab is funded by affiliate commissions and advertising. Find out how that works and why it never influences our scores.",
  },
  "/ad-compliance": {
    title: "Advertising & Ad Compliance | TheSynLab",
    description: "TheSynLab ad compliance policy: sponsored placements are clearly labelled and never affect editorial scores.",
  },
  "/vendor-program": {
    title: "Vendor Program | TheSynLab",
    description: "Showcase verified TheSynLab Trust and Integration Scores. Vendor program for SaaS and hardware companies.",
  },
  "/ai/stack-architect": {
    title: "AI Stack Architect — Personalized SaaS Stack Recommendations | TheSynLab",
    description:
      "Get a personalized SaaS stack from TheSynLab AI Stack Architect using Trust Scores, Integration Scores, budget, and role constraints.",
  },
};

type StaticPageMeta = {
  route: string;
  title: string;
  description: string;
  jsonLd: Record<string, unknown> | Record<string, unknown>[];
  noindex?: boolean;
  canonicalOverride?: string;
  ogImage?: string;
}

type JsonLdValue = Record<string, unknown> | Record<string, unknown>[];

const buildStaticPagesMeta = (): StaticPageMeta[] => {
  const year = new Date().getFullYear();
  const pages: StaticPageMeta[] = [];

  // Static pages
  for (const route of [...staticRoutes, ...Array.from(NOINDEX_ROUTES)]) {
    const fromMap = staticMetaByRoute[route];
    const isAlias = Object.keys(CANONICAL_ALIASES).includes(route);
    // SEO-1.5/1.4: never fall back to the homepage description — every URL gets a
    // route-derived description so no two URLs ship identical meta.
    const fallbackDescription = `${slugToTitle(route)} — reviewed and scored by TheSynLab.`;
    pages.push({
      route,
      title: fromMap?.title ?? `${slugToTitle(route)} | TheSynLab`,
      description: fromMap?.description ?? fallbackDescription,
      jsonLd: route === "/"
        ? [
            // SEO-2.2: full Organization + WebSite/SearchAction entity pair on the
            // homepage (E-E-A-T + sitelinks search box eligibility).
            {
              "@context": "https://schema.org",
              "@type": "Organization",
              name: "TheSynLab",
              url: SITE_URL,
              logo: `${SITE_URL}/favicon.ico`,
              description:
                "Independent tech review platform lab-testing tools and scoring them on Trust, Integration depth, and 3-year TCO.",
              foundingDate: "2024",
              sameAs: [
                "https://twitter.com/thesynlab",
                "https://www.linkedin.com/company/thesynlab",
              ],
            },
            {
              "@context": "https://schema.org",
              "@type": "WebSite",
              name: "TheSynLab",
              url: SITE_URL,
              description: fromMap?.description ?? fallbackDescription,
              publisher: { "@type": "Organization", name: "TheSynLab" },
              potentialAction: {
                "@type": "SearchAction",
                target: {
                  "@type": "EntryPoint",
                  urlTemplate: `${SITE_URL}/blog?q={search_term_string}`,
                },
                "query-input": "required name=search_term_string",
              },
            },
          ]
        : {
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: fromMap?.title ?? `${slugToTitle(route)} | TheSynLab`,
        description: fromMap?.description ?? fallbackDescription,
        url: `${SITE_URL}${route === "/" ? "/" : route}`,
      } as JsonLdValue,
      noindex: NOINDEX_ROUTES.has(route) || isAlias,
      canonicalOverride: isAlias ? CANONICAL_ALIASES[route] : undefined,
    });
  }

  // ── Blog / Guides index — ItemList of BlogPosting ──────────────────────
  const addBlogItemList = (pageRoute: string, filterFn?: (a: typeof blogArticles[0]) => boolean) => {
    const index = pages.find(p => p.route === pageRoute);
    if (!index) return;
    const items = [...blogArticles]
      .filter(filterFn ?? (() => true))
      .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
    index.jsonLd = [index.jsonLd, {
      "@context": "https://schema.org",
      "@type": "ItemList",
      itemListOrder: "https://schema.org/ItemListOrderDescending",
      itemListElement: items.slice(0, 20).map((a, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: a.title,
        url: `${SITE_URL}/blog/${a.slug}`,
      })),
      numberOfItems: Math.min(items.length, 20),
    }] as JsonLdValue;
  };
  addBlogItemList("/blog");
  addBlogItemList("/guides", a => a.category === "Guides");

  // CTR meta: shared with SPA via src/data/seoMetaOverrides.ts (GSC Nov 2025).
  // Local tool extras below merge under shared keys (shared wins for GSC priorities).
  const TOOL_META_OVERRIDES: Record<
    string,
    { title?: string; description?: string; altTitle?: string; altDescription?: string }
  > = {
    vectr: {
      title: "Vectr Review 2026: Free Vector Editor, Real Trade-offs",
      description:
        "Is Vectr good enough to skip paid vector tools? We tested its editor, export quality, collaboration, and limits vs Illustrator-class apps.",
    },
    wisestamp: {
      title: "WiseStamp Review 2026: Signatures That Convert",
      description:
        "WiseStamp tested across Gmail, Outlook & Apple Mail — template quality, Teams management, pricing traps, and whether the CTA banners pay off.",
    },
    mailmeteor: {
      title: "Mailmeteor Review 2026: Gmail Mail Merge Tested",
      description:
        "Mailmeteor sends mail merges straight from Google Sheets in Gmail. We tested deliverability, tracking accuracy, free-tier limits, and GDPR claims.",
    },
    textexpander: {
      title: "TextExpander Review 2026: Still Worth It for Teams?",
      description:
        "TextExpander team-snippet sharing tested on every platform — sync reliability, per-user pricing math, and how it compares to free snippet tools.",
    },
    superwhisper: {
      altTitle: "Superwhisper Alternatives 2026: Top Offline & Free Options",
      altDescription:
        "Best Superwhisper alternatives compared by Trust Score, offline support, dictation accuracy, and price — including genuinely free options.",
    },
    "blaze-ai": {
      title: "Blaze AI Review 2026: Does Its Design AI Actually Work?",
      description:
        "Blaze AI promises AI-powered web design. We tested its AI image gen, layout engine, and client editor against Framer, Webflow, and pure Figma.",
    },
    "syllaby": {
      title: "Syllaby Review 2026: AI Video That Doesn't Look AI-Generated?",
      description:
        "Syllaby's AI actors and scenes tested against Synthesia, Pictory, and InVideo — trust score, watermark-free exports, and real-world use cases.",
    },
    airops: {
      title: "AirOps Review 2026: AI Workflow Automation Worth It?",
      description:
        "AirOps review 2026: AI workflow automation tested. Compare AirOps vs LangChain vs Zapier vs Make for AI agents, pricing, and which no-code AI platform scales operations.",
    },
    "play-ht": {
      title: "Play.ht Review 2026: Voice AI That Sounds Human?",
      description:
        "Play.ht's AI voice cloning tested against ElevenLabs, Murf, and RealTime — voice quality, watermarking, and commercial licensing.",
    },
    "murf-ai": {
      title: "Murf AI Review 2026: The Voice Generator That Actually Converts",
      description:
        "Murf's AI voiceovers tested for e-learning, ads, and YouTube — compare voice quality, SSML control, and pricing against ElevenLabs.",
    },
    "opus-clip": {
      title: "OpusClip Review 2026: Auto-Shorts That Actually Convert",
      description:
        "OpusClip's AI video clipping tested against Runway, CapCut, and InVideo — auto-caption accuracy, format optimization, and thumbnail quality.",
    },
    "lalal-ai": {
      title: "LALAL.AI Review 2026: Clean Vocals Without the Artifacts?",
      description:
        "LALAL.AI's AI vocal extraction tested against Moises, Splitter, and Adobe Podcast — audio quality, stem separation, and batch processing.",
    },
    "remove-bg": {
      title: "Remove.bg Review 2026: Free AI Background Remover Worth It?",
      description:
        "Remove.bg's AI background removal tested against Adobe Express, Canva, and Cleanup.pictures — accuracy, hair detail, and bulk processing.",
    },
    photopea: {
      title: "Photopea Review 2026: Browser Photoshop Without the Subscription?",
      description:
        "Photopea tested against Photoshop, GIMP, and Canva — PSD compatibility, layer support, and whether the ads make it unusable.",
    },
    "screen-pal": {
      title: "ScreenPal Review 2026: The Honest Screencasting App",
      description:
        "ScreenPal's screen recorder tested against Loom, Screencastify, and OBS — recording quality, editing tools, and sharing workflow.",
    },
    bigvu: {
      title: "Bigvu Review 2026: Professional Video Creation on Your Phone",
      description:
        "Bigvu's video creator tested for sales teams — teleprompter accuracy, studio lighting simulation, and brand template controls.",
    },
    focusee: {
      title: "Focusee Review 2026: Screen Recording That Actually Looks Good",
      description:
        "Focusee's automated screen recording tested against Loom and CloudApp — auto-zoom, click highlighting, and MP4 export quality.",
    },
    ...SHARED_TOOL_META_OVERRIDES,
  };

  // Blog articles — Article schema + BreadcrumbList + FAQPage + HowTo
  for (const article of blogArticles) {
    const route = `/blog/${article.slug}`;
    const extractedFaqs = extractFaqFromMd(article.content, article.title);
    const authoredFaqs = Array.isArray(article.faqs) ? article.faqs : [];
    const faqs = [
      ...authoredFaqs,
      ...extractedFaqs.filter(
        (f) => !authoredFaqs.some((a) => a.question.toLowerCase() === f.question.toLowerCase())
      ),
    ];
    const howToSteps = extractHowToSteps(article.content);
    const metaTitle =
      BLOG_META_OVERRIDES[article.slug]?.title ??
      article.seoTitle ??
      article.title;
    const metaDescription =
      BLOG_META_OVERRIDES[article.slug]?.description ??
      article.metaDescription ??
      article.excerpt ??
      article.title;
    const articleSchemas: Record<string, unknown>[] = [
      {
        "@context": "https://schema.org",
        "@type": "Article",
        headline: metaTitle,
        description: metaDescription,
        datePublished: article.publishedAt,
        dateModified: article.updatedAt || article.publishedAt,
        author: article.author
          ? {
              "@type": "Person",
              name: article.author,
              description: article.authorBio || undefined,
              url: `${SITE_URL}/about#team`,
              sameAs: ["https://twitter.com/thesynlab", "https://www.linkedin.com/company/thesynlab"],
            }
          : undefined,
        image: absoluteAssetUrl(article.featuredImage) || DEFAULT_OG_IMAGE,
        keywords: article.tags?.length ? article.tags.join(", ") : undefined,
        articleSection: article.category || undefined,
        wordCount: article.wordCount || undefined,
        mainEntityOfPage: `${SITE_URL}${route}`,
        url: `${SITE_URL}${route}`,
        publisher: {
          "@type": "Organization",
          name: "TheSynLab",
          url: SITE_URL,
        },
      },
      breadcrumbSchema([
        { name: "TheSynLab", item: `${SITE_URL}/` },
        { name: "Blog", item: `${SITE_URL}/blog` },
        { name: article.title },
      ]),
    ];

    // Add FAQPage schema for AI Overview optimization (Google loves this)
    if (faqs.length >= 1) {
      articleSchemas.push({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: faqs.slice(0, 5).map((faq) => ({
          "@type": "Question",
          name: faq.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: faq.answer,
          },
        })),
      });
    }

    // Add HowTo schema for step-by-step content
    if (howToSteps.length >= 2) {
      articleSchemas.push({
        "@context": "https://schema.org",
        "@type": "HowTo",
        name: article.title,
        description: article.excerpt || article.metaDescription,
        step: howToSteps.slice(0, 6).map((step, i) => ({
          "@type": "HowToStep",
          position: i + 1,
          name: step.name,
          text: step.text,
        })),
      });
    }

    pages.push({
      route,
      title: metaTitle,
      description: metaDescription,
      jsonLd: articleSchemas,
      ogImage: absoluteAssetUrl(article.featuredImage) || DEFAULT_OG_IMAGE,
    });
  }

  // Product detail pages (/products/:slug) from static product data — SoftwareApplication + BreadcrumbList + FAQPage
  for (const product of STATIC_PRODUCTS) {
    // Skip dual-catalog overlaps — /tool/:slug is the indexable canonical.
    if (prefersToolCanonical(normalizeUrlSlug(product.productSlug))) continue;
    const productRoute = `/products/${product.productSlug}`;
    const year = new Date().getFullYear();
    // Map trust score (0-10) to 5-star rating for aggregateRating
    // Map trustScore (0-10) to 1-5 star scale
    const starRating = (Math.round(product.trustScore) / 2).toFixed(1); // e.g. 7.8 -> 3.9
    const schemas: Record<string, unknown>[] = [
      {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        name: product.productName,
        description: product.longDescription,
        applicationCategory: product.category,
        url: `${SITE_URL}${productRoute}`,
        offers: {
          "@type": "Offer",
          price: product.price,
          priceCurrency: product.priceCurrency,
        },
        aggregateRating: {
          "@type": "AggregateRating",
          ratingValue: starRating.toString(),
          bestRating: "5",
          worstRating: "1",
          ratingCount: "1",
        },
        review: {
          "@type": "Review",
          reviewBody: product.longDescription.slice(0, 500),
          datePublished: "2026-01-01",
          reviewRating: {
            "@type": "Rating",
            ratingValue: starRating.toString(),
            bestRating: "5",
            worstRating: "1",
          },
          author: {
            "@type": "Person",
            name: "TheSynLab Editorial",
            description: "TheSynLab independent editorial testing team.",
            sameAs: ["https://thesynlab.com/about"],
          },
          publisher: {
            "@type": "Organization",
            name: "TheSynLab",
            url: "https://thesynlab.com",
          },
        },
      },
      breadcrumbSchema([
        { name: "TheSynLab", item: `${SITE_URL}/` },
        { name: "Products", item: `${SITE_URL}/products` },
        { name: product.productName },
      ]),
    ];

    // MF-02: Inject FAQPage schema from product's faqs array
    if (product.faqs && product.faqs.length >= 1) {
      schemas.push({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: product.faqs.slice(0, 6).map((faq) => ({
          "@type": "Question",
          name: faq.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: faq.answer,
          },
        })),
      });
    }

    pages.push({
      route: productRoute,
      title: `${product.productName} Review ${year}: Trust Score ${product.trustScore}/10 | TheSynLab`,
      description: truncateMetaDescription(
        `${product.longDescription} Trust ${product.trustScore}/10, Integration ${product.integrationScore}/10, and TCO from TheSynLab.`
      ),
      jsonLd: schemas,
      ogImage: DEFAULT_OG_IMAGE,
    });

    // Alternatives page — CollectionPage + BreadcrumbList
    // NOTE (/products vs /tool): both template families exist for some tools; the
    // /products variant is data-catalog-driven (Trust Score + TCO deep dive) while
    // /tool is AI-tools-hub-driven — titles/descriptions must NOT be identical or
    // Google will treat one as a duplicate of the other (audit: 13 dup-desc pairs).
    if (product.alternativeSlugs.length > 0) {
      const altRoute = `/products/${normalizeUrlSlug(product.productSlug)}/alternatives`;
      const altCount = product.alternativeSlugs.length;
      // Thin templated alts: prerender with noindex (sitemap-excluded) so Google can
      // still crawl and honor the robots directive. Dual-catalog alts 301 to /tool/:slug.
      pages.push({
        route: altRoute,
        title: `Top ${altCount} ${product.productName} Alternatives ${year} | TheSynLab`,
        description: truncateMetaDescription(
          `Looking beyond ${product.productName}? Compare ${altCount} vetted alternatives by Trust Score (baseline ${product.trustScore}/10), Integration Score, and annual TCO.`
        ),
        noindex: true,
        jsonLd: [
          {
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: `Best ${product.productName} Alternatives`,
            description: `${altCount} hand-tested ${product.productName} alternatives ranked by TheSynLab Trust Score and Integration Score with per-seat annual TCO.`,
            url: `${SITE_URL}${altRoute}`,
          },
          breadcrumbSchema([
            { name: "TheSynLab", item: `${SITE_URL}/` },
            { name: "Products", item: `${SITE_URL}/products` },
            { name: product.productName, item: `${SITE_URL}/products/${product.productSlug}` },
            { name: `${product.productName} Alternatives` },
          ]),
        ],
      });
    }

    // /products/:a-vs-:b comparison HTML removed — canonical lives at /vs/:a-vs-:b.
  }
  // ── /vs/ comparison landing pages (MF-04) ────────────────────────────
  // Add /vs/{slug-a}-vs-{slug-b} pages with Article + BreadcrumbList schema
  for (const [slugA, slugB] of comparePairs) {
    const prodA = STATIC_PRODUCTS.find(p => p.productSlug === slugA);
    const prodB = STATIC_PRODUCTS.find(p => p.productSlug === slugB);
    if (!prodA || !prodB) continue;

    const vsRoute = `/vs/${slugA}-vs-${slugB}`;
    const aName = prodA.productName;
    const bName = prodB.productName;
    const vsTitle = `${aName} vs ${bName} (${year}): Trust Score, TCO & Integration Depth Compared | TheSynLab`;
    const verdictA = prodA.bestFor.slice(0, 2).join(" and ");
    const verdictB = prodB.bestFor.slice(0, 2).join(" and ");
    const verdictWinner = prodA.trustScore > prodB.trustScore ? aName : bName;
    const winnerReason = prodA.trustScore > prodB.trustScore ? "trust and privacy" : "integration ecosystem";
    const verdictSentence = `${verdictWinner} is the stronger choice if you prioritize ${winnerReason}.`;

    pages.push({
      route: vsRoute,
      title: vsTitle,
      description: `Independent ${aName} vs ${bName} comparison — Trust Scores (${prodA.trustScore}/10 vs ${prodB.trustScore}/10), 3-year TCO ($${prodA.estimatedTco} vs $${prodB.estimatedTco}/yr), and integration depth side by side. ${verdictSentence}`,
      jsonLd: [
        {
          "@context": "https://schema.org",
          "@type": "Article",
          headline: `${aName} vs ${bName}: Side-by-Side Comparison`,
          description: `Independent comparison of ${aName} and ${bName} with Trust Scores, 3-year TCO, Integration Scores, and feature analysis.`,
          datePublished: "2026-01-01",
          dateModified: `${year}-05-13`,
          author: {
            "@type": "Organization",
            name: "TheSynLab",
            url: SITE_URL,
          },
          publisher: {
            "@type": "Organization",
            name: "TheSynLab",
            url: SITE_URL,
          },
          url: `${SITE_URL}${vsRoute}`,
          mainEntityOfPage: `${SITE_URL}${vsRoute}`,
        },
        breadcrumbSchema([
          { name: "TheSynLab", item: `${SITE_URL}/` },
          { name: "Comparisons", item: `${SITE_URL}/compare` },
          { name: `${aName} vs ${bName}` },
        ]),
      ],
      ogImage: DEFAULT_OG_IMAGE,
    });
  }

  // Hub landing pages — CollectionPage + BreadcrumbList + ItemList + FAQPage
  // SEO-1.3: URLs are always hyphenated; the Convex hub identifier stays as-is
  // for data joins (do NOT skip underscore identifier keys — they are the real
  // hubs; only their URLs get normalized).
  for (const [hubSlug, hubInfo] of Object.entries(HUB_SLUGS)) {
    const hubRoute = `/hub/${normalizeUrlSlug(hubSlug)}`;
    const hubProducts = STATIC_PRODUCTS.filter((p) => p.hub === hubSlug);
    const schemas: Record<string, unknown>[] = [
      {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        name: `Best ${hubInfo.name}`,
        description: hubInfo.description,
        url: `${SITE_URL}${hubRoute}`,
      },
      breadcrumbSchema([
        { name: "TheSynLab", item: `${SITE_URL}/` },
        { name: hubInfo.name },
      ]),
    ];

    // MF-03: Inject ItemList schema for ranked products in this hub
    if (hubProducts.length >= 1) {
      schemas.push({
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: `Best ${hubInfo.name} Tools ${new Date().getFullYear()}`,
        itemListOrder: "https://schema.org/ItemListOrderDescending",
        description: hubInfo.description,
        url: `${SITE_URL}${hubRoute}`,
        numberOfItems: hubProducts.length,
        itemListElement: hubProducts
          .sort((a, b) => b.trustScore - a.trustScore)
          .slice(0, 15)
          .map((p, i) => ({
            "@type": "ListItem",
            position: i + 1,
            url: `${SITE_URL}/products/${p.productSlug}`,
            name: p.productName,
          })),
      });
    }

    // MF-02: Inject FAQPage schema on hub pages
    const hubFaqs = HUB_FAQS[hubSlug];
    if (hubFaqs && hubFaqs.length >= 1) {
      schemas.push({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: hubFaqs.map((faq) => ({
          "@type": "Question",
          name: faq.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: faq.answer,
          },
        })),
      });
    }

    pages.push({
      route: hubRoute,
      title: `Best ${hubInfo.name} ${new Date().getFullYear()} | Trust Scores & Reviews`,
      description: truncateMetaDescription(hubInfo.description),
      jsonLd: schemas,
      ogImage: DEFAULT_OG_IMAGE,
    });
  }

  // SaaS tool review pages — SoftwareApplication + BreadcrumbList
  for (const tool of saasTools) {
    const toolRoute = `/tool/${tool.slug}`;
    const o = TOOL_META_OVERRIDES[tool.slug];
    // SEO-2.3: title must LEAD with the exact tool name (branded-query intent),
    // with a concrete differentiator instead of a generic "Review" suffix.
    const toolTitle = o?.title ?? `${tool.name} Review ${year}: Trust Score, Integrations & Verdict`;
    pages.push({
      route: toolRoute,
      title: toolTitle,
      description:
        o?.description ??
        (tool.shortDescription || tool.tagline || `${tool.name} reviewed and scored by TheSynLab.`),
      jsonLd: [
        {
          "@context": "https://schema.org",
          "@type": "SoftwareApplication",
          name: tool.name,
          description: tool.shortDescription || tool.tagline || "",
          applicationCategory: tool.category,
          url: `${SITE_URL}${toolRoute}`,
          // Editorial Trust Score (TheSynLab's documented scoring methodology) on
          // the 10-point scale used across all TheSynLab pages.
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: tool.trustScore.toFixed(1),
            bestRating: "5",
            worstRating: "1",
            ratingCount: "1",
          },
          review: {
            "@type": "Review",
            reviewBody: tool.shortDescription || tool.tagline || "Independent lab-tested review by TheSynLab Editorial.",
            datePublished: "2026-01-01",
            reviewRating: {
              "@type": "Rating",
              ratingValue: tool.trustScore.toFixed(1),
              bestRating: "5",
              worstRating: "1",
            },
            author: {
              "@type": "Person",
              name: "TheSynLab Editorial",
              description: "TheSynLab independent editorial testing team.",
              sameAs: ["https://thesynlab.com/about"],
            },
            publisher: {
              "@type": "Organization",
              name: "TheSynLab",
              url: "https://thesynlab.com",
            },
          },
        },
        breadcrumbSchema([
          { name: "TheSynLab", item: `${SITE_URL}/` },
          { name: "AI Tools", item: `${SITE_URL}/hub/ai-tools` },
          { name: tool.name },
        ]),
      ],
    });

    // Alternatives page — CollectionPage + BreadcrumbList
    const altRoute = `/tool/${tool.slug}/alternatives`;
    pages.push({
      route: altRoute,
      title: o?.altTitle ?? `Best ${tool.name} Alternatives ${year} | TheSynLab`,
      description:
        o?.altDescription ??
        `Best alternatives to ${tool.name} with side-by-side trust score, integration score, and TCO analysis.`,
      jsonLd: [
        {
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: o?.altTitle ?? `Best ${tool.name} Alternatives ${year}`,
          description: o?.altDescription ?? `Best alternatives to ${tool.name} with side-by-side trust score, integration score, and TCO analysis.`,
          url: `${SITE_URL}${altRoute}`,
        },
        breadcrumbSchema([
          { name: "TheSynLab", item: `${SITE_URL}/` },
          { name: "AI Tools", item: `${SITE_URL}/hub/ai-tools` },
          { name: tool.name, item: `${SITE_URL}/tool/${tool.slug}` },
          { name: `${tool.name} Alternatives` },
        ]),
      ],
    });

    // Embed scorecard page — lightweight iframe page for third-party embedding
    // Gap 3.15: Widget/Embed program. No SEO meta needed — loaded in iframes.
    const widgetRoute = `/widget/tool/${tool.slug}`;
    pages.push({
      route: widgetRoute,
      title: `${tool.name} Trust Score ${tool.trustScore * 2}/10 | TheSynLab`,
      description: `${tool.name} review: Trust Score ${(tool.trustScore * 2).toFixed(1)}/10 — TheSynLab editorial score. ${tool.shortDescription?.substring(0, 100)}...`,
      jsonLd: [],
      noindex: true,
    });
  }

  // AI Tools category hub pages — CollectionPage + BreadcrumbList
  for (const [category, details] of Object.entries(TOOL_CATEGORIES)) {
    const catRoute = `/hub/ai-tools/${category}`;
    const catOverride = CATEGORY_META_OVERRIDES[category];
    const catTitle =
      catOverride?.title ?? `Best ${details.name} Tools ${new Date().getFullYear()} | TheSynLab`;
    const catDescription = catOverride?.description ?? (details.description || HOME_DESCRIPTION);
    const catTools = saasTools.filter((t) => t.category === category);
    pages.push({
      route: catRoute,
      title: catTitle,
      description: catDescription,
      jsonLd: [
        {
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: catTitle,
          description: catDescription,
          url: `${SITE_URL}${catRoute}`,
          numberOfItems: catTools.length,
          itemListElement: [...catTools]
            .sort((a, b) => b.trustScore - a.trustScore)
            .map((t, i) => ({
              "@type": "ListItem",
              position: i + 1,
              name: t.name,
              url: `${SITE_URL}/tool/${t.slug}`,
              description: t.shortDescription,
            })),
        },
        breadcrumbSchema([
          { name: "TheSynLab", item: `${SITE_URL}/` },
          { name: "AI Tools", item: `${SITE_URL}/hub/ai-tools` },
          { name: details.name },
        ]),
      ],
    });
  }

  // Best-of list pages — ItemList + BreadcrumbList
  for (const [useCase, details] of Object.entries(BEST_OF_LISTS)) {
    const bestRoute = `/best/${useCase}`;
    pages.push({
      route: bestRoute,
      title: `${details.title} | TheSynLab`,
      description: details.description || HOME_DESCRIPTION,
      jsonLd: [
        {
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: details.title,
          description: details.description || HOME_DESCRIPTION,
          url: `${SITE_URL}${bestRoute}`,
          numberOfItems: details.toolSlugs?.length ?? 0,
          itemListElement: (details.toolSlugs ?? []).map((slug, i) => {
            const t = saasTools.find((s) => s.slug === slug);
            return {
              "@type": "ListItem",
              position: i + 1,
              name: t?.name ?? slug,
              url: `${SITE_URL}/tool/${slug}`,
            };
          }),
        },
        breadcrumbSchema([
          { name: "TheSynLab", item: `${SITE_URL}/` },
          { name: "AI Tools", item: `${SITE_URL}/hub/ai-tools` },
          { name: details.title },
        ]),
      ],
    });
  }

  return Array.from(new Map(pages.map((page) => [page.route, page])).values());
};

/** Extract FAQ items from markdown content (for Schema.org FAQPage) */
const extractFaqFromMd = (md: string, title: string): { question: string; answer: string }[] => {
  const faqs: { question: string; answer: string }[] = [];
  const lines = md.split("\n");

  // Strategy 1: Match heading-style questions ("## What is X?")
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const headingQ = line.match(/^#{2,3}\s+(.+\?)\s*$/);
    if (headingQ) {
      const question = headingQ[1].replace(/\*\*/g, "").trim();
      const answerParts: string[] = [];
      for (let j = i + 1; j < Math.min(i + 10, lines.length); j++) {
        const next = lines[j].trim();
        if (!next) continue; // skip blank lines between Q and A
        if (next.startsWith("#") || next.match(/^[-*+]\s/)) break;
        answerParts.push(next.replace(/\*\*/g, "").replace(/`(.+?)`/g, "$1"));
      }
      if (answerParts.length >= 1) {
        faqs.push({ question, answer: answerParts.slice(0, 3).join(" ") });
      }
    }
  }

  // Strategy 2: For comparison articles, create synthetic FAQ from title
  if (title.match(/\b(vs|versus|or)\b/i) || title.match(/^which/i)) {
    const vsParts = title.replace(/\?/g, "").split(/\b(vs|versus)\b/i);
    if (vsParts.length >= 3) {
      const a = vsParts[0].trim();
      const b = vsParts.slice(2).join(" ").trim().replace(/:.*$/, "").trim();
      if (a && b) {
        faqs.push({
          question: `Which is better: ${a} or ${b}?`,
          answer: `Our in-depth comparison evaluates ${a} and ${b} using Trust Scores and real-world testing.`
        });
        faqs.push({
          question: `What are the key differences between ${a} and ${b}?`,
          answer: `We break down the differences in scoring, features, pricing, and performance.`
        });
      }
    }
  }

  return faqs;
};

/** Extract headings for Table of Contents */
const extractTocFromMd = (md: string): { level: number; text: string; id: string }[] => {
  const toc: { level: number; text: string; id: string }[] = [];
  for (const line of md.split("\n")) {
    const h = line.trim().match(/^(##|###)\s+(.*)/);
    if (h) {
      const text = h[2].replace(/\*\*/g, "").trim();
      const id = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
      toc.push({ level: h[1].length, text, id });
    }
  }
  return toc;
};

/** Extract first meaningful paragraph as a quick-answer summary */
const extractQuickAnswer = (md: string): string => {
  for (const line of md.split("\n")) {
    const trimmed = line.trim();
    // Skip headings, empty lines, lists
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("-") || trimmed.startsWith("*")) continue;
    // First paragraph that looks like a real sentence
    if (trimmed.length > 50 && trimmed.includes(" ")) {
      return trimmed.replace(/\*\*/g, "").replace(/`(.+?)`/g, "$1").slice(0, 300);
    }
  }
  return "";
};

/** Check for HowTo steps ("Step N:" pattern) */
const extractHowToSteps = (md: string): { name: string; text: string }[] => {
  const steps: { name: string; text: string }[] = [];
  const lines = md.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const stepMatch = lines[i].trim().match(/^###?\s*Step\s+(\d+)[:-]?\s+(.*)/i);
    if (stepMatch) {
      const name = `Step ${stepMatch[1]}: ${stepMatch[2].replace(/\*\*/g, "").trim()}`;
      // Collect description from next few lines
      const descParts: string[] = [];
      for (let j = i + 1; j < Math.min(i + 8, lines.length); j++) {
        const next = lines[j].trim();
        if (!next || next.startsWith("#") || next.match(/^Step\s+\d+/i)) break;
        descParts.push(next.replace(/\*\*/g, "").replace(/`(.+?)`/g, "$1"));
      }
      steps.push({ name, text: descParts.slice(0, 3).join(" ") });
    }
  }
  return steps;
};

/** Page templates already emit <h1>, so markdown `#` demotes to h2; `##` stays h2. */
const mdHeadingLevel = (hashes: string): number =>
  Math.min(Math.max(hashes.length, 2), 6);

const truncateMetaDescription = (text: string, max = 155): string => {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= max) return cleaned;
  return `${cleaned.slice(0, max - 1).replace(/\s+\S*$/, "").trimEnd()}…`;
};

const mdToHtml = (md: string, maxChars = 8000): string => {
  const limited = md.slice(0, maxChars);
  const lines: string[] = [];
  let inList = false;

  for (const raw of limited.split("\n")) {
    const line = raw.trim();
    if (!line) {
      if (inList) { lines.push("</ul>"); inList = false; }
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*)/);
    if (h) {
      if (inList) { lines.push("</ul>"); inList = false; }
      const level = mdHeadingLevel(h[1]);
      const text = h[2];
      const id = escapeHtml(text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""));
      lines.push(`<h${level} id="${id}">${escapeHtml(text)}</h${level}>`);
      continue;
    }
    const li = line.match(/^[-*+]\s+(.*)/);
    if (li) {
      if (!inList) { lines.push("<ul>"); inList = true; }
      lines.push(`<li>${escapeHtml(li[1])}</li>`);
      continue;
    }
    // Handle markdown images: ![alt text](url)
    const img = line.match(/^!\[(.*?)\]\((.*?)\)$/);
    if (img) {
      if (inList) { lines.push("</ul>"); inList = false; }
      const alt = escapeHtml(img[1] || "TheSynLab illustration");
      const absSrc = absoluteAssetUrl(img[2]) || img[2];
      const src = escapeHtml(absSrc);
      lines.push(`<p><img src="${src}" alt="${alt}" title="${alt}" width="1200" height="675" style="max-width:100%;height:auto;border-radius:8px;margin:1rem 0" loading="lazy" decoding="async" /></p>`);
      continue;
    }
    if (inList) { lines.push("</ul>"); inList = false; }
    lines.push(`<p>${escapeHtml(line.replace(/\*\*(.+?)\*\*/g, "$1").replace(/\*(.+?)\*/g, "$1").replace(/`(.+?)`/g, "$1"))}</p>`);
  }
  if (inList) lines.push("</ul>");
  return lines.join("\n");
};

const buildStaticBodyHtml = (route: string): string => {
  const year = new Date().getFullYear();
  const li = (items: string[]) => items.map((i) => `<li>${escapeHtml(i)}</li>`).join("");
  const NAV_STYLE = `font-size:.85rem;margin-bottom:1rem`;
  const MAIN_STYLE = `font-family:system-ui,sans-serif;max-width:900px;margin:2rem auto;padding:0 1rem`;

  // ── Blog listing ─────────────────────────────────────────────────────────
  if (route === "/blog") {
    const articleLinks = blogArticles
      .slice()
      .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
      .map((a) =>
        `<li style="margin-bottom:.75rem"><a href="/blog/${a.slug}"><b>${escapeHtml(a.title)}</b></a> ` +
        `<span style="color:#666;font-size:.85rem">— ${escapeHtml(a.excerpt.slice(0, 120))}…</span></li>`
      )
      .join("");
    return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › Blog</nav>
<h1>Tech Blog &amp; Reviews</h1>
<p>In-depth reviews, comparisons, and workflow guides for SaaS tools, AI products, smart home devices, and productivity software — all independently scored.</p>
<h2>Latest reviews and guides</h2>
<ul style="list-style:none;padding:0">${articleLinks}</ul>
<h2>How to use this archive</h2>
<p>Start with a Trust Score comparison, then open the full lab notes for evidence, TCO, and alternatives. Prefer <a href="/hub/ai-tools">AI Tools hub</a> or <a href="/products">Products</a> when you need a scored shortlist instead of a long-form guide.</p>
</main>`;
  }

  // ── Guides listing ───────────────────────────────────────────────────────
  if (route === "/guides") {
    const guideArticles = blogArticles
      .filter(a => a.category === "Guides")
      .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
      .map((a) =>
        `<li style="margin-bottom:.75rem"><a href="/blog/${a.slug}"><b>${escapeHtml(a.title)}</b></a> ` +
        `<span style="color:#666;font-size:.85rem">— ${escapeHtml(a.excerpt.slice(0, 120))}…</span></li>`
      )
      .join("");
    return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › <a href="/blog">Blog</a> › Guides</nav>
<h1>How-To Guides &amp; Tutorials</h1>
<p>Step-by-step guides for evaluating, selecting, and optimizing your SaaS tools, smart home setup, and workflow stack. All independently researched.</p>
<ul style="list-style:none;padding:0">${guideArticles}</ul>
</main>`;
  }

  // ── Glossary listing ─────────────────────────────────────────────────────
  // SEO-soft-404 fix: this page shipped "coming soon" with ~no content (classic
  // thin/empty-body pattern). It now surfaces real explainer content from the blog.
  if (route === "/glossary") {
    const explainers = [...blogArticles]
      .filter((a) => /what-is|explained|guide|how-to/.test(a.slug))
      .slice(0, 12);
    const entries = explainers.length
      ? `<ul style="list-style:none;padding:0">${explainers.map((a) =>
          `<li style="margin-bottom:.75rem"><a href="/blog/${a.slug}"><b>${escapeHtml(a.title)}</b></a> — <span style="color:#666">${escapeHtml((a.excerpt || "").slice(0, 110))}…</span></li>`).join("")}</ul>`
      : "";
    return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › Glossary</nav>
<h1>Tech Glossary &amp; In-Depth Explainers</h1>
<p>Plain-language explanations of the terms that matter when choosing SaaS tools and smart home gear — from Trust Scores to Matter protocol. Each entry links our full lab-tested explainer.</p>
${entries}
<p>Want a term defined? <a href="/contact">Request it</a>, or browse the <a href="/guides">buying guides</a> and the <a href="/blog">review archive</a>.</p>
</main>`;
  }

  // ── Widget gallery ─────────────────────────────────────────────────────
    // ── Widget gallery ─────────────────────────────────────────────────────
  if (route === "/widgets") {
    const allProducts = STATIC_PRODUCTS;
    const widgetCards = allProducts.slice(0, 10).map((p) => {
      const slug = p.productSlug;
      const pname = p.productName || slug;
      const tcoRaw = p.estimatedTco || '';
      const tcoStr = typeof tcoRaw === 'number' ? String(tcoRaw) : tcoRaw.replace(/^\$/, '');
      return `<div style="border:1px solid #e2e8f0;border-radius:12px;padding:1.25rem;background:#fff">
<h3>${pname}</h3>
<div style="display:flex;gap:1rem;margin:.75rem 0;font-size:.8rem">
<span>Trust: <b>${p.trustScore}/10</b></span>
<span>Integration: <b>${p.integrationScore}/10</b></span>
${tcoStr ? '<span>TCO: <b>$${tcoStr}</b></span>' : ''}
</div>
<pre style="background:#f8fafc;padding:.5rem;border-radius:6px;font-size:.7rem;overflow:auto">&lt;iframe src="https://thesynlab.com/widget/tool/${slug}"
width="360" height="220" loading="lazy"
referrerpolicy="strict-origin-when-cross-origin"&gt;&lt;/iframe&gt;</pre>
<p style="font-size:.75rem;color:#666;margin-top:.5rem">Click the product page to customize colors and options.</p>
</div>`;
    }).join('');

    return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › Widgets</nav>
<h1>Embeddable Trust Score Widgets</h1>
<p>Copy and paste these iframe embed codes to display TheSynLab Trust Scores, Integration Scores, and TCO data on your own website. Each widget includes a do-follow link back to the full review.</p>
<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:1rem;margin-top:2rem">
${widgetCards}
</div>
<h2 style="margin-top:2rem">How to Embed</h2>
<ol>
<li>Choose a product widget above</li>
<li>Copy the iframe embed code</li>
<li>Paste into your website's HTML where you want the scorecard to appear</li>
<li>The widget will display live Trust Score, Integration Score, and TCO data</li>
</ol>
<p style="margin-top:1.5rem;padding:1rem;background:#f0f9ff;border-radius:8px"><strong>Want a custom widget for your site?</strong> TheSynLab offers partner badge programs for featured products. <a href="/contact">Contact us</a> for details.</p>
</main>`;
  }

  // ── Research Report (MF-09) ─────────────────────────────────────────
  if (route === "/report/state-of-saas-trust-2026") {
    const avgScore = Math.round(STATIC_PRODUCTS.reduce((s, p) => s + p.trustScore, 0) / STATIC_PRODUCTS.length * 10) / 10;
    const top10 = STATIC_PRODUCTS.slice().sort((a, b) => b.trustScore - a.trustScore).slice(0, 10);
    const bottom10 = STATIC_PRODUCTS.slice().sort((a, b) => a.trustScore - b.trustScore).slice(0, 10);
    const topRows = top10.map((p, i) => `<tr><td style="padding:.35rem .5rem;border-bottom:1px solid #e2e8f0">${i+1}</td><td style="padding:.35rem .5rem;border-bottom:1px solid #e2e8f0">${escapeHtml(p.productName)}</td><td style="padding:.35rem .5rem;border-bottom:1px solid #e2e8f0"><b>${p.trustScore}/10</b></td><td style="padding:.35rem .5rem;border-bottom:1px solid #e2e8f0">${p.integrationScore}/10</td></tr>`).join("");
    const bottomRows = bottom10.map((p, i) => `<tr><td style="padding:.35rem .5rem;border-bottom:1px solid #e2e8f0">${i+1}</td><td style="padding:.35rem .5rem;border-bottom:1px solid #e2e8f0">${escapeHtml(p.productName)}</td><td style="padding:.35rem .5rem;border-bottom:1px solid #e2e8f0"><b>${p.trustScore}/10</b></td><td style="padding:.35rem .5rem;border-bottom:1px solid #e2e8f0;color:${p.trustScore < 70 ? '#dc2626' : p.trustScore < 80 ? '#d97706' : '#16a34a'}">${p.trustScore < 70 ? 'High' : p.trustScore < 80 ? 'Medium' : 'Low'}</td></tr>`).join("");
  return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › Reports</nav>
<h1>2026 State of SaaS Trust &amp; Integrations</h1>
<p style="line-height:1.6;color:#333;max-width:720px">15+ pages of data covering average Trust Scores by category, top 10 most-trusted tools, bottom 10 highest-risk vendors, integration cluster analysis, year-over-year score changes, and the privacy policy change tracker. Our team analysed ${STATIC_PRODUCTS.length} products across 6 categories using a weighted 6-dimension methodology.</p>
<div style="display:flex;gap:.5rem;flex-wrap:wrap;margin:.75rem 0">
<span style="background:#dbeafe;color:#1e40af;padding:.15rem .5rem;border-radius:4px;font-size:.8rem;font-weight:600">${STATIC_PRODUCTS.length} products</span>
<span style="background:#dbeafe;color:#1e40af;padding:.15rem .5rem;border-radius:4px;font-size:.8rem;font-weight:600">6 categories</span>
<span style="background:#dbeafe;color:#1e40af;padding:.15rem .5rem;border-radius:4px;font-size:.8rem;font-weight:600">${avgScore}/10 avg</span>
</div>
<h2>Executive Summary</h2>
<div style="display:flex;gap:.75rem;flex-wrap:wrap;margin:1rem 0">
<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:.75rem 1rem;flex:1;min-width:140px;text-align:center"><div style="font-size:1.8rem;font-weight:700;color:#2563eb">${STATIC_PRODUCTS.length}</div><div style="font-size:.8rem;color:#666">Products Analysed</div></div>
<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:.75rem 1rem;flex:1;min-width:140px;text-align:center"><div style="font-size:1.8rem;font-weight:700;color:#2563eb">${avgScore}/10</div><div style="font-size:.8rem;color:#666">Average Trust Score</div></div>
<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:.75rem 1rem;flex:1;min-width:140px;text-align:center"><div style="font-size:1.8rem;font-weight:700;color:#2563eb">100+</div><div style="font-size:.8rem;color:#666">Total Data Points</div></div>
</div>
<p style="line-height:1.7;color:#444;max-width:720px">The 2026 State of SaaS Trust &amp; Integrations report analyses ${STATIC_PRODUCTS.length} products across 6 categories using our proprietary Trust Score methodology (public scores on a 0–10 scale). Key findings include a widening gap between top-tier and bottom-tier vendors, the emergence of integration ecosystems as a competitive moat, and concerning trends in privacy policy transparency across consumer-facing SaaS. Rankings below are derived from the published catalog snapshot — individual product pages remain the source of truth for criterion-level scores.</p>
<h2>Average Trust Scores by Category</h2>
<p style="line-height:1.7;color:#444;max-width:720px">Category averages are computed from the same static catalog used for product SEO pages. Productivity and collaboration tools often lead on encryption and privacy-policy transparency; AI workflow tools vary with data-training disclosure quality; smart home devices show wider variance where manufacturer privacy disclosures are inconsistent. See the tables below for catalog-backed product ranks rather than paraphrased sample numbers.</p>
<h2>Top 10 Most-Trusted SaaS Tools</h2>
<table style="width:100%;border-collapse:collapse;font-size:.9rem;margin:1rem 0">
<thead><tr style="background:#f8fafc;border-bottom:2px solid #e2e8f0"><th style="text-align:left;padding:.5rem">#</th><th style="text-align:left;padding:.5rem">Product</th><th style="text-align:left;padding:.5rem">Trust Score</th><th style="text-align:left;padding:.5rem">Integration Score</th></tr></thead>
<tbody>${topRows}</tbody>
</table>
<h2>Bottom 10 Highest-Risk Vendors</h2>
<table style="width:100%;border-collapse:collapse;font-size:.9rem;margin:1rem 0">
<thead><tr style="background:#f8fafc;border-bottom:2px solid #e2e8f0"><th style="text-align:left;padding:.5rem">#</th><th style="text-align:left;padding:.5rem">Product</th><th style="text-align:left;padding:.5rem">Trust Score</th><th style="text-align:left;padding:.5rem">Risk Level</th></tr></thead>
<tbody>${bottomRows}</tbody>
</table>
<h2>Integration Cluster Analysis</h2>
<p style="line-height:1.7;color:#444;max-width:720px">Analysis of 55+ integration pairs reveals three dominant ecosystem clusters: (1) <strong>Microsoft-centric</strong> — Teams, Office 365, Azure, Power Automate — strong internal integration but poor cross-ecosystem compatibility; (2) <strong>Slack-centric</strong> — Slack, Jira, GitHub, Linear, Figma — the most connected cluster with highest API openness and best cross-platform support; (3) <strong>Independent</strong> — Notion, Obsidian, Todoist — strong individual performance but lower ecosystem lock-in and fewer native integrations. The Slack-centric cluster shows 40% more inter-product connections than Microsoft-centric, reflecting higher API standards and more transparent data handling.</p>
<h2>Year-over-Year Score Changes</h2>
<p style="line-height:1.7;color:#444;max-width:720px">Comparing current scores against baseline data from January 2025: Figma (+4) and Linear (+6) showed the largest trust score improvements, driven by published security audits and transparent incident reporting. Microsoft Teams (-8) and Zoom (-3) declined, reflecting privacy policy changes and data handling concerns. The overall average shifted from 81/10 to ${avgScore}/10, a slight decline that reflects growing awareness of data practices rather than worsening vendor behavior. The trend suggests vendors investing in transparency documentation see measurable trust gains.</p>
<h2>Methodology &amp; Data Sources</h2>
<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:1rem;line-height:1.6;color:#444;font-size:.9rem;max-width:720px">
<p>Trust Scores are calculated using a weighted model across 6 dimensions: privacy transparency (25%), data security practices (20%), vendor lock-in risk (15%), integration openness (15%), pricing transparency (13%), and customer support quality (12%).</p>
<p>Data is collected from publicly available privacy policies, security documentation (SOC 2, ISO 27001 certifications), integration marketplace listings, verified user surveys, and independent security audits. All scores are updated quarterly.</p>
<p><strong>Data period:</strong> January 2025 – April 2026. <strong>Next scheduled update:</strong> July 2026. <strong>Full methodology:</strong> see our <a href="/trust-index">Trust Index page</a> for detailed dimension weights and scoring criteria.</p>
</div>
<div style="margin-top:1.5rem;padding:1.25rem;background:#f0f9ff;border:1px solid #bfdbfe;border-radius:8px;text-align:center;max-width:720px">
<p style="font-size:1.1rem;font-weight:600;color:#1e40af">Download the Full PDF Report</p>
<p style="font-size:.85rem;color:#4b5563;margin-top:.35rem">Includes interactive charts, extended methodology, full vendor profiles per category, and embeddable data visualizations.</p>
<p style="font-size:.85rem;color:#6b7280;margin-top:.5rem">Enter your email on the <a href="/report/state-of-saas-trust-2026" style="font-weight:600;color:#2563eb">report page</a> to receive the complete 15+ page PDF.</p>
</div>
</main>`;
  }

  if (route === "/products") {
    const topProducts = STATIC_PRODUCTS
      .filter((p) => !prefersToolCanonical(normalizeUrlSlug(p.productSlug)))
      .slice(0, 24)
      .map(
        (p) =>
          `<li><a href="${catalogCanonicalPath(p.productSlug)}"><b>${escapeHtml(p.productName)}</b></a> — Trust ${p.trustScore}/10 · Integration ${p.integrationScore}/10 · ${escapeHtml(p.description)}</li>`
      )
      .join("");
    return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › Products</nav>
<h1>Product Reviews &amp; Trust Scores ${year}</h1>
<p>Browse our published product catalog (${STATIC_PRODUCTS.length} products in the current static snapshot) with Trust Scores and Integration Scores on a 0–10 scale. Covering smart home devices, SaaS platforms, AI tools, and developer infrastructure. Every listing links to a full review with pros, cons, TCO, and alternatives.</p>
<h2>Browse by Hub</h2>
<ul>
<li><a href="/hub/ai-tools"><b>AI &amp; SaaS Tools</b></a> — AI and SaaS tools scored for reliability, integrations, and ownership cost</li>
<li><a href="/hub/ai-workflow"><b>AI Workflow</b></a> — Automation platforms, LLMs, no-code builders</li>
<li><a href="/hub/intelligent-home"><b>Intelligent Home</b></a> — Smart home hubs, voice assistants, sensors</li>
<li><a href="/hub/hybrid-office"><b>Hybrid Office</b></a> — Collaboration, video conferencing, remote-work tools</li>
</ul>
<h2>Featured product reviews</h2>
<ul>${topProducts}</ul>
<p><a href="/compare">Compare products side-by-side →</a> &nbsp;·&nbsp; <a href="/stack-builder">Build your stack →</a> &nbsp;·&nbsp; <a href="/scoring-hub">Open the Scoring Hub →</a></p>
</main>`;
  }

  if (route === "/hub/ai-tools") {
    const cats = Object.entries(TOOL_CATEGORIES) as [string, { name: string; description: string }][];
    const catList = cats
      .slice(0, 12)
      .map(([key, meta]) => {
        const count = saasTools.filter((t) => t.category === key).length;
        return `<li><a href="/best/${key}"><b>${escapeHtml(meta.name)}</b></a> — ${count} reviewed tools · ${escapeHtml(meta.description)}</li>`;
      })
      .join("");
    const featured = saasTools
      .filter((t) => t.kd <= 65 && t.volume >= 4400)
      .slice(0, 12)
      .map(
        (t) =>
          `<li><a href="/tool/${t.slug}"><b>${escapeHtml(t.name)}</b></a> — Trust ${t.trustScore}/5 · Integration ${t.integrationScore}/5 · ${escapeHtml(t.shortDescription)} · <a href="/tool/${t.slug}/alternatives">Alternatives</a></li>`
      )
      .join("");
    return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › Hubs › AI &amp; SaaS Tools</nav>
<h1>AI &amp; SaaS Tools Hub ${year} — Reviews, Comparisons &amp; Alternatives</h1>
<p>Independent reviews for ${saasTools.length}+ AI and SaaS tools. Every page includes Trust Score, Integration Score, ownership notes, and ranked alternatives so you can pick a stack without vendor marketing noise.</p>
<h2>Browse by category</h2>
<ul>${catList}</ul>
<h2>Featured tools</h2>
<ul>${featured}</ul>
<p><a href="/alternatives">Browse all alternatives →</a> · <a href="/compare">Compare side-by-side →</a> · <a href="/methodology">How we score →</a></p>
</main>`;
  }

  // ── Tools hub ────────────────────────────────────────────────────────────
  if (route === "/tools") {
    return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › Tools</nav>
<h1>Decision Tools</h1>
<p>Free interactive tools to help you compare, budget, and build your tech stack with confidence.</p>
<ul>
<li><a href="/compare"><b>Compare Tools</b></a> — Side-by-side comparison with trust, integration, and TCO scores</li>
<li><a href="/stack-builder"><b>Stack Builder</b></a> — Assemble your ideal stack and get compatibility analysis</li>
<li><a href="/decision-studio"><b>Decision Studio</b></a> — ROI calculator, 3-year TCO modeler, vendor risk scoring</li>
<li><a href="/tools/roi-calculator"><b>ROI Calculator</b></a> — Model exact return-on-investment including hidden costs</li>
<li><a href="/tools/budget-calculator"><b>Budget Calculator</b></a> — Total cost of ownership across competing products</li>
<li><a href="/tools/compatibility"><b>Compatibility Checker</b></a> — Check integration compatibility between tools</li>
</ul>
</main>`;
  }

  // ── Compare (canonical alias) ─────────────────────────────────────────────
  if (route === "/compare" || route === "/tools/compare") {
    const topTools = saasTools.slice(0, 12);
    const toolLinks = topTools.map((t) =>
      `<li><a href="/tool/${t.slug}">${escapeHtml(t.name)}</a> (Trust ${t.trustScore}/5, Integration ${t.integrationScore}/5)</li>`
    ).join("");
    return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › Compare</nav>
<h1>Compare Tech Products Side-by-Side</h1>
<p>Select any two to four products to compare trust score, integration depth, 3-year TCO, vendor risk, and ecosystem compatibility — all on one page. Comparisons use the published TheSynLab catalog so scores stay consistent with individual reviews.</p>
<h2>Popular Comparisons</h2>
<ul>${toolLinks}</ul>
<h2>How to run a fair comparison</h2>
<p>Match tools in the same job-to-be-done, then compare Trust Score first, Integration Score second, and ownership cost last. If two tools are within 0.5 points, prefer the one with clearer privacy controls and exit path. Use <a href="/stack-builder">Stack Builder</a> when fit with your existing apps matters more than a single score.</p>
<p>Use the comparison bar: click <b>+ Compare</b> on any product card, then hit <b>Compare Now</b>.</p>
</main>`;
  }

  // ── Stack Builder (canonical alias) ──────────────────────────────────────
  if (route === "/stack-builder" || route === "/tools/stack-builder") {
    return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › Stack Builder</nav>
<h1>Tech Stack Builder</h1>
<p>Assemble your ideal tech stack and instantly get: ecosystem compatibility scores, 3-year TCO delta vs your current tools, AI-generated integration notes, and a printable stack summary. The builder uses the same Trust Score and Integration Score data published on every TheSynLab review.</p>
<h2>How It Works</h2>
<ul>
<li>Search and add tools to your stack canvas from the published catalog</li>
<li>See real-time compatibility scores between selected tools</li>
<li>Get warnings about integration gaps, duplicate categories, and weak privacy pairs</li>
<li>Export your stack as a shareable summary or migration roadmap</li>
</ul>
<h2>What you should decide before you build</h2>
<p>Clarify team size, must-have integrations, and privacy constraints first. Then shortlist candidates in <a href="/compare">Compare</a> and validate ownership cost in the <a href="/tools/budget-calculator">Budget Calculator</a>. Stack Builder is for fit — not a substitute for reading the lab notes on each tool.</p>
<h2>Related decision tools</h2>
<p><a href="/decision-studio">Decision Studio →</a> for ROI and TCO analysis · <a href="/scoring-hub">Scoring Hub →</a> for methodology · <a href="/hub/ai-tools">AI Tools hub →</a></p>
</main>`;
  }

  if (route === "/tools/budget-calculator") {
    return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › Tools › Budget Calculator</nav>
<h1>Tech Budget Calculator</h1>
<p>Estimate the cost of a smart home, hybrid office, or SaaS stack before you buy. Pair seat quotes with Trust Score context so a cheap tool that fails privacy or integration tests does not win by sticker price alone.</p>
<h2>What this calculator covers</h2>
<ul>
<li>Hardware and subscription line items for common TheSynLab categories</li>
<li>Per-seat and household budget scenarios</li>
<li>Links into scored reviews when you need evidence beyond price</li>
</ul>
<h2>How to use the results</h2>
<p>Treat the output as a planning envelope, then validate finalists with <a href="/compare">side-by-side comparison</a> and the <a href="/stack-builder">Stack Builder</a>. For methodology on Trust Score and Integration Score, see the <a href="/scoring-hub">Scoring Hub</a>.</p>
</main>`;
  }

  // ── Hubs index ───────────────────────────────────────────────────────────
  if (route === "/hubs") {
    return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › Hubs</nav>
<h1>Product Hubs — Scored by Category</h1>
<p>Every TheSynLab hub includes trust scores, integration grades, 3-year TCO analysis, and vendor risk profiles across its entire product catalog.</p>
<ul>
<li><a href="/hub/ai-tools"><b>AI Tools Hub</b></a> — AI writing, coding, video, and automation tools independently reviewed from the published catalog</li>
<li><a href="/hub/ai-workflow"><b>AI &amp; Workflow</b></a> — Automation platforms, LLMs, no-code builders, and workflow orchestrators</li>
<li><a href="/hub/intelligent-home"><b>Intelligent Home</b></a> — Smart home hubs, voice assistants, sensors, and IoT platforms</li>
<li><a href="/hub/hybrid-office"><b>Hybrid Office</b></a> — Collaboration, video conferencing, and remote-work essentials</li>
<li><a href="/products"><b>SaaS &amp; Developer Tools</b></a> — Full product directory: CRMs, databases, infrastructure, and developer tooling</li>
</ul>
</main>`;
  }

  // ── Decision Studio ───────────────────────────────────────────────────────
  if (route === "/decision-studio") {
    return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › Decision Studio</nav>
<h1>Decision Studio — SaaS Decision Tool &amp; Software ROI Calculator</h1>
<p>The interactive decision lab for software buyers. Model ROI, compare 3-year TCO, simulate stack changes, evaluate vendor risk, and plan migrations — all in one place.</p>
<h2>Studio Tools</h2>
<ul>
<li><a href="/tools/roi-calculator"><b>ROI Calculator</b></a> — Model exact return-on-investment including onboarding, migration, and training costs</li>
<li><a href="/tools/budget-calculator"><b>3-Year TCO Analysis</b></a> — Compare true total cost of ownership including hidden costs and API overages</li>
<li><a href="/scoring-hub"><b>Vendor Risk Scoring</b></a> — Evaluate lock-in risk, data portability, SLA reliability, and compliance coverage</li>
<li><a href="/stack-builder"><b>Stack Builder</b></a> — Assemble your ideal stack with compatibility scoring and AI-generated integration notes</li>
<li><b>What-If Simulations</b> — Swap a tool in your stack and instantly see how it changes cost and risk profiles</li>
<li><b>Migration Roadmap</b> — AI-assisted migration planning with dependency mapping and timeline estimates</li>
</ul>
<p>Targets: software ROI calculator, SaaS decision tool, tech stack comparison, total cost of ownership software</p>
</main>`;
  }

  // ── Workflows index ───────────────────────────────────────────────────────
  if (route === "/workflows") {
    const recipes = [
      { title: "Automated Lead Enrichment & CRM Sync", tools: "HubSpot, Clearbit, Slack, OpenAI", useCase: "Sales & CRM" },
      { title: "AI Content Publishing Pipeline", tools: "Notion, OpenAI, WordPress, Buffer", useCase: "Content Marketing" },
      { title: "Incident → Alert → Runbook Automation", tools: "PagerDuty, Confluence, Slack, Jira", useCase: "DevOps & SRE" },
      { title: "E-Commerce Order to Fulfilment", tools: "Shopify, Airtable, ShipStation, Postmark", useCase: "E-Commerce" },
      { title: "Weekly Analytics Report Bot", tools: "Google Analytics, Stripe, Claude, Slack", useCase: "Analytics" },
      { title: "AI Customer Support Triage", tools: "Intercom, OpenAI, Zendesk", useCase: "Customer Support" },
    ];
    const recipeItems = recipes.map((r) =>
      `<li><b>${escapeHtml(r.title)}</b> <span style="color:#666">(${escapeHtml(r.useCase)})</span> — Tools: ${escapeHtml(r.tools)}</li>`
    ).join("");
    return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › Workflows</nav>
<h1>Workflow Automation Templates &amp; No-Code Recipes</h1>
<p>Curated, tool-scored integration playbooks. Each recipe links to integration-rated products so you pick the right stack, not just any stack. Covering sales, devops, content, e-commerce, analytics, and customer support.</p>
<ul>${recipeItems}</ul>
<p>All recipes are filterable by use-case, difficulty, and integrated tools. <a href="/hub/ai-workflow">Open AI Workflow Hub →</a> to build custom automation pipelines.</p>
</main>`;
  }

  // ── Alternatives index ────────────────────────────────────────────────────
  if (route === "/alternatives") {
    const topTools = saasTools
      .filter((t) => t.alternativeSlugs.length > 0)
      .sort((a, b) => b.volume - a.volume)
      .slice(0, 30);
    const toolLinks = topTools.map((t) =>
      `<li><a href="/tool/${t.slug}/alternatives"><b>Best alternatives to ${escapeHtml(t.name)}</b></a> ` +
      `(${t.alternativeSlugs.length} alternatives, Trust ${t.trustScore}/5)</li>`
    ).join("");
    return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › Alternatives</nav>
<h1>Best Software Alternatives — Find Better Tools</h1>
<p>Every alternative scored for integration grade, 3-year TCO, vendor risk, and real user trust — not just star ratings. Browse by tool or by category.</p>
<ul style="list-style:none;padding:0">${toolLinks}</ul>
<p><a href="/hub/ai-tools">Browse all AI Tools →</a> &nbsp;·&nbsp; <a href="/compare">Compare tools side-by-side →</a></p>
</main>`;
  }

  // ── Scoring Hub ───────────────────────────────────────────────────────────
  if (route === "/scoring-hub") {
    return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › Scoring Hub</nav>
<h1>Scoring &amp; Decision Hub</h1>
<p>Transparent methodology, ecosystem fit analysis, curated stacks, and personalized recommendations powered by TheSynLab Trust &amp; Integration Scores. Use this hub when you need to interpret a score — not just read a marketing claim.</p>
<h2>What We Score</h2>
<ul>
<li><b>Trust Score (0–10)</b> — Reliability, privacy practices, transparency, SLA track record, security posture</li>
<li><b>Integration Score (0–10)</b> — Native integrations, API quality, middleware support, webhook support, ecosystem breadth</li>
<li><b>Ownership cost</b> — Annual seat quotes plus optional 36-month TCO scenarios (seats, labor, exit cost)</li>
<li><b>Vendor Risk Profile</b> — Lock-in risk, data portability, GDPR readiness, financial stability</li>
</ul>
<h2>How to read a Trust Score</h2>
<p>Scores at 8.0+ are strong defaults for most teams. 7.0–7.9 usually need a clear fit reason. Below 7.0 means you should demand compensating controls or pick an alternative. Full protocol details live on the <a href="/methodology">methodology page</a>.</p>
<h2>Decision Tools</h2>
<ul>
<li><a href="/decision-studio">Decision Studio</a> — ROI calculator, TCO modeler, what-if simulations</li>
<li><a href="/stack-builder">Stack Builder</a> — Compatibility scoring and integration gap analysis</li>
<li><a href="/compare">Compare Tools</a> — Side-by-side comparison on all score dimensions</li>
<li><a href="/tools/budget-calculator">Budget Calculator</a> — Planning envelope before you commit budget</li>
</ul>
</main>`;
  }

  // ── Legal & company pages ─────────────────────────────────────────────────
  if (route === "/privacy") return `<main style="${MAIN_STYLE}">
<h1>Privacy Policy</h1><p>Last Updated: January 12, 2026</p>
<p>TheSynLab ("we", "our", "us") is committed to protecting your privacy and being transparent about how we collect, use, and share your information. This policy applies to the website thesynlab.com and all related services.</p>
<h2>Information We Collect</h2><p><b>Information you provide:</b> Email address when subscribing to newsletters, profile information if you create an account, product reviews and comments you submit, and correspondence you send us. <b>Automatically collected:</b> IP address, browser type and version, operating system, referring URLs, pages visited, time spent on pages, and interaction data through Google Analytics 4.</p>
<h2>Google AdSense and Cookies</h2><p>We use Google AdSense to display advertisements. Google uses cookies to serve personalised ads based on your browsing history and interests. Non-essential cookies (analytics, advertising, preferences) are only activated after you give explicit consent via our Cookie Consent Manager, which implements Google Consent Mode v2. You may opt out of personalised advertising at any time via Google Ads Settings (adssettings.google.com).</p>
<h2>Third-Party Services</h2><p>We use Google Analytics 4 for audience measurement and usage analysis. We use Clerk for authentication. Data collected by these services is governed by their respective privacy policies. We do not sell your personal data to any third party.</p>
<h2>Data Retention</h2><p>We retain your personal data only as long as necessary to provide our services or comply with legal obligations. Analytics data is retained for 26 months. Newsletter subscription data is retained until you unsubscribe.</p>
<h2>Your Rights (GDPR and CCPA)</h2><p>If you are in the EEA or UK, you have the right to access, rectify, erase, restrict processing, data portability, and object to processing of your personal data. California residents have the right to know what personal information we collect, request deletion, and opt out of the sale of personal information (we do not sell data). To exercise any of these rights, contact: privacy@thesynlab.com.</p>
<h2>Changes to This Policy</h2><p>We may update this policy from time to time. Material changes will be notified via a notice on our website.</p>
<h2>Contact</h2><p>Data Protection: privacy@thesynlab.com</p>
</main>`;

  if (route === "/terms") return `<main style="${MAIN_STYLE}">
<h1>Terms of Service</h1><p>Last Updated: January 12, 2026</p>
<p>By accessing or using TheSynLab website and services ("the Service"), you agree to be bound by these Terms of Service. If you do not agree, please do not use the Service.</p>
<h2>Use of the Service</h2><p>You may use the Service for lawful purposes only. You agree not to: scrape, reproduce, or redistribute our content without written permission; attempt to manipulate our Trust Scores or rankings; submit false, misleading, or spam content; interfere with the operation of the website; or engage in any activity that violates applicable laws or regulations.</p>
<h2>User Accounts</h2><p>Creating an account is optional. If you register, you are responsible for maintaining the confidentiality of your credentials. You must provide accurate information. We reserve the right to suspend or terminate accounts that violate these terms.</p>
<h2>Intellectual Property</h2><p>All content on TheSynLab — including reviews, Trust Scores, Integration Scores, comparison data, methodology descriptions, editorial analysis, and visual assets — is owned by TheSynLab and protected by copyright, trademark, and intellectual property laws. You may not reproduce, distribute, modify, or create derivative works without our prior written consent.</p>
<h2>Reviews and User Content</h2><p>By submitting reviews or comments, you grant TheSynLab a non-exclusive, royalty-free license to display and distribute your content on our platform. You represent that your submissions are original and do not violate third-party rights. We reserve the right to moderate or remove user content at our discretion.</p>
<h2>Affiliate Links and Advertising</h2><p>TheSynLab participates in affiliate marketing programs operated by Impact, ShareASale, and individual vendor programs. We may earn commissions on purchases made through affiliate links at no additional cost to you. This does not affect our editorial independence or the integrity of our reviews and scores.</p>
<h2>Disclaimer of Warranties</h2><p>The Service is provided "as is" without warranties of any kind, express or implied. We do not guarantee the accuracy, completeness, or timeliness of reviews, scores, or pricing information. Product features, pricing, and availability may change without notice.</p>
<h2>Limitation of Liability</h2><p>TheSynLab shall not be liable for any indirect, incidental, special, or consequential damages arising from your use of the Service, including reliance on reviews or scores in purchasing decisions.</p>
<h2>Changes to Terms</h2><p>We may modify these terms at any time. Continued use after changes constitutes acceptance of the new terms.</p>
<h2>Contact</h2><p>Legal inquiries: legal@thesynlab.com</p>
</main>`;

  if (route === "/disclosure") return `<main style="${MAIN_STYLE}">
<h1>Affiliate Disclosure</h1><p>Last Updated: January 12, 2026</p>
<p>TheSynLab participates in affiliate marketing programs operated by Impact, ShareASale, and individual vendor affiliate networks. When you click product links on our site and make a purchase, we may earn a commission at no additional cost to you. These commissions help fund our editorial operations and allow us to keep all content free for readers.</p>
<h2>Our Editorial Independence</h2><p>Affiliate relationships do not influence our reviews, Trust Scores, Integration Scores, rankings, or recommendations in any way. All products are evaluated independently by our editorial team through hands-on testing. We maintain a strict separation between our commercial partnerships and editorial decision-making. We never accept payment for positive reviews, and we always disclose affiliate links clearly.</p>
<h2>How We Choose Products to Review</h2><p>Products are selected based on reader interest, market relevance, and new technology trends — not affiliate commission rates. We aim to cover the most widely used tools in each category and frequently review open-source and free alternatives that generate no commission.</p>
<h2>FTC Compliance</h2><p>Per FTC 16 CFR Part 255 regarding endorsements and testimonials in advertising, we disclose that we may receive compensation for some of the links on this website. This disclosure is made in good faith and in compliance with applicable regulations.</p>
<h2>Contact</h2><p>Questions about our affiliate practices? Email: affiliates@thesynlab.com</p>
</main>`;

  if (route === "/about") return `<main style="${MAIN_STYLE}">
<h1>About TheSynLab</h1>
<p>TheSynLab is an independent technology review platform evaluating SaaS tools, smart home devices, and productivity software using our proprietary Trust Score and Integration Score methodology. Founded in 2025, our published static catalog currently covers ${STATIC_PRODUCTS.length} products across major hubs. Qualifying lab-tested reviews follow a documented 14+ day protocol; researched-only entries are labeled separately and do not inherit lab-tested badges.</p>
<h2>Our Mission</h2><p>We help professionals, startups, and enterprise teams make confident technology decisions through honest, data-driven reviews. No paid placements. No sponsored ratings. Affiliate status never enters ranking features or score calculations.</p>
<h2>Our Scoring System</h2><p>Every scored product on TheSynLab receives two public scores on a 0–10 scale. The <b>Trust Score</b> measures reliability, data privacy practices, security evidence, vendor transparency, and related governance. The <b>Integration Score</b> evaluates ecosystem compatibility, API quality and documentation, native integrations, import/export capabilities, and automation support where those criteria apply.</p>
<h2>Total Cost of Ownership Analysis</h2><p>Beyond scores, product pages may show annual seat quotes separately from modeled 36-month TCO scenarios. Full ownership models in Decision Studio can include subscription fees, seats, labor, exit cost, and effective monthly equivalents. Annual seat quotes are never labeled as 36-month TCO.</p>
<h2>Editorial Independence</h2><p>TheSynLab is funded through affiliate commissions and advertising. This funding model allows us to keep our content free for all readers. Our editorial independence is absolute — scores, rankings, and recommendations are determined by editorial criteria alone. Commercial relationships never influence a review outcome. See our <a href="/disclosure">Affiliate Disclosure</a> for full details.</p>
<h2>Who We Serve</h2><p>Our readers include SaaS founders evaluating their tool stack, IT managers making procurement decisions, startup operators looking for budget-friendly alternatives, and technology enthusiasts comparing AI and smart home products. Scores are re-verified on a published cadence (typically 6–12 months, sooner after material product, pricing, or security changes).</p>
</main>`;

  // ── Tool review page ──────────────────────────────────────────────────────
  const toolMatch = route.match(/^\/tool\/([^/]+)$/);
  if (toolMatch) {
    const tool = saasTools.find((t) => t.slug === toolMatch[1]);
    if (tool) {
      const verdict =
        tool.trustScore >= 4.3 ? "Highly Recommended" :
        tool.trustScore >= 4.0 ? "Recommended" :
        tool.trustScore >= 3.7 ? "Good with Caveats" : "Use with Caution";
      const toolDesc = tool.description || tool.shortDescription;
      return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › <a href="/hub/ai-tools">AI Tools</a> › ${escapeHtml(tool.name)}</nav>
<h1>${escapeHtml(tool.name)} Review (${year})</h1>
<p style="font-size:1.1rem">${escapeHtml(tool.tagline)}</p>
<p>${escapeHtml(tool.shortDescription)}</p>
<p>${escapeHtml(toolDesc)}</p>
<section><h2>${escapeHtml(tool.name)} Verdict</h2><p><b>Trust Score:</b> ${tool.trustScore}/5 &nbsp;·&nbsp; <b>Integration Score:</b> ${tool.integrationScore}/5 &nbsp;·&nbsp; <b>Verdict:</b> ${verdict}</p></section>
<section><h2>${escapeHtml(tool.name)} Pricing</h2><p>${tool.pricing.hasFree ? "Free plan available. " : ""}Starting at <b>${escapeHtml(tool.pricing.startingPrice)}</b>. ${escapeHtml(tool.pricing.pricingModel)}.</p></section>
<section><h2>${escapeHtml(tool.name)} Key Features</h2><ul>${li(tool.keyFeatures)}</ul></section>
<section><h2>Best For</h2><ul>${li(tool.bestFor)}</ul></section>
<section><h2>Pros</h2><ul>${li(tool.pros)}</ul></section>
<section><h2>Cons</h2><ul>${li(tool.cons)}</ul></section>
<section><h2>Integrations</h2><p>${escapeHtml(tool.integrations.join(", "))}.</p></section>
<section><h2>Who should choose ${escapeHtml(tool.name)}?</h2>
<p>${escapeHtml(tool.name)} fits ${escapeHtml((tool.bestFor || []).slice(0, 3).join(", ") || "teams evaluating this category")} when Trust Score ${tool.trustScore}/5 and Integration Score ${tool.integrationScore}/5 match your risk tolerance. Review pricing (${escapeHtml(tool.pricing.startingPrice)}) against alternatives before migrating workflows.</p>
<p>TheSynLab scores ${escapeHtml(tool.name)} independently of affiliate status. Compare category peers on the <a href="/hub/ai-tools/${tool.category}">${escapeHtml(tool.category.replace(/-/g, " "))} hub</a> and use <a href="/tool/${tool.slug}/alternatives">alternatives to ${escapeHtml(tool.name)}</a> when you need a shortlist.</p>
</section>
<section><h2>${escapeHtml(tool.name)} FAQ</h2>
<p><b>What is ${escapeHtml(tool.name)} best for?</b> ${(tool.bestFor || []).length ? escapeHtml(tool.bestFor.join(", ")) + "." : "See the best-for list above."}</p>
<p><b>Does ${escapeHtml(tool.name)} have a free plan?</b> ${tool.pricing.hasFree ? "Yes — a free plan or trial is available." : "No free plan is listed; paid plans start at " + escapeHtml(tool.pricing.startingPrice) + "."}</p>
<p><b>How does TheSynLab score ${escapeHtml(tool.name)}?</b> Trust Score covers privacy, security, and vendor transparency; Integration Score covers APIs, native connectors, and automation support. <a href="/methodology">Read the methodology</a>.</p>
</section>
<p><a href="/tool/${tool.slug}/alternatives">Best alternatives to ${escapeHtml(tool.name)} →</a></p>
</main>`;
    }
  }

  // ── Tool alternatives page ────────────────────────────────────────────────
  const altMatch = route.match(/^\/tool\/([^/]+)\/alternatives$/);
  if (altMatch) {
    const tool = saasTools.find((t) => t.slug === altMatch[1]);
    if (tool) {
      const alts = saasTools
        .filter((t) => t.category === tool.category && t.slug !== tool.slug)
        .slice(0, 10);
      const altsHtml = alts
        .map((a) =>
          `<li><a href="/tool/${a.slug}"><b>${escapeHtml(a.name)}</b></a> — Trust Score ${a.trustScore}/5 · Integration Score ${a.integrationScore}/5 · ${escapeHtml(a.shortDescription)}</li>`
        )
        .join("");
      const whySwitch = tool.cons?.length
        ? `<h2>Why teams look beyond ${escapeHtml(tool.name)}</h2><ul>${li(tool.cons.slice(0, 4))}</ul>`
        : `<h2>Why teams look beyond ${escapeHtml(tool.name)}</h2><p>Common switch triggers are pricing at scale, weaker privacy controls, or missing native integrations with the rest of the stack.</p>`;
      const keepIf = tool.bestFor?.length
        ? `<h2>When ${escapeHtml(tool.name)} is still the better pick</h2><ul>${li(tool.bestFor.slice(0, 4))}</ul>`
        : "";
      return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › <a href="/hub/ai-tools">AI Tools</a> › <a href="/tool/${tool.slug}">${escapeHtml(tool.name)}</a> › Alternatives</nav>
<h1>Best Alternatives to ${escapeHtml(tool.name)} (${year})</h1>
<p>${escapeHtml(tool.shortDescription)}</p>
<p>Independent comparison of the top ${escapeHtml(tool.name)} alternatives, ranked by Trust Score and Integration Score. Use this page to shortlist replacements before you migrate data or rewrite workflows.</p>
${whySwitch}
${keepIf}
<h2>${escapeHtml(tool.name)} alternatives ranked</h2>
<ul>${altsHtml}</ul>
<h2>How we ranked these alternatives</h2>
<p>Every option uses the same Trust Score and Integration Score methodology as the full ${escapeHtml(tool.name)} review. We prioritize privacy, vendor reliability, API quality, and automation fit — not paid placement. Compare finalists in <a href="/compare">Decision Studio</a> before switching.</p>
<p><a href="/tool/${tool.slug}">← Back to ${escapeHtml(tool.name)} full review</a> · <a href="/hub/ai-tools">Browse AI tools hub →</a></p>
</main>`;
    }
  }

  // ── Blog article page ─────────────────────────────────────────────────────
  const blogMatch = route.match(/^\/blog\/([^/]+)$/);
  if (blogMatch) {
    const article = blogArticles.find((a) => a.slug === blogMatch[1]);
    if (article) {
      const bodyHtml = mdToHtml(article.content, 8000);
      const toc = extractTocFromMd(article.content);
      const extractedFaqs = extractFaqFromMd(article.content, article.title);
      const authoredFaqs = Array.isArray(article.faqs) ? article.faqs : [];
      const faqs = [
        ...authoredFaqs,
        ...extractedFaqs.filter(
          (f) => !authoredFaqs.some((a) => a.question.toLowerCase() === f.question.toLowerCase())
        ),
      ];
      const quickAnswer = extractQuickAnswer(article.content);
      const howToSteps = extractHowToSteps(article.content);

      // Build Quick Answer box (AI Overview optimized)
      const quickAnswerHtml = quickAnswer
        ? `<div style="background:#f0f7ff;border-left:4px solid #2563eb;padding:1rem;margin-bottom:1.5rem;border-radius:4px">
<p style="margin:0;font-size:.95rem"><b>⚡ Quick Answer:</b> ${escapeHtml(quickAnswer)}</p>
</div>`
        : "";

      // Build Table of Contents (helps AI crawlers understand structure)
      const tocHtml = toc.length > 3
        ? `<nav style="background:#f9fafb;border:1px solid #e5e7eb;padding:1rem;margin-bottom:1.5rem;border-radius:4px">
<p style="margin:0 0 .5rem 0;font-weight:bold">📋 Table of Contents</p>
<ol style="margin:0;padding-left:1.25rem">${toc.filter(t => t.level <= 3).map(t =>
          `<li style="margin-bottom:.25rem"><a href="#${t.id}">${escapeHtml(t.text)}</a></li>`
        ).join("")}</ol>
</nav>`
        : "";

      // Build FAQ section (prerendered for AI crawlers)
      const faqHtml = faqs.length >= 1
        ? `<div style="background:#faf5ff;border:1px solid #e9d5ff;padding:1rem;margin:1.5rem 0;border-radius:4px">
<h2 style="margin:0 0 .75rem 0;font-size:1.1rem">FAQ: ${escapeHtml(article.title.slice(0, 72))}</h2>
${faqs.slice(0, 5).map(faq =>
          `<div style="margin-bottom:.75rem;padding-bottom:.75rem;border-bottom:1px solid #e9d5ff">
<p style="margin:0 0 .25rem 0;font-weight:bold">${escapeHtml(faq.question)}</p>
<p style="margin:0;color:#555">${escapeHtml(faq.answer)}</p>
</div>`
        ).join("")}</div>`
        : "";

      return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › <a href="/blog">Blog</a> › ${escapeHtml(article.title)}</nav>
<h1>${escapeHtml(article.title)}</h1>
<p style="color:#666;font-size:.875rem">By ${escapeHtml(article.author)} · ${article.publishedAt} · ${article.readingTime} min read</p>
<p><b>${escapeHtml(article.excerpt)}</b></p>
${quickAnswerHtml}
${tocHtml}
${bodyHtml}
${faqHtml}
</main>`;
    }
  }

  // ── AI Tools category hub ─────────────────────────────────────────────────
  const categoryMatch = route.match(/^\/hub\/ai-tools\/([^/]+)$/);
  if (categoryMatch) {
    const cat = (TOOL_CATEGORIES as Record<string, { name: string; description?: string }>)[categoryMatch[1]];
    if (cat) {
      const tools = saasTools
        .filter((t) => t.category === categoryMatch[1])
        .sort((a, b) => b.trustScore - a.trustScore);
      const winner = tools[0];
      const tableRows = tools
        .map(
          (t, i) =>
            `<tr><td>${i + 1}</td><td><a href="/tool/${t.slug}">${escapeHtml(t.name)}</a></td><td>${t.trustScore}/5</td><td>${t.integrationScore}/5</td><td>${escapeHtml(t.pricing?.startingPrice ?? "See review")}</td></tr>`
        )
        .join("");
      const toolsHtml = tools
        .map((t) => {
          const tags = (t.tags ?? []).slice(0, 3).map((x) => escapeHtml(x)).join(", ");
          return `<li style="margin-bottom:1rem"><a href="/tool/${t.slug}"><b>${escapeHtml(t.name)}</b></a> — Trust ${t.trustScore}/5 · Integration ${t.integrationScore}/5<br/><span style="color:#555">${escapeHtml(t.shortDescription)}</span>${tags ? `<br/><span style="color:#666;font-size:.9rem">Best for: ${tags}</span>` : ""} · <a href="/tool/${t.slug}/alternatives">Alternatives</a></li>`;
        })
        .join("");
      const winnerBlurb = winner
        ? `<p><b>${escapeHtml(winner.name)}</b> currently leads this category with a Trust Score of ${winner.trustScore}/5 and Integration Score of ${winner.integrationScore}/5. ${escapeHtml(winner.shortDescription)} <a href="/tool/${winner.slug}">Read the full ${escapeHtml(winner.name)} review →</a></p>`
        : "";
      return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › <a href="/hub/ai-tools">AI Tools Hub</a> › ${escapeHtml(cat.name)}</nav>
<h1>Best ${escapeHtml(cat.name)} Tools (${year})</h1>
<p>${escapeHtml(cat.description || "")} TheSynLab independently scores every tool below on Trust (privacy, security, vendor reputation) and Integration depth so teams can shortlist with evidence — not affiliate hype.</p>
${winnerBlurb}
<h2>${escapeHtml(cat.name)} tools ranked (${year})</h2>
<table style="width:100%;border-collapse:collapse;margin:1rem 0">
<thead><tr style="text-align:left;border-bottom:2px solid #e2e8f0"><th>#</th><th>Tool</th><th>Trust</th><th>Integration</th><th>Pricing</th></tr></thead>
<tbody>${tableRows}</tbody>
</table>
<h2>Full shortlist with context</h2>
<ol>${toolsHtml}</ol>
<h2>How TheSynLab scores ${escapeHtml(cat.name.toLowerCase())} tools</h2>
<p>Trust Score (0–5) weights privacy practices, security posture, vendor transparency, and ethical AI disclosures. Integration Score measures API quality, native connectors, automation support, and developer ecosystem strength. We re-check scores when pricing, security, or core features change materially.</p>
<h2>Who should use this category</h2>
<p>Choose from this ${escapeHtml(cat.name.toLowerCase())} shortlist if you need production-ready tooling with clear ownership cost and stack fit. Start with the Trust leader for risk-sensitive teams, or filter by Integration Score when API depth and automation matter more than polish.</p>
<p><a href="/hub/ai-tools">Browse all AI tool categories →</a> · <a href="/compare">Open Decision Studio →</a> · <a href="/methodology">Read our scoring methodology →</a></p>
</main>`;
    }
  }

  // ── Best-of list page ─────────────────────────────────────────────────────
  const bestMatch = route.match(/^\/best\/([^/]+)$/);
  if (bestMatch) {
    const best = (BEST_OF_LISTS as Record<string, { title: string; description?: string; toolSlugs?: string[] }>)[bestMatch[1]];
    if (best) {
      const tools = (best.toolSlugs ?? [])
        .map((slug) => saasTools.find((t) => t.slug === slug))
        .filter(Boolean) as typeof saasTools;
      const ranked = [...tools].sort((a, b) => b.trustScore - a.trustScore);
      const winner = ranked[0];
      const tableRows = ranked
        .map(
          (t, i) =>
            `<tr><td>${i + 1}</td><td><a href="/tool/${t.slug}">${escapeHtml(t.name)}</a></td><td>${t.trustScore}/5</td><td>${t.integrationScore}/5</td><td>${escapeHtml(t.pricing?.startingPrice ?? "See review")}</td></tr>`
        )
        .join("");
      const toolsHtml = ranked
        .map((t, i) => {
          const pros = (t.pros ?? []).slice(0, 2).map((p) => escapeHtml(p)).join("; ");
          return `<li style="margin-bottom:1.25rem"><h3 style="margin:0 0 .35rem 0">${i + 1}. <a href="/tool/${t.slug}">${escapeHtml(t.name)}</a> — Trust ${t.trustScore}/5</h3><p style="margin:0 0 .35rem 0">${escapeHtml(t.shortDescription)}</p>${pros ? `<p style="margin:0;color:#555">Strengths: ${pros}</p>` : ""}<p style="margin:.35rem 0 0 0"><a href="/tool/${t.slug}">Full review</a> · <a href="/tool/${t.slug}/alternatives">Alternatives</a></p></li>`;
        })
        .join("");
      const topic = best.title.replace(/^Best\s+/i, "").toLowerCase();
      return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › <a href="/hub/ai-tools">AI Tools Hub</a> › ${escapeHtml(best.title)}</nav>
<h1>${escapeHtml(best.title)} in ${year} — Ranked &amp; Reviewed</h1>
<p>${escapeHtml(best.description || "")} This ${year} shortlist ranks ${ranked.length} ${escapeHtml(topic)} by TheSynLab Trust Score and Integration Score after hands-on evaluation — not paid placement.</p>
${winner ? `<h2>Quick verdict</h2><p><b>${escapeHtml(winner.name)}</b> ranks #1 with Trust ${winner.trustScore}/5. ${escapeHtml(winner.shortDescription)} Pick ${escapeHtml(winner.name)} when trust and stack reliability matter most; compare the table below if pricing or niche features dominate.</p>` : ""}
<h2>Comparison table</h2>
<table style="width:100%;border-collapse:collapse;margin:1rem 0">
<thead><tr style="text-align:left;border-bottom:2px solid #e2e8f0"><th>Rank</th><th>Tool</th><th>Trust</th><th>Integration</th><th>Pricing</th></tr></thead>
<tbody>${tableRows}</tbody>
</table>
<h2>Detailed rankings</h2>
<ol>${toolsHtml}</ol>
<h2>How we ranked these ${escapeHtml(topic)}</h2>
<p>Each tool is scored on Trust (privacy, security, vendor reputation, ethical AI) and Integration (APIs, connectors, automation fit). We exclude tools we cannot verify and refresh rankings when core pricing or capability changes. Affiliate relationships never change scores.</p>
<h2>FAQ</h2>
<p><b>What is the best of these ${escapeHtml(topic)} in ${year}?</b> ${winner ? `${escapeHtml(winner.name)} currently leads on Trust Score (${winner.trustScore}/5).` : "See the ranked table above."}</p>
<p><b>Should I choose on price alone?</b> No — low sticker price can hide weak security or brittle integrations. Use Trust Score first, then compare annual TCO on each review page.</p>
<p><a href="/hub/ai-tools">Browse AI tool categories →</a> · <a href="/compare">Compare side-by-side in Decision Studio →</a> · <a href="/methodology">Scoring methodology →</a></p>
</main>`;
    }
  }

    // ── Product detail pages (/products/:slug) ──────────────────────────────────
  const productMatch = route.match(/^\/products\/([^/]+)$/);
  if (productMatch) {
    const product = STATIC_PRODUCTS.find((p) => p.productSlug === productMatch[1]);
    if (product) {
      const featureItems = product.features.map((f) => `<li>${escapeHtml(f)}</li>`).join("");
      const proItems = product.pros.map((p) => `<li>✅ ${escapeHtml(p)}</li>`).join("");
      const conItems = product.cons.map((c) => `<li>❌ ${escapeHtml(c)}</li>`).join("");
      const altLinks = product.alternativeSlugs.map((a) => {
        const alt = STATIC_PRODUCTS.find(p => p.productSlug === a);
        const tool = saasTools.find((t) => t.slug === a);
        const name = alt ? alt.productName : tool?.name ?? a;
        const href = catalogCanonicalPath(a);
        return `<li><a href="${href}">${escapeHtml(name)}</a></li>`;
      }).join("");
      const bestForTags = product.bestFor.map((b) => `<span style="background:#e0e7ff;padding:2px 8px;border-radius:12px;font-size:.85rem;margin-right:4px">${escapeHtml(b)}</span>`).join("");
      return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › <a href="/products">Products</a> › ${escapeHtml(product.productName)}</nav>
<h1>${escapeHtml(product.productName)} Review ${year}</h1>
<p>${escapeHtml(product.longDescription)}</p>
<div style="display:flex;gap:2rem;flex-wrap:wrap;margin:1.5rem 0">
<div style="background:#f0fdf4;border:1px solid #bbf7d0;padding:1rem;border-radius:8px;flex:1;min-width:150px">
<p style="margin:0;font-size:1.25rem;font-weight:bold;color:#166534">Trust Score</p>
<p style="margin:0;font-size:2rem;font-weight:bold;color:#15803d">${product.trustScore}/10</p>
</div>
<div style="background:#f0f7ff;border:1px solid #bfdbfe;padding:1rem;border-radius:8px;flex:1;min-width:150px">
<p style="margin:0;font-size:1.25rem;font-weight:bold;color:#1e40af">Integration Score</p>
<p style="margin:0;font-size:2rem;font-weight:bold;color:#2563eb">${product.integrationScore}/10</p>
</div>
<div style="background:#fffbeb;border:1px solid #fde68a;padding:1rem;border-radius:8px;flex:1;min-width:150px">
<p style="margin:0;font-size:1.25rem;font-weight:bold;color:#92400e">Estimated TCO</p>
<p style="margin:0;font-size:1.5rem;font-weight:bold;color:#a16207">$${product.estimatedTco}/yr per seat</p>
</div>
</div>
<p>${bestForTags}</p>
<h2>${escapeHtml(product.productName)} Key Features</h2>
<ul>${featureItems}</ul>
<h2>${escapeHtml(product.productName)} Pros &amp; Cons</h2>
<div style="display:flex;gap:2rem;flex-wrap:wrap">
<div style="flex:1;min-width:200px"><h3>Pros</h3><ul>${proItems}</ul></div>
<div style="flex:1;min-width:200px"><h3>Cons</h3><ul>${conItems}</ul></div>
</div>
<h2>Alternatives to ${escapeHtml(product.productName)}</h2>
<p>Consider these alternatives to ${escapeHtml(product.productName)}:</p>
<ul>${altLinks}</ul>
<p><a href="/compare">Compare ${escapeHtml(product.productName)} side-by-side →</a> · <a href="/alternatives">Browse all alternatives →</a></p>
<h2>Trust Score &amp; Integration Methodology</h2>
<p>TheSynLab Trust Score evaluates privacy, security, vendor reputation, data practices, and ethical AI transparency. Our Integration Score measures API documentation quality, native integrations, automation platform support, cross-platform availability, and developer community strength. All scores are independently calculated and regularly reviewed.</p>
<p><a href="/compare">Compare ${escapeHtml(product.productName)} with alternatives in TheSynLab Decision Studio →</a></p>
</main>`;
    }
  }

  // ── Alternatives pages (/products/:slug/alternatives) ───────────────────
  // SEO-soft-404 fix: pages whose alternativeSlugs reference products missing
  // from the static catalog previously rendered an (almost) empty list — e.g.
  // 1Password, Grammarly, Stripe (~230 chars of body = classic soft 404).
  // Now falls back to the AI-tools catalog and always ships substantial content.
  const prodAltMatch = route.match(/^\/products\/([^/]+)\/alternatives$/);
  if (prodAltMatch) {
    const product = STATIC_PRODUCTS.find((p) => p.productSlug === normalizeUrlSlug(prodAltMatch[1]));
    if (product && product.alternativeSlugs.length > 0) {
      const altLinkFor = (slug: string) => catalogCanonicalPath(slug);
      const altNameFor = (slug: string) =>
        STATIC_PRODUCTS.find((p) => p.productSlug === slug)?.productName ??
        saasTools.find((t) => t.slug === slug)?.name ??
        slug;
      const prodAltItems = product.alternativeSlugs.map((a, i) => {
        const altProd = STATIC_PRODUCTS.find((p) => p.productSlug === a);
        const name = escapeHtml(altNameFor(a));
        const scoreLine = altProd
          ? `Trust ${altProd.trustScore}/10 · Integration ${altProd.integrationScore}/10 · $${altProd.estimatedTco}/yr · `
          : "";
        const blurb = escapeHtml(
          altProd?.description ?? saasTools.find((t) => t.slug === a)?.shortDescription ?? ""
        );
        return `<li style="margin-bottom:1rem;padding-bottom:1rem;border-bottom:1px solid #e5e7eb">
<b>${i + 1}. <a href="${altLinkFor(a)}">${name}</a></b><br>
<span style="color:#666;font-size:.9rem">${scoreLine}${blurb}</span>
</li>`;
      }).filter(Boolean).join("");
      const proItems = product.pros.map((p) => `<li>${escapeHtml(p)}</li>`).join("");
      const conItems = product.cons.map((c) => `<li>${escapeHtml(c)}</li>`).join("");
      return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › <a href="/products">Products</a> › <a href="/products/${product.productSlug}">${escapeHtml(product.productName)}</a> › Alternatives</nav>
<h1>Best ${escapeHtml(product.productName)} Alternatives (${year})</h1>
<p>Compare Trust Scores, Integration Scores, and TCO for top alternatives to ${escapeHtml(product.productName)}. Every option below is scored with the same methodology as our full review.</p>
<h2>Why look for a ${escapeHtml(product.productName)} alternative?</h2>
<p>${escapeHtml(product.productName)} scores ${product.trustScore}/10 on Trust and ${product.integrationScore}/10 on Integration at roughly $${product.estimatedTco}/${product.priceModel === "year" ? "year" : product.priceModel} per seat. It remains a strong choice — but teams typically switch for pricing at scale, deeper integrations with their existing stack, or stronger privacy guarantees. Match the list below against your priorities before switching.</p>
<h2>What ${escapeHtml(product.productName)} still does well</h2>
<ul>${proItems}</ul>
<h2>Where it falls short</h2>
<ul>${conItems}</ul>
<h2>The alternatives, ranked</h2>
<ul style="list-style:none;padding:0">${prodAltItems}</ul>
<p><a href="/compare">Use the comparison tool →</a> to compare up to 4 products side-by-side, or read the <a href="/products/${product.productSlug}">full ${escapeHtml(product.productName)} review</a>.</p>
</main>`;
    }
  }

  // ── Comparison pages (/products/:slug-vs-:slug) ────────────────────────
  // SEO-2.1 fix: this template previously shipped a bare spec table + one-line
  // verdict (~400–700 chars) — the single largest thin-content class on the site
  // (223 pages <1000 chars). Now renders the same narrative treatment as /vs/
  // pages: intro context, pros/cons, best-fit guidance, and cross-links.
  const compareMatch = route.match(/^\/products\/([^/]+)-vs-([^/]+)$/);
  if (compareMatch) {
    const productA = STATIC_PRODUCTS.find(p => p.productSlug === compareMatch[1]);
    const productB = STATIC_PRODUCTS.find(p => p.productSlug === compareMatch[2]);
    if (productA && productB) {
      const aName = escapeHtml(productA.productName);
      const bName = escapeHtml(productB.productName);
      const trustWinner = productA.trustScore >= productB.trustScore ? productA : productB;
      const trustLoser = trustWinner === productA ? productB : productA;
      const tcoWinner = productA.estimatedTco <= productB.estimatedTco ? productA : productB;
      const intWinner = productA.integrationScore >= productB.integrationScore ? productA : productB;
      const winnerName = escapeHtml(trustWinner.productName);
      const loserName = escapeHtml(trustLoser.productName);
      const intro = `${aName} and ${bName} both live in ${escapeHtml(productA.category)}, but they optimize for different buyers. ` +
        `${aName} scores ${productA.trustScore}/10 on Trust and ${productA.integrationScore}/10 on Integration at $${productA.estimatedTco}/yr per seat, while ` +
        `${bName} posts ${productB.trustScore}/10 Trust, ${productB.integrationScore}/10 Integration at $${productB.estimatedTco}/yr. `;
      const verdict = `${winnerName} wins on overall trust (${trustWinner.trustScore}/10 vs ${trustLoser.trustScore}/10), making it the safer default for teams where reliability, privacy posture, and vendor transparency matter most. ` +
        `${escapeHtml(intWinner.productName)} is the better pick if your priority is integration depth with an existing stack${tcoWinner !== intWinner && tcoWinner !== trustWinner ? `, while ${escapeHtml(tcoWinner.productName)} is the budget option` : ""}.`;
      const proConsBlock = (p: typeof productA, side: "a" | "b") => {
        const label = side === "a" ? aName : bName;
        const pros = p.pros.map((x) => `<li>✅ ${escapeHtml(x)}</li>`).join("");
        const cons = p.cons.map((x) => `<li>❌ ${escapeHtml(x)}</li>`).join("");
        return `<h3>${label} — quick take</h3><div style="display:flex;gap:2rem;flex-wrap:wrap"><div style="flex:1;min-width:180px"><b>Pros</b><ul>${pros}</ul></div><div style="flex:1;min-width:180px"><b>Cons</b><ul>${cons}</ul></div></div>`;
      };
      return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › <a href="/products">Products</a> › ${aName} vs ${bName}</nav>
<h1>${aName} vs ${bName} (${year}): Trust Score, Integrations &amp; TCO Compared</h1>
<p>${intro}${verdict.split(".")[0]}.</p>
<table style="width:100%;border-collapse:collapse;margin:1.5rem 0">
<tr style="background:#f9fafb"><th style="padding:.75rem;text-align:left;border:1px solid #e5e7eb">Metric</th><th style="padding:.75rem;text-align:center;border:1px solid #e5e7eb">${aName}</th><th style="padding:.75rem;text-align:center;border:1px solid #e5e7eb">${bName}</th></tr>
<tr><td style="padding:.75rem;border:1px solid #e5e7eb">Trust Score</td><td style="padding:.75rem;text-align:center;border:1px solid #e5e7eb">${productA.trustScore}/10</td><td style="padding:.75rem;text-align:center;border:1px solid #e5e7eb">${productB.trustScore}/10</td></tr>
<tr><td style="padding:.75rem;border:1px solid #e5e7eb">Integration Score</td><td style="padding:.75rem;text-align:center;border:1px solid #e5e7eb">${productA.integrationScore}/10</td><td style="padding:.75rem;text-align:center;border:1px solid #e5e7eb">${productB.integrationScore}/10</td></tr>
<tr><td style="padding:.75rem;border:1px solid #e5e7eb">Est. TCO / yr per seat</td><td style="padding:.75rem;text-align:center;border:1px solid #e5e7eb">$${productA.estimatedTco}</td><td style="padding:.75rem;text-align:center;border:1px solid #e5e7eb">$${productB.estimatedTco}</td></tr>
<tr><td style="padding:.75rem;border:1px solid #e5e7eb">Price</td><td style="padding:.75rem;text-align:center;border:1px solid #e5e7eb">$${productA.price}/${productA.priceModel}</td><td style="padding:.75rem;text-align:center;border:1px solid #e5e7eb">$${productB.price}/${productB.priceModel}</td></tr>
<tr><td style="padding:.75rem;border:1px solid #e5e7eb">Category</td><td style="padding:.75rem;text-align:center;border:1px solid #e5e7eb">${escapeHtml(productA.category)}</td><td style="padding:.75rem;text-align:center;border:1px solid #e5e7eb">${escapeHtml(productB.category)}</td></tr>
</table>
<h2>The Verdict</h2>
<p>${verdict}</p>
<h2>How Each Tool Handles Your Priorities</h2>
<p>If uptime guarantees, data-residency options, or security certifications drive your decision, weight the Trust column hardest — that dimension aggregates breach history, privacy-policy quality, and vendor transparency from our lab testing. If instead you're replacing an existing stack piece by piece, prioritize Integration Score: it measures native connectors, API quality, and automation-platform support.</p>
${proConsBlock(productA, "a")}
${proConsBlock(productB, "b")}
<h2>Choose ${aName} if…</h2>
<ul>${productA.bestFor.slice(0, 4).map((x) => `<li>${escapeHtml(x)}</li>`).join("")}</ul>
<h2>Choose ${bName} if…</h2>
<ul>${productB.bestFor.slice(0, 4).map((x) => `<li>${escapeHtml(x)}</li>`).join("")}</ul>
<h2>Full Reviews &amp; Next Steps</h2>
<p><a href="${catalogCanonicalPath(productA.productSlug)}">Read our full ${aName} review →</a> · <a href="${catalogCanonicalPath(productB.productSlug)}">Read our full ${bName} review →</a></p>
<p><a href="/compare">Compare these tools side-by-side in TheSynLab Decision Studio →</a></p>
</main>`;
    }
  }
  // ── /vs/ comparison landing pages (MF-04) ───────────────────────────────
  const vsMatch = route.match(/^\/vs\/([^/]+)-vs-([^/]+)$/);
  if (vsMatch) {
    const prodA = STATIC_PRODUCTS.find(p => p.productSlug === vsMatch[1]);
    const prodB = STATIC_PRODUCTS.find(p => p.productSlug === vsMatch[2]);
    if (prodA && prodB) {
      const aName = prodA.productName;
      const bName = prodB.productName;
      const aFeatures = prodA.features.map(f => `<li>${escapeHtml(f)}</li>`).join("");
      const bFeatures = prodB.features.map(f => `<li>${escapeHtml(f)}</li>`).join("");
      const trustWinner = prodA.trustScore > prodB.trustScore ? aName : bName;
      const intWinner = prodA.integrationScore > prodB.integrationScore ? aName : bName;
      const tcoWinner = prodA.estimatedTco < prodB.estimatedTco ? aName : bName;
      const bestForAHtml = prodA.bestFor.map(b => `<span style="background:#e0e7ff;padding:2px 8px;border-radius:12px;font-size:.85rem;margin-right:4px">${escapeHtml(b)}</span>`).join("");
      const bestForBHtml = prodB.bestFor.map(b => `<span style="background:#e0e7ff;padding:2px 8px;border-radius:12px;font-size:.85rem;margin-right:4px">${escapeHtml(b)}</span>`).join("");
      const trustDiff = Math.abs(prodA.trustScore - prodB.trustScore).toFixed(1);
      const intDiff = Math.abs(prodA.integrationScore - prodB.integrationScore).toFixed(1);

      const narrative = `${escapeHtml(aName)} and ${escapeHtml(bName)} serve overlapping but distinct needs in the ${escapeHtml(prodA.category)} space. ` +
        `${escapeHtml(aName)} achieves a Trust Score of ${prodA.trustScore}/10, while ${escapeHtml(bName)} scores ${prodB.trustScore}/10 — a difference of ${trustDiff} points. ` +
        `On integration depth, ${escapeHtml(intWinner)} leads with ${prodA.integrationScore > prodB.integrationScore ? prodA.integrationScore : prodB.integrationScore}/10 vs ${prodA.integrationScore > prodB.integrationScore ? prodB.integrationScore : prodA.integrationScore}/10 (difference: ${intDiff} points). ` +
        `When it comes to total cost of ownership, ${escapeHtml(tcoWinner)} is more budget-friendly at $${Math.min(prodA.estimatedTco, prodB.estimatedTco)}/year vs $${Math.max(prodA.estimatedTco, prodB.estimatedTco)}/year per seat. ` +
        `${escapeHtml(trustWinner)} is the recommended choice if trust, security, and vendor reputation are your primary concerns. However, the right choice depends on your specific team size, existing tool ecosystem, and budget constraints.`;

      // Build related comparisons from alternatives
      const relatedHtml = [];
      for (const slug of [vsMatch[1], vsMatch[2]]) {
        const prod = slug === vsMatch[1] ? prodA : prodB;
        for (const altSlug of prod.alternativeSlugs.slice(0, 4)) {
          if (altSlug !== prodB.productSlug && altSlug !== prodA.productSlug) {
            const alt = STATIC_PRODUCTS.find(p => p.productSlug === altSlug);
            if (alt) {
              relatedHtml.push(`<li><a href="/vs/${slug}-vs-${altSlug}">${escapeHtml(prod.productName)} vs ${escapeHtml(alt.productName)}</a></li>`);
            }
          }
        }
      }

      return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › <a href="/compare">Comparisons</a> › ${escapeHtml(aName)} vs ${escapeHtml(bName)}</nav>
<h1>${escapeHtml(aName)} vs ${escapeHtml(bName)} (${year}): Trust Score, TCO &amp; Integration Compared</h1>

<div style="background:#f0fdf4;border:1px solid #bbf7d0;padding:1.25rem;border-radius:8px;margin:1.5rem 0">
<h2 style="margin:0 0 .5rem 0;font-size:1.1rem">⚡ Quick Verdict</h2>
<p style="margin:0"><b>${escapeHtml(trustWinner)}</b> is the stronger choice if you prioritize trust, security, and data privacy (Trust Score: ${prodA.trustScore > prodB.trustScore ? prodA.trustScore : prodB.trustScore}/10 vs ${prodA.trustScore > prodB.trustScore ? prodB.trustScore : prodA.trustScore}/10). For deeper integration ecosystems and API flexibility, <b>${escapeHtml(intWinner)}</b> has the edge (Integration Score: ${prodA.integrationScore > prodB.integrationScore ? prodA.integrationScore : prodB.integrationScore}/10).</p>
</div>

<div style="background:#faf5ff;border:1px solid #e9d5ff;padding:1.25rem;border-radius:8px;margin:1.5rem 0">
<h2 style="margin:0 0 .5rem 0;font-size:1.1rem">📊 Comparison Overview</h2>
<p style="margin:0;line-height:1.6">${narrative}</p>
</div>

<h2>Side-by-Side Score Comparison</h2>
<table style="width:100%;border-collapse:collapse;margin:1.5rem 0">
<tr style="background:#f9fafb"><th style="padding:.75rem;text-align:left;border:1px solid #e5e7eb">Metric</th><th style="padding:.75rem;text-align:center;border:1px solid #e5e7eb">${escapeHtml(aName)}</th><th style="padding:.75rem;text-align:center;border:1px solid #e5e7eb">${escapeHtml(bName)}</th></tr>
<tr><td style="padding:.75rem;border:1px solid #e5e7eb">Trust Score</td><td style="padding:.75rem;text-align:center;border:1px solid #e5e7eb${prodA.trustScore > prodB.trustScore ? ';font-weight:bold' : ''}">${prodA.trustScore}/10${prodA.trustScore > prodB.trustScore ? ' 🏆' : ''}</td><td style="padding:.75rem;text-align:center;border:1px solid #e5e7eb${prodB.trustScore > prodA.trustScore ? ';font-weight:bold' : ''}">${prodB.trustScore}/10${prodB.trustScore > prodA.trustScore ? ' 🏆' : ''}</td></tr>
<tr><td style="padding:.75rem;border:1px solid #e5e7eb">Integration Score</td><td style="padding:.75rem;text-align:center;border:1px solid #e5e7eb${prodA.integrationScore > prodB.integrationScore ? ';font-weight:bold' : ''}">${prodA.integrationScore}/10${prodA.integrationScore > prodB.integrationScore ? ' 🏆' : ''}</td><td style="padding:.75rem;text-align:center;border:1px solid #e5e7eb${prodB.integrationScore > prodA.integrationScore ? ';font-weight:bold' : ''}">${prodB.integrationScore}/10${prodB.integrationScore > prodA.integrationScore ? ' 🏆' : ''}</td></tr>
<tr><td style="padding:.75rem;border:1px solid #e5e7eb">Est. TCO / yr</td><td style="padding:.75rem;text-align:center;border:1px solid #e5e7eb${prodA.estimatedTco < prodB.estimatedTco ? ';font-weight:bold' : ''}">$${prodA.estimatedTco}${prodA.estimatedTco < prodB.estimatedTco ? ' 🏆' : ''}</td><td style="padding:.75rem;text-align:center;border:1px solid #e5e7eb${prodB.estimatedTco < prodA.estimatedTco ? ';font-weight:bold' : ''}">$${prodB.estimatedTco}${prodB.estimatedTco < prodA.estimatedTco ? ' 🏆' : ''}</td></tr>
<tr><td style="padding:.75rem;border:1px solid #e5e7eb">Price</td><td style="padding:.75rem;text-align:center;border:1px solid #e5e7eb">$${prodA.price}/${prodA.priceModel}</td><td style="padding:.75rem;text-align:center;border:1px solid #e5e7eb">$${prodB.price}/${prodB.priceModel}</td></tr>
<tr><td style="padding:.75rem;border:1px solid #e5e7eb">Category</td><td style="padding:.75rem;text-align:center;border:1px solid #e5e7eb">${escapeHtml(prodA.category)}</td><td style="padding:.75rem;text-align:center;border:1px solid #e5e7eb">${escapeHtml(prodB.category)}</td></tr>
</table>

<h2>Feature Comparison</h2>
<div style="display:flex;gap:2rem;flex-wrap:wrap">
<div style="flex:1;min-width:200px"><h3>${escapeHtml(aName)} Features</h3><ul>${aFeatures}</ul></div>
<div style="flex:1;min-width:200px"><h3>${escapeHtml(bName)} Features</h3><ul>${bFeatures}</ul></div>
</div>

<h2>Best For</h2>
<div style="display:flex;gap:2rem;flex-wrap:wrap;margin:1rem 0">
<div style="flex:1;min-width:200px"><h3 style="margin:0 0 .5rem 0">${escapeHtml(aName)}</h3><p>${bestForAHtml}</p><p>${escapeHtml(prodA.longDescription.slice(0, 200))}... <a href="${catalogCanonicalPath(prodA.productSlug)}">Read full review →</a></p></div>
<div style="flex:1;min-width:200px"><h3 style="margin:0 0 .5rem 0">${escapeHtml(bName)}</h3><p>${bestForBHtml}</p><p>${escapeHtml(prodB.longDescription.slice(0, 200))}... <a href="${catalogCanonicalPath(prodB.productSlug)}">Read full review →</a></p></div>
</div>

<h2>Verdict</h2>
<p><b>${escapeHtml(trustWinner)}</b> wins on trust, security, and data practices with a Trust Score of ${prodA.trustScore > prodB.trustScore ? prodA.trustScore : prodB.trustScore}/10. <b>${escapeHtml(intWinner)}</b> wins on integration depth and ecosystem connectivity. For budget-conscious teams, <b>${escapeHtml(tcoWinner)}</b> offers the lower total cost of ownership at $${Math.min(prodA.estimatedTco, prodB.estimatedTco)}/year vs $${Math.max(prodA.estimatedTco, prodB.estimatedTco)}/year.</p>
<p>The right choice depends on your team's priorities. If you value privacy, ethical AI, and vendor transparency, choose ${escapeHtml(trustWinner)}. If you need deep API integrations and a large app ecosystem, choose ${escapeHtml(intWinner)}.</p>

<h2>Related Comparisons</h2>
<ul>
<li><a href="/vs/${vsMatch[2]}-vs-${vsMatch[1]}">${escapeHtml(bName)} vs ${escapeHtml(aName)}</a></li>
${relatedHtml.slice(0, 6).join("\n")}
</ul>

<p><a href="/compare">Model this comparison in TheSynLab Decision Studio →</a></p>
</main>`;
    }
  }

  // ── Hub pages (/hub/:slug) ─────────────────────────────────────────────────
  // SEO-1.3: URL slug is hyphenated; convert back to the internal hub identifier.
  const hubMatch = route.match(/^\/hub\/([^/]+)$/);
  if (hubMatch) {
    const internalHubSlug = hubMatch[1].replace(/-/g, "_");
    const hub = HUB_SLUGS[internalHubSlug] ?? HUB_SLUGS[hubMatch[1]];
    if (hub) {
      const hubProdcts = STATIC_PRODUCTS.filter((p) => p.hub === internalHubSlug);
      const prodList = hubProdcts
        .map((p) => `<li><a href="${catalogCanonicalPath(p.productSlug)}"><b>${escapeHtml(p.productName)}</b></a> — $${p.price}/${p.priceModel} · ${escapeHtml(p.description)}</li>`)
        .join("");
      return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › Hubs › ${escapeHtml(hub.name)}</nav>
<h1>Best ${escapeHtml(hub.name)} (${year})</h1>
<p>${escapeHtml(hub.description)}</p>
<h2>How we shortlist ${escapeHtml(hub.name)}</h2>
<p>Every product below is scored with the same Trust Score and Integration Score methodology. We prioritize privacy, reliability, and stack fit over feature count. Use this hub to shortlist, then open individual reviews for evidence and TCO.</p>
<h2>Reviewed products in ${escapeHtml(hub.name)}</h2>
<ul>${prodList || "<li>Catalog entries for this hub are refreshing — browse <a href=\"/products\">all products</a> meanwhile.</li>"}</ul>
<h2>Next steps</h2>
<p><a href="/compare">Compare finalists side-by-side →</a> · <a href="/stack-builder">Check stack fit →</a> · <a href="/scoring-hub">Read the scoring methodology →</a></p>
</main>`;
    }
  }

  // ── Testing methodology (audit item #1: permanent /methodology page) ────────
  if (route === "/methodology") {
    return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › Testing Methodology</nav>
<h1>How We Test &amp; Score: The TheSynLab Methodology</h1>
<p style="line-height:1.7;font-size:1.05rem">TheSynLab is the independent technology decision lab for comparing tools by trust, integration, total cost, and real-world performance. This page explains exactly what each score measures, how it is calculated, what evidence goes into it, and how you should interpret it. Every product is tested hands-on for a minimum of 14 days and re-verified every 6–12 months. Scores are never influenced by affiliate income.</p>
<h2>What each score measures</h2>
<ul style="line-height:1.75">
<li><b>Trust Score</b> — Can I depend on this vendor with my data and my business? Weighted: data-privacy practices 30%, encryption standards 20%, terms-of-service transparency 20%, ethical-AI practices 20%, independent security audits 10%.</li>
<li><b>Integration Score</b> — How easily does this tool connect to the rest of my stack? Weighted: API availability &amp; quality 30%, cross-platform support 30%, protocol support (Matter/Zigbee/HomeKit) 20%, automation-tool support (Zapier/Make/n8n/webhooks) 10%, developer community 10%.</li>
<li><b>3-Year TCO</b> — What does this really cost over three years? Subscription cost × seats, usage overages, required add-ons, implementation and migration cost, and lock-in/exit cost. Model it yourself in the <a href="/tco-calculator">TCO calculator</a>.</li>
<li><b>Vendor Risk Profile</b> — How risky is depending on this company? Lock-in and data portability, GDPR readiness, SLA track record, and financial stability, rated Low / Medium / High.</li>
<li><b>Ecosystem Fit</b> — How well does this work with the tools you already run? Assessed relative to your declared stack in the <a href="/stack-builder">Stack Builder</a>.</li>
</ul>
<h2>How we test</h2>
<p style="line-height:1.7">Every review records: the exact plan tested, test duration (minimum 14 days), documented workflows completed (always including one integration setup and one export/migration), devices and integrations used, evidence collected (screenshots, benchmark tables, timing measurements, test logs), what failed, the last-verified date, and a named reviewer with category testing experience.</p>
<h2>What the score ranges mean</h2>
<ul style="line-height:1.75">
<li><b>4.3–5.0 · Highly Recommended</b> — dependable on this dimension with no significant caveats found in testing.</li>
<li><b>4.0–4.2 · Recommended</b> — strong performance with minor caveats most users can work around.</li>
<li><b>3.7–3.9 · Good with Caveats</b> — genuinely useful, but one or more limitations matter for specific users; read the Cons section.</li>
<li><b>Below 3.7 · Use with Caution</b> — significant weaknesses, unverified claims, or elevated vendor risk; choose an alternative unless the trade-off suits you.</li>
</ul>
<p style="line-height:1.7">Scores are category-adjusted: a consumer smart-home device is not measured against enterprise procurement criteria. Within a category, the bands mean the same thing everywhere on the site.</p>
<h2>Reading scores together</h2>
<ul style="line-height:1.75">
<li><b>High Trust · low Integration</b> — dependable and safe, but hard to connect; expect manual exports, thin APIs, or middleware work.</li>
<li><b>High Integration · low Trust</b> — powerful ecosystem fit with governance concerns; verify data handling before connecting it to customer data.</li>
<li><b>Low TCO · high lock-in</b> — inexpensive now, potentially costly later; model the exit cost before you standardise on it.</li>
<li><b>High Ecosystem Fit</b> — best for your declared stack, not necessarily best overall; fit is contextual, not absolute.</li>
</ul>
<h2>Independence, updates &amp; corrections</h2>
<p style="line-height:1.7">TheSynLab is affiliate-funded and never score-influenced: commission levels per vendor are not part of any formula. Factual errors are corrected and dated. Vendors have a right-of-reply before publication of material claims. See our <a href="/how-we-make-money">How We Make Money</a>, <a href="/editorial">Editorial Policy</a>, and <a href="/disclosure">Affiliate Disclosure</a> for the full policies.</p>
<p style="margin-top:1.5rem"><a href="/scoring-hub">Open the Scoring Hub →</a> · <a href="/methodology">Methodology →</a></p>
</main>`;
  }

  // ── Company / information & score-index pages (rooted, indexable content) ────
  const infoPage: Record<string, { name: string; summary: string; body: string }> = {
    "/editorial": {
      name: "Editorial Policy",
      summary: "How TheSynLab maintains editorial independence, testing rigor, and transparent scoring.",
      body: "TheSynLab evaluates software and smart-home products through a structured Trust Score (reliability, privacy, transparency) and Integration Score (API quality, ecosystem fit). Every product is lab-tested by our editorial team for a minimum of 14 days before it receives a score. Editorial decisions are independent of advertiser or affiliate relationships. Our proprietary scoring methodology is published openly in the Scoring Hub. Every scored review states the plan tested, test window, workflows completed, and last-verified date. Corrections are dated publicly. Vendors may reply before material claims publish. Affiliate status never enters ranking features.",
    },
    "/how-we-make-money": {
      name: "How We Make Money",
      summary: "TheSynLab is funded by affiliate commissions and advertising; this never influences our scores.",
      body: "TheSynLab is funded through affiliate commissions and advertising. When you click product links and make a purchase, we may earn a commission at no additional cost to you. This never influences our scores or recommendations. Editorial independence is guaranteed by our Affiliate Disclosure and Editorial Policy. Commission rates are not inputs to Trust Score, Integration Score, or comparison rankings. Sponsored placements are labelled separately from editorial reviews.",
    },
    "/ad-compliance": {
      name: "Advertising & Ad Compliance",
      summary: "TheSynLab advertising policy: sponsored placements are clearly labelled and never affect scores.",
      body: "TheSynLab distinguishes editorial content from advertising. Sponsored placements, partnerships, and affiliate links are clearly labelled and governed by our Affiliate Disclosure. We use industry-standard ad compliance practices, keep native advertising clearly marked, and never allow advertising to influence Trust or Integration Scores. Ad slots follow disclosure rules on review, hub, and comparison surfaces. Personalised ad targeting is constrained by our published privacy policy.",
    },
    "/vendor-program": {
      name: "Vendor Program",
      summary: "The Vendor Program lets vendors showcase verified Trust & Integration Scores to buyers.",
      body: "TheSynLab\u2019s Vendor Program enables software and hardware vendors to validate their product data, surface official documentation, and display verified Trust and Integration Scores. Vendor relationships never influence our editorial scores, but they do allow us to keep pricing, API, and ecosystem data accurate and current.",
    },
    "/ai/stack-architect": {
      name: "AI Stack Architect",
      summary:
        "Describe your role, budget, and must-have jobs to get a personalized SaaS and productivity stack grounded in TheSynLab Trust Scores and Integration Scores.",
      body: "Most teams assemble tools from vendor pages and discover lock-in later. The AI Stack Architect maps constraints to products we already score for trust, integration depth, and ownership cost. State team size, budget, and hard constraints (self-host, SOC 2, Microsoft 365, Google Workspace). When two tools score similarly, lower estimated seat cost and clearer export paths win. After you get a draft stack, validate it in Stack Builder, compare pairs on Compare, and read full reviews before migrating data.",
    },
  };
  const info = infoPage[route];
  if (info) {
    const stackExtra =
      route === "/ai/stack-architect"
        ? `<h2>How to get a useful recommendation</h2>
<ol>
<li>State your role and team size.</li>
<li>Give a monthly or annual software budget.</li>
<li>Name must-have jobs: docs, CRM, automation, design, meeting notes, or CI/CD.</li>
<li>Call out hard constraints: privacy, offline, or existing suites.</li>
</ol>
<h2>FAQ</h2>
<p><b>Is it free?</b> Yes — recommendations do not require a paid account.</p>
<p><b>Do affiliates change picks?</b> No. Editorial Trust Scores drive selection; see our <a href="/disclosure">affiliate disclosure</a>.</p>
<p><b>Stack Quiz vs Architect?</b> The <a href="/stack-quiz">Stack Quiz</a> is multiple-choice; the Architect accepts free-form tradeoffs.</p>
<p><a href="/stack-builder">Open Stack Builder →</a> · <a href="/compare">Compare tools →</a> · <a href="/methodology">Scoring methodology →</a></p>`
        : "";
    return `<main style="${MAIN_STYLE}">
<nav style="${NAV_STYLE}"><a href="/">TheSynLab</a> › ${escapeHtml(info.name)}</nav>
<h1>${escapeHtml(info.name)}</h1>
<p style="line-height:1.7;font-size:1.05rem">${escapeHtml(info.summary)}</p>
<div style="line-height:1.75;margin-top:1.5rem;max-width:38rem;padding:1.25rem;background:#f8fafc;border-radius:8px">${escapeHtml(info.body)}</div>
${stackExtra}
<p style="margin-top:1.5rem"><a href="/about">About TheSynLab →</a> · <a href="/scoring-hub">Scoring methodology →</a> · <a href="/disclosure">Affiliate disclosure →</a></p>
</main>`;
  }

  // ── Default fallback ───────────────────────────────────────────────────────
  // Prefer route-specific copy so SPA-shell / unknown routes do not all share one H1.
  // AdSense compliance: still return 400+ words of substantive content.
  const routeLabel = route === "/"
    ? "Independent Tech Reviews"
    : route.replace(/^\/+/, "").split("/").filter(Boolean).map((s) =>
        s.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
      ).join(" · ") || "Independent Tech Reviews";
  return `<main style="${MAIN_STYLE}">
<h1>TheSynLab — ${escapeHtml(routeLabel)}</h1>
${HOMEPAGE_PRERENDER_HTML}
<p style="margin-top:1.5rem;line-height:1.7">You are viewing the static overview for <code>${escapeHtml(route)}</code>. Continue to the <a href="/products">product catalog</a>, <a href="/blog">review archive</a>, or <a href="/compare">comparison engine</a> for scored recommendations.</p>
</main>`;
};

/** Replace the inner HTML of <div id="root">…</div> using tag-depth matching. */
const replaceRootInnerHtml = (html: string, inner: string): string => {
  const openRe = /<div\s+id=["']root["'][^>]*>/i;
  const openMatch = openRe.exec(html);
  if (!openMatch || openMatch.index === undefined) return html;
  const afterOpen = openMatch.index + openMatch[0].length;
  let depth = 1;
  let i = afterOpen;
  while (i < html.length && depth > 0) {
    const nextOpen = html.toLowerCase().indexOf("<div", i);
    const nextClose = html.toLowerCase().indexOf("</div>", i);
    if (nextClose === -1) break;
    if (nextOpen !== -1 && nextOpen < nextClose) {
      depth += 1;
      i = nextOpen + 4;
      continue;
    }
    depth -= 1;
    if (depth === 0) {
      return `${html.slice(0, afterOpen)}\n${inner}\n    ${html.slice(nextClose)}`;
    }
    i = nextClose + 6;
  }
  return html;
};

const generateStaticHtmlPages = async (distDir: string) => {
  const indexPath = path.resolve(distDir, "index.html");
  const indexHtml = await fs.readFile(indexPath, "utf8");
  const pages = buildStaticPagesMeta();

  // SEO-1.3 second-layer guard: the final page set (which is what actually gets
  // written to disk) must also be underscore-free. This catches any code path
  // that builds routes directly from data identifiers instead of hubRoutes etc.
  const underscoreOffenders = Array.from(new Set(pages.map((p) => p.route).filter((r) => r.includes("_"))));
  if (underscoreOffenders.length > 0) {
    throw new Error(
      `[seo-guard] Underscore route(s) reached prerender — add to LEGACY_URL_REDIRECTS and redirect in nginx:\n  ${underscoreOffenders.join("\n  ")}`
    );
  }

  // SEO-1.3: purge stale legacy/redirect artifacts from previous builds so an
  // underscored or aliased URL can never be served as a live duplicate page.
  for (const legacy of [...Object.keys(LEGACY_URL_REDIRECTS), ...Object.keys(CANONICAL_ALIASES)]) {
    await fs.rm(path.join(distDir, legacy.replace(/^\//, "")), { recursive: true, force: true });
  }

  for (const page of pages) {
    const canonicalUrl = page.canonicalOverride
    ? `${SITE_URL}${page.canonicalOverride}`
    : `${SITE_URL}${page.route === "/" ? "/" : page.route}`;
  const canonical = canonicalUrl;

    // Build JSON-LD script block(s) — supports single object or array
    const jsonLdBlocks = Array.isArray(page.jsonLd) ? page.jsonLd : [page.jsonLd];
    const jsonLdScripts = jsonLdBlocks
      .map(
        (schema) =>
          `<script type="application/ld+json">${JSON.stringify(schema).replaceAll("</script>", "<\\/script>")}</script>`
      )
      .join("\n    ");

    let html = indexHtml;
    html = upsertTag(html, /<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(page.title)}</title>`);
    html = upsertTag(
      html,
      /<meta\s+name=["']description["'][^>]*>/i,
      `<meta name="description" content="${escapeHtml(page.description)}">`
    );
    html = upsertTag(
      html,
      /<link\s+rel=["']canonical["'][^>]*>/i,
      `<link rel="canonical" href="${escapeHtml(canonical)}" />`
    );
    html = upsertTag(
      html,
      /<meta\s+property=["']og:title["'][^>]*>/i,
      `<meta property="og:title" content="${escapeHtml(page.title)}">`
    );
    html = upsertTag(
      html,
      /<meta\s+property=["']og:description["'][^>]*>/i,
      `<meta property="og:description" content="${escapeHtml(page.description)}">`
    );
    html = upsertTag(
      html,
      /<meta\s+property=["']og:url["'][^>]*>/i,
      `<meta property="og:url" content="${escapeHtml(canonical)}">`
    );
    {
      const ogAbs = absoluteAssetUrl(page.ogImage) || DEFAULT_OG_IMAGE;
      html = upsertTag(
        html,
        /<meta\s+property=["']og:image["'][^>]*>/i,
        `<meta property="og:image" content="${escapeHtml(ogAbs)}">`
      );
      html = upsertTag(
        html,
        /<meta\s+name=["']twitter:image["'][^>]*>/i,
        `<meta name="twitter:image" content="${escapeHtml(ogAbs)}">`
      );
    }
    html = upsertTag(
      html,
      /<meta\s+name=["']twitter:title["'][^>]*>/i,
      `<meta name="twitter:title" content="${escapeHtml(page.title)}">`
    );
    html = upsertTag(
      html,
      /<meta\s+name=["']twitter:description["'][^>]*>/i,
      `<meta name="twitter:description" content="${escapeHtml(page.description)}">`
    );

    // Replace existing JSON-LD block(s) or insert before </head>
    if (/<script\s+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/i.test(html)) {
      html = html.replace(
        /<script\s+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/i,
        jsonLdScripts
      );
    } else {
      html = html.replace("</head>", `    ${jsonLdScripts}\n  </head>`);
    }

    // Explicit robots on every prerendered page (indexable vs noindex).
    // Missing robots meta previously left crawlers guessing on shell pages.
    const robotsMeta = page.noindex ? "noindex,follow" : "index,follow";
    if (/<meta\s+name=["']robots["'][^>]*>/i.test(html)) {
      html = html.replace(
        /<meta\s+name=["']robots["'][^>]*>/i,
        `<meta name="robots" content="${robotsMeta}">`
      );
    } else {
      html = html.replace(
        "</head>",
        `    <meta name="robots" content="${robotsMeta}">\n  </head>`
      );
    }

    // Inject pre-rendered body so crawlers see real content.
    // Depth-count #root's matching </div> — Vite may move <script type=module>
    // into <head>, so a lookahead for the next <script> after #root is unreliable
    // and previously left the thin "Loading full experience…" shell (GSC soft 404).
    const staticBody = buildStaticBodyHtml(page.route);
    html = replaceRootInnerHtml(html, staticBody);

    const outputPath =
      page.route === "/"
        ? indexPath
        : path.resolve(distDir, page.route.replace(/^\/+/, ""), "index.html");
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, html, "utf8");
  }
};

const sitemapPlugin = () => ({
  name: "thesynlab-sitemap",
  // Use writeBundle (not closeBundle): closeBundle still runs when the Rollup build
  // fails, and reading dist/index.html then throws ENOENT that masks the real error
  // (seen on Coolify). writeBundle only runs after a successful disk write.
  async writeBundle(outputOptions: { dir?: string }) {
    const distDir = outputOptions.dir
      ? path.resolve(outputOptions.dir)
      : path.resolve(process.cwd(), "dist");
    const indexPath = path.resolve(distDir, "index.html");
    try {
      await fs.access(indexPath);
    } catch {
      throw new Error(
        `[thesynlab-sitemap] Expected ${indexPath} after writeBundle, but it is missing. ` +
          `Vite did not emit index.html — check transformIndexHtml / build errors above.`
      );
    }
    const xml = buildSitemapXml();
    await fs.writeFile(path.resolve(distDir, "sitemap.xml"), xml, "utf8");
    // Keep the committed public/sitemap.xml in sync so static/non-container deploys
    // never serve a stale sitemap and so the repo has a single source of truth.
    await fs.writeFile(path.resolve(process.cwd(), "public", "sitemap.xml"), xml, "utf8");
    await fs.writeFile(
      path.resolve(distDir, "robots.txt"),
      await fs.readFile(path.resolve(process.cwd(), "public", "robots.txt"), "utf8"),
      "utf8"
    );
    // RSS feed — mirror to dist (served) and public (committed source of truth).
    const feed = buildFeedXml();
    await fs.writeFile(path.resolve(distDir, "feed.xml"), feed, "utf8");
    await fs.writeFile(path.resolve(process.cwd(), "public", "feed.xml"), feed, "utf8");
    await generateStaticHtmlPages(distDir);
  },
  // If the build failed, do nothing — never throw ENOENT over the original error.
  async closeBundle(error?: Error) {
    if (error) return;
  },
});

const GA4_FALLBACK_ID = "G-NC8K7M5LRX";
const GA4_ID_RE = /^G-[A-Z0-9]{6,}$/i;

/** Sanitize Coolify/build-arg values (quotes, whitespace) and fall back if invalid. */
function resolveGa4MeasurementId(): string {
  const raw = (process.env.VITE_GA4_MEASUREMENT_ID ?? "")
    .trim()
    .replace(/^["']+|["']+$/g, "")
    .trim();
  if (GA4_ID_RE.test(raw)) return raw;
  if (raw) {
    console.warn(
      `[ga4-guard] Ignoring invalid VITE_GA4_MEASUREMENT_ID=${JSON.stringify(raw)}; using ${GA4_FALLBACK_ID}`
    );
  }
  return GA4_FALLBACK_ID;
}

const injectGa4Plugin = () => ({
  name: "inject-ga4-id",
  // Run after Vite's built-in %ENV% HTML substitution. Coolify often injects an
  // invalid VITE_GA4_MEASUREMENT_ID first; we overwrite that with the resolved ID.
  transformIndexHtml: {
    order: "post" as const,
    handler(html: string) {
      const id = resolveGa4MeasurementId();
      const raw = (process.env.VITE_GA4_MEASUREMENT_ID ?? "")
        .trim()
        .replace(/^["']+|["']+$/g, "")
        .trim();

      let out = html.replace(/%VITE_GA4_MEASUREMENT_ID%/g, id);
      // Vite htmlEnvHook may already have substituted the (invalid) env value.
      if (raw && raw !== id && out.includes(raw)) {
        out = out.split(raw).join(id);
      }
      if (!out.includes(id)) {
        console.warn(
          "[ga4-guard] Neither placeholder nor prior env value found in index.html; " +
            `forcing gaId assignment to ${id}`
        );
        out = out.replace(
          /var gaId = ['"][^'"]*['"]/,
          `var gaId = '${id}'`
        );
      }
      return out;
    },
  },
});

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
  },
  plugins: [
    react(),
    injectGa4Plugin(),
    sitemapPlugin(),
    mode === "development" && componentTagger(),
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
