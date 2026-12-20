import { For, Show, createSignal, type JSX } from 'solid-js';
import type { Platform } from '../../shared/types';
import { ArrowRight, Bolt, CodeIcon, CopyIcon, DocIcon, GithubIcon, GridIcon, Logo, PlatformIcon } from './Icons';
import { copyText } from '../lib/store';
import { Badge } from './ui/badge';
import { Button, buttonVariants } from './ui/button';
import { Card, CardContent } from './ui/card';
import { Separator } from './ui/separator';
import { cn } from '../lib/utils';

const REPO_URL = 'https://github.com/fardeenxyz/xrayads';
/** The MCP endpoint of whichever deployment serves this page (hosted or self-hosted). */
const mcpUrl = (): string => (typeof window !== 'undefined' ? `${window.location.origin}/mcp` : 'https://xrayads.frdn.workers.dev/mcp');

const SURFACES = [
  {
    icon: GridIcon,
    title: 'Visual dashboard',
    body: 'Creative grid, instant filters, slide-over teardowns, compare, a searchable ad index and tracked brands. Reopening an audit is instant and free.',
    code: '// open\n/app\n// or self-host\nlocalhost:8787/app',
  },
  {
    icon: CodeIcon,
    title: 'Remote MCP server',
    body: 'Add one URL in Claude, Cursor or Codex. The same tools and built-in prompts as the dashboard over Streamable HTTP — no install, no API key juggling.',
    get code() {
      return `{\n  "mcpServers": { "xrayads": {\n    "url": "${mcpUrl()}" } }\n}`;
    },
  },
  {
    icon: DocIcon,
    title: 'REST API + SSE',
    body: 'JSON and Markdown exports, plus a live SSE stream so any client can show cards and insights as the analysis finishes them.',
    code: 'POST /api/teardown\nGET  /api/teardown/stream\nPOST /api/compare',
  },
];

const STEPS = [
  {
    no: '01',
    title: 'Fetch live or reuse the index',
    body: 'A recent audit reopens instantly from the index — 0 credits, 0 AI calls. On a miss or a refresh, Meta, Google/YouTube, TikTok and LinkedIn are fetched in parallel and every advertiser is verified by domain, so "Modal" never pulls in "Moda Latina".',
    meta: '4 platforms in parallel · domain-verified',
  },
  {
    no: '02',
    title: 'Rank by longevity',
    body: "Longest-running active ads surface first. It's the strongest public signal of a profitable ad — and the only one we claim, with no invented spend or ROAS.",
    meta: 'days running · start date',
  },
  {
    no: '03',
    title: 'Analyze in parallel',
    body: 'Video transcripts are pulled where available, then a bounded pool of parallel AI calls extracts hook, angle, trigger, offer and CTA.',
    meta: 'bounded parallel pool · cached per ad',
  },
  {
    no: '04',
    title: 'Synthesize & ship',
    body: 'One fast call writes the competitor playbook or gap report. Export Markdown or JSON, or let your agent take it from there over MCP.',
    meta: 'playbook · gaps · diff',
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
          <a href="#surfaces" class="rounded-md px-3 py-2 text-body font-medium text-ink-quiet hover:text-ink">Product</a>
          <a href="#surfaces" class="rounded-md px-3 py-2 text-body font-medium text-ink-quiet hover:text-ink">MCP</a>
          <a href="#surfaces" class="rounded-md px-3 py-2 text-body font-medium text-ink-quiet hover:text-ink">API</a>
          <a href="#how" class="rounded-md px-3 py-2 text-body font-medium text-ink-quiet hover:text-ink">How it works</a>
        </nav>
        <div class="ml-auto flex items-center gap-3.5">
          <a href={REPO_URL} target="_blank" rel="noopener noreferrer" class="hidden items-center gap-1.5 text-body font-medium text-ink-quiet hover:text-ink sm:inline-flex">
            <GithubIcon size={16} /> GitHub
          </a>
          <Button onClick={props.onOpen}>
            Open dashboard →
          </Button>
        </div>
      </header>

      {/* hero */}
      <main class="mx-auto max-w-[1360px] px-5 sm:px-10">
        <section class="grid grid-cols-1 items-center gap-12 py-12 lg:grid-cols-[1.02fr_0.98fr] lg:py-16">
          <div>
            <h1 class="mb-5 text-display font-bold">
              See every ad your competitors are running. <span class="text-ink-faint">Before you spend a dollar.</span>
            </h1>
            {/* Lead paragraph: reading copy at h3 size, so it keeps body-style open leading. */}
            <p class="mb-7 max-w-140 text-h3 leading-relaxed text-ink-quiet">
              XrayAds tears down <b class="font-semibold text-ink">Meta, Google &amp; YouTube, TikTok and LinkedIn</b> ads for any brand, ranks them by longevity, and explains the hooks, offers and gaps in under a minute. One engine, three surfaces: dashboard, MCP and API.
            </p>
            <div class="flex flex-wrap items-center gap-2.5">
              <Button size="lg" onClick={props.onOpen}>
                Run a free teardown <ArrowRight />
              </Button>
              <a href="#surfaces" class={buttonVariants({ variant: 'outline', size: 'lg' })}>
                Connect MCP
              </a>
            </div>
            <div class="mt-5 flex w-fit max-w-full items-center gap-3 overflow-hidden rounded-md bg-ink py-3 pl-4 pr-3.5 font-mono text-small text-white">
              <span class="min-w-0 truncate">
                <span class="text-ink-faint">$</span> <b class="font-semibold">claude mcp add</b> --transport http xrayads {mcpUrl()}
              </span>
              <Button variant="secondary" size="icon-sm" onClick={copy} class="flex-none" aria-label="Copy command">
                <Show when={copied()} fallback={<CopyIcon size={13} />}>
                  <span class="text-micro">✓</span>
                </Show>
              </Button>
            </div>
            <div class="mt-4 flex items-center gap-2 text-small text-ink-quiet">
              <i class="block h-1.5 w-1.5 rounded-full bg-signal" />
              Demo mode runs with zero API keys · MIT licensed · self-host or use the hosted one
            </div>
          </div>

          {/* hero visual */}
          <div class="relative min-w-0">
            {/* design.md §6: the landing hero mock is the one card that floats on shadow-pop. */}
            <Card class="overflow-hidden p-4 shadow-pop">
              <div class="flex items-center gap-2.5 rounded-md bg-ink px-3 py-2.5 font-mono text-micro text-white">
                <Bolt size={15} class="flex-none text-accent" />
                <span class="min-w-0 truncate">
                  <b class="font-semibold">4 platforms</b> <span class="text-ink-faint">·</span> 24 ads ranked <span class="text-ink-faint">·</span> full teardown in <b class="font-semibold">under a minute</b>
                </span>
                <span class="ml-auto hidden h-1.5 w-16 flex-none overflow-hidden rounded-full bg-white/10 sm:flex">
                  <i class="block h-full w-[22%] bg-accent" />
                  <i class="block h-full w-[60%] bg-white/85" />
                </span>
              </div>

              <div class="mt-3.5 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <MiniAd platform="meta" platformLabel="Meta" bg="linear-gradient(155deg,#1D241B,#4C5E41)" fg="#F3EFE2" headline="Your wallet called. It's done." days="Running 214 days" hook="“Your wallet called. It's done.”" meta="Video · 0:22" />
                <MiniAd platform="tiktok" platformLabel="TikTok" bg="linear-gradient(160deg,#D8F35A,#B9E036)" fg="#11140B" headline="POV: you finally ditched the dad wallet" days="Running 141 days" hook="“POV: you finally ditched the dad wallet”" meta="Video · 0:31" />
                <div class="hidden min-w-0 sm:block">
                  <MiniAd platform="google" platformLabel="Google" bg="linear-gradient(165deg,#2B3440,#51606F)" fg="#F2EFE8" headline="I carried the same wallet for 9 years." days="Running 186 days" hook="“I carried the same wallet for 9 years.”" meta="Video · 0:24" />
                </div>
              </div>

              <div class="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-3 border-t pt-3.5 sm:grid-cols-4">
                <div>
                  <div class="mb-1.5 text-small font-semibold text-ink-quiet">Platform mix</div>
                  <div class="text-small font-semibold leading-snug">Meta 42% · Google 21%<br />TikTok 21% · LinkedIn 17%</div>
                </div>
                <div class="sm:border-l sm:pl-3.5">
                  <div class="mb-1.5 text-small font-semibold text-ink-quiet">Longest running</div>
                  <div class="text-small font-semibold leading-snug"><span class="font-mono text-h2 font-bold text-signal">214d</span> still live</div>
                </div>
                <div class="sm:border-l sm:pl-3.5">
                  <div class="mb-1.5 text-small font-semibold text-ink-quiet">Top hook</div>
                  <div class="text-small font-semibold leading-snug">“Your wallet called. It's done.”</div>
                </div>
                <div class="sm:border-l sm:pl-3.5">
                  <div class="mb-1.5 text-small font-semibold text-ink-quiet">Core offer</div>
                  <div class="text-small font-semibold leading-snug">20% off first order<br />Free shipping over $75</div>
                </div>
              </div>
            </Card>
          </div>
        </section>

        {/* surfaces */}
        <Separator class="mt-4" />
        <section id="surfaces" class="pt-14">
          <div class="mb-7 flex flex-wrap items-end justify-between gap-4">
            <h2 class="text-h1 font-bold">Use it where you already work</h2>
            <p class="max-w-100 text-body text-ink-quiet">One tool registry powers the dashboard, a remote MCP server and a REST API with SSE. Zero duplicated logic.</p>
          </div>
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <For each={SURFACES}>
              {(s) => (
                <Card class="flex min-h-67.5 flex-col p-5">
                  <span class="mb-4 flex size-9.5 items-center justify-center rounded-md bg-accent-soft text-accent">
                    <s.icon size={18} />
                  </span>
                  <h3 class="mb-1.5 text-h3 font-semibold">{s.title}</h3>
                  <p class="mb-4 text-small leading-relaxed text-ink-quiet">{s.body}</p>
                  <pre class="mt-auto overflow-hidden whitespace-pre rounded-md bg-ink px-3 py-2.5 font-mono text-micro leading-relaxed text-white">{s.code}</pre>
                </Card>
              )}
            </For>
          </div>
        </section>

        {/* how it works */}
        <section id="how" class="pt-16">
          <div class="mb-7 flex flex-wrap items-end justify-between gap-4">
            <h2 class="text-h1 font-bold">Lazy index in. Parallel analysis out.</h2>
            <p class="max-w-100 text-body text-ink-quiet">No pre-scraped database of random ads. XrayAds indexes only what people ask for — and gets faster every time.</p>
          </div>
          {/* Ink rule over the numbered steps (Cape 06); Separator has no ink variant. */}
          <Separator class="mb-5 bg-ink" />
          <div class="grid grid-cols-1 gap-x-6 gap-y-8 md:grid-cols-2 xl:grid-cols-4">
            <For each={STEPS}>
              {(s) => (
                <div>
                  <div class="font-mono text-small font-bold text-accent">{s.no}</div>
                  <h3 class="mt-3 mb-2 text-h3 font-semibold">{s.title}</h3>
                  <p class="text-small leading-relaxed text-ink-quiet">{s.body}</p>
                  <Badge variant="secondary" class="mt-3 font-mono">{s.meta}</Badge>
                </div>
              )}
            </For>
          </div>
        </section>

        {/* pricing */}
        <section class="pt-16">
          <div class="mb-7 flex flex-wrap items-end justify-between gap-4">
            <h2 class="text-h1 font-bold">Free to self-host. Free to try.</h2>
            <p class="max-w-100 text-body text-ink-quiet">Everything in the open-source repo is the whole engine. The hosted version is live now, with fair-use daily limits.</p>
          </div>
          <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card class="grid grid-cols-[1fr_auto] items-start gap-x-6 p-7">
              <div>
                <h3 class="text-h2 font-bold">Self-host</h3>
                <p class="mt-1 text-small text-ink-quiet">Open source · MIT licensed</p>
              </div>
              <div class="font-mono text-h1 font-bold">$0</div>
              <ul class="col-span-2 mt-5 grid list-none grid-cols-1 gap-x-6 gap-y-2.5 p-0 text-body sm:grid-cols-2">
                <For each={['All 4 ad libraries, every tool', 'Dashboard, remote MCP, REST + SSE', 'Demo mode with zero API keys', 'Bring your own API keys', 'Lazy index + snapshot diffs', 'MIT licensed — fork it, extend it']}>
                  {(li) => (
                    <li class="flex items-start gap-2.5 leading-snug">
                      <span class="mt-0.5 text-signal">✓</span> {li}
                    </li>
                  )}
                </For>
              </ul>
              <div class="col-span-2 mt-5 flex flex-wrap items-center gap-3">
                <a href={REPO_URL} target="_blank" rel="noopener noreferrer" class={buttonVariants({ variant: 'outline' })}>
                  Clone on GitHub →
                </a>
                <span class="text-small text-ink-quiet">Deploy anywhere in one command.</span>
              </div>
            </Card>

            {/* Hosted plan is the one inverted (ink) card — a deliberate surface override, design.md §2 "dark surfaces (hosted card)". */}
            <Card class="grid grid-cols-[1fr_auto] items-start gap-x-6 border-ink bg-ink p-7 text-white">
              <div>
                <h3 class="text-h2 font-bold">Hosted</h3>
                <p class="mt-1 text-small text-ink-faint">Live now · free with daily limits</p>
              </div>
              <div class="font-mono text-h1 font-bold">
                $0
              </div>
              <ul class="col-span-2 mt-5 grid list-none grid-cols-1 gap-x-6 gap-y-2.5 p-0 text-body sm:grid-cols-2">
                <For each={['No keys to bring — just open it', 'Search the shared ad index, free', 'Reopen recent audits for 0 credits', 'Track brands and see what’s new', 'Remote MCP + API included', 'A few live audits per visitor per day']}>
                  {(li) => (
                    <li class="flex items-start gap-2.5 leading-snug">
                      <span class="mt-0.5 text-accent-bright">✓</span> {li}
                    </li>
                  )}
                </For>
              </ul>
              <div class="col-span-2 mt-5 flex flex-wrap items-center gap-3">
                {/* Outline (white) reads on the ink card; `dark` would vanish into it. */}
                <Button variant="outline" onClick={props.onOpen}>
                  Open the dashboard →
                </Button>
                <span class="text-small text-ink-faint">Need more? Self-host with your own keys.</span>
              </div>
            </Card>
          </div>
        </section>

        {/* footer */}
        <Separator class="mt-20" />
        <footer class="flex flex-wrap items-start justify-between gap-8 py-7 text-small text-ink-quiet">
          <div class="flex items-center gap-2.5">
            <Logo size={26} />
            <b class="font-semibold text-ink">XrayAds</b>
          </div>
          <div class="max-w-130 leading-relaxed">
            Longevity is the winning-ad signal — we never fabricate spend, impressions, ROAS or conversions. Open source, MIT licensed.
          </div>
          <div class="flex gap-5">
            {/* cn() lets tailwind-merge apply the link variant's h-auto/px-0 over the size's h-8/px-3. */}
            <a href={REPO_URL} target="_blank" rel="noopener noreferrer" class={cn(buttonVariants({ variant: 'link', size: 'xs' }))}>GitHub</a>
            <Button variant="link" size="xs" onClick={props.onOpen}>Dashboard</Button>
          </div>
        </footer>
      </main>
    </div>
  );
}

function MiniAd(props: { platform: Platform; platformLabel: string; bg: string; fg: string; headline: string; days: string; hook: string; meta: string }): JSX.Element {
  return (
    <Card class="min-w-0 overflow-hidden">
      <div class="flex h-42 flex-col justify-between gap-1.5 p-2.5" style={{ background: props.bg, color: props.fg }}>
        <div class="flex min-w-0 items-center justify-between gap-1">
          <Badge variant="glass" class="max-w-full overflow-hidden">
            <PlatformIcon platform={props.platform} size={12} />
            <span class="truncate">{props.platformLabel}</span>
          </Badge>
        </div>
        {/* Poster artwork (design.md §11): tight display leading so 4-line headlines fit the 168px tile. */}
        <div class="text-body font-bold leading-[1.06] tracking-[-0.02em] sm:text-h3" style={{ 'text-wrap': 'balance', 'overflow-wrap': 'anywhere' }}>
          {props.headline}
        </div>
        <Badge variant="overlay" class="w-fit max-w-full overflow-hidden font-mono">
          <i class="block size-1.5 flex-none rounded-full bg-signal-bright" />
          <span class="truncate">{props.days}</span>
        </Badge>
      </div>
      <CardContent class="px-2.5 pt-2.5 pb-3">
        <div class="min-h-9.5 text-small font-semibold">{props.hook}</div>
        <div class="mt-2 flex justify-between font-mono text-micro text-ink-quiet">
          <span>{props.meta}</span>
          <span>Shop now →</span>
        </div>
      </CardContent>
    </Card>
  );
}
