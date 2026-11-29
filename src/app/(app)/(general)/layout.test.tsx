import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/settings/components/admin-link", () => ({ AdminLink: () => <a href="/admin">admin link</a> }));
vi.mock("@/features/settings/components/settings-frame", () => ({
  SettingsFrame: ({ adminLink, children }: { adminLink: React.ReactNode; children: React.ReactNode }) => (
    <>
      {adminLink}
      {children}
    </>
  ),
}));

import GeneralSettingsLayout from "./layout";

describe("general settings layout", () => {
  it("frames the section, and asks apart whether to offer administration", async () => {
    const { findByText, getByText } = render(
      <GeneralSettingsLayout>
        <p>section</p>
      </GeneralSettingsLayout>,
    );
    expect(await findByText("admin link")).toBeInTheDocument();
    expect(getByText("section")).toBeInTheDocument();
  });
});
