import * as Schema from "effect/Schema";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { AlertDialog } from "effect/ui/kit";
import { buttonClass } from "@/components/ui/button";

const Message = UiSchema.TaggedEnum({
  RequestedOpen: {},
  RequestedClose: {},
  ClickedConfirm: {},
});

export const ConfirmEvents = UiSchema.TaggedEnum({ Confirmed: {} });

/** A button for something that can't be undone. It asks first. */
export const ConfirmButton = Html.component({
  name: "ConfirmButton",
  props: Schema.Struct({
    label: Schema.String,
    /** What a screen reader says instead, when many buttons share a label. */
    accessibleLabel: Schema.String,
    title: Schema.String,
    description: Schema.String,
    disabled: Schema.Boolean,
  }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Message,
  events: ConfirmEvents,
  restore: false, // going back in the browser must not open the question again
}).make({
  init: () => ({ open: false }),
  update: {
    RequestedOpen: ($) => $.evolve({ open: true }),
    RequestedClose: ($) => $.evolve({ open: false }),
    ClickedConfirm: ($) => $.evolve({ open: false }).emit(ConfirmEvents.Confirmed()),
  },
  view: (h, { open }) => {
    const { label, accessibleLabel, title, description, disabled } = h.props;
    return AlertDialog(h, {
      props: { open },
      onEmit: {
        RequestedOpen: () => Message.RequestedOpen(),
        RequestedClose: () => Message.RequestedClose(),
        Settled: () => undefined,
      },
      view: (dialog) =>
        h.div(
          dialog
            .trigger(h.button)
            .class(buttonClass({ variant: "destructive", size: "sm" }))
            .attrs({ "aria-label": accessibleLabel, disabled: disabled ? "" : undefined })
            .children(label),
          dialog.portal(h.div)?.children(
            dialog.backdrop(h.div.class("fixed inset-0 bg-background/80 backdrop-blur-xs")),
            dialog
              .popup(
                h.div.class(
                  "fixed top-1/2 left-1/2 flex w-[calc(100%-2rem)] max-w-sm -translate-1/2 flex-col gap-4 rounded-xl border bg-popover p-5 text-popover-foreground shadow-lg outline-none",
                ),
              )
              .children(
                dialog.title(h.h2).class("font-medium").children(title),
                dialog
                  .description(h.p)
                  .class("text-sm text-muted-foreground")
                  .children(description),
                h.div.class("flex justify-end gap-2").children(
                  dialog
                    .initialFocus(dialog.close(h.button))
                    .class(buttonClass({ variant: "outline" }))
                    .children("Cancel"),
                  h.button
                    .attr("type", "button")
                    .class(buttonClass({ variant: "destructive" }))
                    .on("click", Message.ClickedConfirm())
                    .children(label),
                ),
              ),
          ),
        ),
    });
  },
});
