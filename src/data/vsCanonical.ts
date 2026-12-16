/**
 * Canonical /vs/:a-vs-:b pair direction — mirrors vite.config.ts comparePairs
 * and nginx reverse-order 301s. Used by SPA redirects from /products/:a-vs-:b.
 */

import { STATIC_PRODUCTS } from "@/data/staticProductData";
import {
  prefersToolCanonical,
  resolveGhostSlugPath,
  toolCanonicalPath,
} from "@/data/catalogCanonical";

/** Preferred left→right order for indexed comparison URLs (seed list). */
export const VS_CANONICAL_PAIRS: ReadonlyArray<readonly [string, string]> = [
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

const pairKey = (a: string, b: string) => `${a}::${b}`;

const canonicalByEitherOrder = new Map<string, string>();
for (const [a, b] of VS_CANONICAL_PAIRS) {
  const path = `/vs/${a}-vs-${b}`;
  canonicalByEitherOrder.set(pairKey(a, b), path);
  canonicalByEitherOrder.set(pairKey(b, a), path);
}

// Union same-job product↔alternative pairs so SPA redirects match build.
// Cross-subcategory hub-mesh pairs are excluded (see vite.config.ts).
const staticSlugSet = new Set(STATIC_PRODUCTS.map((p) => p.productSlug));
const productBySlug = new Map(STATIC_PRODUCTS.map((p) => [p.productSlug, p] as const));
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

/** Live destination for a catalog slug (ghost hub, /tool, or /products). */
function liveProductPath(slug: string): string | null {
  const ghost = resolveGhostSlugPath(slug);
  if (ghost) return ghost;
  if (!staticSlugSet.has(slug)) return null;
  if (prefersToolCanonical(slug)) return toolCanonicalPath(slug);
  return `/products/${slug}`;
}

for (const product of STATIC_PRODUCTS) {
  const a = product.productSlug;
  if (!isLiveCompareSlug(a)) continue;
  for (const b of product.alternativeSlugs) {
    if (!isLiveCompareSlug(b) || a === b) continue;
    const existing =
      canonicalByEitherOrder.get(pairKey(a, b)) ||
      canonicalByEitherOrder.get(pairKey(b, a));
    if (existing) continue;
    if (!isSameJobPair(a, b)) continue;
    const [left, right] = a <= b ? [a, b] : [b, a];
    const path = `/vs/${left}-vs-${right}`;
    canonicalByEitherOrder.set(pairKey(left, right), path);
    canonicalByEitherOrder.set(pairKey(right, left), path);
  }
}

/** Extra GSC orphans → nearest real destination (product or vs). */
const PRODUCT_VS_FALLBACKS: Record<string, string> = {
  "make-vs-ifttt": "/vs/zapier-vs-make",
  "airtable-vs-tactiq": "/products/airtable",
  "tactiq-vs-airtable": "/products/airtable",
  "chatgpt-plus-vs-ifttt": "/products/chatgpt-plus",
  "ifttt-vs-chatgpt-plus": "/products/chatgpt-plus",
  "magical-ai-vs-clickup": "/products/clickup",
  "clickup-vs-magical-ai": "/products/clickup",
  "github-vs-bitbucket": "/products/github",
  "github-vs-gitlab": "/products/github",
  "github-vs-sourcehut": "/products/github",
  "prowritingaid-vs-languagetool": "/vs/prowritingaid-vs-grammarly",
  "grammarly-vs-languagetool": "/vs/prowritingaid-vs-grammarly",
  "languagetool-vs-grammarly": "/vs/prowritingaid-vs-grammarly",
  "languagetool-vs-prowritingaid": "/vs/prowritingaid-vs-grammarly",
  "canva-vs-adobe-express": "/products/canva",
  "canva-vs-github": "/products/canva",
  "github-vs-canva": "/products/canva",
  "canva-vs-grammarly": "/products/canva",
  "grammarly-vs-canva": "/products/canva",
  "canva-vs-confluence": "/products/canva",
  "confluence-vs-canva": "/products/canva",
  "canva-vs-prowritingaid": "/products/canva",
  "prowritingaid-vs-canva": "/products/canva",
  "github-vs-grammarly": "/products/github",
  "grammarly-vs-github": "/products/github",
  "github-vs-confluence": "/products/github",
  "confluence-vs-github": "/products/github",
  "github-vs-prowritingaid": "/products/github",
  "prowritingaid-vs-github": "/products/github",
  "grammarly-vs-confluence": "/products/grammarly",
  "confluence-vs-grammarly": "/products/grammarly",
  "confluence-vs-prowritingaid": "/products/confluence",
  "prowritingaid-vs-confluence": "/products/confluence",
  "todoist-vs-canva": "/products/todoist",
  "canva-vs-todoist": "/products/todoist",
  "todoist-vs-github": "/products/todoist",
  "github-vs-todoist": "/products/todoist",
  "todoist-vs-grammarly": "/products/todoist",
  "grammarly-vs-todoist": "/products/todoist",
  "todoist-vs-confluence": "/products/todoist",
  "confluence-vs-todoist": "/products/todoist",
  "todoist-vs-prowritingaid": "/products/todoist",
  "prowritingaid-vs-todoist": "/products/todoist",
  "asana-vs-canva": "/products/asana",
  "canva-vs-asana": "/products/asana",
  "asana-vs-github": "/products/asana",
  "github-vs-asana": "/products/asana",
  "asana-vs-grammarly": "/products/asana",
  "grammarly-vs-asana": "/products/asana",
  "asana-vs-confluence": "/products/asana",
  "confluence-vs-asana": "/products/asana",
  "asana-vs-prowritingaid": "/products/asana",
  "prowritingaid-vs-asana": "/products/asana",
  "notion-vs-canva": "/products/notion",
  "canva-vs-notion": "/products/notion",
  "notion-vs-github": "/products/notion",
  "github-vs-notion": "/products/notion",
  "notion-vs-grammarly": "/products/notion",
  "grammarly-vs-notion": "/products/notion",
  "notion-vs-prowritingaid": "/products/notion",
  "prowritingaid-vs-notion": "/products/notion",
  "hubspot-vs-salesforce": "/vs/hubspot-vs-salesforce",
  "salesforce-vs-hubspot": "/vs/hubspot-vs-salesforce",
  "canva-vs-figma": "/vs/canva-vs-figma",
  "figma-vs-canva": "/vs/canva-vs-figma",
  "figma-vs-adobe-xd": "/products/figma",
  "figma-vs-sketch": "/products/figma",
  "make-vs-n8n": "/vs/make-vs-n8n",
  "n8n-vs-make": "/vs/make-vs-n8n",
  "canva-vs-photopea": "/products/canva",
  "teams-vs-mattermost": "/vs/slack-vs-teams",
  "grammarly-vs-hemingway": "/vs/prowritingaid-vs-grammarly",
  "discord-vs-guilded": "/vs/slack-vs-discord",
  // Real comparison lives as a lab article — never send Notion/Obsidian demand to Asana.
  "notion-vs-obsidian": "/blog/notion-vs-obsidian-productivity-comparison",
  "obsidian-vs-notion": "/blog/notion-vs-obsidian-productivity-comparison",
  "hubspot-vs-zoho": "/products/hubspot",
  "grammarly-vs-prowritingaid": "/vs/prowritingaid-vs-grammarly",
  "shopify-vs-woocommerce": "/products/shopify",
  "shopify-vs-bigcommerce": "/products/shopify",
  "shopify-vs-squarespace": "/products/shopify",
  "1password-vs-dashlane": "/products/1password",
  "1password-vs-lastpass": "/products/1password",
  "1password-vs-bitwarden": "/products/1password",
  "stripe-vs-paypal": "/products/stripe",
  "stripe-vs-square": "/products/stripe",
  "stripe-vs-adyen": "/products/stripe",
  "zoom-vs-google-meet": "/products/zoom",
  "zoom-vs-webex": "/products/zoom",
  "jira-vs-linear": "/products/jira",
  "asana-vs-monday-com": "/products/asana",
  "clickup-vs-monday-com": "/products/clickup",
};

/**
 * Resolve /products/:slug when slug looks like "a-vs-b".
 * Returns a path to redirect to, or null if not a comparison slug.
 */
export function resolveProductVsRedirect(slug: string): string | null {
  const normalized = slug.trim().toLowerCase();
  if (!normalized.includes("-vs-")) return null;

  const fallback = PRODUCT_VS_FALLBACKS[normalized];
  if (fallback) return fallback;

  const parts = normalized.split("-vs-");
  if (parts.length < 2) return null;
  const a = parts[0];
  const b = parts.slice(1).join("-vs-");
  if (!a || !b) return null;

  const known = canonicalByEitherOrder.get(pairKey(a, b));
  if (known) return known;

  // Do NOT invent /vs/{a}-vs-{b} for arbitrary catalog pairs. Missing /vs/
  // prerenders historically served 404.html noindex (GSC "Excluded by
  // noindex"). Only pairs in canonicalByEitherOrder are safe /vs/ destinations;
  // everything else collapses to a live product, tool, or hub.
  return liveProductPath(a) ?? liveProductPath(b) ?? "/compare";
}

/** Preferred /vs/ path for a pair, or null if not a known comparison. */
export function resolveVsCanonicalPath(slug: string): string | null {
  const normalized = slug.trim().toLowerCase();
  if (!normalized.includes("-vs-")) return null;
  const parts = normalized.split("-vs-");
  if (parts.length < 2) return null;
  const a = parts[0];
  const b = parts.slice(1).join("-vs-");
  if (!a || !b) return null;
  return canonicalByEitherOrder.get(pairKey(a, b)) ?? null;
}