import { useTranslations } from "next-intl";
import { Suspense } from "react";
import { headingOf } from "../domain/heading";
import type { Widget, WidgetProject } from "../domain/types";
import { GridFrame } from "./grid-frame";
import { WidgetBoundary } from "./widget-boundary";
import { WidgetFrame } from "./widget-frame";
import { WidgetCrashed, WidgetLoading } from "./widget-states";

/** The widgets of a page. Each has its own error boundary and Suspense: it loads and fails on its own. Renderers come from the registry, only when needed. */
export function WidgetGrid({ project, widgets, single = false }: { project: WidgetProject; widgets: readonly Widget[]; single?: boolean }) {
  const t = useTranslations("Shell");
  if (widgets.length === 0) return <p className="text-sm text-muted-foreground">{t("noWidgets")}</p>;
  return (
    <GridFrame widgets={widgets} single={single}>
      {(widget) => (
        <WidgetBoundary fallback={<WidgetCrashed title={"title" in widget ? widget.title : undefined} />}>
          <Suspense fallback={<WidgetLoading type={widget.type} title={headingOf(widget)} />}>
            <WidgetFrame project={project} widget={widget} />
          </Suspense>
        </WidgetBoundary>
      )}
    </GridFrame>
  );
}
