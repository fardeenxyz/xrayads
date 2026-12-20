// Adapted from solid-ui (stefan-karger/solid-ui, v1-final, MIT) — re-themed to the XrayAds design tokens (design.md §13).
// Variants and sizes encode design.md §4/§7 so call sites pick a variant instead of restyling.
import type { JSX, ValidComponent } from "solid-js"
import { splitProps } from "solid-js"

import * as ButtonPrimitive from "@kobalte/core/button"
import type { PolymorphicProps } from "@kobalte/core/polymorphic"
import type { VariantProps } from "class-variance-authority"
import { cva } from "class-variance-authority"

import { cn } from "../../lib/utils"

const buttonCva = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md font-semibold transition-colors duration-150 ease-snap focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-accent/25 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        /** Primary action — the one accent button in a region. */
        default: "bg-accent text-white hover:bg-accent-hover",
        /** Dark emphasis (e.g. the pricing card CTA). */
        dark: "bg-ink text-white hover:bg-ink/90",
        destructive: "bg-danger text-white hover:bg-danger/90",
        /** Secondary action on a surface. */
        outline: "border border-line-strong bg-surface text-ink hover:bg-sunken",
        /** Quiet filled action on the ground. */
        secondary: "bg-sunken text-ink-quiet hover:text-ink",
        ghost: "text-ink-quiet hover:bg-sunken hover:text-ink",
        link: "h-auto px-0 py-0 text-accent underline-offset-4 hover:underline"
      },
      size: {
        /** 46px — command bar row. */
        lg: "h-11.5 px-5 text-body [&_svg]:size-[15px]",
        /** 40px — forms and panel actions. */
        default: "h-10 px-4 text-body [&_svg]:size-4",
        /** 36px — secondary actions (Copy Markdown, sheet footers). */
        sm: "h-9 px-3.5 text-small [&_svg]:size-3.5",
        /** 32px — inline actions inside rows. */
        xs: "h-8 px-3 text-small [&_svg]:size-3.5",
        /** 34px square — top-bar and drawer icon buttons. */
        icon: "size-8.5 [&_svg]:size-4",
        /** 28px square, 8px radius — nested icon actions (× remove, clear input). */
        "icon-sm": "size-7 rounded-sm [&_svg]:size-3.5",
        /** 24px square, 8px radius — icon actions inside inputs. */
        "icon-xs": "size-6 rounded-sm [&_svg]:size-3"
      }
    },
    compoundVariants: [{ variant: "link", class: "h-auto px-0" }],
    defaultVariants: {
      variant: "default",
      size: "default"
    }
  }
)

/** Variant classes, already merged (so `link`'s `px-0` reliably beats the size padding when used on an `<a>`). */
const buttonVariants = (props?: VariantProps<typeof buttonCva>): string => cn(buttonCva(props))

type ButtonProps<T extends ValidComponent = "button"> = ButtonPrimitive.ButtonRootProps<T> &
  VariantProps<typeof buttonCva> & { class?: string | undefined; children?: JSX.Element }

const Button = <T extends ValidComponent = "button">(
  props: PolymorphicProps<T, ButtonProps<T>>
) => {
  const [local, others] = splitProps(props as ButtonProps, ["variant", "size", "class"])
  return (
    <ButtonPrimitive.Root
      class={cn(buttonVariants({ variant: local.variant, size: local.size }), local.class)}
      {...others}
    />
  )
}

export { Button, buttonVariants }
export type { ButtonProps }
