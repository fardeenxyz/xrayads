// Adapted from solid-ui (stefan-karger/solid-ui, v1-final, MIT) — re-themed to the XrayAds design tokens (design.md §13).
// Variants and sizes encode design.md §4/§7 so call sites pick a variant instead of restyling.
import type { ValidComponent } from "solid-js"
import { splitProps } from "solid-js"

import type { PolymorphicProps } from "@kobalte/core/polymorphic"
import * as ToggleButtonPrimitive from "@kobalte/core/toggle-button"
import { cva } from "class-variance-authority"
import type { VariantProps } from "class-variance-authority"

import { cn } from "../../lib/utils"

const toggleVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md transition-colors duration-150 ease-snap focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-accent/25 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-transparent text-ink-quiet hover:bg-sunken hover:text-ink data-[pressed]:bg-sunken data-[pressed]:text-ink",
        outline: "border border-line-strong bg-surface text-ink hover:bg-sunken",
        /** A tab inside a segmented track (use inside <ToggleGroup variant="segmented">). */
        segmented:
          "font-semibold text-ink-quiet hover:text-ink data-[pressed]:bg-surface data-[pressed]:text-ink data-[pressed]:shadow-control",
        /** Include/exclude chip (platform chips): solid outline when on, dashed + faint when off. */
        chip:
          "border border-dashed border-line-strong bg-transparent font-medium text-ink-faint hover:text-ink-quiet data-[pressed]:border-solid data-[pressed]:bg-surface data-[pressed]:text-ink",
        /** Filled toggle chip ("Fresh fetch"): sunken when off, ink when on. */
        fill: "bg-sunken font-semibold text-ink-quiet hover:text-ink data-[pressed]:bg-ink data-[pressed]:text-white"
      },
      size: {
        /** 46px — command bar row. */
        lg: "h-11.5 px-4 text-body",
        /** 32px — chips. */
        default: "h-8 px-3 text-small",
        /** 28px — tabs in a 36px segmented track (filter row, sheets). */
        sm: "h-7 px-3 text-small",
        /** 38px — tabs in a 46px segmented track (command bar). */
        "track-lg": "h-9.5 px-3.5 text-small"
      }
    },
    defaultVariants: {
      variant: "default",
      size: "default"
    }
  }
)

type ToggleButtonRootProps<T extends ValidComponent = "button"> =
  ToggleButtonPrimitive.ToggleButtonRootProps<T> &
    VariantProps<typeof toggleVariants> & { class?: string | undefined }

const Toggle = <T extends ValidComponent = "button">(
  props: PolymorphicProps<T, ToggleButtonRootProps<T>>
) => {
  const [local, others] = splitProps(props as ToggleButtonRootProps, ["class", "variant", "size"])
  return (
    <ToggleButtonPrimitive.Root
      class={cn(toggleVariants({ variant: local.variant, size: local.size }), local.class)}
      {...others}
    />
  )
}

export type { ToggleButtonRootProps as ToggleProps }
export { toggleVariants, Toggle }
