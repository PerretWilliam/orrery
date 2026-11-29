"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { createContext, Suspense, useContext } from "react";
import { GridFrame } from "@/features/widgets/components/grid-frame";
import { WidgetLoading } from "@/features/widgets/components/widget-states";
import { accentStyle } from "@/lib/accent";
import { currentEntry } from "../domain/nav";
import type { ProjectLink } from "./app-sidebar";
import { LIST_PAGE, ProjectHeader } from "./project-header";
import { CardsLoading, Loading, ProjectSkeleton } from "./skeletons";

const Known = createContext<readonly ProjectLink[]>([]);

/** Hands what the sidebar holds to the loading states of the pages beside it. */
export function KnownProjects({ projects, children }: { projects: readonly ProjectLink[]; children: React.ReactNode }) {
  return <Known value={projects}>{children}</Known>;
}

/** The project and the entry of the current address, among those the user is offered; nothing else can be named. */
function useTarget() {
  const projects = useContext(Known);
  const entry = currentEntry(usePathname() ?? "", projects);
  for (const project of projects) {
    if (entry === undefined) break;
    if (project.settingsHref === entry) return { project };
    for (const page of project.pages) {
      if (page.href === entry) return { project, widgets: page.widgets, single: false };
      const list = page.lists.find(({ href }) => href === entry);
      if (list) return { project, widgets: [list.widget], single: true };
    }
  }
  return undefined;
}

function KnownPage() {
  const target = useTarget();
  if (!target?.widgets) return <ProjectSkeleton />;
  const { project, widgets, single } = target;
  return (
    <div style={accentStyle(project.color)}>
      <Loading className={single ? LIST_PAGE : "flex flex-col gap-6"}>
        <ProjectHeader title={project.title} fullName={project.fullName} archived={project.archived} />
        <GridFrame widgets={widgets} single={single}>
          {(widget) => <WidgetLoading type={widget.type} title={widget.title} />}
        </GridFrame>
      </Loading>
    </div>
  );
}

/** A project's page before it is read: its title and the cards of its widgets, when the sidebar knows them. */
export function ProjectLoading() {
  // The address is only known at request time: the prerendered shell holds the plain blocks.
  return (
    <Suspense fallback={<ProjectSkeleton />}>
      <KnownPage />
    </Suspense>
  );
}

const SECTIONS = {
  ProjectSettings: ["hostsTitle", null],
  Secrets: ["listTitle", "formTitle"],
} as const;

type Section = keyof typeof SECTIONS;

function KnownSettings({ section }: { section: Section }) {
  const t = useTranslations(section);
  const project = useTarget()?.project;
  const intro = section === "Secrets" ? t("intro") : undefined;
  return <CardsLoading heading={project ? t("title", { project: project.title }) : null} intro={intro} cards={SECTIONS[section].map((key) => (key === null ? null : t(key)))} />;
}

/** A project's settings, or its secrets, before they are read. The same for every address until the project is known to be the user's. */
export function ProjectSettingsLoading({ section }: { section: Section }) {
  return (
    <Suspense fallback={<CardsLoading heading={null} cards={[null, null]} />}>
      <KnownSettings section={section} />
    </Suspense>
  );
}
