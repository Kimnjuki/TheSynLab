/**
 * FEAT-004: Hub landing page – SEO list of products in a hub.
 * Route: /hub/:slug (e.g. /hub/productivity, /hub/collaboration, /hub/martech)
 *
 * SEO-1.3: URL slugs are ALWAYS hyphenated. Legacy underscore URLs
 * (/hub/ai_workflow, /hub/intelligent_home, /hub/hybrid_office) are 301-redirected
 * by nginx and additionally client-redirected here so no visitor or crawler ever
 * sees two live versions of the same hub. Underscores survive only as internal
 * data identifiers (Convex `hub` field) and are converted transparently below.
 */

import { useParams, Link, Navigate } from "react-router-dom";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import NewsletterSignupBanner from "@/components/newsletter/NewsletterSignupBanner";
import RelatedContent from "@/components/related/RelatedContent";
import { MetaTags } from "@/components/seo/MetaTags";
import { JsonLd } from "@/components/seo/JsonLd";
import { useProducts } from "@/hooks/convex/useProducts";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import ScoreBadge from "@/components/ScoreBadge";
import { ExternalLink, GitCompare } from "lucide-react";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { HubPillarHeader } from "@/components/seo/HubPillarHeader";
import { AdSlot } from "@/components/ads/AdSlot";
import { HubFacetedFilters, useHubFilters, applyHubFilters } from "@/components/HubFacetedFilters";
import { useAddToComparison } from "@/hooks/useAddToComparison";
import { catalogCanonicalPath } from "@/data/catalogCanonical";
import { getProductImage } from "@/lib/productImages";

const HUB_LABELS: Record<string, string> = {
  ai_workflow: "AI & Workflow",
  intelligent_home: "Intelligent Home",
  hybrid_office: "Hybrid Office",
};

// Hub → existing /best/:useCase list (only render the link when a real list exists).
const HUB_BEST_URL: Record<string, string> = {
  ai_workflow: "/best/productivity-tools",
  hybrid_office: "/best/productivity-tools",
};

export default function Hub() {
  const params = useParams<{ slug: string }>();

  const urlSlug = params.slug ?? "";
  // Convert back to the internal data identifier for Convex queries
  // ("ai-workflow" → "ai_workflow"); URLs themselves are never underscored.
  const hubSlug = urlSlug.replace(/-/g, "_");
  // All hooks must run unconditionally before any early return
  // (react-hooks/rules-of-hooks): the redirect below is evaluated after them.
  const { products, isLoading } = useProducts({
    hub: hubSlug,
    status: "active",
  });
  const { filters, setFilters } = useHubFilters();
  const { toggle: toggleCompare, isSelected: isCompareSelected, canAdd: canAddCompare } = useAddToComparison();
  const hubMeta = useQuery(api.hubs.getHubBySlug, { slug: hubSlug });

  // SEO-1.3: legacy underscore URLs → permanent client-side redirect to the
  // hyphenated canonical hub URL (mirrors the nginx 301; keeps SPA nav consistent).
  if (params.slug?.includes("_")) {
    return <Navigate replace to={`/hub/${params.slug.replace(/_/g, "-")}`} />;
  }

  const filteredProducts = applyHubFilters(products ?? [], filters);

  const title = HUB_LABELS[hubSlug] ?? urlSlug.replace(/-/g, " ");
  const description = `Compare ${title.toLowerCase()} tools and products side by side. Trust Scores, features, pricing, and real user data — find your best fit without the marketing noise.`;
  const canonical = `/hub/${urlSlug}`;

  const breadcrumbs = [
    { name: "Home", url: "/" },
    { name: "Hubs", url: "/" },
    { name: title, url: canonical },
  ];

  return (
    <div className="min-h-screen flex flex-col">
      <MetaTags
        title={`${title} — Best Tools Compared by Trust Score 2026 | TheSynLab`}
        description={description}
        canonical={canonical}
      />
      <JsonLd
        type="BreadcrumbList"
        breadcrumbs={breadcrumbs}
      />
      <JsonLd
        type="WebPage"
        custom={{
          name: `${title} | TheSynLab`,
          description,
          url: `https://thesynlab.com${canonical}`,
          mainEntity: {
            "@type": "ItemList",
            numberOfItems: products?.length ?? 0,
            itemListElement: (products ?? []).slice(0, 10).map((p: any, i: number) => ({
              "@type": "ListItem",
              position: i + 1,
              name: p.productName,
              url: `https://thesynlab.com/products/${p.productSlug}`,
            })),
          },
        }}
      />
      <Header />
      <main className="flex-1 container py-12">
        <HubPillarHeader
          title={title}
          description={description}
          pillarCount={hubMeta?.pillarCount}
          spokeCount={hubMeta?.spokeCount}
        />
        <AdSlot
          slotName="hub_hero_below"
          pageTemplate="hub_page"
          iabFormat="728x90"
          position="hero_below"
        />

        {/* ── Decision resources & how-we-test (audit §2 category page optimization) ── */}
        <div className="mb-6 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium text-muted-foreground">Start here:</span>
          <Button asChild size="sm" variant="outline">
            <Link to="/methodology">How we test &amp; score</Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link to="/compare">Compare tools</Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link to="/tco-calculator">3-year cost calculator</Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link to="/stack-builder">Build your stack</Link>
          </Button>
          {HUB_BEST_URL[hubSlug] && (
            <Button asChild size="sm" variant="outline">
              <Link to={HUB_BEST_URL[hubSlug]}>Best {title.toLowerCase()} picks</Link>
            </Button>
          )}
        </div>

        <HubFacetedFilters
          filters={filters}
          onChange={setFilters}
          productCount={filteredProducts.length}
        />

        {isLoading ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="h-64 bg-muted animate-pulse rounded-lg" />
            ))}
          </div>
        ) : !products?.length ? (
          <div className="text-center py-16">
            <p className="text-muted-foreground mb-4">No products in this hub yet.</p>
            <Button asChild variant="outline">
              <Link to="/compare">Browse all products</Link>
            </Button>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {(filteredProducts as any[]).map((p) => {
              const comparing = isCompareSelected(p._id);
              return (
                <Card key={p._id} className="overflow-hidden hover:shadow-lg transition-shadow">
                  <Link to={catalogCanonicalPath(p.productSlug)}>
                    <div className="aspect-video bg-muted">
                      <img
                        src={getProductImage(p as any)}
                        alt={p.productName}
                        title={p.productName}
                        width={640}
                        height={360}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  </Link>
                  <CardContent className="p-4 space-y-3">
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">{p.category ?? p.productType}</Badge>
                    </div>
                    <h2 className="font-semibold text-lg">
                      <Link to={catalogCanonicalPath(p.productSlug)} className="hover:underline">
                        {p.productName}
                      </Link>
                    </h2>
                    <p className="text-sm text-muted-foreground line-clamp-2">{p.description}</p>
                    <div className="flex items-center gap-2 flex-wrap">
                      {p.nova_trust_scores?.[0] && (
                        <ScoreBadge score={p.nova_trust_scores[0].total_score} label="Trust" type="trust" />
                      )}
                      {p.nova_integration_scores?.[0] && (
                        <ScoreBadge score={p.nova_integration_scores[0].total_score} label="Integration" type="integration" />
                      )}
                    </div>
                    <div className="flex gap-2">
                      <Button asChild size="sm" className="flex-1">
                        <Link to={catalogCanonicalPath(p.productSlug)}>
                          View review <ExternalLink className="ml-2 h-4 w-4" />
                        </Link>
                      </Button>
                      <Button
                        size="sm"
                        variant={comparing ? "default" : "outline"}
                        className="gap-1"
                        disabled={!comparing && !canAddCompare}
                        onClick={() => toggleCompare({ id: p._id, name: p.productName, slug: p.productSlug, category: p.category ?? p.productType })}
                      >
                        <GitCompare className="h-4 w-4" />
                        {comparing ? "Added" : "+ Compare"}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </main>

      <div className="mx-auto max-w-6xl px-4 py-6">
        <NewsletterSignupBanner variant="card" source={`hub_${hubSlug}`} />
      </div>

      <RelatedContent hubSlug={hubSlug} limit={4} />

      <Footer />
    </div>
  );
}
