// Adapted from solid-ui (stefan-karger/solid-ui, v1-final, MIT) — re-themed to the XrayAds design tokens (design.md §13).
// Split into Root / Control / Label so a whole row can be the click target (shadcn "choice card" pattern):
//   <Checkbox checked={on()} onChange={setOn} class="…row layout…">
//     <CheckboxControl />
//     <CheckboxLabel class="flex-1">…title, description…</CheckboxLabel>
//   </Checkbox>
// The box is 16px with a 4px radius (rounded-xs) — checkboxes are never round, so they can't read as radios.
import type { JSX, ValidComponent } from "solid-js"
import { splitProps } from "solid-js"

import * as CheckboxPrimitive from "@kobalte/core/checkbox"
import type { PolymorphicProps } from "@kobalte/core/polymorphic"

import { cn } from "../../lib/utils"

type CheckboxRootProps<T extends ValidComponent = "div"> =
  CheckboxPrimitive.CheckboxRootProps<T> & { class?: string | undefined; children?: JSX.Element }

const Checkbox = <T extends ValidComponent = "div">(
  props: PolymorphicProps<T, CheckboxRootProps<T>>
) => {
  const [local, others] = splitProps(props as CheckboxRootProps, ["class", "children"])
  return (
    <CheckboxPrimitive.Root class={cn("group relative flex items-start gap-3", local.class)} {...others}>
      <CheckboxPrimitive.Input class="peer" />
      {local.children ?? <CheckboxControl />}
    </CheckboxPrimitive.Root>
  )
}

type CheckboxControlProps = { class?: string | undefined }

/** The 16px box. Must be a direct child of <Checkbox> (after its hidden input) for the focus ring to work. */
const CheckboxControl = (props: CheckboxControlProps) => (
  <CheckboxPrimitive.Control
    class={cn(
      "mt-0.5 flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-xs border border-line-strong bg-surface text-white transition-colors duration-150 ease-snap peer-focus-visible:outline-none peer-focus-visible:ring-3 peer-focus-visible:ring-accent/25 data-[checked]:border-accent data-[checked]:bg-accent data-[indeterminate]:border-accent data-[indeterminate]:bg-accent data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
      props.class
    )}
  >
    <CheckboxPrimitive.Indicator class="flex">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="3"
        stroke-linecap="round"
        stroke-linejoin="round"
        class="size-3 group-data-[indeterminate]:hidden"
      >
        <path d="M5 12l5 5l10 -10" />
      </svg>
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="3"
        stroke-linecap="round"
        class="hidden size-3 group-data-[indeterminate]:block"
      >
        <path d="M6 12h12" />
      </svg>
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Control>
)

type CheckboxLabelProps<T extends ValidComponent = "label"> = CheckboxPrimitive.CheckboxLabelProps<T> & {
  class?: string | undefined
}

const CheckboxLabel = <T extends ValidComponent = "label">(
  props: PolymorphicProps<T, CheckboxLabelProps<T>>
) => {
  const [local, others] = splitProps(props as CheckboxLabelProps, ["class"])
  return (
    <CheckboxPrimitive.Label
      class={cn("cursor-pointer text-body text-ink data-[disabled]:cursor-not-allowed data-[disabled]:opacity-60", local.class)}
      {...others}
    />
  )
}

type CheckboxDescriptionProps<T extends ValidComponent = "div"> =
  CheckboxPrimitive.CheckboxDescriptionProps<T> & { class?: string | undefined }

const CheckboxDescription = <T extends ValidComponent = "div">(
  props: PolymorphicProps<T, CheckboxDescriptionProps<T>>
) => {
  const [local, others] = splitProps(props as CheckboxDescriptionProps, ["class"])
  return <CheckboxPrimitive.Description class={cn("text-small text-ink-quiet", local.class)} {...others} />
}

export { Checkbox, CheckboxControl, CheckboxLabel, CheckboxDescription }
