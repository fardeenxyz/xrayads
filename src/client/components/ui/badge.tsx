// Adapted from solid-ui (stefan-karger/solid-ui, v1-final, MIT) — re-themed to the XrayAds design tokens (design.md §13).
// Badges are small non-interactive chips: 8px radius, 24px tall, micro type (design.md §4, §7 Badges).
import type { Component, ComponentProps } from "solid-js"
import { splitProps } from "solid-js"

import type { VariantProps } from "class-variance-authority"
import { cva } from "class-variance-authority"

import { cn } from "../../lib/utils"

const badgeVariants = cva(
  "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-sm border font-semibold [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border-transparent bg-accent text-white",
        secondary: "border-transparent bg-sunken text-ink-quiet",
        outline: "border-line-strong bg-surface text-ink",
        info: "border-transparent bg-accent-soft text-accent",
        success: "border-transparent bg-signal-soft text-signal",
        warning: "border-transparent bg-warn-soft text-warn-ink",
        error: "border-transparent bg-danger-soft text-danger",
        /** Dark chip on top of imagery (ad media): "Running 214 days". */
        overlay: "border-transparent bg-ink/80 text-white backdrop-blur-sm",
        /** Light chip on top of imagery (ad media): platform name. */
        glass: "border-transparent bg-surface/90 text-ink shadow-control backdrop-blur-sm"
      },
      size: {
        default: "h-6 px-2 text-micro [&_svg]:size-3",
        sm: "h-5 px-1.5 text-micro [&_svg]:size-2.5",
        lg: "h-7 px-2.5 text-small [&_svg]:size-3.5"
      }
    },
    defaultVariants: {
      variant: "secondary",
      size: "default"
    }
  }
)

type BadgeProps = ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & {
    round?: boolean
  }

const Badge: Component<BadgeProps> = (props) => {
  const [local, others] = splitProps(props, ["class", "variant", "size", "round"])
  return (
    <span
      class={cn(
        badgeVariants({ variant: local.variant, size: local.size }),
        local.round && "rounded-full",
        local.class
      )}
      {...others}
    />
  )
}

export type { BadgeProps }
export { Badge, badgeVariants }
