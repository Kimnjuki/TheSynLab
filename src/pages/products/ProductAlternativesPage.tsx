import { Navigate, useParams } from "react-router-dom";
import { prefersToolCanonical } from "@/data/catalogCanonical";

/**
 * Legacy /products/:slug/alternatives URLs.
 * nginx already 301s these to the parent PDP; this client Navigate covers SPA
 * navigations and any edge miss. Do not render a noindex shell — that filled
 * GSC "Excluded by ‘noindex’ tag" for hundreds of /products/*/alternatives URLs.
 */
export default function ProductAlternativesPage() {
  const { slug = "" } = useParams<{ slug: string }>();
  if (!slug) return <Navigate to="/products" replace />;
  if (prefersToolCanonical(slug)) return <Navigate to={`/tool/${slug}`} replace />;
  return <Navigate to={`/products/${slug}`} replace />;
}
