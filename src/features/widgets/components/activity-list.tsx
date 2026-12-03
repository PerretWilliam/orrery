"use client";

import { createColumnHelper, useTable } from "@tanstack/react-table";
import { useFormatter, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { getImageProps } from "next/image";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { avatarUrl } from "@/features/auth/domain/avatar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import type { ActivityItem } from "@/features/repos/domain/activity";
import { activityItems, isKnownState, safeGithubUrl, toneOf, type Tone } from "../domain/activity";
import { words } from "../domain/words";
import { BlankRows, GRID_PAGE_SIZE, Pager, pagerOf, SortHead, TableSearch, tableConfig, useRowsThatFit } from "./data-table";
import { WidgetEmpty } from "./widget-states";

const BADGE = { success: "success", warning: "warning", destructive: "destructive", done: "secondary", ended: "ended", info: "info" } as const satisfies Record<Tone, string>;
/** The title takes the room left; author and date give way in a narrow card. */
const CELL = { title: "w-full max-w-0 truncate", by: "hidden @xl:table-cell", at: "hidden @md:table-cell", state: "" };
const LABELS = { title: "columns.title", by: "columns.author", at: "columns.updated", state: "columns.state" } as const;
const helper = createColumnHelper<typeof tableConfig, ActivityItem>();

/** Who made an item: their avatar, served by this instance (initials without one), their login, and "Bot" when GitHub says so. */
function Author({ login, avatar, bot }: { login: string | undefined; avatar: string | null | undefined; bot: boolean }) {
  const t = useTranslations("Widgets");
  if (login === undefined) return null;
  const src = avatarUrl(avatar);
  return (
    <span className="flex items-center gap-2 text-muted-foreground">
      <Avatar size="sm">
        {src ? <AvatarImage {...getImageProps({ src, alt: "", width: 24, height: 24 }).props} /> : null}
        <AvatarFallback>{login.slice(0, 2).toUpperCase()}</AvatarFallback>
      </Avatar>
      <span className="truncate">{login}</span>
      {bot ? <Badge variant="outline">{t("bot")}</Badge> : null}
    </span>
  );
}

/**
 * The table every GitHub widget shows, sortable, searchable and paged: by ten in a grid, by what fits on its own page. All of it is text; the link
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
        helper.accessor((item) => item.by ?? undefined, { id: "by", sortFn: "text", sortUndefined: "last", cell: (info) => <Author login={info.getValue()} avatar={info.row.original.avatar} bot={info.row.original.bot === true} /> }),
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
    features: tableConfig,
    columns,
    data: items,
    globalFilterFn: "includesString",
    getColumnCanGlobalFilter: () => true,
    initialState: { pagination: { pageIndex: 0, pageSize: GRID_PAGE_SIZE } },
  });
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  useRowsThatFit(box, table.setPageSize);
  if (items.length === 0) return <WidgetEmpty title={title} />;
  const rows = table.getRowModel().rows;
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
                table.setPageIndex(0); // what matches starts on the first page
            }}
          />
          <p className="text-sm text-muted-foreground">{t("rows", { count: table.getPrePaginatedRowModel().rows.length })}</p>
        </div>
      </CardHeader>
      <CardContent ref={setBox} className="@container min-h-0 flex-1 overflow-auto in-data-[layout=single]:[contain:size]">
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
              <TableRow className="h-10">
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
            <BlankRows table={table} span={4} />
          </TableBody>
        </Table>
      </CardContent>
      <CardContent className="empty:hidden">
        <Pager {...pagerOf(table)} />
      </CardContent>
    </Card>
  );
}
