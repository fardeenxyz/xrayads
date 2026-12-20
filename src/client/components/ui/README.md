# XrayAds UI base — solid-ui (shadcn-style) primitives

These components are adapted from **[solid-ui](https://github.com/stefan-karger/solid-ui)** (`v1-final`, MIT —
the Solid 1.x port of shadcn/ui), built on [Kobalte](https://kobalte.dev) primitives, `class-variance-authority`
and `cn()` (`src/client/lib/utils.ts`). We do **not** ship their theme: every shadcn semantic class was mapped
onto the XrayAds design tokens (`design.md` §2–§4), so the components render in our palette, radius scale and
type scale.

**Rule:** use these primitives for every control instead of hand-rolling buttons, inputs, selects, switches,
segmented controls, badges or slide-over panels.

## Class mapping (solid-ui → our tokens)

| solid-ui (shadcn) | XrayAds token |
| --- | --- |
| `bg-background` / `bg-card` / `bg-popover` | `bg-surface` |
| `text-foreground` / `*-foreground` (card, popover) | `text-ink` |
| `bg-primary` · `text-primary-foreground` · `hover:bg-primary/90` | `bg-accent` · `text-white` · `hover:bg-accent-hover` |
| `bg-secondary` / `bg-muted` / hover `bg-accent` | `bg-sunken` |
| `text-muted-foreground` | `text-ink-quiet` (placeholders: `text-ink-faint`) |
| `border-border` · `border-input` · `bg-input` | `border-line` · `border-line-strong` · `bg-line-strong` |
| `ring-ring` · `ring-offset-background` | `ring-accent` · `ring-offset-ground` |
| `bg-destructive` · `text-destructive` | `bg-danger` · `text-danger` |
| `bg-success/warning/error/info` | `bg-signal-soft` / `bg-warn-soft` / `bg-danger-soft` / `bg-accent-soft` |
| `text-xs` · `text-sm` · `text-lg` | `text-small` (13) · `text-body` (14) · `text-h3` (16) |
| `shadow-sm` · `shadow-md` / `shadow-lg` | `shadow-card` · `shadow-pop` (sheets: `shadow-drawer`, active segment: `shadow-control`) |

Radii come from our `@theme` scale automatically (`rounded-md` = 12px, `rounded-sm` = 8px, `rounded-lg` = 16px). `cn()` (`src/client/lib/utils.ts`) extends tailwind-merge with our seven type-scale utilities (`text-display/h1/h2/h3/body/small/micro`) as font sizes, so a size override never strips a text colour like `text-white`.

## Usage — pick a variant, don't restyle

Our design decisions (design.md §4/§7) live **inside** these primitives as `variant` / `size` props. A call site
picks a variant and only adds layout classes (margins, width, flex/grid placement). If you find yourself writing
colours, radii, heights, font sizes, shadows or `tracking-[…]` on a primitive, a variant is missing — add it here
instead of overriding at the call site. The type tokens already carry letter-spacing and line-height; never add
`tracking-[…]` / `leading-[…]` next to `text-h1/h2/h3/display`.

Global: `styles.css` sets the default border colour to `--color-line` (Tailwind v4 otherwise uses currentColor),
and `shadow-control` is the raised active-segment shadow.

**Button** (`./button`) — `variant`: `default` (accent, the one primary action) · `dark` (ink) · `outline`
(surface + line-strong) · `secondary` (sunken, quiet) · `ghost` · `destructive` · `link`.
`size`: `lg` 46px (command bar) · `default` 40px · `sm` 36px (Copy Markdown, sheet footers) · `xs` 32px ·
`icon` 34px square (top bar, drawer) · `icon-sm` 28px/8px radius (× remove) · `icon-xs` 24px/8px radius (inside inputs).
Use `buttonVariants({...})` on `<a>` or on another primitive's trigger (`TooltipTrigger`, `SheetClose`).

```tsx
<Button size="lg" type="submit">Run teardown <ArrowRight /></Button>
<Button variant="outline" size="sm" onClick={copy}><CopyIcon /> Copy Markdown</Button>
<Button variant="ghost" size="icon-sm" aria-label="Remove"><XIcon /></Button>
```

**Toggle** (`./toggle`) — a single pressable (aria-pressed). `variant`: `default` · `outline` · `chip` (platform
include/exclude chip: solid when pressed, dashed + faint when not) · `fill` (Fresh fetch: sunken → ink when pressed)
· `segmented` (used through ToggleGroup). `size`: `lg` 46px · `default` 32px · `sm` 28px · `track-lg` 38px.

```tsx
<Toggle variant="chip" pressed={on()} onChange={setOn}><PlatformIcon platform="meta" /> Meta <span class="font-mono text-micro text-ink-faint">10</span></Toggle>
<Toggle variant="fill" size="lg" pressed={fresh()} onChange={setFresh}>Fresh fetch</Toggle>
```

**ToggleGroup** (`./toggle-group`) — `variant="segmented"` is the segmented control: 16px sunken track, `p-1`,
12px raised active tab with `shadow-control`. Size goes on the group: `size="track-lg"` → 46px track (command bar),
`size="sm"` → 36px track (filter row, sheets). Single selection is Kobalte's default; ignore `null` in `onChange`.

```tsx
<ToggleGroup variant="segmented" size="sm" value={fmt()} onChange={(v) => v && setFmt(v)}>
  <ToggleGroupItem value="all">All</ToggleGroupItem>
  <ToggleGroupItem value="video">Video</ToggleGroupItem>
</ToggleGroup>
```

**Tabs** (`./tabs`) — same look as the segmented control by default (`TabsList` = track, `TabsTrigger` = 28px tab,
`TabsContent` has `mt-4`). Only add layout: `<TabsList class="grid w-full grid-cols-3">`.

**Select** (`./select`) — `SelectTrigger size`: `default` 40px full-width form field · `sm` 36px (filter row) ·
`chip` 32px (chip row). The popover's listbox scrolls (max 320px), rows are 32px with an accent check on the
selected row. Group headers: `sectionComponent={(p) => <SelectSection>{p.section.rawValue.label}</SelectSection>}`.
Prefix text inside the trigger is fine (`Sort: <SelectValue …/>`).

**Combobox** (`./combobox`) — a searchable select with the same sizes (`ComboboxControl size="chip|sm|default"`) and the
same popover. See `../CountryPicker.tsx` for the reference implementation (full list on open, type to filter,
first match highlighted so Enter picks it).

**Badge** (`./badge`, renders a `<span>`) — 8px radius, 24px, `text-micro` semibold. `variant`: `secondary` (default,
sunken) · `outline` · `default` (accent) · `info` · `success` · `warning` · `error` · `overlay` (dark chip on imagery) · `glass` (light chip on imagery).
`size`: `default` 24px · `sm` 20px · `lg` 28px/`text-small`. Add `font-mono` for numbers/days.

**Alert** (`./alert`) — notice banners. `variant`: `default` · `info` · `success` · `warning` · `destructive`. The 6px
status dot is drawn by the variant — don't add your own. `<Alert variant="warning">{text}</Alert>`; with an action:
`<Alert variant="destructive"><AlertDescription>{msg}</AlertDescription><Button variant="link" size="xs">Dismiss</Button></Alert>`.

**Progress** (`./progress`) — `size`: `default` 8px · `sm` 6px · `xs` 4px; `tone`: `accent` · `ink` · `signal` ·
`warn` · `danger` · `none`. `<Progress value={pct} size="sm" tone="signal" class="flex-1" />`. Never target its
internals with `[&>div]` selectors.

**TextField** (`./text-field`) — `TextFieldInput` is a 40px bordered field with the design focus ring. For an input with
an icon, style the `TextField` root as the box and make the input borderless (the command-bar search and filter
search do this); keep border `border-line-strong`, focus `focus-within:border-ink focus-within:ring-3 focus-within:ring-accent/20`.

**Switch** (`./switch`) — 36×20 pill track, 16px circular thumb by default:
`<Switch checked={on()} onChange={setOn}><SwitchLabel>Demo Mode</SwitchLabel><SwitchControl><SwitchThumb /></SwitchControl></Switch>`.

**Sheet** (`./sheet`) — right slide-over with `shadow-drawer` and a 34px outline close button top-right (keep header
content clear with `pr-14`). Escape closes it even when focus is inside Tabs (Kobalte ≥ 0.13.13).
**Dialog** — centred modal, same close button.

**Card** (`./card`) — `rounded-lg border-line bg-surface shadow-card`; `CardHeader` / `CardTitle` (`text-h3`) /
`CardDescription` / `CardContent` (`p-6 pt-0`) / `CardFooter`. Use `class="p-6"` on `CardContent` when there's no header.

**Table** (`./table`) — `Table/TableHeader/TableBody/TableRow/TableHead/TableCell`; rows divide with `border-line`,
head cells are `text-small` semibold quiet, body cells `px-3 py-2.5`.

**Tooltip** (`./tooltip`) — dark compact label for icon-only buttons; use instead of the native `title` attribute:
`<Tooltip openDelay={300}><TooltipTrigger class={buttonVariants({ variant: "outline", size: "icon" })} aria-label="…"><Icon /></TooltipTrigger><TooltipContent>API & MCP</TooltipContent></Tooltip>`
(for a link: `TooltipTrigger as="a" href=…`).

**Avatar** (`./avatar`, 12px radius) — used by `SiteIcon`. **Checkbox** (`./checkbox`) — 16px, 4px radius; split into `Checkbox` (root, the click target) / `CheckboxControl` / `CheckboxLabel` / `CheckboxDescription` so a whole row can be the label (see the competitor review list in `FindCompetitors.tsx`). **Skeleton** (8px radius) — `<Skeleton class="h-3 w-24" />`.
**Separator** — `<Separator />`. Also available: `DropdownMenu`, `Collapsible`, `Label`, `AspectRatio`, `Dialog`.

## Provenance

Copied from `stefan-karger/solid-ui` at tag `v1-final` (`apps/docs/src/registry/ui/*`), MIT licensed, on
`@kobalte/core` 0.13.15 (the maintained Solid 1.x line). Imports, theme classes and the variant/size sets above were
changed; component behaviour and accessibility come from Kobalte.
