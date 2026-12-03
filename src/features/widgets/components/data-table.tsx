"use client";

import { columnFilteringFeature, createFilteredRowModel, createPaginatedRowModel, createSortedRowModel, filterFn_includesString, globalFilteringFeature, rowPaginationFeature, rowSortingFeature, sortFn_alphanumeric, sortFn_basic, sortFn_text, tableFeatures } from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { TableCell, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { TableHead } from "@/components/ui/table";

/** What every data table of the widgets can do: sort by a column and search all of them. */
export const tableConfig = tableFeatures({
  rowSortingFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  sortedRowModel: createSortedRowModel(),
  filteredRowModel: createFilteredRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic, text: sortFn_text },
  filterFns: { includesString: filterFn_includesString },
  rowPaginationFeature,
  paginatedRowModel: createPaginatedRowModel(),
});

/**
 * Empty rows after the last one shown, so the table keeps the height of a full page (or of all its data, when that is less)
 * on its last page and while a search narrows it. The "no match" row counts as one.
 */
export function BlankRows({ table, span }: { table: Paged; span: number }) {
  const full = Math.min(table.getCoreRowModel().rows.length, table.state.pagination.pageSize);
  const count = full - Math.max(1, table.getRowModel().rows.length);
  return Array.from({ length: Math.max(0, count) }, (_, index) => (
    <TableRow key={index} aria-hidden className="h-10 border-0 hover:bg-transparent">
      <TableCell colSpan={span} />
    </TableRow>
  ));
}

/** Rows of a page in a grid: the card grows to hold them, and pages past them instead of scrolling. */
export const GRID_PAGE_SIZE = 10;

/**
 * On a list's own page, pages the table by the number of rows its box shows without scrolling. In a grid it does
 * nothing: the table keeps `GRID_PAGE_SIZE`. The box must not take its height from its rows.
 */
export function useRowsThatFit(box: HTMLElement | null, setPageSize: (size: number) => void) {
  useEffect(() => {
    if (!box?.closest('[data-layout="single"]')) return;
    const observer = new ResizeObserver(() => {
      if (!box.clientHeight) return; // a page that was left is hidden: it keeps its size
      const [head, row] = ["thead", "tbody tr"].map((part) => box.querySelector(part)!.getBoundingClientRect().height);
      setPageSize(Math.max(1, Math.floor((box.clientHeight - head) / row)));
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [box, setPageSize]);
}

type PagerProps = { shown: boolean; page: number; pages: number; previous: (() => void) | null; next: (() => void) | null };

/**
 * Which page is shown, and the way to the others. There when the data holds more than a page, even while a search leaves
 * one: a widget's size never changes as it is used.
 */
export function Pager({ shown, page, pages, previous, next }: PagerProps) {
  const t = useTranslations("Widgets");
  if (!shown) return null;
  return (
    <div className="flex items-center justify-end gap-2">
      <p className="text-sm text-muted-foreground tabular-nums">{t("page", { page, pages })}</p>
      <Button variant="outline" size="icon-sm" aria-label={t("previousPage")} disabled={!previous} onClick={previous ?? undefined}>
        <ChevronLeft aria-hidden />
      </Button>
      <Button variant="outline" size="icon-sm" aria-label={t("nextPage")} disabled={!next} onClick={next ?? undefined}>
        <ChevronRight aria-hidden />
      </Button>
    </div>
  );
}

type Paged = {
  state: { pagination: { pageIndex: number; pageSize: number } };
  getCoreRowModel: () => { rows: readonly unknown[] };
  getRowModel: () => { rows: readonly unknown[] };
  getPageCount: () => number;
  getCanPreviousPage: () => boolean;
  getCanNextPage: () => boolean;
  previousPage: () => void;
  nextPage: () => void;
};

/** The pager of a TanStack table. */
export const pagerOf = (table: Paged): PagerProps => ({
  shown: table.getCoreRowModel().rows.length > table.state.pagination.pageSize,
  page: table.state.pagination.pageIndex + 1,
  pages: Math.max(1, table.getPageCount()),
  previous: table.getCanPreviousPage() ? () => table.previousPage() : null,
  next: table.getCanNextPage() ? () => table.nextPage() : null,
});

export function TableSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const t = useTranslations("Widgets");
  return <Input type="search" aria-label={t("search")} placeholder={t("search")} value={value} onChange={(event) => onChange(event.target.value)} className="max-w-xs" />;
}

type Props = { label: string; sorted: false | "asc" | "desc"; onSort: ((event: unknown) => void) | undefined; className?: string };

/** A column's heading, which sorts by that column. */
export function SortHead({ label, sorted, onSort, className }: Props) {
  const t = useTranslations("Widgets");
  const Icon = sorted === "asc" ? ArrowUp : sorted === "desc" ? ArrowDown : ArrowUpDown;
  return (
    <TableHead className={className} aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none"}>
      <button type="button" className="inline-flex items-center gap-1" aria-label={t("sortBy", { column: label })} onClick={onSort}>
        {label}
        <Icon aria-hidden className="size-3.5" />
      </button>
    </TableHead>
  );
}
