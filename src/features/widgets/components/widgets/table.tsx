"use client";

import { createColumnHelper, useTable } from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useFormatter, useTranslations } from "next-intl";
import { useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { columnId, tableRows, type CellValue, type TableRow as Row } from "../../domain/table";
import type { WidgetProps } from "../../domain/types";
import { words } from "../../domain/words";
import { SortHead, TableSearch, tableConfig } from "../data-table";
import { WidgetEmpty } from "../widget-states";

const ROW_HEIGHT = 40;
const VIEWPORT = 384;
const helper = createColumnHelper<typeof tableConfig, Row>();
type Column = WidgetProps<"table">["widget"]["columns"][number];
/** The badge style behind each colour name of the file. */
const BADGE = { violet: "secondary", blue: "info", teal: "teal", pink: "ended", green: "success", orange: "warning", red: "destructive" } as const satisfies Record<NonNullable<Column["colors"]>[string], string>;

/**
 * Rows from the source's list, sortable, searchable and virtualised (only the rows in view are in the page, so thousands
 * of rows stay cheap). Every cell is text: the source is untrusted and nothing is ever rendered as markup.
 */
export default function TableWidget({ widget, data }: WidgetProps<"table">) {
  "use no memo"; // TanStack Virtual and Table hand back stable objects that mutate: the React Compiler would freeze their output.
  const t = useTranslations("Widgets");
  const format = useFormatter();
  const [search, setSearch] = useState("");
  const rows = useMemo(() => tableRows(widget, data), [widget, data]);
  const columns = useMemo(
    () =>
      helper.columns(widget.columns.map((column, i) =>
        // A badge is sorted and searched by the words shown, and coloured by what the source said.
        helper.accessor((row) => shown(row[columnId(i)], column.format), {
          id: columnId(i),
          header: column.header,
          sortFn: column.format === "number" ? "basic" : "text",
          sortUndefined: "last",
          cell: (info) => renderCell(info.getValue() ?? null, column.format, format, colorOf(column, info.row.original[columnId(i)])),
        }),
      )),
    [widget.columns, format],
  );
  const table = useTable({ features: tableConfig, columns, data: rows, globalFilterFn: "includesString", getColumnCanGlobalFilter: () => true });
  const body = table.getRowModel().rows;
  const scroller = useRef<HTMLDivElement>(null);
  const virtual = useVirtualizer({
    count: body.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
    initialRect: { width: 0, height: VIEWPORT },
  });
  if (rows.length === 0) return <WidgetEmpty title={widget.title} />;
  const items = virtual.getVirtualItems();
  const before = items.length > 0 ? items[0].start : 0;
  const after = items.length > 0 ? virtual.getTotalSize() - items[items.length - 1].end : 0;
  const span = widget.columns.length;
  return (
    <Card className="h-full">
      <CardHeader>
        {widget.title ? <CardTitle>{widget.title}</CardTitle> : null}
        <div className="flex items-center justify-between gap-2">
          {widget.searchable ? (
            <TableSearch
              value={search}
              onChange={(value) => {
                setSearch(value);
                table.setGlobalFilter(value);
              }}
            />
          ) : null}
          <p className="text-sm text-muted-foreground">{t("rows", { count: body.length })}</p>
        </div>
      </CardHeader>
      <CardContent className="min-h-0 flex-1">
        <div ref={scroller} className="overflow-y-auto" style={{ maxHeight: VIEWPORT }}>
          <Table>
            <TableHeader>
              <TableRow>
                {table.getHeaderGroups()[0].headers.map((header) => (
                  <SortHead key={header.id} label={widget.columns[Number(header.id.slice(1))].header} sorted={header.column.getIsSorted()} onSort={header.column.getToggleSortingHandler()} />
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {body.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={span} className="text-muted-foreground">
                    {t("noMatch")}
                  </TableCell>
                </TableRow>
              ) : (
                <>
                  {before > 0 ? <PadRow height={before} span={span} /> : null}
                  {items.map((item) => (
                    <TableRow key={body[item.index].id} style={{ height: ROW_HEIGHT }}>
                      {body[item.index].getAllCells().map((cell) => (
                        <TableCell key={cell.id} className="truncate">
                          <table.FlexRender cell={cell} />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                  {after > 0 ? <PadRow height={after} span={span} /> : null}
                </>
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

/** Stands in for the rows outside the window, so the scroll bar keeps the size of the whole list. */
function PadRow({ height, span }: { height: number; span: number }) {
  return (
    <TableRow aria-hidden style={{ height }}>
      <TableCell colSpan={span} className="p-0" />
    </TableRow>
  );
}

/** A cell's value as the table holds it: a badge written as code reads as words. */
function shown(value: CellValue, kind: "text" | "number" | "date" | "badge") {
  if (kind === "badge" && typeof value === "string") return words(value);
  return value ?? undefined;
}

/** The colour the file gives this value of the column, violet when it gives none: the hub does not know what a source's words mean. */
function colorOf({ colors }: Column, raw: CellValue) {
  return colors && Object.hasOwn(colors, String(raw)) ? colors[String(raw)] : "violet";
}

function renderCell(value: CellValue, kind: "text" | "number" | "date" | "badge", format: ReturnType<typeof useFormatter>, color: keyof typeof BADGE) {
  if (value === null) return null;
  if (kind === "badge") return <Badge variant={BADGE[color]}>{String(value)}</Badge>;
  if (kind === "number" && typeof value === "number") return <span className="tabular-nums">{format.number(value)}</span>;
  if (kind === "date") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : format.dateTime(date, { dateStyle: "medium", timeZone: "UTC" });
  }
  return String(value);
}
