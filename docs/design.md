# XrayAds Design System — "Cold lab, warm paper"

This is the single source of truth for the XrayAds interface. It mirrors the Cape design system
(project **XrayAds**, frames `00 · Foundations` → `06 · Landing`) 1:1 and documents every rule the
codebase follows. If something in the UI disagrees with this file, the UI is wrong.

- **Tokens live in one place:** `src/client/styles.css` → `@theme { … }`. Tailwind v4 turns those
  tokens into utilities (`bg-ground`, `text-ink`, `text-h1`, `rounded-md`, `shadow-card`, `ease-snap`).
- **Never hard-code** a hex color, a border radius or a font size in a component.
- Brand logos (official platform marks, the XrayAds mark) and the typographic ad-creative posters are
  illustration, not UI chrome — they are the only places raw colors are allowed (see §11).

---

## 1. Principles

1. **Cold lab, warm paper.** Warm bone ground, white surfaces, near-black ink. Calm, evidence-first, never loud.
2. **One accent, one lead.** Electric cobalt (`--color-accent`) marks the primary action and selection — nothing else. Green only means *still running / good*. Amber only means *partial / attention*. Red only means *failure*.
3. **Evidence over adjectives.** Longevity (days running) is the only performance signal we show. Never fabricate or estimate spend, impressions, ROAS or conversions.
4. **Show the creative.** The ad is the hero; copy and AI breakdown sit under it, never the other way round.
5. **Numbers wear mono.** Longevity, counts and percentages use `font-mono` so they read as measurements.
6. **Fewer parts, each one finished.** Hierarchy comes from size, weight and space before color or boxes. Quiet plain words, sentence case. No decorative chrome.

---

## 2. Color

All colors are CSS custom properties in `@theme` (see `styles.css`). Use the generated utilities only
(`bg-surface`, `text-ink-quiet`, `border-line`, `bg-signal-soft`, `text-warn-ink`, …).

| Token | Value | Role |
| --- | --- | --- |
| `--color-ground` | `#F6F5F1` | App background (warm bone) |
| `--color-surface` | `#FFFFFF` | Cards, panels, sheets, top bar |
| `--color-sunken` | `#EFEDE6` | Inset surfaces: segmented tracks, chip fills, skeletons, hover |
| `--color-ink` | `#121316` | Primary text, dark surfaces (code blocks, hosted card, pressed toggle chip) |
| `--color-ink-quiet` | `#62656E` | Secondary text, labels |
| `--color-ink-faint` | `#9A9CA4` | Tertiary text, placeholders, disabled |
| `--color-line` | `#E4E1D8` | Hairline borders, dividers |
| `--color-line-strong` | `#CECABF` | Input borders, secondary buttons |
| `--color-accent` | `#2447FF` | Primary action, links, selection, active segment |
| `--color-accent-hover` | `#1A38D9` | Primary hover |
| `--color-accent-soft` | `#E9EDFF` | Accent tints (info badges, icon wells) |
| `--color-accent-ink` | `#FFFFFF` | Text on accent |
| `--color-accent-bright` | `#8FA2FF` | Accent text/marks on dark ink surfaces |
| `--color-signal` | `#0C8F63` | "Running" / positive text & dots |
| `--color-signal-soft` | `#DFF3EB` | Positive badge & callout fills |
| `--color-signal-bright` | `#5CE0B0` | Positive dot on dark ink badges |
| `--color-warn` | `#B26A00` | Warning borders/icons |
| `--color-warn-soft` | `#FAEEDA` | Notice banner fill |
| `--color-warn-ink` | `#6E4200` | Text on warn-soft |
| `--color-danger` | `#C43D3D` | Errors |
| `--color-danger-soft` | `#FBE6E4` | Error banner fill |
| `--color-meta` / `--color-google` / `--color-tiktok` / `--color-linkedin` | `#1D6FF2` / `#E24B3F` / `#0FA3A3` / `#0A66C2` | Platform tint tokens (bars, legends, chart fills) |

**Rules**

- Never introduce a new color for a one-off. Need a tint? Use `bg-ink/8`, `bg-white/10`, or an existing soft token.
- Platform *icons* use the official brand marks and brand colors (`PlatformIcon` in `Icons.tsx`); platform *tints* (chart bars, legend dots) use the `--color-meta/google/tiktok/linkedin` tokens.
- Contrast: body text is `text-ink` or `text-ink-quiet` on `ground`/`surface`. Never put `text-ink-faint` on anything smaller than metadata.

---

## 3. Typography

Fonts: `--font-sans` = Inter Variable (fallback system UI); `--font-mono` = JetBrains Mono Variable.
Base body is **14px / 1.5**. There are exactly **seven** type sizes — they are `--text-*` tokens and
generate utilities (`text-display`, `text-h1`, …):

| Utility | Size | Line-height | Tracking | Use |
| --- | --- | --- | --- | --- |
| `text-display` | 44px | 1.05 | −0.03em | Landing hero headline only |
| `text-h1` | 30px | 1.1 | −0.025em | Page titles, section headlines, big display numbers (prices, "Ads indexed") |
| `text-h2` | 21px | 1.25 | −0.015em | Card/panel titles, empty-state headlines, poster headlines |
| `text-h3` | 16px | 1.35 | −0.01em | Sub-headings, hook lines, brand wordmark, poster sub-headlines |
| `text-body` | 14px | 1.5 | — | Body copy, buttons, inputs, nav, ad copy |
| `text-small` | 13px | 1.45 | — | Secondary UI text, labels, table cells, footer |
| `text-micro` | 11px | 1.35 | — | Mono metadata & badges: days running, counts, format captions |

**Rules**

- No arbitrary sizes (`text-[13.5px]` etc.) and no Tailwind default sizes (`text-sm`, `text-xl`, `text-2xl`). Snap to the scale.
- Weights: 400 regular · 500 medium · 600 semibold · 700 bold. Headings are 700 (or 650 where supported), labels 500–600.
- `font-mono` for numbers, day counts, percentages, code, and tiny uppercase captions **inside poster artwork only**.
- `text-wrap: balance` on short headlines is fine; never justify text.
- Reading copy never goes below 14px. `text-micro` is for metadata and badges, not sentences.

---

## 4. Shape & radius (the squircle rule)

Radii come from the `--radius-*` tokens. Everything rounded-rectangular is a **squircle** (rounded rectangle) — pills and circles are reserved.

| Token | Value | Applies to |
| --- | --- | --- |
| `rounded-lg` | 16px | Cards, panels, notice banners, drawers' preview, segmented **tracks**, landing cards, pricing cards |
| `rounded-md` | 12px | **Every control:** buttons, inputs, selects, platform chips, toggle chips, segmented **tabs**, competitor pills, icon buttons, avatars, code blocks, list rows |
| `rounded-sm` | 8px | Small non-interactive chips, badges, step tiles, prompt chips, small nested icon buttons (× remove), skeleton bars |
| `rounded-xs` | 4px | Checkboxes (16px box) and the smallest nested marks |
| `rounded-xl` | 24px | Poster artwork shapes only |
| `rounded-full` | 999px | **Only:** the switch (track + thumb), status dots, thin progress bars, the poster artwork circle |

**Rules**

- A segmented control is a `rounded-lg` track (16px) with `p-1` (4px) padding and `rounded-md` tabs (12px): 16 − 4 = 12, so the tab sits concentrically inside the track. Tabs, buttons, inputs, selects and platform chips all share the **same 12px radius**.
- **The switch is the one pill + circle control** (`rounded-full` track and thumb, 36×20 track, 16px thumb, 2px inset, thumb travels 16px). It is the universal on/off affordance from the Cape top bar and is never used for buttons, tabs or chips.
- Never use `rounded-[…]` arbitrary values. Never use `rounded-full` on a box, chip, button or tab.
- `rounded-lg` is 16px in this theme (not Tailwind's default 8px) — check the token table above when in doubt.

---

## 5. Spacing & layout

- **4px base grid.** Tailwind's spacing unit is 4px: `1`=4 · `2`=8 · `3`=12 · `4`=16 · `5`=20 · `6`=24 · `8`=32 · `10`=40 · `12`=48 · `16`=64 · `20`=80.
- **Shell:** `max-w-[1360px]`, gutters `px-5` (20px) mobile → `sm:px-10` (40px).
- **Top bar:** 64px (`h-16`), surface background, 1px `border-line`. Primary nav holds **Library** and **API & MCP** only — switching between Audit and Find lives in the command bar's segmented control and is never duplicated in the nav.
- **Drawer / sheets:** right-hand slide-over, `max-w-[560px]`, full height, `shadow-drawer`, `bg-surface`.
- **Grid:** ad creative grid is a 1 → 2 → 4 column masonry (`columns-1 sm:columns-2 xl:columns-4`, `gap-5`); playbook strip is 1 column → 2×2 (`lg`) → 4 columns (`lg:grid-cols-[…]` at ≥1024 is fine, but never let columns crush below ~220px).
- **Breakpoints:** `sm` 640 · `md` 768 · `lg` 1024 · `xl` 1280.
- **Alignment:** one left edge for every row; trailing actions right-aligned; repeated rows keep fixed-width slots (icons, counts, badges).
- **No horizontal overflow** at 390 / 768 / 1024 / 1440. Grids always declare a base `grid-cols-1` so tracks can shrink.

---

## 6. Elevation & motion

- `shadow-card` — cards, panels, ad cards (soft, low).
- `shadow-pop` — popovers, the landing hero mock, hover lift on ad cards.
- `shadow-drawer` — slide-over drawer and sheets.
- **Easing:** `ease-snap` = `cubic-bezier(0.2, 0.8, 0.2, 1)` for every transition.
- **Durations:** 120–200ms for state changes; 260ms for content entering (`xr-fade-up`), 200ms for the drawer (`xr-drawer-in`).
- Named animations: `xr-pulse` (live "fetching" dot), `xr-shimmer` (skeletons), `xr-spin` (spinners).
- Motion is feedback, never decoration. Respect `prefers-reduced-motion` if you add new motion.

---

## 7. Components

All controls are built on the solid-ui primitives in `src/client/components/ui/` (see `src/client/components/ui/README.md` and §13). The specs below are **encoded in those primitives as `variant` / `size` props** — a call site picks a variant and adds layout only. If a spec here can't be reached with an existing variant, add the variant to the primitive; never restyle at the call site.

**Control heights — one height per row.** Command bar row 1: 46px (`lg`). Chip row (platform chips + country): 32px. Filter row (segmented, selects, search): 36px (`sm`). Panel forms: 40px (`default`). Segmented tracks follow the row: 46px track = 38px tabs, 36px track = 28px tabs.

**Button** — height 38–46px, `rounded-md`, `text-body` semibold, gap 8px, inline SVG icon 14–15px.
- *Primary:* `bg-accent text-white`, hover `bg-accent-hover`. One per view.
- *Secondary:* `bg-surface border border-line-strong text-ink`, hover `bg-sunken`.
- *Ghost:* text only, `text-ink-quiet`, hover `text-ink`.
- *Small:* height 32–36px, `text-small`.
- *Icon button:* 34×34, `rounded-md`, `border border-line`, `bg-surface`, `text-ink-quiet`.
- Disabled: `opacity-50` + `cursor-not-allowed`.

**Segmented control** — `ToggleGroup variant="segmented"` (and `Tabs`, which share the look): `rounded-lg` track (`bg-sunken p-1`) + `rounded-md` tabs; active tab `bg-surface text-ink shadow-control`, inactive `text-ink-quiet`. Used for Audit/Find mode, format filter, Active/Stopped, and the tab bars in the ad drawer and API sheet.

**Text input / select** — height 32–46px, `rounded-md`, `border border-line-strong` (primary search input uses `border-[1.5px] border-ink`), `bg-surface`, `text-body`; focus ring `focus-within:ring-3 focus-within:ring-accent/20` on the wrapping label. Selects are Kobalte `Select` (listbox capped at 320px and scrolling inside the popover, 32px rows, accent check on the selected row, group headers in `text-micro` faint). **Every** input and select carries the ring — command-bar search, filter-bar search, country, days and sort — with `outline-none` on the inner control so the ring is the single focus indicator.

**Platform chip** — height 32px, `rounded-md`, `border border-line-strong bg-surface`, `text-small`, official `PlatformIcon` 12–14px + name + mono count. Off state: dashed border, `text-ink-faint`. Clicking toggles include/exclude and filters the grid.

**Toggle chip** ("Fresh fetch") — sits in the command bar's primary row, immediately before the Run button (height 46px, `rounded-md`, `text-body` semibold, `bg-sunken text-ink-quiet`); pressed: `bg-ink text-white` with a `bg-signal-bright` dot.

**Country picker** — a searchable `Combobox` sized as a chip (32px, globe icon, outline like the platform chips — never a grey filled pill). Opening shows the whole list: "All countries" on its own, then Popular, then every country A–Z, each row with the name and a quiet mono ISO code. Typing filters by name (or exact code) and keeps the first match highlighted so Enter picks it. Single selection only: the Meta and Google ad libraries accept one country per request (LinkedIn and TikTok accept several), so multi-select would multiply fetches.

**Command bar** — row 1: segmented control (Audit Competitor / Find My Competitors) · brand/domain input · Fresh fetch toggle chip · primary Run button. Row 2: platform chips · country picker. Nothing else lives in the command bar.

**Title row & run summary** — the page title (`text-h1`) sits with one action on the right: **Copy Markdown** (the single export; there is no Export JSON button and no count badge). Directly beneath the title is one plain-language insight line (`text-body text-ink`, max ~860px) built from the teardown itself: "Ridgeline Supply is running ads on all 4 platforms, with 24 active. Their longest-running ad started 214 days ago — it seems to be working for them." ("with N active and M stopped" when any are stopped; "on N of M platforms" when coverage is partial). While a teardown is running the same spot shows live progress — "2 of 4 platforms done · analyzing 7 of 24 ads" — with a thin `Progress` bar (`size="sm"`, accent) on a `bg-sunken` track. No fetch/analyze timings, no elapsed seconds, no separate speed bar.

**Switch** ("Demo Mode") — pill track 36×20 `rounded-full` (`bg-accent` on / `bg-line-strong` off) + circular 16px thumb `bg-white` with a soft shadow, `role="switch"`, focus-visible ring. See §4.

**Checkbox** — 16px, `rounded-xs` (4px — checkboxes are never round, so they can't read as radios), `border-line-strong bg-surface`; checked `bg-accent border-accent` with a white check. The whole row/label is the click target.

**Badges** — height 24px (`Badge` default), `rounded-sm`, `text-micro` semibold (`font-mono` for numbers/days); variants `secondary · outline · info · success · warning · error · overlay (dark on media) · glass (light on media)`:
- *Running:* `bg-signal-soft text-signal` with 6px dot (on dark media: `bg-ink/80 text-white` with a `bg-signal-bright` dot).
- *Stopped:* `bg-sunken text-ink-quiet`.
- *Info/count:* `bg-accent-soft text-accent`. *Neutral:* `bg-sunken text-ink-quiet`. *Open/positive:* `bg-signal-soft text-signal`.

**Notice banner** — `Alert variant="warning"`: `rounded-lg`, `border border-warn/25 bg-warn-soft text-warn-ink`, 13px medium, 6px dot drawn by the variant. Errors: `border-danger/25 bg-danger-soft text-danger`. Demo mode is **not** a banner: it is one quiet line under the title (`text-small text-ink-quiet`).

**Cards & panels** — `bg-surface border border-line rounded-lg shadow-card`; padding 20–28px. Titles `text-h2` (or `text-h3` inside dense areas).

**Ad card** — `rounded-lg` card; media area with creative image (lazy, `referrerpolicy="no-referrer"`) or the typographic **CreativePoster** fallback (deterministic gradient from `creative.ts` THEMES, poster headline in the type scale, brand + format captions in mono micro). Top overlay: platform badge (left) + longevity badge (right). Body: format chip + CTA (accent), hook line `text-h3` semibold clamped to two lines (`line-clamp-2`), footer: start date + mono days running (`214d`) — no per-ad timings. Hover: lift 2px + `shadow-pop`. Video gets a 32px `rounded-md` white play tile bottom-right.

**Playbook strip** — `rounded-lg` panel: headline `text-h2` with a quiet `N ads → 1 brief` mono micro note on the right (no timing), summary, 4-column stats (platform mix, top 3 hooks, core offers, dominant formats), and a "Longest-running ad" callout (`rounded-md bg-signal-soft px-4 py-3`, label `text-small font-semibold text-signal` over the big mono `text-h2` number + "still live today"), then "Plays worth testing" as a 4-up numbered list. Section labels are plain `text-small font-semibold text-ink-quiet` — **never uppercase eyebrows**.

**Find My Competitors (Mode B)** — step 1 card ("Here's what we think you sell": Product · Target buyer · Value prop, no read timing). Step 2 card ("Who's advertising in your category?", meta "N of M selected · up to 5", a line "United States · Checked today · 4 search phrases" and a quiet "Searched: “greens powder” · …" line) is an **evidence table** of advertisers found by searching the ad libraries for the category phrases — not a list of AI-named brands. Columns: checkbox (whole row is the click target) · **Advertiser** (32px `SiteIcon`, name, mono domain — or "Meta page"/"LinkedIn page" when no website link exists) · **Match** (`Direct` = accent-soft info badge, `Adjacent` = secondary badge, `Reseller` = warning badge; manual adds say "Added by you") · **Advertising evidence** ("Meta · 14 active ads found · 3 phrases", built in code from the evidence object) · **Longest running** (mono `212d`) · expand chevron. Expanding a row reveals the matched phrases (badges), the observed counts ("14 active ads observed · 6 creative groups · longest-running ad started May 21, 2026") and up to three ad excerpts with a "View ad" link. Only `direct` matches are pre-checked (up to 5); adjacent businesses and resellers sit in a `Collapsible` "More advertisers in this category (N)" section, unchecked. Rows the user added themselves carry a remove (×) button instead of the expander. Below the table: the add form — a normal input ("Add a competitor by domain or name") + an outline **Add** button, no dashed border — then primary "Compare N competitors →" and a quiet link-style "Start over". Empty state: a quiet box saying no advertisers were found for these phrases, suggesting another country or a manual add. Evidence strings and counts are computed in code — the model only classifies (direct / adjacent / reseller / marketplace / publisher / irrelevant); marketplaces, publishers and irrelevant results are never shown. Step 3 lists per-competitor progress rows with `{ads} ads` badges ("running…" while in flight). Right sidebar: "What you'll get" card (four plain-language items: Side-by-side comparison · Longest-running hooks · Angles they may be overlooking · Shareable report) with the footer "Comparing N competitors across P platforms." and "We never estimate spend or ROAS — days running is the signal."; then a one-paragraph tip — "Not sure who your competitors are? Type what you sell in the search bar instead of a domain — for example “daily greens powder for busy professionals” — and we'll find them for you."

**Compare matrix** — `rounded-lg` panel, horizontal scroll on small screens; header row with 34px `SiteIcon` tiles (favicon, initials fallback), name `text-h3`, domain mono micro; rows: Active platforms (chips), Active ads (mono `text-h1`), Longest-running ad, Top hooks, Core offer, Dominant format, No ads returned on.

**Drawer & sheets** — right slide-over (`shadow-drawer`), header badges + 34px close icon button, scrollable body, sticky footer actions. Body sections are `Tabs` (ad drawer: Ad copy · Breakdown · Transcript; API sheet: MCP · Tools · REST API). Video ads with a media URL play in a native `<video controls>` with the poster as `poster`. Drawer preview 290px `rounded-lg`; breakdown panel `bg-ground border border-line rounded-lg` with 2-col field grid (field label `text-small font-semibold text-ink-quiet`, value with 2px accent left rule).

**Footer** — one quiet line: "XrayAds — open-source competitor ad teardowns." + "Longevity is the signal · no estimated spend or ROAS".

---

## 8. Iconography

- **Inline SVG only** — never emoji, never icon fonts. Icons inherit `currentColor` unless they are brand marks.
- Sizes: 12 / 13 / 14 / 15 / 16px; stroke width 1.4–1.7; round caps and joins.
- **PlatformIcon** (`Icons.tsx`) renders the official brand marks in their brand colors: Meta blue loop, Google four-color G, TikTok cyan/red/black note, LinkedIn blue "in" tile. Use it wherever a platform name appears — never a colored dot.
- Colored dots (6px) are for status only (running, notices, live).
- The **XrayAds mark** is a rounded cobalt square with a white lens and a light-blue scan line (`Logo`).
- **SiteIcon** — competitor favicons in a `rounded-md border border-line bg-surface` tile over a colored-initials tile (`avatarColor` / `initialsOf`). Source order: Google's favicon service (`https://t2.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://<domain>&size=64`, which 404s for domains without an icon), then the domain's own `/favicon.ico`; if both fail or take longer than 5s the initials tile stays. No API key and no logo CDN. Used in the competitor editor and the compare matrix header.

---

## 9. Content & voice

- **No eyebrow / kicker text.** Ever. Headings carry themselves; labels inside cards are sentence-case `text-small font-semibold text-ink-quiet`.
- **Vendor-neutral product UI.** The product never mentions AI vendors, data providers, caches or infrastructure ("Fireworks", "ScrapeCreators", "Cloudflare", "D1", "cached", "indexed"). Attribution lives in `README.md`.
- **Plain-language notices & errors.** Notices say what happened to the user's results in plain words — "Saved results are unavailable (…) — continuing without them.", "Every competitor teardown failed — check your API keys and try again." A short technical detail may follow in parentheses for debugging, prefixed neutrally: `AI 401: …`, never the provider name. Cache wording is internal only (API fields such as `cache.hit` are fine; rendered copy is not).
- **Plain words, sentence case.** "Audit Competitor", "Find My Competitors", "Running 214 days", "Top 3 longest-running hooks".
- **Data honesty.** Longevity = days running. Say "longevity is the signal — no estimated spend or ROAS". Never present spend, impressions, ROAS or conversions.
- **Demo mode** is one quiet line: "Demo data — sample brands and ads for preview. Turn Demo Mode off to fetch live results."
- **Numbers in mono**: `Running 214 days`, `24 ads → 1 brief`, `214d`.
- **No speed metrics in the product UI.** Fetch/analyze timings, elapsed seconds and millisecond badges are not shown to customers — the first line under the title is an insight about the competitor, not about our pipeline. The landing page may still quote speed as a product benefit.

---

## 10. Accessibility

- Every control is a real `<button>`, `<a>`, `<select>` or `<input>` with an `aria-label` where the text isn't self-explanatory. The switch is `role="switch"`.
- Focus is always visible: `focus-within:ring-3 ring-accent/20` on inputs, `peer-focus-visible:ring-3 ring-accent/25` on the switch.
- Contrast: text meets AA on its ground; `text-ink-faint` is only for non-essential metadata.
- The ad drawer closes on Escape and scrim click; live regions (`aria-live="polite"`) announce streamed progress.

---

## 11. Implementation rules

1. **Tokens only.** Add or change a value in `src/client/styles.css` `@theme`; consume it through utilities. `grep -rnE "#[0-9A-Fa-f]{6}|rounded-\[|text-\[[0-9.]+px\]" src/client` must only return the exemptions below.
2. **Exemptions (illustration, not UI chrome):**
   - `Icons.tsx` — official brand marks and the XrayAds logo.
   - `src/client/lib/creative.ts` `THEMES` + the inline gradients in `Landing.tsx` `MiniAd` — the typographic ad-creative posters.
   - `src/client/components/AdCard.tsx` / `AdDrawer.tsx` poster artwork shapes.
3. **No eyebrow/kicker utilities.** `styles.css` has no `.kicker`/`.plabel`; don't reintroduce them.
4. **Radii:** `rounded-lg` (cards/tracks) · `rounded-md` (controls/tabs/avatars) · `rounded-sm` (chips/badges) · `rounded-full` (switch, dots, bars only).
5. **Type:** `text-display / h1 / h2 / h3 / body / small / micro` only.
6. **Use the base primitives.** Interactive controls come from `src/client/components/ui/` (solid-ui / Kobalte). A new bespoke control needs a reason the base cannot express.
7. **New component checklist:** uses tokens only · 12px radius if interactive · sentence-case label · mono for numbers · keyboard + aria · check 390/768/1024/1440.

---

## 12. Design QA checklist

Run before calling a UI change done (the dev server serves the built client; `npx vite build` first):

- `npx tsc -p tsconfig.json --noEmit` and `npx vite build` pass.
- Screenshot the touched view at 1440 (and 390 for overflow) with headless Chrome; look for clipping, crowding, misaligned edges, mixed radii.
- Computed-style audit: `getComputedStyle(el).borderRadius` matches the table in §4 (tab 12 · track 16 · chip 12 · button 12 · card 16).
- Computed font-size audit: only `11 / 13 / 14 / 16 / 21 / 30 / 44` appear; the ad-card hook line computes to 16px (`text-h3` semibold, two-line clamp).
- Focus audit: tab to every input and select (command-bar search, filter search, country, days, sort) and confirm the 3px `accent/20` ring appears — identical to the command-bar search input.
- Rendered-text audit: no vendor/cache words, no ALL-CAPS eyebrow runs (acronyms and poster artwork captions excepted).
- Zero console/page errors; horizontal scrollWidth === clientWidth at 390, 768, 1024, 1440.

---

## 13. Component base — solid-ui

The component layer is adapted from **[solid-ui](https://github.com/stefan-karger/solid-ui)** (`v1-final` — the Solid 1.x port of shadcn/ui, MIT), built on Kobalte primitives with `class-variance-authority` and `cn()`. The source lives in `src/client/components/ui/`; its shadcn-style semantic classes (`bg-primary`, `border-input`, `ring-ring`, `text-muted-foreground`, …) were mapped onto our tokens — we do not ship a second theme. Mapping table, usage snippets and provenance: `src/client/components/ui/README.md`.

- Components: `Button`, `Badge`, `TextField`, `Select`, `Combobox`, `Switch`, `Checkbox`, `ToggleGroup` (+ `Toggle`), `Tabs`, `Sheet`, `Dialog`, `DropdownMenu`, `Card`, `Table`, `Alert`, `Avatar`, `Progress`, `Skeleton`, `Separator`, `Tooltip`, `Collapsible`, `Label`, `AspectRatio`.
- Where each is used: `Alert` for notices and error banners · `Avatar` for site icons (`SiteIcon`) · `Progress` for run/filter progress bars · `Table` for the compare matrix · `Tabs` for the ad-drawer sections and the API sheet · `Tooltip` on icon-only buttons · `Card` for every panel.
- Behaviour and accessibility (focus management, keyboard navigation, portals, ARIA) come from Kobalte; look and feel come from `design.md` §2–§7.
- `tw-animate-css` provides the enter/exit animations used by `Sheet`, `Dialog` and `Select`.

---

*Source: Cape project "XrayAds" — `00 · Foundations — tokens, type & components`, `01 · Teardown`, `02 · Ad detail`, `03 · Live run`, `04 · Find My Competitors`, `05 · Compare`, `06 · Landing`. Tokens mirrored in `src/client/styles.css`.*
