// Adapted from solid-ui (stefan-karger/solid-ui, v1-final, MIT) — re-themed to the XrayAds design tokens (design.md §13).
// Trigger sizes match the control heights in design.md §7; the listbox scrolls inside a capped popover.
import type { JSX, ValidComponent } from "solid-js"
import { splitProps } from "solid-js"

import type { PolymorphicProps } from "@kobalte/core/polymorphic"
import * as SelectPrimitive from "@kobalte/core/select"
import type { VariantProps } from "class-variance-authority"
import { cva } from "class-variance-authority"

import { cn } from "../../lib/utils"

const Select = SelectPrimitive.Root
const SelectValue = SelectPrimitive.Value
const SelectHiddenSelect = SelectPrimitive.HiddenSelect

const selectTriggerVariants = cva(
  "inline-flex items-center justify-between gap-1.5 whitespace-nowrap rounded-md border border-line-strong bg-surface text-ink transition-colors duration-150 ease-snap hover:border-ink-faint focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-accent/20 data-[expanded]:border-ink data-[expanded]:ring-3 data-[expanded]:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-50 [&>svg]:size-3.5 [&>svg]:flex-none [&>svg]:text-ink-faint",
  {
    variants: {
      size: {
        /** 40px — form fields. */
        default: "h-10 w-full px-3 text-body",
        /** 36px — filter row. */
        sm: "h-9 px-3 text-small font-medium",
        /** 32px — chip row (next to platform chips). */
        chip: "h-8 px-3 text-small font-medium"
      }
    },
    defaultVariants: { size: "default" }
  }
)

type SelectTriggerProps<T extends ValidComponent = "button"> =
  SelectPrimitive.SelectTriggerProps<T> &
    VariantProps<typeof selectTriggerVariants> & {
      class?: string | undefined
      children?: JSX.Element
    }

const SelectTrigger = <T extends ValidComponent = "button">(
  props: PolymorphicProps<T, SelectTriggerProps<T>>
) => {
  const [local, others] = splitProps(props as SelectTriggerProps, ["class", "children", "size"])
  return (
    <SelectPrimitive.Trigger
      class={cn(selectTriggerVariants({ size: local.size }), local.class)}
      {...others}
    >
      {local.children}
      <SelectPrimitive.Icon
        as="svg"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M8 9l4 -4l4 4" />
        <path d="M16 15l-4 4l-4 -4" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
}

type SelectContentProps<T extends ValidComponent = "div"> =
  SelectPrimitive.SelectContentProps<T> & { class?: string | undefined; listClass?: string | undefined }

const SelectContent = <T extends ValidComponent = "div">(
  props: PolymorphicProps<T, SelectContentProps<T>>
) => {
  const [local, others] = splitProps(props as SelectContentProps, ["class", "listClass"])
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        class={cn(
          "relative z-50 min-w-[max(var(--kb-popper-anchor-width),10rem)] overflow-hidden rounded-md border border-line bg-surface text-ink shadow-pop animate-in fade-in-0 zoom-in-95 data-[closed]:animate-out data-[closed]:fade-out-0 data-[closed]:zoom-out-95",
          local.class
        )}
        {...others}
      >
        <SelectPrimitive.Listbox
          class={cn(
            "m-0 max-h-[min(320px,calc(var(--kb-popper-content-available-height)-8px))] overflow-y-auto overscroll-contain p-1 outline-none",
            local.listClass
          )}
        />
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  )
}

type SelectItemProps<T extends ValidComponent = "li"> = SelectPrimitive.SelectItemProps<T> & {
  class?: string | undefined
  children?: JSX.Element
}

const SelectItem = <T extends ValidComponent = "li">(
  props: PolymorphicProps<T, SelectItemProps<T>>
) => {
  const [local, others] = splitProps(props as SelectItemProps, ["class", "children"])
  return (
    <SelectPrimitive.Item
      class={cn(
        "relative flex h-8 w-full cursor-default select-none items-center gap-2 rounded-sm pl-2.5 pr-8 text-small text-ink outline-none data-[highlighted]:bg-sunken data-[selected]:font-semibold data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
        local.class
      )}
      {...others}
    >
      <SelectPrimitive.ItemLabel class="flex min-w-0 flex-1 items-center gap-2 truncate">
        {local.children}
      </SelectPrimitive.ItemLabel>
      <SelectPrimitive.ItemIndicator class="absolute right-2.5 flex size-3.5 items-center justify-center text-accent">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          class="size-3.5"
        >
          <path d="M5 12l5 5l10 -10" />
        </svg>
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  )
}

type SelectSectionProps<T extends ValidComponent = "li"> = SelectPrimitive.SelectSectionProps<T> & {
  class?: string | undefined
}

/** Group header inside the listbox (use as `sectionComponent`). */
const SelectSection = <T extends ValidComponent = "li">(
  props: PolymorphicProps<T, SelectSectionProps<T>>
) => {
  const [local, others] = splitProps(props as SelectSectionProps, ["class"])
  return (
    <SelectPrimitive.Section
      class={cn(
        "px-2.5 pb-1 pt-2.5 text-micro font-semibold text-ink-faint [&:not(:first-child)]:mt-1 [&:not(:first-child)]:border-t [&:not(:first-child)]:border-line",
        local.class
      )}
      {...others}
    />
  )
}

const labelVariants = cva(
  "text-small font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70",
  {
    variants: {
      variant: {
        label: "data-[invalid]:text-danger",
        description: "font-normal text-ink-quiet",
        error: "text-small text-danger"
      }
    },
    defaultVariants: {
      variant: "label"
    }
  }
)

type SelectLabelProps<T extends ValidComponent = "label"> = SelectPrimitive.SelectLabelProps<T> & {
  class?: string | undefined
}

const SelectLabel = <T extends ValidComponent = "label">(
  props: PolymorphicProps<T, SelectLabelProps<T>>
) => {
  const [local, others] = splitProps(props as SelectLabelProps, ["class"])
  return <SelectPrimitive.Label class={cn(labelVariants(), local.class)} {...others} />
}

type SelectDescriptionProps<T extends ValidComponent = "div"> =
  SelectPrimitive.SelectDescriptionProps<T> & {
    class?: string | undefined
  }

const SelectDescription = <T extends ValidComponent = "div">(
  props: PolymorphicProps<T, SelectDescriptionProps<T>>
) => {
  const [local, others] = splitProps(props as SelectDescriptionProps, ["class"])
  return (
    <SelectPrimitive.Description
      class={cn(labelVariants({ variant: "description" }), local.class)}
      {...others}
    />
  )
}

type SelectErrorMessageProps<T extends ValidComponent = "div"> =
  SelectPrimitive.SelectErrorMessageProps<T> & {
    class?: string | undefined
  }

const SelectErrorMessage = <T extends ValidComponent = "div">(
  props: PolymorphicProps<T, SelectErrorMessageProps<T>>
) => {
  const [local, others] = splitProps(props as SelectErrorMessageProps, ["class"])
  return (
    <SelectPrimitive.ErrorMessage
      class={cn(labelVariants({ variant: "error" }), local.class)}
      {...others}
    />
  )
}

export {
  Select,
  SelectValue,
  SelectHiddenSelect,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectSection,
  SelectLabel,
  SelectDescription,
  SelectErrorMessage,
  selectTriggerVariants
}
