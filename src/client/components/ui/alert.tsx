// Adapted from solid-ui (stefan-karger/solid-ui, v1-final, MIT) — re-themed to the XrayAds design tokens (design.md §13).
// Notice banners (design.md §7): 16px radius, soft fill, small medium text, a 6px status dot on the left.
// The dot is drawn by the variant itself, so call sites are just <Alert variant="warning">text</Alert>.
import type { Component, ComponentProps, ValidComponent } from "solid-js"
import { splitProps } from "solid-js"

import * as AlertPrimitive from "@kobalte/core/alert"
import type { PolymorphicProps } from "@kobalte/core/polymorphic"
import type { VariantProps } from "class-variance-authority"
import { cva } from "class-variance-authority"

import { cn } from "../../lib/utils"

const alertVariants = cva(
  "relative flex w-full items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-small font-medium [&_a]:text-current [&_button]:text-current [&_button]:underline before:mt-[7px] before:block before:size-1.5 before:flex-none before:rounded-full before:content-['']",
  {
    variants: {
      variant: {
        default: "border-line bg-surface text-ink before:bg-ink-faint",
        info: "border-accent/20 bg-accent-soft text-accent before:bg-accent",
        success: "border-signal/25 bg-signal-soft text-signal before:bg-signal",
        warning: "border-warn/25 bg-warn-soft text-warn-ink before:bg-warn",
        destructive: "border-danger/25 bg-danger-soft text-danger before:bg-danger"
      }
    },
    defaultVariants: {
      variant: "default"
    }
  }
)

type AlertRootProps<T extends ValidComponent = "div"> = AlertPrimitive.AlertRootProps<T> &
  VariantProps<typeof alertVariants> & { class?: string | undefined }

const Alert = <T extends ValidComponent = "div">(props: PolymorphicProps<T, AlertRootProps<T>>) => {
  const [local, others] = splitProps(props as AlertRootProps, ["class", "variant"])
  return (
    <AlertPrimitive.Root
      class={cn(alertVariants({ variant: local.variant }), local.class)}
      {...others}
    />
  )
}

const AlertTitle: Component<ComponentProps<"h5">> = (props) => {
  const [local, others] = splitProps(props, ["class"])
  return <h5 class={cn("mb-1 text-body font-semibold", local.class)} {...others} />
}

const AlertDescription: Component<ComponentProps<"div">> = (props) => {
  const [local, others] = splitProps(props, ["class"])
  return <div class={cn("min-w-0 flex-1 [&_p]:leading-relaxed", local.class)} {...others} />
}

export { Alert, AlertTitle, AlertDescription, alertVariants }
