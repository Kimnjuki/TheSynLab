import { Link, Navigate, useParams } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { MetaTags } from "@/components/seo/MetaTags";
import { JsonLd } from "@/components/seo/JsonLd";
import { prefersToolCanonical, resolveGhostSlugPath, toolCanonicalPath } from "@/data/catalogCanonical";
import { resolveProductVsRedirect } from "@/data/vsCanonical";
import { STATIC_PRODUCTS, type StaticProduct } from "@/data/staticProductData";
import { ProductHero } from "@/components/pdp/ProductHero";
import { QuickStatsBar } from "@/components/pdp/QuickStatsBar";
import { VisualStoryGallery } from "@/components/pdp/VisualStoryGallery";
import { BenchmarkDashboard } from "@/components/pdp/BenchmarkDashboard";
import { WorkflowRecipeCard } from "@/components/pdp/WorkflowRecipeCard";
import { AlternativesStrip } from "@/components/pdp/AlternativesStrip";
import NewsletterSignupBanner from "@/components/newsletter/NewsletterSignupBanner";
import AffiliateDisclosureBanner from "@/components/AffiliateDisclosureBanner";
import StickyCtaRail from "@/components/pdp/StickyCtaRail";
import VerdictCtaBox from "@/components/pdp/VerdictCtaBox";
import MidPageCta from "@/components/pdp/MidPageCta";
import MobileStickyBar from "@/components/pdp/MobileStickyBar";
import ContextualEmailCapture from "@/components/contextual/ContextualEmailCapture";
import RelatedContent from "@/components/related/RelatedContent";
import { CoreMetaPanel } from "@/components/pdp/CoreMetaPanel";
import { RoiEstimatorCard } from "@/components/pdp/RoiEstimatorCard";
import { DecisionSummaryCard } from "@/components/pdp/DecisionSummaryCard";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { Bell, Layers, ExternalLink, DollarSign, Star, TrendingUp, Shield } from "lucide-react";
import { useViewTracking, trackConversion } from "@/hooks/useViewTracking";
import { getPurchaseUrl, buildAffiliateUrl } from "@/lib/affiliateLinks";
import { buildDefaultGallerySlides } from "@/lib/productImages";
import { toast } from "sonner";

/** Convex-shaped PDP payload built from the static catalog when Convex misses a seeded slug. */
function detailsFromStatic(p: StaticProduct) {
  return {
    _id: `static-${p.productSlug}`,
    productName: p.productName,
    productSlug: p.productSlug,
    description: p.description,
    category: p.category,
    subcategory: p.subcategory,
    features: p.features,
    price: p.price,
    priceCurrency: p.priceCurrency,
    priceModel: p.priceModel,
    hubSlug: p.hub,
    featuredImageUrl: undefined as string | undefined,
    galleryImages: [] as string[],
    gallerySlides: [] as unknown[],
    videoUrl: undefined as string | undefined,
    officialWebsite: undefined as string | undefined,
    affiliateUrl: undefined as string | undefined,
    verdictSummary: p.llmCitationSummary || p.pros[0],
    trustScore: { totalScore: p.trustScore, total: p.trustScore, isVerified: false, testedDate: undefined as string | undefined },
    integrationScore: { totalScore: p.integrationScore, total: p.integrationScore },
    tcoScore: { costTier: `$${p.estimatedTco}/yr`, estimatedAnnualCost: p.estimatedTco },
    meta: {
      bestForTags: p.bestFor,
      whoShouldUse: p.bestFor.join(", "),
      whoShouldAvoid: p.cons[0],
      pricingNote: `Starting at $${p.price}`,
    },
    recipes: [] as unknown[],
    alternatives: [] as unknown[],
    competitors: [] as unknown[],
    benchmarkData: undefined as unknown,
    riskBadge: undefined as string | undefined,
    labCertified: false,
    _isStaticFallback: true,
  };
}

export default function ProductDetailPage() {
  const { slug = "" } = useParams();
  const { user } = useAuth();
  const convexDetails = useQuery(api.products.getProductDetailsBySlug, { slug });
  const addBookmark = useMutation(api.productBookmarks.insert);
  const addAlert = useMutation(api.productAlerts.insert);

  const { totalViews } = useViewTracking('product', slug);

  // Legacy /products/:a-vs-:b duplicates → canonical /vs/ (or nearest product).
  const vsRedirect = slug ? resolveProductVsRedirect(slug) : null;
  if (vsRedirect) {
    return <Navigate to={vsRedirect} replace />;
  }

  // Ghost catalog slugs (lastpass, pipedrive, …) → live destination.
  // Without this, missing nginx 301s soft-serve the homepage shell and Google
  // reports "Alternative page with proper canonical" pointing at /.
  const ghostPath = slug ? resolveGhostSlugPath(slug) : null;
  if (ghostPath && ghostPath !== `/products/${slug}`) {
    return <Navigate to={ghostPath} replace />;
  }

  // Dual-catalog: prefer /tool/:slug when both catalogs share this slug.
  if (slug && prefersToolCanonical(slug)) {
    return <Navigate to={toolCanonicalPath(slug)} replace />;
  }

  if (convexDetails === undefined) {
    // Do NOT set noindex while Convex loads — Googlebot often snapshots this
    // intermediate state and GSC reports "Excluded by ‘noindex’ tag". Leave
    // MetaTags out so prerendered index,follow / canonical stay intact.
    return (
      <div className="min-h-screen">
        <Header /><main className="container py-10">Loading...</main><Footer />
      </div>
    );
  }

  const staticProduct = !convexDetails
    ? STATIC_PRODUCTS.find((p) => p.productSlug === slug)
    : undefined;
  // Known catalog slug missing from Convex must stay index,follow — never flash
  // "Product Not Found" noindex over a prerendered PDP (heap/hotjar/etc. in GSC).
  const details = convexDetails ?? (staticProduct ? detailsFromStatic(staticProduct) : null);

  if (!details) {
    return (
      <div className="min-h-screen">
        <MetaTags title="Product Not Found | TheSynLab" description="This product page does not exist." canonical="" noindex />
        <Header /><main className="container py-10">Product not found.</main><Footer />
      </div>
    );
  }

  const isStaticFallback = Boolean((details as { _isStaticFallback?: boolean })._isStaticFallback);

  const onAddToStack = async () => {
    if (isStaticFallback) return toast.error("Sign in after the live catalog syncs to save this product");
    if (!user) return toast.error("Sign in to save to your stack");
    await addBookmark({ userId: user.id, productId: details._id, listName: "default" });
    toast.success("Added to My Stack");
  };

  const onSubscribe = async () => {
    if (isStaticFallback) return toast.error("Sign in after the live catalog syncs to subscribe");
    if (!user) return toast.error("Sign in to subscribe");
    await addAlert({ userId: user.id, productId: details._id, alertType: "changelog" });
    toast.success("Subscribed to updates");
  };

  const canonical = `https://thesynlab.com/products/${details.productSlug}`;
  const seoTitle = `${details.productName} Review ${new Date().getFullYear()} — Trust Score, Integrations & Workflow Verdict | TheSynLab`;
  const seoDesc = `TheSynLab deep-dive on ${details.productName}: benchmarked trust score, integration depth, workflow recipes, and a clear verdict.`;

  const featureList: string[] = Array.isArray(details.features)
    ? details.features.map((f: any) => (typeof f === "string" ? f : f?.name ?? "")).filter(Boolean)
    : [];

  return (
    <div className="min-h-screen bg-background">
      <MetaTags title={seoTitle} description={seoDesc} canonical={canonical} ogImage={details.featuredImageUrl} ogType="product" />
      <JsonLd
        type="SoftwareApplication"
        softwareApp={{
          name: details.productName,
          description: details.description || seoDesc,
          url: canonical,
          image: details.featuredImageUrl,
          applicationCategory: details.category ?? "SoftwareApplication",
          price: details.price,
          priceCurrency: details.priceCurrency,
          rating: details.trustScore?.totalScore,
          reviewCount: details.trustScore ? 1 : undefined,
          featureList,
          screenshots: details.galleryImages,
        }}
      />
      <JsonLd
        type="FAQPage"
        faq={[
          { question: `Is ${details.productName} worth it?`, answer: details.verdictSummary || "Depends on team needs and stack fit." },
          { question: `What is ${details.productName} best for?`, answer: details.meta?.whoShouldUse || "General productivity and workflow optimization." },
          ...(details.meta?.avoidIfTags?.length ? [{ question: `Who should avoid ${details.productName}?`, answer: details.meta.whoShouldAvoid || details.meta.avoidIfTags.join(", ") }] : []),
        ]}
      />
      <JsonLd type="BreadcrumbList" breadcrumbs={[{ name: "Home", url: "/" }, { name: "Products", url: "/products" }, { name: details.productName, url: `/products/${details.productSlug}` }]} />
      <Header />

      <main className="container mx-auto px-4 py-8">
        <div className="mb-4 text-sm text-muted-foreground">
          <Link to="/" className="hover:underline">Home</Link> / <Link to="/compare" className="hover:underline">Products</Link> / <span>{details.productName}</span>
        </div>

        <ProductHero
          product={details}
          bestForTags={details.meta?.bestForTags}
          trustScore={details.trustScore?.totalScore}
          integrationScore={details.integrationScore?.totalScore}
          tcoTier={details.tcoScore?.costTier}
          riskBadge={details.riskBadge}
          labCertified={details.labCertified}
          isVerified={details.trustScore?.isVerified}
          onAddToStack={onAddToStack}
          onSubscribe={onSubscribe}
        />

        <AffiliateDisclosureBanner className="mb-4" />
        {/* Affiliate / Price CTA Strip — drives income by linking to product site */}
        <div className="mt-6 rounded-xl border border-primary/20 bg-gradient-to-r from-primary/5 via-primary/10 to-secondary/5 p-4 md:p-6">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="hidden md:flex w-10 h-10 rounded-full bg-primary/10 items-center justify-center">
                <DollarSign className="w-5 h-5 text-primary" />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">
                  {details.meta?.pricingNote || `Starting at ${details.price || details.tcoScore?.costTier || 'Varies'}`}
                </p>
                <p className="text-xs text-muted-foreground">
                  {details.meta?.affiliateNote || 'Check current pricing and availability'}
                </p>
              </div>
            </div>
            <div className="flex gap-2 w-full md:w-auto">
              <Button
                className="gap-2 flex-1 md:flex-initial"
                onClick={() => {
                  trackConversion('product', slug, 'affiliate_click');
                  const affUrl = getPurchaseUrl(details.affiliateUrl, details.officialWebsite, details.productName);
                  trackConversion('product', slug, 'affiliate_click');
                  window.open(affUrl, '_blank', 'noopener');
                }}
              >
                <ExternalLink className="w-4 h-4" />
                Check Price
              </Button>
              <Button
                variant="outline"
                className="gap-2 flex-1 md:flex-initial"
                onClick={() => {
                  window.open(`https://www.google.com/search?q=${encodeURIComponent(details.productName + ' reviews ' + new Date().getFullYear())}`, '_blank', 'noopener');
                }}
              >
                <Star className="w-4 h-4" />
                See Deals
              </Button>
            </div>
          </div>
          {/* Trust badge */}
          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span className="flex items-center gap-1"><Shield className="w-3 h-3 text-success" /> Independent review</span>
            <span className="flex items-center gap-1"><TrendingUp className="w-3 h-3 text-primary" /> Prices updated regularly</span>
            {details.meta?.affiliateDisclosure && (
              <span className="text-[10px] text-muted-foreground/60">{details.meta.affiliateDisclosure}</span>
            )}
          </div>
        </div>

        <div className="mt-6">
          <DecisionSummaryCard
            bestForTags={details.meta?.bestForTags}
            avoidIfTags={details.meta?.avoidIfTags}
            stackFitRole={details.meta?.stackFitRole}
            maturityLevel={details.meta?.maturityLevel}
            learningCurve={details.meta?.learningCurve}
            timeToFirstValueMinutes={details.meta?.timeToFirstValueMinutes}
            costTier={details.tcoScore?.costTier ?? details.meta?.costTier}
            lockInRisk={details.meta?.lockInRisk}
            whoShouldUse={details.meta?.whoShouldUse}
            whoShouldAvoid={details.meta?.whoShouldAvoid}
          />
        </div>

        <div className="mt-6">
          <VerdictCtaBox
            productName={details.productName}
            productSlug={slug}
            score={details.trustScore?.total}
            bullets={details.meta?.verdictBullets}
            affiliateUrl={getPurchaseUrl(details.affiliateUrl, details.officialWebsite, details.productName)}
            alternativesCount={details.competitors?.length}
          />
        </div>

        <div className="mt-4"><QuickStatsBar
          timeToFirstValueMinutes={details.meta?.timeToFirstValueMinutes}
          setupDifficulty={details.meta?.setupDifficulty}
          learningCurve={details.meta?.learningCurve}
          benchmarkedWorkflowCount={details.meta?.benchmarkedWorkflowCount}
          lastReviewedAt={details.trustScore?.testedDate}
          releaseCadence={details.meta?.releaseCadence}
        /></div>

        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr),320px]">
          <div className="space-y-8">
            <VisualStoryGallery
              slides={
                (details.gallerySlides ?? []).length > 0
                  ? (details.gallerySlides as any)
                  : (buildDefaultGallerySlides(details) as any)
              }
            />

            <section className="space-y-4">
              <h2 className="text-xl font-semibold">Narrative description & use cases</h2>
              <Card>
                <CardHeader><CardTitle className="text-base">What it does</CardTitle></CardHeader>
                <CardContent><p className="text-sm text-muted-foreground">{details.description || "No description yet."}</p></CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-base">TheSynLab verdict</CardTitle></CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <p>{details.verdictSummary || "Editorial verdict pending."}</p>
                  {details.meta?.replacesTools?.length ? <p><strong>Replaces:</strong> {details.meta.replacesTools.join(", ")}</p> : null}
                  <p><strong>Who should use:</strong> {details.meta?.whoShouldUse || "General users evaluating workflow fit."}</p>
                  <p><strong>Who should avoid:</strong> {details.meta?.whoShouldAvoid || "Teams requiring unsupported integrations."}</p>
                </CardContent>
              </Card>
              {!!details.meta?.useCases?.length && (
                <div className="grid gap-3 md:grid-cols-2">
                  {details.meta.useCases.slice(0, 5).map((uc: any, idx: number) => (
                    <Card key={`${uc.title}-${idx}`} className="border-primary/20">
                      <CardContent className="p-4">
                        <p className="font-semibold">{uc.title}</p>
                        <p className="text-sm text-muted-foreground">{uc.description}</p>
                        {uc.audienceTag && <Badge variant="outline" className="mt-2">{uc.audienceTag}</Badge>}
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </section>

            <section className="space-y-3">
              <h2 className="text-xl font-semibold">Workflow recipes</h2>
              <div className="grid gap-4 md:grid-cols-2">
                {(details.recipes ?? []).slice(0, 4).map((r: any) => (
                  <WorkflowRecipeCard key={r._id} recipe={r} />
                ))}
              </div>
            </section>

            <BenchmarkDashboard trustScore={details.trustScore} integrationScore={details.integrationScore} benchmarkData={details.benchmarkData} />
            {!isStaticFallback && <RoiEstimatorCard productId={details._id as any} userId={user?.id} />}
            <AlternativesStrip alternatives={(details.alternatives ?? []) as any} />
            <div className="mt-8">
              <NewsletterSignupBanner variant="card" source={`product_${details.productSlug}`} />
            </div>
            <RelatedContent productSlug={details.productSlug} hubSlug={details.hubSlug || details.category} />
          </div>

          <div>
            <CoreMetaPanel product={details} meta={details.meta} />
          </div>
        </div>
      </main>

      <div className="fixed inset-x-0 bottom-0 z-50 border-t bg-background/95 p-3 backdrop-blur md:hidden">
        <div className="container mx-auto flex gap-2">
          <Button className="flex-1" onClick={onAddToStack} aria-label="Add this product to my stack">
            <Layers className="h-4 w-4" /> Add to stack
          </Button>
          <Button className="flex-1" variant="outline" onClick={onSubscribe} aria-label="Subscribe to product updates">
            <Bell className="h-4 w-4" /> Subscribe
          </Button>
        </div>
      </div>

      <ContextualEmailCapture scrollThreshold={55} triggerOn="scroll" source="product-detail" />
      <StickyCtaRail
        productName={details.productName}
        productSlug={slug}
        priceFrom={details.price || details.tcoScore?.costTier}
        trustScore={details.trustScore?.total}
        integrationScore={details.integrationScore?.total}
        affiliateUrl={getPurchaseUrl(details.affiliateUrl, details.officialWebsite, details.productName)}
      />
      <MobileStickyBar
        productName={details.productName}
        priceFrom={details.price || details.tcoScore?.costTier}
        affiliateUrl={getPurchaseUrl(details.affiliateUrl, details.officialWebsite, details.productName)}
      />
      <Footer />
    </div>
  );
}
