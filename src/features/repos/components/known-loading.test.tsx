import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import messages from "../../../../messages/en.json";
import type { ProjectLink } from "./app-sidebar";
import { KnownProjects, ProjectLoading, ProjectSettingsLoading } from "./known-loading";

const pathname = vi.hoisted(() => ({ value: null as string | null }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.value }));

const list = { href: "/p/acme/web/activity/issues", title: "Issues", widget: { type: "github.issues", title: "Open issues" } };
const projects: ProjectLink[] = [
  {
    href: "/p/acme/web",
    title: "Starfall",
    color: "#7c3aed",
    fullName: "acme/web",
    archived: true,
    isPrivate: false,
    pages: [
      { href: "/p/acme/web/overview", title: "Overview", sections: [{ title: undefined, widgets: [{ type: "kpi", title: "Players" }, { type: "table", title: undefined }] }], lists: [] },
      { href: "/p/acme/web/activity", title: "Activity", sections: [{ title: undefined, widgets: [list.widget] }], lists: [list] },
    ],
    settingsHref: "/settings/acme/web",
  },
];

const at = (path: string | null, ui: ReactElement) => {
  pathname.value = path;
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <KnownProjects projects={projects}>{ui}</KnownProjects>
    </NextIntlClientProvider>,
  );
};

describe("ProjectLoading", () => {
  it("writes the title and the cards of a known page, and blocks only what is to be read", () => {
    const { container } = at("/p/acme/web/overview", <ProjectLoading />);
    expect(screen.getByRole("heading", { level: 1, name: "Starfall" })).toBeInTheDocument();
    expect(screen.getByText("acme/web")).toBeInTheDocument();
    expect(screen.getByText("Archived")).toBeInTheDocument();
    expect(screen.getByText("Players")).toBeInTheDocument();
    expect([...container.querySelectorAll("[data-shape]")].map((card) => card.getAttribute("data-shape"))).toEqual(["value", "rows"]);
    expect(container.querySelector('[data-layout="grid"]')).not.toBeNull();
  });
  it("heads the sections of a page while it loads", () => {
    const cut: ProjectLink = { ...projects[0], pages: [{ href: "/p/acme/web/overview", title: "Overview", sections: [{ title: "Players", widgets: [{ type: "kpi", title: "Count" }] }], lists: [] }] };
    pathname.value = "/p/acme/web/overview";
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <KnownProjects projects={[cut]}>
          <ProjectLoading />
        </KnownProjects>
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("heading", { level: 2, name: "Players" })).toBeInTheDocument();
    expect(screen.getByText("Count")).toBeInTheDocument();
  });
  it("gives the one list of a list page all the room", () => {
    const { container } = at("/p/acme/web/activity/issues", <ProjectLoading />);
    expect(screen.getByText("Open issues")).toBeInTheDocument();
    expect(container.querySelector('[data-layout="single"]')).not.toBeNull();
    expect(screen.queryByText("Players")).toBeNull();
  });
  it.each([null, "/p/acme/secret", "/p/acme/web/nothing", "/settings/acme/web"])("names nothing at %s", (path) => {
    at(path, <ProjectLoading />);
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByText("Starfall")).toBeNull();
  });
});

describe("ProjectSettingsLoading", () => {
  it("names the project and the cards that will come", () => {
    at("/settings/acme/web", <ProjectSettingsLoading section="ProjectSettings" />);
    expect(screen.getByText("Settings of Starfall")).toBeInTheDocument();
    expect(screen.getByText("Allowed hosts")).toBeInTheDocument();
  });
  it("names no project the user is not offered", () => {
    at("/settings/acme/secret/secrets", <ProjectSettingsLoading section="Secrets" />);
    expect(screen.queryByText(/Starfall/)).toBeNull();
  });
});
