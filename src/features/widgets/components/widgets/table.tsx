"use client";

import { createColumnHelper, useTable } from "@tanstack/react-table";
import { useFormatter, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { columnId, tableRows, type CellValue, type TableRow as Row } from "../../domain/table";
import type { WidgetProps } from "../../domain/types";
import { words } from "../../domain/words";
import { BlankRows, GRID_PAGE_SIZE, Pager, pagerOf, SortHead, TableSearch, tableConfig, useRowsThatFit } from "../data-table";
import { WidgetEmpty } from "../widget-states";

const helper = createColumnHelper<typeof tableConfig, Row>();
type Column = WidgetProps<"table">["widget"]["columns"][number];
/** The badge style behind each colour name of the file. */
const BADGE = {
  violet: "secondary",
  blue: "info",
  teal: "teal",
  pink: "ended",
  green: "success",
  orange: "warning",
  red: "destructive",
} as const satisfies Record<NonNullable<Column["colors"]>[string], string>;

/**
 * Rows from the source's list, sortable, searchable and paged: by ten in a grid, by what fits on its own page. Only the
 * page shown is drawn, so thousands of rows stay cheap. Every cell is text: the source is untrusted and nothing is ever
 * rendered as markup.
 */
export default function TableWidget({ widget, data }: WidgetProps<"table">) {
  "use no memo"; // TanStack Table hands back stable objects that mutate: the React Compiler would freeze their output.
  const t = useTranslations("Widgets");
  const format = useFormatter();
  const [search, setSearch] = useState("");
  const rows = useMemo(() => tableRows(widget, data), [widget, data]);
  const columns = useMemo(
    () =>
      helper.columns(
        widget.columns.map((column, i) =>
          // A badge is sorted and searched by the words shown, and coloured by what the source said.
          helper.accessor((row) => shown(row[columnId(i)], column.format), {
            id: columnId(i),
            header: column.header,
            sortFn: column.format === "number" ? "basic" : "text",
            sortUndefined: "last",
            cell: (info) => renderCell(info.getValue() ?? null, column.format, format, colorOf(column, info.row.original[columnId(i)])),
          }),
        ),
      ),
    [widget.columns, format],
  );
  const table = useTable({
    features: tableConfig,
    columns,
    data: rows,
    globalFilterFn: "includesString",
    getColumnCanGlobalFilter: () => true,
    initialState: { pagination: { pageIndex: 0, pageSize: GRID_PAGE_SIZE } },
  });
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  useRowsThatFit(box, table.setPageSize);
  if (rows.length === 0) return <WidgetEmpty title={widget.title} />;
  const body = table.getRowModel().rows;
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
                table.setPageIndex(0); // what matches starts on the first page
              }}
            />
          ) : null}
          <p className="text-sm text-muted-foreground">{t("rows", { count: table.getPrePaginatedRowModel().rows.length })}</p>
        </div>
      </CardHeader>
      <CardContent ref={setBox} className="min-h-0 flex-1 in-data-[layout=single]:[contain:size]">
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
              <TableRow className="h-10">
                <TableCell colSpan={span} className="text-muted-foreground">
                  {t("noMatch")}
                </TableCell>
              </TableRow>
            ) : (
              body.map((row) => (
                <TableRow key={row.id} className="h-10">
                  {row.getAllCells().map((cell) => (
                    <TableCell key={cell.id} className="truncate">
                      <table.FlexRender cell={cell} />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
            <BlankRows table={table} span={span} />
          </TableBody>
        </Table>
      </CardContent>
      <CardContent className="empty:hidden">
        <Pager {...pagerOf(table)} />
      </CardContent>
    </Card>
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
