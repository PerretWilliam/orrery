import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** What loads is announced once, by name; the blocks themselves say nothing. */
export function Loading({ className, children }: { className: string; children: React.ReactNode }) {
  const t = useTranslations("Widgets");
  return (
    <div role="status" aria-busy="true" aria-label={t("loading")} className={className}>
      {children}
    </div>
  );
}

function CardSkeleton({ className, body }: { className?: string; body: string }) {
  return (
    <Card className={className}>
      <CardHeader>
        <Skeleton className="h-4 w-1/3" />
      </CardHeader>
      <CardContent>
        <Skeleton className={body} />
      </CardContent>
    </Card>
  );
}

/** A project's page before its file is read: the title line, then a first row of numbers and a row of larger cards. */
export function ProjectSkeleton() {
  return (
    <Loading className="flex flex-col gap-6">
      <div className="flex h-8 items-center gap-3">
        <Skeleton className="h-7 w-36" />
        <Skeleton className="h-4 w-24" />
      </div>
      <div className="grid gap-4 md:grid-cols-4">
        {[0, 1, 2, 3].map((n) => (
          <CardSkeleton key={n} body="h-9 w-24" />
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <CardSkeleton body="h-48 w-full" />
        <CardSkeleton body="h-48 w-full" />
      </div>
    </Loading>
  );
}

/**
 * A settings page before its data is read: what is already known is written (its heading, the titles of its cards), and
 * only what is not is a block. `null` is a card, or a heading, that cannot be named yet.
 */
export function CardsLoading({ heading, intro, section = false, cards }: { heading: string | null; intro?: string; section?: boolean; cards: readonly (string | null)[] }) {
  return (
    <Loading className="flex flex-col gap-4">
      {/* A section of the general settings has a smaller heading than a page of its own. */}
      {heading === null ? <Skeleton className={section ? "h-7 w-48" : "h-8 w-48"} /> : <p className={`${section ? "text-lg" : "text-2xl"} font-semibold tracking-tight`}>{heading}</p>}
      {intro ? <p className="text-sm text-muted-foreground">{intro}</p> : null}
      {cards.map((title, index) => (
        <Card key={index}>
          <CardHeader>{title === null ? <Skeleton className="h-4 w-1/3" /> : <CardTitle>{title}</CardTitle>}</CardHeader>
          <CardContent>
            <Skeleton className="h-20 w-full" />
          </CardContent>
        </Card>
      ))}
    </Loading>
  );
}

/** A single card in the middle of the screen: the setup wizard. */
export function CenteredSkeleton() {
  return (
    <Loading className="flex flex-1 items-center justify-center p-6">
      <CardSkeleton className="w-full max-w-md" body="h-32 w-full" />
    </Loading>
  );
}

/**
 * The whole signed-in screen on its first load, blocks only. A word or an image here is painted well before the page,
 * and Lighthouse then counts the page as late: the CI budget of a tab failed on it.
 */
export function ShellSkeleton() {
  return (
    <div className="flex min-h-svh w-full flex-col md:flex-row">
      <div className="hidden w-64 shrink-0 flex-col gap-4 border-r bg-card p-4 md:flex">
        <div className="flex items-center gap-2">
          <Skeleton className="size-8" />
          <Skeleton className="h-5 w-20" />
        </div>
        <Skeleton className="mt-4 h-4 w-20" />
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-full" />
        <div className="mt-auto flex items-center gap-2">
          <Skeleton className="size-8 rounded-full" />
          <Skeleton className="h-4 w-24" />
        </div>
      </div>
      <div className="border-b bg-card px-4 py-3 md:hidden">
        <Skeleton className="h-6 w-20" />
      </div>
      <div className="flex-1 p-6">
        <ProjectSkeleton />
      </div>
    </div>
  );
}
