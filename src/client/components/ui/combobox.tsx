// Adapted from solid-ui (stefan-karger/solid-ui, v1-final, MIT) — re-themed to the XrayAds design tokens (design.md §13).
// A searchable select: the control looks like a Select trigger (same sizes), the popover matches SelectContent.
import type { JSX, ValidComponent } from "solid-js"
import { Show, splitProps } from "solid-js"

import * as ComboboxPrimitive from "@kobalte/core/combobox"
import type { PolymorphicProps } from "@kobalte/core/polymorphic"
import type { VariantProps } from "class-variance-authority"
import { cva } from "class-variance-authority"

import { cn } from "../../lib/utils"

const Combobox = ComboboxPrimitive.Root
const ComboboxItemLabel = ComboboxPrimitive.ItemLabel
const ComboboxHiddenSelect = ComboboxPrimitive.HiddenSelect

type ComboboxItemProps<T extends ValidComponent = "li"> = ComboboxPrimitive.ComboboxItemProps<T> & {
  class?: string | undefined
}

const ComboboxItem = <T extends ValidComponent = "li">(
  props: PolymorphicProps<T, ComboboxItemProps<T>>
) => {
  const [local, others] = splitProps(props as ComboboxItemProps, ["class"])
  return (
    <ComboboxPrimitive.Item
      class={cn(
        "relative flex h-8 w-full cursor-default select-none items-center gap-2 rounded-sm pl-2.5 pr-8 text-small text-ink outline-none data-[highlighted]:bg-sunken data-[selected]:font-semibold data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
        local.class
      )}
      {...others}
    />
  )
}

type ComboboxItemIndicatorProps<T extends ValidComponent = "div"> =
  ComboboxPrimitive.ComboboxItemIndicatorProps<T> & {
    class?: string | undefined
    children?: JSX.Element
  }

const ComboboxItemIndicator = <T extends ValidComponent = "div">(
  props: PolymorphicProps<T, ComboboxItemIndicatorProps<T>>
) => {
  const [local, others] = splitProps(props as ComboboxItemIndicatorProps, ["class", "children"])
  return (
    <ComboboxPrimitive.ItemIndicator
      class={cn("absolute right-2.5 flex size-3.5 items-center justify-center text-accent", local.class)}
      {...others}
    >
      <Show
        when={local.children}
        fallback={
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
        }
      >
        {(children) => children()}
      </Show>
    </ComboboxPrimitive.ItemIndicator>
  )
}

type ComboboxSectionProps<T extends ValidComponent = "li"> =
  ComboboxPrimitive.ComboboxSectionProps<T> & { class?: string | undefined }

const ComboboxSection = <T extends ValidComponent = "li">(
  props: PolymorphicProps<T, ComboboxSectionProps<T>>
) => {
  const [local, others] = splitProps(props as ComboboxSectionProps, ["class"])
  return (
    <ComboboxPrimitive.Section
      class={cn(
        "px-2.5 pb-1 pt-2.5 text-micro font-semibold text-ink-faint [&:not(:first-child)]:mt-1 [&:not(:first-child)]:border-t [&:not(:first-child)]:border-line",
        local.class
      )}
      {...others}
    />
  )
}

const comboboxControlVariants = cva(
  "flex items-center gap-1.5 rounded-md border border-line-strong bg-surface text-ink transition-colors duration-150 ease-snap hover:border-ink-faint focus-within:border-ink focus-within:ring-3 focus-within:ring-accent/20 data-[disabled]:opacity-50",
  {
    variants: {
      size: {
        default: "h-10 w-full px-3 text-body",
        sm: "h-9 px-3 text-small font-medium",
        chip: "h-8 pl-2.5 pr-1.5 text-small font-medium"
      }
    },
    defaultVariants: { size: "default" }
  }
)

type ComboboxControlProps<U, T extends ValidComponent = "div"> =
  ComboboxPrimitive.ComboboxControlProps<U, T> &
    VariantProps<typeof comboboxControlVariants> & {
      class?: string | undefined
    }

const ComboboxControl = <T, U extends ValidComponent = "div">(
  props: PolymorphicProps<U, ComboboxControlProps<T>>
) => {
  const [local, others] = splitProps(props as ComboboxControlProps<T>, ["class", "size"])
  return (
    <ComboboxPrimitive.Control
      class={cn(comboboxControlVariants({ size: local.size }), local.class)}
      {...others}
    />
  )
}

type ComboboxInputProps<T extends ValidComponent = "input"> =
  ComboboxPrimitive.ComboboxInputProps<T> & { class?: string | undefined }

const ComboboxInput = <T extends ValidComponent = "input">(
  props: PolymorphicProps<T, ComboboxInputProps<T>>
) => {
  const [local, others] = splitProps(props as ComboboxInputProps, ["class"])
  return (
    <ComboboxPrimitive.Input
      class={cn(
        "h-full min-w-0 flex-1 bg-transparent outline-none placeholder:font-normal placeholder:text-ink-faint disabled:cursor-not-allowed",
        local.class
      )}
      {...others}
    />
  )
}

type ComboboxTriggerProps<T extends ValidComponent = "button"> =
  ComboboxPrimitive.ComboboxTriggerProps<T> & {
    class?: string | undefined
    children?: JSX.Element
  }

const ComboboxTrigger = <T extends ValidComponent = "button">(
  props: PolymorphicProps<T, ComboboxTriggerProps<T>>
) => {
  const [local, others] = splitProps(props as ComboboxTriggerProps, ["class", "children"])
  return (
    <ComboboxPrimitive.Trigger
      class={cn(
        "flex size-6 flex-none items-center justify-center rounded-sm text-ink-faint transition-colors hover:bg-sunken hover:text-ink focus-visible:outline-none",
        local.class
      )}
      {...others}
    >
      <ComboboxPrimitive.Icon class="flex">
        <Show
          when={local.children}
          fallback={
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              class="size-3.5"
            >
              <path d="M8 9l4 -4l4 4" />
              <path d="M16 15l-4 4l-4 -4" />
            </svg>
          }
        >
          {(children) => children()}
        </Show>
      </ComboboxPrimitive.Icon>
    </ComboboxPrimitive.Trigger>
  )
}

type ComboboxContentProps<T extends ValidComponent = "div"> =
  ComboboxPrimitive.ComboboxContentProps<T> & {
    class?: string | undefined
    listClass?: string | undefined
  }

const ComboboxContent = <T extends ValidComponent = "div">(
  props: PolymorphicProps<T, ComboboxContentProps<T>>
) => {
  const [local, others] = splitProps(props as ComboboxContentProps, ["class", "listClass"])
  return (
    <ComboboxPrimitive.Portal>
      <ComboboxPrimitive.Content
        class={cn(
          "relative z-50 min-w-[max(var(--kb-popper-anchor-width),10rem)] overflow-hidden rounded-md border border-line bg-surface text-ink shadow-pop animate-in fade-in-0 zoom-in-95 data-[closed]:animate-out data-[closed]:fade-out-0 data-[closed]:zoom-out-95",
          local.class
        )}
        {...others}
      >
        <ComboboxPrimitive.Listbox
          class={cn(
            "m-0 max-h-[min(320px,calc(var(--kb-popper-content-available-height)-8px))] overflow-y-auto overscroll-contain p-1 outline-none",
            local.listClass
          )}
        />
      </ComboboxPrimitive.Content>
    </ComboboxPrimitive.Portal>
  )
}

export {
  Combobox,
  ComboboxItem,
  ComboboxItemLabel,
  ComboboxItemIndicator,
  ComboboxSection,
  ComboboxControl,
  ComboboxTrigger,
  ComboboxInput,
  ComboboxHiddenSelect,
  ComboboxContent,
  comboboxControlVariants
}
