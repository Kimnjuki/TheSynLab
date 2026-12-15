import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { MetaTags } from "@/components/seo/MetaTags";
import { StackArchitectChat } from "@/components/ai/StackArchitectChat";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Link } from "react-router-dom";
import { Layers, Sparkles } from "lucide-react";

export default function StackArchitect() {
  return (
    <div className="min-h-screen flex flex-col">
      <MetaTags
        title="AI Stack Architect — Personalized SaaS Stack Recommendations | TheSynLab"
        description="Get a personalized SaaS and productivity stack recommendation from TheSynLab AI Stack Architect. Describe your role, budget, and goals to receive tool picks with Trust Scores, TCO estimates, and integration risk."
        canonical="/ai/stack-architect"
      />
      <Header />

      <main className="flex-1">
        <section className="bg-gradient-to-br from-primary/5 to-secondary/5 py-12">
          <div className="container mx-auto px-4">
            <div className="max-w-3xl">
              <h1 className="text-4xl font-bold text-foreground mb-2 flex items-center gap-3">
                <Sparkles className="h-8 w-8 text-primary" />
                AI Stack Architect
              </h1>
              <p className="text-muted-foreground max-w-2xl mt-3">
                Describe your role, budget, and goals — the AI Stack Architect will
                recommend a personalized product stack with estimated costs, trust
                risk levels, and integration complexity grounded in TheSynLab Trust
                Scores and Integration Scores.
              </p>
            </div>
          </div>
        </section>

        <div className="container mx-auto px-4 py-10">
          <div className="grid lg:grid-cols-3 gap-8">
            {/* Chat */}
            <div className="lg:col-span-2 space-y-8">
              <StackArchitectChat />

              <section className="prose prose-neutral dark:prose-invert max-w-none">
                <h2>What the AI Stack Architect optimizes for</h2>
                <p>
                  Most teams assemble tools from blog roundups and vendor landing
                  pages, then discover lock-in, overlapping subscriptions, or weak
                  integrations months later. The Stack Architect shortens that loop
                  by mapping your constraints to products TheSynLab already scores
                  for trust, integration depth, and ownership cost.
                </p>
                <p>
                  Recommendations favor stacks that share authentication, export
                  paths, and automation surfaces (API, Zapier/Make, native
                  connectors) so you are not stitching five incompatible systems.
                  When two tools score similarly on Trust Score, the architect
                  prefers the lower estimated annual seat cost and clearer exit
                  path.
                </p>
                <h2>How to get a useful recommendation</h2>
                <ol>
                  <li>
                    State your role and team size (solo founder, 5-person product
                    team, 50-person ops org).
                  </li>
                  <li>
                    Give a monthly or annual software budget, including what you
                    already pay for.
                  </li>
                  <li>
                    Name must-have jobs: docs, CRM, automation, design, meeting
                    notes, CI/CD, or smart-home control.
                  </li>
                  <li>
                    Call out hard constraints: self-host only, SOC 2, offline,
                    Microsoft 365, or Google Workspace.
                  </li>
                </ol>
                <h2>After you get a stack</h2>
                <p>
                  Validate picks in the{" "}
                  <Link to="/stack-builder">Stack Builder</Link>, compare pairs on{" "}
                  <Link to="/compare">Compare</Link>, and read full Trust Score
                  write-ups on product and tool review pages. For methodology, see{" "}
                  <Link to="/methodology">how we score tools</Link> and the{" "}
                  <Link to="/trust-index">Trust Index</Link>.
                </p>
                <h2>FAQ</h2>
                <h3>Is the AI Stack Architect free?</h3>
                <p>
                  Yes. You can describe your needs and receive stack suggestions
                  without creating a paid account. Saving a stack to My Stack may
                  require sign-in.
                </p>
                <h3>Does affiliate status change recommendations?</h3>
                <p>
                  No. Rankings and Trust Scores are editorial. Affiliate links may
                  appear on review pages, but they do not feed the architect&apos;s
                  selection logic. See our{" "}
                  <Link to="/disclosure">affiliate disclosure</Link>.
                </p>
                <h3>How is this different from the Stack Quiz?</h3>
                <p>
                  The <Link to="/stack-quiz">Stack Quiz</Link> is a guided
                  multiple-choice flow. The Stack Architect accepts free-form
                  constraints and can negotiate tradeoffs (budget vs depth vs
                  privacy) in conversation.
                </p>
              </section>
            </div>

            {/* Sidebar */}
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Layers className="h-4 w-4" />
                    Explore More
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <Link to="/stack-builder" className="block">
                    <Button variant="outline" className="w-full justify-start gap-2">
                      <Layers className="h-4 w-4" />
                      Stack Builder
                    </Button>
                  </Link>
                  <Link to="/stack-quiz" className="block">
                    <Button variant="outline" className="w-full justify-start gap-2">
                      Stack Quiz
                    </Button>
                  </Link>
                  <Link to="/my-stack" rel="nofollow" className="block">
                    <Button variant="outline" className="w-full justify-start gap-2">
                      My Stack
                    </Button>
                  </Link>
                  <Link to="/workflows" className="block">
                    <Button variant="outline" className="w-full justify-start gap-2">
                      Workflow Blueprints
                    </Button>
                  </Link>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">How it works</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm text-muted-foreground">
                  <p>
                    1. Tell the architect your role, team size, and budget.
                  </p>
                  <p>
                    2. Receive a recommended product stack with cost estimates.
                  </p>
                  <p>
                    3. Build and validate your final stack with the Stack Builder.
                  </p>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}