import type { Widget } from "./types";

/** What a widget's card is headed with, known from the file before its data: its title, or else a figure's label. */
export const headingOf = (widget: Widget): string | undefined => ("title" in widget ? widget.title : undefined) ?? ("label" in widget ? widget.label : undefined);
