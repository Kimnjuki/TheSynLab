/**
 * Dual-catalog consolidation for indexing.
 * When the same slug exists in saasTools (/tool/:slug) and STATIC_PRODUCTS
 * (/products/:slug), Google often picks a different canonical than we intend.
 * Prefer the dedicated /tool/:slug review as the indexable URL.
 */

export const TOOL_CANONICAL_OVER_PRODUCT = [
  "airops",
  "blaze-ai",
  "lalal-ai",
  "magical-ai",
  "mubert",
  "murf-ai",
  "opus-clip",
  "play-ht",
  "remnote",
  "slite",
  "superwhisper",
  "syllaby",
  "tactiq",
  "taskade",
  "textexpander",
  "wispr-flow",
  "writesonic",
] as const;

const overlapSet = new Set<string>(TOOL_CANONICAL_OVER_PRODUCT);

export function prefersToolCanonical(slug: string): boolean {
  return overlapSet.has(slug);
}

export function toolCanonicalPath(slug: string): string {
  return `/tool/${slug}`;
}

export function toolCanonicalUrl(slug: string): string {
  return `https://thesynlab.com/tool/${slug}`;
}

/**
 * Alternative-slug ghosts referenced in catalogs but without their own page.
 * Keep in sync with nginx.conf 301s — GSC "Not found (404)" for /tool/* and
 * /products/* of these slugs.
 */
export const GHOST_SLUG_REDIRECTS: Readonly<Record<string, string>> = {
  // Ecommerce / payments
  woocommerce: "/products/shopify",
  bigcommerce: "/products/shopify",
  squarespace: "/products/shopify",
  paypal: "/products/stripe",
  square: "/products/stripe",
  adyen: "/products/stripe",
  // Design
  "adobe-xd": "/products/figma",
  sketch: "/products/figma",
  "adobe-express": "/products/canva",
  pixlr: "/tool/photopea",
  photopea: "/tool/photopea",
  // SaaS-tool ghost alts (referenced in saasTools alternativeSlugs)
  tactical: "/tool/taskade",
  tiptap: "/tool/relume-io",
  wonsulting: "/tool/enhancecv",
  // Dev / PM
  gitlab: "/products/github",
  bitbucket: "/products/github",
  sourcehut: "/products/github",
  linear: "/products/jira",
  "monday-com": "/products/clickup",
  // Notes / writing
  obsidian: "/products/notion",
  hemingway: "/products/grammarly",
  languagetool: "/products/grammarly",
  proWritingAid: "/products/prowritingaid",
  "things-3": "/products/todoist",
  // CRM
  zoho: "/products/hubspot",
  pipedrive: "/products/hubspot",
  freshworks: "/products/hubspot",
  "zoho-crm": "/products/salesforce",
  "pipedrive-crm": "/products/salesforce",
  // Security / sheets / meetings / AI
  lastpass: "/products/1password",
  dashlane: "/products/1password",
  bitwarden: "/products/1password",
  "google-sheets": "/products/airtable",
  smartsheet: "/products/airtable",
  "google-meet": "/products/zoom",
  webex: "/products/zoom",
  "gemini-advanced": "/products/chatgpt-plus",
  "perplexity-pro": "/products/chatgpt-plus",
  // Hardware hubs (alts point here until dedicated PDPs exist)
  "philips-hue": "/hub/intelligent-home",
  "ring-video-doorbell": "/hub/intelligent-home",
  "ecobee-smart-thermostat": "/hub/intelligent-home",
  "herman-miller-aeron": "/hub/hybrid-office",
  "logitech-mx-master-3s": "/hub/hybrid-office",
  "caldigit-ts4": "/hub/hybrid-office",
};

/** Resolve a catalog slug that may be a ghost alternative to a live path. */
export function resolveGhostSlugPath(slug: string): string | null {
  return GHOST_SLUG_REDIRECTS[slug] ?? null;
}

/**
 * Canonical path for a catalog slug: ghost hub/product → /tool overlap → /products.
 * Use for internal links so crawlers never hit a 301 hop.
 */
export function catalogCanonicalPath(slug: string): string {
  const ghost = resolveGhostSlugPath(slug);
  if (ghost) return ghost;
  if (prefersToolCanonical(slug)) return toolCanonicalPath(slug);
  return `/products/${slug}`;
}