import { For, Show, createSignal, type JSX } from 'solid-js';
import { ArrowRight, CopyIcon, GithubIcon, Logo } from './Icons';
import { copyText } from '../lib/store';
import { Button, buttonVariants } from './ui/button';
import { Card } from './ui/card';
import { cn } from '../lib/utils';

const REPO_URL = 'https://github.com/fardeenxyz/xrayads';
/** The MCP endpoint of whichever deployment serves this page (hosted or self-hosted). */
const mcpUrl = (): string => (typeof window !== 'undefined' ? `${window.location.origin}/mcp` : 'https://xrayads.com/mcp');
/** This deployment's dashboard URL. */
const appUrl = (): string => (typeof window !== 'undefined' ? `${window.location.origin}/app` : 'https://xrayads.com/app');

/** One feature, one real screenshot. Every shot sits in the same 4:3 frame, so all rows carry equal weight. */
const FEATURES = [
  {
    title: 'Every ad, ranked by how long it has run',
    body: 'Long-running ads are the ones still working. XrayAds sorts them first and breaks each one down: the hook, the angle, the offer and what the landing page promises. The playbook pulls it together so you can see what the brand is betting on right now.',
    image: '/landing/drawer.jpg',
    alt: 'A Meta carousel ad open in the teardown drawer with its AI breakdown: hook, angle, emotional trigger, offer and CTA',
  },
  {
    title: 'See what competitors keep running',
    body: 'Put up to five competitors next to each other. See which ads they keep running, whether they look built to sell or like brand building, and where they advertise — plus a side-by-side matrix and untested angles at the bottom.',
    image: '/landing/compare.jpg',
    alt: 'A competitor comparison showing what competitors keep running and untested angles',
  },
  {
    title: 'Search every ad you have pulled',
    body: 'Every ad from every audit goes into one index. Search hooks, offers, CTAs and landing pages across brands. Reopening a recent audit takes 0 credits and 0 AI calls.',
    image: '/landing/search.jpg',
    alt: 'Search results for "free trial" across audited brands',
  },
  {
    title: 'Track brands and see what is new',
    body: 'Follow up to 10 brands. A scheduled refresh re-checks their ad libraries without calling the AI, and What’s new lists what they launched or stopped this week.',
    image: '/landing/brands.jpg',
    alt: 'The Brands page showing audited brands with new-this-week counts',
  },
  {
    title: 'Find competitors from your domain',
    body: 'Enter your domain or describe what you sell. XrayAds looks across the web and the ad libraries for advertisers running ads in your category, checks each one and shows the evidence.',
    image: '/landing/discover.jpg',
    alt: 'Find competitors showing a list of advertisers with the ads found for each',
  },
];

export function Landing(props: { onOpen: () => void }): JSX.Element {
  const [copied, setCopied] = createSignal(false);
  const cmd = `claude mcp add --transport http xrayads ${mcpUrl()}`;
  const copy = async () => {
    if (await copyText(cmd)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <div class="min-h-screen">
      {/* nav */}
      <header class="mx-auto flex h-18 max-w-[1360px] items-center gap-6 px-5 sm:px-10">
        <a href="/" class="flex items-center gap-2.5 text-h3 font-bold" onClick={(e) => e.preventDefault()}>
          <Logo size={30} /> XrayAds
        </a>
        <nav class="ml-3 hidden items-center gap-1 md:flex">
          <a href="#product" class="rounded-md px-3 py-2 text-body font-medium text-ink-quiet hover:text-ink">Product</a>
          <a href="#surfaces" class="rounded-md px-3 py-2 text-body font-medium text-ink-quiet hover:text-ink">MCP &amp; API</a>
          <a href={REPO_URL} target="_blank" rel="noopener noreferrer" class="hidden items-center gap-1.5 rounded-md px-3 py-2 text-body font-medium text-ink-quiet hover:text-ink sm:inline-flex">
            <GithubIcon size={15} /> GitHub
          </a>
        </nav>
        <div class="ml-auto flex items-center gap-3">
          <Button onClick={props.onOpen}>
            Open dashboard <ArrowRight />
          </Button>
        </div>
      </header>

      <main class="mx-auto max-w-[1360px] px-5 sm:px-10">
        {/* hero */}
        <section class="pt-14 pb-10 text-center sm:pt-20">
          <h1 class="mx-auto max-w-[900px] text-display font-bold text-balance">
            Before you spend on ads, see what your competitors keep paying for.
          </h1>
          <p class="mx-auto mt-5 max-w-[660px] text-h3 leading-relaxed text-ink-quiet">
            Type a brand or domain. XrayAds pulls their live ads from Meta, Google/YouTube, TikTok and LinkedIn, ranks them by how long they've been running, and breaks down each hook, offer and angle.
          </p>
          <div class="mt-8 flex flex-wrap items-center justify-center gap-2.5">
            <Button size="lg" onClick={props.onOpen}>
              Run a free teardown <ArrowRight />
            </Button>
            <a href="#surfaces" class={buttonVariants({ variant: 'outline', size: 'lg' })}>
              Connect MCP
            </a>
          </div>
          <p class="mt-4 text-small text-ink-quiet">No signup. Demo mode runs locally with zero API keys. Open source under MIT.</p>

          {/* real product shot: the audit of a live brand */}
          <div class="mx-auto mt-12 max-w-[1080px]">
            <div class="overflow-hidden rounded-xl border border-line bg-surface p-1.5 shadow-pop">
              <img
                src="/landing/audit.jpg"
                alt="A live XrayAds audit of MailerLite: the insight line, the playbook and the ad grid"
                width="1600"
                height="1389"
                class="block w-full rounded-lg"
              />
            </div>
          </div>
        </section>

        {/* features: alternating rows, every screenshot in the same 4:3 frame */}
        <section id="product" class="pt-10 sm:pt-16">
          <For each={FEATURES}>
            {(f, i) => (
              <div
                class={cn(
                  'grid grid-cols-1 items-center gap-8 border-t border-line py-12 sm:py-16 lg:gap-14',
                  // The screenshot always gets the wide column; the text side alternates left and right.
                  i() % 2 === 1 ? 'lg:grid-cols-[minmax(0,1.28fr)_minmax(0,0.72fr)]' : 'lg:grid-cols-[minmax(0,0.72fr)_minmax(0,1.28fr)]',
                )}
              >
                <div class="min-w-0">
                  <h2 class="max-w-[380px] text-h1 font-bold text-balance">{f.title}</h2>
                  <p class="mt-4 max-w-[400px] text-body leading-relaxed text-ink-quiet">{f.body}</p>
                </div>
                <div class={cn('min-w-0', i() % 2 === 1 && 'lg:order-first')}>
                  <div class="overflow-hidden rounded-lg border border-line bg-surface p-1 shadow-card">
                    <div class="aspect-[4/3] overflow-hidden rounded-md">
                      <img
                        src={f.image}
                        alt={f.alt}
                        width="1600"
                        height="1200"
                        loading="lazy"
                        class="h-full w-full object-cover object-top"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </For>
        </section>

        {/* surfaces */}
        <section id="surfaces" class="border-t border-line pt-12 sm:pt-16">
          <div class="mx-auto max-w-[620px] text-center">
            <h2 class="text-h1 font-bold text-balance">Use it in the browser, in Claude or Cursor, or from code</h2>
            <p class="mt-4 text-body leading-relaxed text-ink-quiet">The dashboard, the remote MCP server and the REST API run the same tools.</p>
          </div>

          <div class="mt-10 grid grid-cols-1 gap-4 md:grid-cols-3">
            <Card class="flex flex-col p-5">
              <h3 class="text-h3 font-semibold">Dashboard</h3>
              <p class="mt-1.5 text-small leading-relaxed text-ink-quiet">Audit, compare, search and track brands in the browser.</p>
              <pre class="mt-4 overflow-hidden whitespace-pre rounded-md bg-ink px-3 py-2.5 font-mono text-micro leading-relaxed text-white">{appUrl()}</pre>
            </Card>

            <Card class="flex flex-col p-5">
              <h3 class="text-h3 font-semibold">Remote MCP server</h3>
              <p class="mt-1.5 text-small leading-relaxed text-ink-quiet">Add one URL to Claude, Cursor or Codex. Same tools as the dashboard.</p>
              <div class="mt-4 flex items-start gap-2 rounded-md bg-ink py-2.5 pl-3 pr-2 font-mono text-micro leading-relaxed text-white">
                <span class="min-w-0 flex-1 whitespace-pre-wrap break-all">
                  <span class="text-ink-faint">$</span> <b class="font-semibold">claude mcp add</b> --transport http xrayads {mcpUrl()}
                </span>
                <Button variant="secondary" size="icon-xs" onClick={copy} class="flex-none" aria-label="Copy MCP command">
                  <Show when={copied()} fallback={<CopyIcon size={12} />}>
                    <span class="text-micro">✓</span>
                  </Show>
                </Button>
              </div>
            </Card>

            <Card class="flex flex-col p-5">
              <h3 class="text-h3 font-semibold">REST API + SSE</h3>
              <p class="mt-1.5 text-small leading-relaxed text-ink-quiet">JSON and Markdown out, plus a live event stream while an audit runs.</p>
              <pre class="mt-4 overflow-hidden whitespace-pre rounded-md bg-ink px-3 py-2.5 font-mono text-micro leading-relaxed text-white">{'POST /api/teardown\nGET  /api/teardown/stream\nPOST /api/compare'}</pre>
            </Card>
          </div>
        </section>

      </main>

      {/* closing + footer: one full-width ink band */}
      <footer class="mt-16 bg-ink text-white sm:mt-24">
        <div class="mx-auto max-w-[1360px] px-5 sm:px-10">
          <div class="py-16 text-center sm:py-24">
            <h2 class="mx-auto max-w-[600px] text-h1 font-bold text-balance">Try it on a competitor.</h2>
            <p class="mx-auto mt-3 max-w-[480px] text-body leading-relaxed text-ink-faint">
              The hosted demo is free with daily limits. Clone the repo to run it with your own keys.
            </p>
            <div class="mt-7 flex flex-wrap items-center justify-center gap-2.5">
              <Button variant="secondary" size="lg" onClick={props.onOpen}>
                Run a free teardown <ArrowRight />
              </Button>
              <a href={REPO_URL} target="_blank" rel="noopener noreferrer" class={buttonVariants({ variant: 'outline', size: 'lg' })}>
                <GithubIcon size={16} /> Clone on GitHub
              </a>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-x-6 gap-y-10 border-t border-white/10 py-12 sm:grid-cols-[1.6fr_1fr_1fr_1fr]">
            <div class="col-span-2 sm:col-span-1">
              <div class="flex items-center gap-2.5">
                <Logo size={28} />
                <b class="text-h3 font-bold">XrayAds</b>
              </div>
              <p class="mt-3 max-w-[260px] text-small leading-relaxed text-ink-faint">Before you spend on ads, see what competitors keep paying for.</p>
            </div>
            <FooterCol
              title="Product"
              links={[
                { label: 'Audit', href: '/app' },
                { label: 'Find competitors', href: '/app/competitors' },
                { label: 'Search', href: '/app/search' },
                { label: 'Brands', href: '/app/brands' },
              ]}
            />
            <FooterCol
              title="Developers"
              links={[
                { label: 'MCP server', href: '#surfaces' },
                { label: 'REST API', href: '#surfaces' },
                { label: 'GitHub', href: REPO_URL, external: true },
              ]}
            />
            <FooterCol
              title="Built with"
              links={[
                { label: 'ScrapeCreators', href: 'https://scrapecreators.com', external: true },
                { label: 'Cloudflare Workers', href: 'https://workers.cloudflare.com', external: true },
                { label: 'OpenRouter', href: 'https://openrouter.ai', external: true },
              ]}
            />
          </div>

          <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 py-6 text-small text-ink-faint">
            <span>© 2026 XrayAds · open source under MIT</span>
            <span class="font-mono text-micro">4 ad libraries · one teardown</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

function FooterCol(props: { title: string; links: { label: string; href: string; external?: boolean }[] }): JSX.Element {
  return (
    <div>
      <div class="text-small font-semibold text-white">{props.title}</div>
      <ul class="mt-3.5 grid list-none gap-2.5 p-0">
        <For each={props.links}>
          {(l) => (
            <li>
              <a
                href={l.href}
                {...(l.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                class="text-small text-ink-faint transition-colors hover:text-white"
              >
                {l.label}
              </a>
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}
