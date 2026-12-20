// Adapted from solid-ui (stefan-karger/solid-ui, v1-final, MIT) — re-themed to the XrayAds design tokens (design.md §13).
// `variant="segmented"` renders the design-system segmented control: a 16px-radius sunken track with
// p-1 padding around 12px-radius tabs (16 − 4 = 12, concentric). Item size follows the group.
import type { JSX, ValidComponent } from "solid-js"
import { createContext, splitProps, useContext } from "solid-js"

import type { PolymorphicProps } from "@kobalte/core/polymorphic"
import * as ToggleGroupPrimitive from "@kobalte/core/toggle-group"
import type { VariantProps } from "class-variance-authority"
import { cva } from "class-variance-authority"

import { cn } from "../../lib/utils"
import { toggleVariants } from "./toggle"

const toggleGroupVariants = cva("inline-flex items-center gap-1", {
  variants: {
    variant: {
      default: "",
      outline: "",
      chip: "flex-wrap gap-2.5",
      fill: "",
      segmented: "shrink-0 rounded-lg bg-sunken p-1"
    }
  },
  defaultVariants: { variant: "default" }
})

const ToggleGroupContext = createContext<VariantProps<typeof toggleVariants>>({
  size: "default",
  variant: "default"
})

type ToggleGroupRootProps<T extends ValidComponent = "div"> =
  ToggleGroupPrimitive.ToggleGroupRootProps<T> &
    VariantProps<typeof toggleVariants> & { class?: string | undefined; children?: JSX.Element }

const ToggleGroup = <T extends ValidComponent = "div">(
  props: PolymorphicProps<T, ToggleGroupRootProps<T>>
) => {
  const [local, others] = splitProps(props as ToggleGroupRootProps, [
    "class",
    "children",
    "size",
    "variant"
  ])

  return (
    <ToggleGroupPrimitive.Root
      class={cn(toggleGroupVariants({ variant: local.variant }), local.class)}
      {...others}
    >
      <ToggleGroupContext.Provider
        value={{
          get size() {
            return local.size
          },
          get variant() {
            return local.variant
          }
        }}
      >
        {local.children}
      </ToggleGroupContext.Provider>
    </ToggleGroupPrimitive.Root>
  )
}

type ToggleGroupItemProps<T extends ValidComponent = "button"> =
  ToggleGroupPrimitive.ToggleGroupItemProps<T> &
    VariantProps<typeof toggleVariants> & { class?: string | undefined }

const ToggleGroupItem = <T extends ValidComponent = "button">(
  props: PolymorphicProps<T, ToggleGroupItemProps<T>>
) => {
  const [local, others] = splitProps(props as ToggleGroupItemProps, ["class", "size", "variant"])
  const context = useContext(ToggleGroupContext)
  return (
    <ToggleGroupPrimitive.Item
      class={cn(
        toggleVariants({
          size: local.size || context.size,
          variant: local.variant || context.variant
        }),
        local.class
      )}
      {...others}
    />
  )
}

export { ToggleGroup, ToggleGroupItem, toggleGroupVariants }
