// Adapted from solid-ui (stefan-karger/solid-ui, v1-final, MIT) — re-themed to the XrayAds design tokens (design.md §13).
import type { Component, ComponentProps } from "solid-js"
import { splitProps } from "solid-js"

import { cn } from "../../lib/utils"

const Label: Component<ComponentProps<"label">> = (props) => {
  const [local, others] = splitProps(props, ["class"])
  return (
    <label
      class={cn(
        "text-body font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70",
        local.class
      )}
      {...others}
    />
  )
}

export { Label }
