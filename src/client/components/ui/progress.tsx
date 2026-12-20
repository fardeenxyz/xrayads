// Adapted from solid-ui (stefan-karger/solid-ui, v1-final, MIT) — re-themed to the XrayAds design tokens (design.md §13).
// `size` and `tone` replace per-call-site track/fill overrides (design.md §7).
import type { Component, JSX, ValidComponent } from "solid-js"
import { splitProps } from "solid-js"

import type { PolymorphicProps } from "@kobalte/core/polymorphic"
import * as ProgressPrimitive from "@kobalte/core/progress"
import type { VariantProps } from "class-variance-authority"
import { cva } from "class-variance-authority"

import { cn } from "../../lib/utils"
import { Label } from "./label"

const progressTrackVariants = cva("relative w-full overflow-hidden rounded-full bg-sunken", {
  variants: {
    size: {
      default: "h-2",
      sm: "h-1.5",
      xs: "h-1"
    }
  },
  defaultVariants: { size: "default" }
})

const progressFillVariants = cva(
  "h-full w-[var(--kb-progress-fill-width)] rounded-full transition-[width] duration-500 ease-snap",
  {
    variants: {
      tone: {
        accent: "bg-accent",
        ink: "bg-ink",
        signal: "bg-signal",
        warn: "bg-warn",
        danger: "bg-danger",
        none: "bg-transparent"
      }
    },
    defaultVariants: { tone: "accent" }
  }
)

type ProgressRootProps<T extends ValidComponent = "div"> = ProgressPrimitive.ProgressRootProps<T> &
  VariantProps<typeof progressTrackVariants> &
  VariantProps<typeof progressFillVariants> & {
    class?: string | undefined
    children?: JSX.Element
  }

const Progress = <T extends ValidComponent = "div">(
  props: PolymorphicProps<T, ProgressRootProps<T>>
) => {
  const [local, others] = splitProps(props as ProgressRootProps, ["children", "class", "size", "tone"])
  return (
    <ProgressPrimitive.Root class={cn("flex w-full flex-col gap-1.5", local.class)} {...others}>
      {local.children}
      <ProgressPrimitive.Track class={progressTrackVariants({ size: local.size })}>
        <ProgressPrimitive.Fill class={progressFillVariants({ tone: local.tone })} />
      </ProgressPrimitive.Track>
    </ProgressPrimitive.Root>
  )
}

const ProgressLabel: Component<ProgressPrimitive.ProgressLabelProps> = (props) => {
  return <ProgressPrimitive.Label as={Label} {...props} />
}

const ProgressValueLabel: Component<ProgressPrimitive.ProgressValueLabelProps> = (props) => {
  return <ProgressPrimitive.ValueLabel as={Label} {...props} />
}

export { Progress, ProgressLabel, ProgressValueLabel }
