import { useTranslations } from "next-intl";
import { ThemeSync } from "@/components/theme-choice";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Viewer } from "@/features/auth/domain/profile";
import { settingsPath } from "@/features/project-settings/domain/hosts";
import { headingOf } from "@/features/widgets/domain/heading";
import { listsOf } from "@/features/widgets/domain/lists";
import { sectionsOf } from "@/features/config/domain/schema-v1";
import type { Widget } from "@/features/widgets/domain/types";
import { projectPath } from "../domain/project";
import type { ListedProject } from "../server/projects";
import { AppSidebar } from "./app-sidebar";
import { KnownProjects } from "./known-loading";

type Props = { viewer: Viewer; projects: readonly ListedProject[]; children: React.ReactNode };

/** All that is told of a widget before its page is read: never its source, its paths or anything else of the file. */
const known = (widget: Widget) => ({ type: widget.type, title: headingOf(widget) });

/**
 * The sidebar around a page. Only what the sidebar and the loading states show crosses to the browser (titles and widget
 * types), never the rest of a project's configuration.
 */
export function AppShell({ viewer, projects, children }: Props) {
  const t = useTranslations("Shell");
  const links = projects.map((project) => ({
    href: projectPath(project),
    title: project.title,
    color: project.color,
    fullName: `${project.owner}/${project.name}`,
    archived: project.archived,
    isPrivate: project.isPrivate,
    // A project whose config has never been valid still needs a way to its page, where the problems are shown.
    pages: project.config?.pages.map((page) => ({
      href: projectPath(project, page.id),
      title: page.title,
      sections: sectionsOf(page).map((section) => ({ title: section.title, widgets: section.widgets.map(known) })),
      lists: listsOf(page.widgets).map(({ id, kind, widget }) => ({ href: projectPath(project, page.id, id), title: ("title" in widget ? widget.title : undefined) ?? t(`lists.${kind}`), widget: known(widget) })),
    })) ?? [{ href: projectPath(project), title: t("overview"), sections: [], lists: [] }],
    settingsHref: project.canManage ? settingsPath(project) : null,
  }));
  return (
    <TooltipProvider>
      {/* Always open on a wide screen: there is nothing to collapse it with. */}
      <SidebarProvider open>
        <ThemeSync />
        <AppSidebar projects={links} user={{ login: viewer.login, image: viewer.image }} />
        <SidebarInset className="min-w-0">
          <header className="flex h-12 items-center gap-2 border-b bg-card px-4 md:hidden">
            <SidebarTrigger />
            <span className="font-semibold tracking-tight">{t("brand")}</span>
          </header>
          <div className="flex flex-1 flex-col gap-6 p-6">
            <KnownProjects projects={links}>{children}</KnownProjects>
          </div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}

export function EmptyProjects() {
  const t = useTranslations("Shell");
  return (
    <div className="mx-auto max-w-md pt-16 text-center">
      <h1 className="text-xl font-semibold">{t("emptyTitle")}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{t("emptyBody")}</p>
    </div>
  );
}
