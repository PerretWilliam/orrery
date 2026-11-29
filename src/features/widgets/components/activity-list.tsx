"use client";

import { createColumnHelper, createPaginatedRowModel, rowPaginationFeature, tableFeatures, useTable } from "@tanstack/react-table";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import type { ActivityItem } from "@/features/repos/domain/activity";
import { activityItems, isKnownState, safeGithubUrl, toneOf, type Tone } from "../domain/activity";
import { words } from "../domain/words";
import { SortHead, TableSearch, tableConfig } from "./data-table";
import { WidgetEmpty } from "./widget-states";

const BADGE = { success: "success", warning: "warning", destructive: "destructive", done: "secondary", ended: "ended", info: "info" } as const satisfies Record<Tone, string>;
/** The title takes the room left; author and date give way in a narrow card. */
const CELL = { title: "w-full max-w-0 truncate", by: "hidden @xl:table-cell", at: "hidden @md:table-cell", state: "" };
const LABELS = { title: "columns.title", by: "columns.author", at: "columns.updated", state: "columns.state" } as const;
const listConfig = tableFeatures({ ...tableConfig, rowPaginationFeature, paginatedRowModel: createPaginatedRowModel() });
const helper = createColumnHelper<typeof listConfig, ActivityItem>();

/**
 * On a list's own page, pages the table by the number of rows its box shows without scrolling, and says so. In a grid it
 * does nothing: every row is there and the card scrolls. The box must not take its height from its rows.
 */
function useRowsThatFit(box: HTMLElement | null, setPageSize: (size: number) => void) {
  const [paged, setPaged] = useState(false);
  useEffect(() => {
    if (!box?.closest('[data-layout="single"]')) return;
    const observer = new ResizeObserver(() => {
      if (!box.clientHeight) return; // a page that was left is hidden: it keeps its size
      const [head, row] = ["thead", "tbody tr"].map((part) => box.querySelector(part)!.getBoundingClientRect().height);
      setPageSize(Math.max(1, Math.floor((box.clientHeight - head) / row)));
      setPaged(true);
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [box, setPageSize]);
  return paged;
}

/**
 * The table every GitHub widget shows, sortable and searchable, and paged on its own page. All of it is text; the link
 * only on github.com.
 */
export function ActivityList({ title, data }: { title: string | undefined; data: unknown }) {
  "use no memo"; // TanStack Table hands back stable objects that mutate: the React Compiler would freeze their output.
  const t = useTranslations("Widgets");
  const format = useFormatter();
  const [search, setSearch] = useState("");
  const items = useMemo(() => activityItems(data), [data]);
  const columns = useMemo(
    () =>
      helper.columns([
        helper.accessor((item) => `${item.key} ${item.title}`.trim(), {
          id: "title",
          sortFn: "alphanumeric",
          cell: (info) => {
            const href = safeGithubUrl(info.row.original.url);
            return href ? (
              <a href={href} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline">
                {info.getValue()}
              </a>
            ) : (
              <span className="font-medium">{info.getValue()}</span>
            );
          },
        }),
        helper.accessor((item) => item.by ?? undefined, { id: "by", sortFn: "text", sortUndefined: "last", cell: (info) => <span className="text-muted-foreground">{info.getValue()}</span> }),
        // ISO dates sort as text.
        helper.accessor((item) => (item.at && !Number.isNaN(Date.parse(item.at)) ? item.at : undefined), {
          id: "at",
          sortFn: "basic",
          sortUndefined: "last",
          cell: (info) => {
            const at = info.getValue();
            return at ? (
              <time dateTime={at} className="text-muted-foreground tabular-nums">
                {format.dateTime(new Date(at), { dateStyle: "medium", timeZone: "UTC" })}
              </time>
            ) : null;
          },
        }),
        // Sorted and searched by the words shown, coloured by what GitHub said.
        helper.accessor((item) => (isKnownState(item.state) ? t(`states.${item.state}`) : words(item.state)), {
          id: "state",
          sortFn: "text",
          cell: (info) => <Badge variant={BADGE[toneOf(info.row.original.state)]}>{info.getValue()}</Badge>,
        }),
      ]),
    [format, t],
  );
  const table = useTable({
    features: listConfig,
    columns,
    data: items,
    globalFilterFn: "includesString",
    getColumnCanGlobalFilter: () => true,
    initialState: { pagination: { pageIndex: 0, pageSize: Number.MAX_SAFE_INTEGER } },
  });
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const paged = useRowsThatFit(box, table.setPageSize);
  if (items.length === 0) return <WidgetEmpty title={title} />;
  const rows = table.getRowModel().rows;
  const pages = table.getPageCount();
  const count = <p className="text-sm text-muted-foreground">{t("rows", { count: table.getPrePaginatedRowModel().rows.length })}</p>;
  return (
    <Card className="h-full">
      <CardHeader>
        {title ? <CardTitle>{title}</CardTitle> : null}
        <div className="flex items-center justify-between gap-2">
          <TableSearch
            value={search}
            onChange={(value) => {
              setSearch(value);
              table.setGlobalFilter(value);
            }}
          />
          {paged ? null : count}
        </div>
      </CardHeader>
      <CardContent ref={setBox} className="@container min-h-0 flex-1 overflow-auto in-data-[layout=single]:[contain:size] md:in-data-[layout=grid]:[contain:size]">
        <Table>
          <TableHeader>
            <TableRow>
              {table.getHeaderGroups()[0].headers.map((header) => (
                <SortHead
                  key={header.id}
                  label={t(LABELS[header.id as keyof typeof CELL])}
                  sorted={header.column.getIsSorted()}
                  onSort={header.column.getToggleSortingHandler()}
                  className={CELL[header.id as keyof typeof CELL]}
                />
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="text-muted-foreground">
                  {t("noMatch")}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow key={row.id} className="h-10">
                  {row.getAllCells().map((cell) => (
                    <TableCell key={cell.id} className={CELL[cell.column.id as keyof typeof CELL]}>
                      <table.FlexRender cell={cell} />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
      {paged ? (
        <CardContent className="flex min-h-7 items-center justify-between gap-2">
          {count}
          {pages > 1 ? (
            <div className="flex items-center gap-2">
              <p className="text-sm text-muted-foreground tabular-nums">{t("page", { page: table.state.pagination.pageIndex + 1, pages })}</p>
              <Button variant="outline" size="icon-sm" aria-label={t("previousPage")} disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}>
                <ChevronLeft aria-hidden />
              </Button>
              <Button variant="outline" size="icon-sm" aria-label={t("nextPage")} disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}>
                <ChevronRight aria-hidden />
              </Button>
            </div>
          ) : null}
        </CardContent>
      ) : null}
    </Card>
  );
}
