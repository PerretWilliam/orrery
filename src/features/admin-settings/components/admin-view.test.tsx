import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "../../../../messages/en.json";
import { AdminView } from "./admin-view";

vi.mock("@/components/saved-toast", () => ({ SavedToast: ({ message }: { message: string }) => <p>{message}</p> }));

const empty = { allowlist: [], hosts: [], admins: ["octo"], rules: [], key: null };
const show = (props: Partial<Parameters<typeof AdminView>[0]> = {}) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <AdminView overview={empty} audit={[]} writes={null} saved={false} error={null} {...props} />
    </NextIntlClientProvider>,
  );

const ready = { missing: [], settingsUrl: "https://github.com/settings/apps/orrery/permissions" };
const installation = (id: number, state: "ready" | "pending" | "missing") => ({ id, accountLogin: `acct${id}`, state, settingsUrl: `https://github.com/settings/installations/${id}` });

describe("AdminView write permissions", () => {
  it("says writing stays off when GitHub cannot be asked", () => {
    show();
    expect(screen.getByText(/writing stays off until it can/)).toBeInTheDocument();
  });
  it("shows a ready App and installations without a link to fix them", () => {
    show({ writes: { app: ready, installations: [installation(1, "ready")] } });
    expect(screen.getByText(/The App asks for Issues and Pull requests/)).toBeInTheDocument();
    expect(screen.getByText("Can write")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Review on GitHub" })).not.toBeInTheDocument();
  });
  it("names what the App lacks, links to its settings and to each installation still waiting", () => {
    show({ writes: { app: { ...ready, missing: ["issues", "pull_requests"] }, installations: [installation(1, "pending"), installation(2, "missing")] } });
    expect(screen.getByText("The App does not ask to write: issues, pull_requests")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /App's permissions/ })).toHaveAttribute("href", ready.settingsUrl);
    expect(screen.getByText(/Waiting for the owner to accept/)).toBeInTheDocument();
    expect(screen.getByText("Cannot write")).toBeInTheDocument();
    const links = screen.getAllByRole("link", { name: "Review on GitHub" });
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["https://github.com/settings/installations/1", "https://github.com/settings/installations/2"]);
    expect(links[0]).toHaveAttribute("rel", "noopener noreferrer");
  });
  it("says when the App is installed nowhere", () => {
    show({ writes: { app: ready, installations: [] } });
    expect(screen.getByText(/not installed anywhere yet/)).toBeInTheDocument();
  });
});

describe("AdminView", () => {
  it("says what an empty instance means in every section", () => {
    show();
    for (const text of [/nobody can sign in except admins/, /No rule: GitHub decides/, /private addresses are refused everywhere/, /encryption keys could not be read/, /Nothing recorded yet/]) expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByText("Saved.")).not.toBeInTheDocument();
  });
  it("writes the form of a sign-in entry, angle brackets included", () => {
    show();
    expect(screen.getByText(/Entries are org:<login>, team:<org>\/<slug> or user:<login>\. GitHub's own/)).toBeInTheDocument();
  });
  it("lists every entry with a remove form carrying what the removal needs", () => {
    const { container } = show({
      overview: {
        allowlist: [{ kind: "org", value: "acme" }],
        hosts: ["10.0.0.0/8"],
        admins: ["octo", "other"],
        rules: [
          { project: "acme/web", rule: { effect: "hide" } },
          { project: "acme/api", rule: { effect: "restrict_to", subject: { kind: "team", value: "acme/devs" } } },
        ],
        key: { active: "k2", pending: 3 },
      },
    });
    expect(screen.getByText("org:acme")).toBeInTheDocument();
    expect(screen.getByText("acme/web · Hide")).toBeInTheDocument();
    expect(screen.getByText("acme/api · Restrict to · team:acme/devs")).toBeInTheDocument();
    expect(screen.getByText("Active key: k2. Still on another key: 3.")).toBeInTheDocument();
    const forms = (action: string) => container.querySelectorAll(`form:has(input[name=action][value=${action}])`);
    expect(forms("allow_remove")).toHaveLength(1);
    expect(forms("host_remove")).toHaveLength(1);
    expect(forms("admin_remove")).toHaveLength(2);
    expect(forms("rule_remove")).toHaveLength(2);
    expect(forms("rotate_keys")).toHaveLength(1);
    expect(container.querySelector("input[name=effect][value=restrict_to]")).toBeInTheDocument();
    expect(container.querySelector("input[name=subject][type=hidden][value='team:acme/devs']")).toBeInTheDocument();
    for (const form of container.querySelectorAll("form")) expect(form).toHaveAttribute("action", "/admin/action");
  });
  it("shows the audit log as text, with the system for entries without a user", () => {
    show({
      audit: [
        { id: "1", at: new Date("2026-03-04T05:06:07Z"), event: "key_rotated", actor: null, repository: null, detail: { secrets: "2" } },
        { id: "2", at: new Date("2026-03-04T05:06:08Z"), event: "secret_created", actor: "octo", repository: "acme/web", detail: { name: "<b>X</b>" } },
      ],
    });
    expect(screen.getByText("2026-03-04 05:06:07")).toBeInTheDocument();
    expect(screen.getByText("system")).toBeInTheDocument();
    expect(screen.getByText("acme/web")).toBeInTheDocument();
    expect(screen.getByText("name=<b>X</b>")).toBeInTheDocument();
  });
  it("shows the saved notice and the fix of an error code", () => {
    show({ saved: true, error: "admin_last_admin" });
    expect(screen.getByText("Saved.")).toBeInTheDocument();
    expect(screen.getByText(/always keeps at least one/)).toBeInTheDocument();
  });
});
