/**
 * Country filter — a searchable solid-ui Combobox sized as a chip (design.md §7 "Country picker").
 * 249 ISO countries are too many to scroll, so the field is also a search box: type "ger" → Germany.
 * Layout: "All countries" on its own, then Popular, then every country A–Z. Each row shows the name
 * and its two-letter code; the selected row carries the accent check.
 */
import type { JSX } from 'solid-js';
import { ALL_COUNTRIES, POPULAR_COUNTRIES, countryName } from '../../shared/countries';
import { GlobeIcon } from './Icons';
import {
  Combobox,
  ComboboxContent,
  ComboboxControl,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxItemLabel,
  ComboboxSection,
  ComboboxTrigger,
} from './ui/combobox';

type CountryOption = { value: string; label: string };
type CountryGroup = { label: string; options: CountryOption[] };

const option = (code: string): CountryOption => ({ value: code, label: code === 'ALL' ? 'All countries' : countryName(code) });

const BY_CODE = new Map<string, CountryOption>([['ALL', option('ALL')], ...ALL_COUNTRIES.map((c) => [c, option(c)] as const)]);

const GROUPS: CountryGroup[] = [
  { label: '', options: [BY_CODE.get('ALL')!] },
  { label: 'Popular', options: POPULAR_COUNTRIES.map((c) => BY_CODE.get(c)!) },
  { label: 'All countries A–Z', options: ALL_COUNTRIES.filter((c) => !POPULAR_COUNTRIES.includes(c)).map((c) => BY_CODE.get(c)!) },
];

/**
 * Kobalte 0.13 has no `autoHighlight`. Its documented keyboard model is "ArrowDown on the input moves
 * virtual focus to the first item", so after each keystroke (once the list has re-filtered) we send that
 * key — the first match stays highlighted and Enter picks it through Kobalte's own selection path.
 */
function highlightFirstMatch(input: HTMLInputElement): void {
  if (!input.value.trim()) return;
  requestAnimationFrame(() => {
    // Only while the list is open: ArrowDown on a closed combobox would reopen it unfiltered.
    if (input.getAttribute('aria-expanded') !== 'true' || input.getAttribute('aria-activedescendant')) return;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true, cancelable: true }));
  });
}

/**
 * Clicking the box again after a pick (focus never left, so no new focus event): select the text so typing
 * replaces it, and open the full list with the current country highlighted — Kobalte's documented
 * "ArrowDown on the input opens the list and focuses the selected item".
 */
function reopen(input: HTMLInputElement): void {
  if (input.getAttribute('aria-expanded') === 'true') return;
  input.select();
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true, cancelable: true }));
}

export function CountryPicker(props: { value: string; onChange: (code: string) => void }): JSX.Element {
  const selected = () => BY_CODE.get(props.value) ?? BY_CODE.get('ALL')!;
  // Opening shows the whole list: until the user types, the box still holds the current selection's
  // label, which must not act as a filter. Typing matches the name anywhere, or the exact ISO code.
  const filter = (opt: CountryOption, input: string): boolean => {
    const q = input.trim().toLowerCase();
    if (!q || q === selected().label.toLowerCase()) return true;
    return opt.label.toLowerCase().includes(q) || opt.value.toLowerCase() === q;
  };
  return (
    <Combobox<CountryOption, CountryGroup>
      options={GROUPS}
      optionGroupChildren="options"
      optionValue="value"
      optionTextValue="label"
      optionLabel="label"
      value={selected()}
      onChange={(v) => props.onChange(v?.value ?? 'ALL')}
      defaultFilter={filter}
      triggerMode="focus"
      gutter={6}
      placement="bottom-start"
      placeholder="Search countries"
      itemComponent={(p) => (
        <ComboboxItem item={p.item}>
          <ComboboxItemLabel class="min-w-0 flex-1 truncate">{p.item.rawValue.label}</ComboboxItemLabel>
          {p.item.rawValue.value !== 'ALL' && <span class="font-mono text-micro text-ink-faint">{p.item.rawValue.value}</span>}
          <ComboboxItemIndicator />
        </ComboboxItem>
      )}
      sectionComponent={(p) => (p.section.rawValue.label ? <ComboboxSection>{p.section.rawValue.label}</ComboboxSection> : null)}
    >
      <ComboboxControl<CountryOption> size="chip" aria-label="Country filter" class="w-44">
        <GlobeIcon size={13} class="flex-none text-ink-faint" />
        <ComboboxInput
          onFocus={(e: FocusEvent) => (e.currentTarget as HTMLInputElement).select()}
          onClick={(e: MouseEvent) => reopen(e.currentTarget as HTMLInputElement)}
          onInput={(e: InputEvent) => highlightFirstMatch(e.currentTarget as HTMLInputElement)}
          spellcheck={false}
          autocomplete="off"
        />
        <ComboboxTrigger aria-label="Show countries" />
      </ComboboxControl>
      <ComboboxContent class="w-64" />
    </Combobox>
  );
}
