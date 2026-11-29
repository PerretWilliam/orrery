import { GRID_COLUMNS, layoutFor } from "../domain/grid";

/**
 * The widgets of a page on a 12-column CSS grid, one cell each, in the order of the file. Below `md` the grid is one
 * column. `single` gives its one widget the whole width and the height that is left.
 */
export function GridFrame<W extends { type: string }>({ widgets, single = false, children }: { widgets: readonly W[]; single?: boolean; children: (widget: W) => React.ReactNode }) {
  const placed = layoutFor(widgets.map((widget) => widget.type)).map((item, index) => ({ ...item, widget: widgets.at(index) as W }));
  return (
    <ul
      data-layout={single ? "single" : "grid"}
      className={single ? "flex min-h-0 flex-1 flex-col" : "grid auto-rows-[minmax(3.5rem,auto)] grid-cols-1 gap-4 md:grid-cols-(--cols)"}
      style={{ "--cols": `repeat(${GRID_COLUMNS}, minmax(0, 1fr))` } as React.CSSProperties}
    >
      {placed.map(({ i, x, y, w, h, widget }) => (
        <li
          key={i}
          className={single ? "min-h-0 flex-1" : "min-h-28 md:[grid-column:var(--col)] md:[grid-row:var(--row)]"}
          style={{ "--col": `${x + 1} / span ${w}`, "--row": `${y + 1} / span ${h}` } as React.CSSProperties}
        >
          {children(widget)}
        </li>
      ))}
    </ul>
  );
}
