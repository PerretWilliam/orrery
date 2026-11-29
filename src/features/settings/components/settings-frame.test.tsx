import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../../messages/en.json";

const currentViewer = vi.fn();
const isAdmin = vi.fn();
let pathname = "/settings";
class Redirected extends Error {}
vi.mock("@/features/auth/server/runtime", () => ({ currentViewer: (h: Headers) => currentViewer(h) }));
vi.mock("@/features/admin-settings/server/runtime", () => ({ getAdminSettings: () => ({ isAdmin }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "hub.test" }) }));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  return { getTranslations: async (namespace: "Settings") => createTranslator({ locale: "en", messages, namespace }) };
});
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  redirect: (to: string) => {
    throw new Redirected(to);
  },
}));

import { AppearanceContent } from "./appearance-content";
import { AdminLink } from "./admin-link";
import { SettingsFrame } from "./settings-frame";

const show = (ui: ReactElement) => render(<NextIntlClientProvider locale="en" messages={messages}>{ui}</NextIntlClientProvider>);
const sections = () => within(screen.getByRole("navigation", { name: "Settings sections" }));
const viewer = { userId: "u1", login: "octo" };

beforeEach(() => {
  currentViewer.mockResolvedValue(viewer);
  isAdmin.mockResolvedValue(false);
});
afterEach(() => vi.clearAllMocks());

describe("SettingsFrame", () => {
  it("links the sections and marks the one shown", () => {
    pathname = "/account/tokens";
    show(
      <SettingsFrame adminLink={null}>
        <p>section</p>
      </SettingsFrame>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    expect(sections().getByRole("link", { name: "Appearance" })).toHaveAttribute("href", "/settings");
    expect(sections().getByRole("link", { name: "Appearance" })).not.toHaveAttribute("aria-current");
    expect(sections().getByRole("link", { name: "Agent tokens" })).toHaveAttribute("aria-current", "page");
    expect(sections().queryByRole("link", { name: "Administration" })).toBeNull();
    expect(screen.getByText("section")).toBeInTheDocument();
  });
});

describe("AdminLink", () => {
  it("offers administration to an admin", async () => {
    isAdmin.mockResolvedValue(true);
    show((await AdminLink()) as ReactElement);
    expect(screen.getByRole("link", { name: "Administration" })).toHaveAttribute("href", "/admin");
    expect(isAdmin).toHaveBeenCalledWith(viewer);
  });
  it("offers nothing to somebody else, or without a session", async () => {
    expect(await AdminLink()).toBeNull();
    currentViewer.mockResolvedValue(null);
    isAdmin.mockClear();
    expect(await AdminLink()).toBeNull();
    expect(isAdmin).not.toHaveBeenCalled();
  });
  it("fails closed when the admin check fails", async () => {
    isAdmin.mockRejectedValue(new Error("database down"));
    await expect(AdminLink()).rejects.toThrow("database down");
  });
});

describe("AppearanceContent", () => {
  it("sends a visitor without a session to sign-in, before reading anything", async () => {
    currentViewer.mockResolvedValue(null);
    await expect(AppearanceContent()).rejects.toThrow("/sign-in");
  });
  it("offers the theme choice", async () => {
    show(await AppearanceContent());
    expect(screen.getByRole("heading", { name: "Theme" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Dark" })).toBeInTheDocument();
  });
});
