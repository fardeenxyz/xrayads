import { SavedSheet } from './SavedSheet';
import { For, Show, createEffect, createSignal, type JSX } from 'solid-js';
import { apiGet } from '../lib/api';
import { app, copyText } from '../lib/store';
import { Badge } from './ui/badge';
import { Button, buttonVariants } from './ui/button';
import { Card, CardContent } from './ui/card';
import { Sheet, SheetContent, SheetTitle } from './ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';
import { CheckIcon, CopyIcon } from './Icons';

interface ToolsResponse {
  tools: { name: string; title: string; description: string }[];
  prompts: { name: string; title: string; description: string }[];
}

function CopyButton(props: { text: string; label?: string }): JSX.Element {
  const [copied, setCopied] = createSignal(false);
  const label = () => (copied() ? 'Copied' : (props.label ?? 'Copy'));
  return (
    <Tooltip openDelay={300}>
      <TooltipTrigger
        class={buttonVariants({ variant: 'outline', size: 'icon-sm' })}
        aria-label={label()}
        onClick={async () => {
          if (await copyText(props.text)) {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }
        }}
      >
        <Show when={copied()} fallback={<CopyIcon />}>
          <CheckIcon />
        </Show>
      </TooltipTrigger>
      <TooltipContent>{label()}</TooltipContent>
    </Tooltip>
  );
}

function CodeBlock(props: { code: string; copy?: boolean }): JSX.Element {
  return (
    <div class="relative overflow-hidden rounded-md bg-ink p-3.5 pr-12 font-mono text-small leading-relaxed text-white">
      <pre class="overflow-x-auto whitespace-pre">{props.code}</pre>
      <Show when={props.copy !== false}>
        <div class="absolute right-2.5 top-2.5">
          <CopyButton text={props.code} />
        </div>
      </Show>
    </div>
  );
}

export function Sheets(): JSX.Element {
  return (
    <>
      <ApiSheet />
      <SavedSheet />
    </>
  );
}

function ApiSheet(): JSX.Element {
  const [data, setData] = createSignal<ToolsResponse | null>(null);
  const [failed, setFailed] = createSignal(false);
  const origin = () => window.location.origin;
  const mcpUrl = () => `${origin()}/mcp`;

  createEffect(() => {
    if (app.sheet() !== 'api') return;
    void (async () => {
      try {
        setData(await apiGet<ToolsResponse>('/api/tools'));
        setFailed(false);
      } catch {
        /* the sheet still shows the static REST reference */
        setFailed(true);
      }
    })();
  });

  const mcpConfig = () => JSON.stringify({ mcpServers: { xrayads: { url: mcpUrl() } } }, null, 2);
  const tools = () => data()?.tools ?? [];
  const prompts = () => data()?.prompts ?? [];

  return (
    <Sheet open={app.sheet() === 'api'} onOpenChange={(open) => { if (!open) app.setSheet(null); }}>
      <SheetContent position="right" class="flex w-full max-w-[560px] flex-col gap-0 p-0">
        <SheetTitle class="sr-only">API &amp; MCP</SheetTitle>
        {/* pr-14 keeps the title clear of the sheet's 34px close button */}
        <div class="border-b border-line px-6 py-5 pr-14">
          <h2 class="text-h2 font-semibold">API &amp; MCP — one engine, four surfaces</h2>
        </div>

        <Tabs defaultValue="mcp" class="flex min-h-0 flex-1 flex-col">
          <div class="px-6 pt-5">
            <TabsList class="grid w-full grid-cols-4">
              <TabsTrigger value="mcp">MCP</TabsTrigger>
              <TabsTrigger value="tools">Tools</TabsTrigger>
              <TabsTrigger value="rest">REST API</TabsTrigger>
            </TabsList>
          </div>

          {/* no top padding: TabsContent's own mt-4 is the gap under the tab list */}
          <div class="flex-1 space-y-6 overflow-y-auto px-6 pb-6">
            {/* MCP */}
            <TabsContent value="mcp">
              <section>
                <h3 class="text-body font-semibold">Remote MCP server (Streamable HTTP)</h3>
                <p class="mt-1 text-small text-ink-quiet">
                  Add this URL to Claude, Cursor or Codex. Same five tools and three prompts as the dashboard — no install, no API key juggling.
                </p>
                <div class="mt-3">
                  <CodeBlock code={mcpUrl()} />
                </div>
                <div class="mt-3 grid gap-3">
                  <CodeBlock code={`claude mcp add --transport http xrayads ${mcpUrl()}`} />
                  <CodeBlock code={mcpConfig()} />
                </div>
              </section>
            </TabsContent>

            {/* tools */}
            <TabsContent value="tools">
              <section>
                <h3 class="text-body font-semibold">Tools</h3>
                <Show
                  when={tools().length > 0}
                  fallback={
                    <p class="mt-2.5 text-small text-ink-quiet">
                      {failed() ? 'Couldn’t load the tool list — the REST API tab still works.' : 'Loading tools…'}
                    </p>
                  }
                >
                  <Card class="mt-2.5 overflow-hidden">
                    <CardContent class="p-0">
                      <div class="divide-y divide-line">
                        <For each={tools()}>
                          {(t) => (
                            <div class="px-3.5 py-3">
                              <div class="font-mono text-small font-semibold text-accent">{t.name}</div>
                              <div class="mt-1 text-small text-ink-quiet">{t.description}</div>
                            </div>
                          )}
                        </For>
                      </div>
                    </CardContent>
                  </Card>
                </Show>
                <Show when={prompts().length > 0}>
                  <div class="mt-4 text-small font-semibold text-ink-quiet">Built-in prompts</div>
                  <div class="mt-2 flex flex-wrap gap-2">
                    <For each={prompts()}>
                      {(p) => (
                        <Tooltip openDelay={300}>
                          {/* focusable so keyboard users can reach the description too */}
                          <TooltipTrigger as={Badge} variant="secondary" class="font-mono" tabIndex={0}>
                            {p.name}
                          </TooltipTrigger>
                          {/* layout only: wrap long descriptions instead of one very wide line */}
                          <TooltipContent class="max-w-xs">{p.description}</TooltipContent>
                        </Tooltip>
                      )}
                    </For>
                  </div>
                </Show>
              </section>
            </TabsContent>

            {/* REST */}
            <TabsContent value="rest">
              <section>
                <h3 class="text-body font-semibold">REST API + SSE</h3>
                <Card class="mt-2.5 overflow-hidden">
                  <CardContent class="p-0">
                    <div class="divide-y divide-line font-mono text-small">
                      <For
                        each={[
                          ['POST', '/api/teardown', 'Full teardown (JSON + Markdown)'],
                          ['GET', '/api/teardown/stream?brand=…', 'SSE stream: platform · ads · analysis · playbook · done'],
                          ['POST', '/api/compare', 'Gap analysis against your brand'],
                          ['GET', '/api/compare/stream?my_domain=…', 'SSE stream: discover · competitor_done · gaps · done'],
                          ['POST', '/api/discover', 'Find likely competitors from a domain or a niche'],
                          ['POST', '/api/ads', 'Raw ads for a brand, without analysis'],
                          ['POST', '/api/diff', 'What a brand launched or stopped since the last run'],
                          ['POST', '/api/tools/:name', 'Call any MCP tool over HTTP — add ?format=markdown for Markdown'],
                        ]}
                      >
                        {([method, path, desc]) => (
                          <div class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3.5 py-2.5">
                            <span class={`w-11 flex-none font-bold ${method === 'GET' ? 'text-signal' : 'text-accent'}`}>{method}</span>
                            <span class="font-semibold text-ink">{path}</span>
                            {/* pl-14 = method column (w-11) + gap-x-3, so the description lines up under the path */}
                            <span class="w-full pl-14 font-sans text-ink-quiet">{desc}</span>
                          </div>
                        )}
                      </For>
                    </div>
                  </CardContent>
                </Card>
                <div class="mt-3">
                  <CodeBlock
                    code={`curl -X POST ${origin()}/api/teardown \\\n  -H 'content-type: application/json' \\\n  -d '{"brand_or_domain":"allbirds.com","max_ads":24}'\n\n# live progress over SSE\ncurl -N '${origin()}/api/teardown/stream?brand=allbirds.com&demo=1'`}
                  />
                </div>
              </section>
            </TabsContent>

            {/* Flat note on purpose: ground fill, no card shadow. */}
            <Card class="bg-ground shadow-none">
              <CardContent class="p-5 text-small text-ink-quiet">
                <b class="font-semibold text-ink">Data honesty.</b> Longevity (days running) is the winning-ad signal. XrayAds never returns spend, impressions, ROAS or conversions — platforms rarely expose them, and we will not estimate them.
              </CardContent>
            </Card>
          </div>
        </Tabs>
      </SheetContent>
    </Sheet>
  );
}
