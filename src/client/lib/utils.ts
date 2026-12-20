import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * tailwind-merge configured for the XrayAds design tokens.
 * Our seven type-scale utilities (design.md §3) are registered as font sizes so they never
 * collide with text colours in `cn()` — e.g. `cn('bg-accent text-white', 'text-body')` keeps both.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: ['display', 'h1', 'h2', 'h3', 'body', 'small', 'micro'] }],
    },
  },
});

/** Merge Tailwind classes (solid-ui / shadcn convention). */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
