import { For, Show, createSignal, type JSX } from 'solid-js';
import { ArrowRight, CopyIcon, GithubIcon, Logo } from './Icons';
import { copyText } from '../lib/store';
import { Button, buttonVariants } from './ui/button';
import { Card } from './ui/card';
import { cn } from '../lib/utils';

const REPO_URL = 'https://github.com/fardeenxyz/xrayads';
/** The MCP endpoint of whichever deployment serves this page (hosted or self-hosted). */
const mcpUrl = (): string => (typeof window !== 'undefined' ? `${window.location.origin}/mcp` : 'https://xrayads.frdn.workers.dev/mcp');
/** This deployment's dashboard URL. */
const appUrl = (): string => (typeof window !== 'undefined' ? `${window.location.origin}/app` : 'https://xrayads.frdn.workers.dev/app');

/** One feature, one real screenshot of the product. Alternating sides keep the page moving without adding chrome. */
const FEATURES = [
  {
    title: 'Every ad, ranked by how long it has run',
    body: 'Long-running ads are the ones still working. XrayAds sorts them first and breaks each one down: the hook, the angle, the offer and what the landing page promises. The playbook pulls it together so you can see what the brand is betting on right now.',
    image: '/landing/drawer.jpg',
    alt: 'An ad open in the teardown drawer, with its Google search preview, start date and days running',
    width: 1600,
    height: 1111,
  },
  {
    title: 'Compare five brands and find the gaps',
    body: 'Put your brand next to up to five competitors. You get a side-by-side matrix of platforms, formats, hooks and offers, plus the angles none of them are running yet, each with a hook to test.',
    image: '/landing/compare.jpg',
    alt: 'A competitor gap report listing untapped angles with hooks to test',
    width: 1600,
    height: 1111,
  },
  {
    title: 'Search every ad you have pulled',
    body: 'Every ad from every audit goes into one index. Search hooks, offers, CTAs and landing pages across brands. Reopening a recent audit takes 0 credits and 0 AI calls.',
    image: '/landing/search.jpg',
    alt: 'Search results for "free trial" across audited brands',
    width: 1600,
    height: 1111,
  },
  {
    title: 'Track brands and see what is new',
    body: 'Follow up to 10 brands. A scheduled refresh re-checks their ad libraries without calling the AI, and What’s new lists what they launched or stopped this week.',
    image: '/landing/brands.jpg',
    alt: 'The Brands page showing audited brands with new-this-week counts',
    width: 1600,
    height: 448,
  },
  {
    title: 'Find competitors from your domain',
    body: 'Enter your domain or describe what you sell. XrayAds looks across the web and the ad libraries for advertisers running ads in your category, checks each one and shows the evidence.',
    image: '/landing/discover.jpg',
    alt: 'Find competitors showing a list of advertisers with the ads found for each',
    width: 1600,
    height: 1111,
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
      <header class="mx-auto flex h-18 max-w-[1200px] items-center gap-6 px-5 sm:px-8">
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

      <main class="mx-auto max-w-[1200px] px-5 sm:px-8">
        {/* hero */}
        <section class="pt-14 pb-10 text-center sm:pt-20">
          <h1 class="mx-auto max-w-[820px] text-display font-bold text-balance">
            See every ad your competitors are running.
          </h1>
          <p class="mx-auto mt-5 max-w-[640px] text-h3 leading-relaxed text-ink-quiet">
            Type a brand or domain. XrayAds pulls its live ads from Meta, Google, YouTube, TikTok and LinkedIn, checks that each one belongs to that brand, and breaks down the hooks, offers and angles in under a minute.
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
                height="1111"
                class="block w-full rounded-lg"
              />
            </div>
          </div>
        </section>

        {/* features, each with a real screenshot */}
        <section id="product" class="pt-10 sm:pt-16">
          <For each={FEATURES}>
            {(f, i) => (
              <div class="grid grid-cols-1 items-center gap-8 border-t border-line py-12 sm:py-16 lg:grid-cols-[minmax(0,0.72fr)_minmax(0,1.28fr)] lg:gap-14">
                <div class={cn('min-w-0', i() % 2 === 1 && 'lg:order-2')}>
                  <h2 class="max-w-[380px] text-h1 font-bold text-balance">{f.title}</h2>
                  <p class="mt-4 max-w-[400px] text-body leading-relaxed text-ink-quiet">{f.body}</p>
                </div>
                <div class={cn('min-w-0', i() % 2 === 1 && 'lg:order-1')}>
                  <div class="overflow-hidden rounded-lg border border-line bg-surface p-1 shadow-card">
                    <img
                      src={f.image}
                      alt={f.alt}
                      width={f.width}
                      height={f.height}
                      loading="lazy"
                      class="block w-full rounded-md"
                    />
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

        {/* closing */}
        <section class="pt-16 sm:pt-24">
          <div class="rounded-xl bg-ink px-6 py-12 text-center text-white sm:px-10 sm:py-16">
            <h2 class="mx-auto max-w-[560px] text-h1 font-bold text-balance">Try it on a competitor.</h2>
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
        </section>

        {/* footer */}
        <footer class="mt-16 flex flex-wrap items-start justify-between gap-6 border-t border-line py-8 text-small text-ink-quiet">
          <div class="flex items-center gap-2.5">
            <Logo size={26} />
            <b class="font-semibold text-ink">XrayAds</b>
          </div>
          <p class="max-w-[420px] leading-relaxed">
            Longevity is the only performance signal we show. We never estimate spend, impressions or ROAS.
          </p>
          <div class="flex gap-5">
            <a href={REPO_URL} target="_blank" rel="noopener noreferrer" class={cn(buttonVariants({ variant: 'link', size: 'xs' }))}>GitHub</a>
            <Button variant="link" size="xs" onClick={props.onOpen}>Dashboard</Button>
          </div>
        </footer>
      </main>
    </div>
  );
}
