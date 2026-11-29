import { useTranslations } from "next-intl";

type Props = { title: string; fullName: string; archived: boolean; children?: React.ReactNode };

/** A project's title line, the same before its page is read and after. `children` sit at its end. */
export function ProjectHeader({ title, fullName, archived, children }: Props) {
  const t = useTranslations("Shell");
  return (
    <div className="flex min-h-8 flex-wrap items-center gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <span className="text-sm text-muted-foreground">{fullName}</span>
      {archived ? <span className="rounded border px-1.5 text-xs">{t("archived")}</span> : null}
      {children}
    </div>
  );
}

/** A list's own page is as tall as the window (less the padding, and the top bar of a phone): its table pages instead of the page scrolling. */
export const LIST_PAGE = "flex h-[calc(100dvh-6rem)] min-h-96 flex-col gap-6 md:h-[calc(100dvh-3rem)]";
