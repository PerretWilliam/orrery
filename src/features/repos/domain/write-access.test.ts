import { describe, expect, it } from "vitest";
import { appSettingsUrl, installationSettingsUrl, missingWrites, writeState } from "./write-access";

const FULL = { issues: "write", pull_requests: "write", metadata: "read" };
const installation = (permissions?: Record<string, string>, suspended = false) => ({ id: 9, accountLogin: "acme", accountType: "Organization", suspended, permissions });

describe("missingWrites", () => {
  it("is empty when issues and pull requests may be written (admin counts)", () => {
    expect(missingWrites(FULL)).toEqual([]);
    expect(missingWrites({ issues: "admin", pull_requests: "write" })).toEqual([]);
  });
  it("lists read-only, absent, unknown and unreported permissions as missing", () => {
    expect(missingWrites({ issues: "read", pull_requests: "write" })).toEqual(["issues"]);
    expect(missingWrites({ issues: "WRITE" })).toEqual(["issues", "pull_requests"]);
    expect(missingWrites(undefined)).toEqual(["issues", "pull_requests"]);
    expect(missingWrites({ toString: "write" } as never)).toEqual(["issues", "pull_requests"]);
  });
});

describe("writeState", () => {
  it("is ready when the installation grants the writes", () => expect(writeState(FULL, installation(FULL))).toBe("ready"));
  it("is pending when the App asks but the owner has not accepted", () => expect(writeState(FULL, installation({ issues: "read" }))).toBe("pending"));
  it("is missing when the App itself does not ask", () => expect(writeState({ issues: "read" }, installation({ issues: "read" }))).toBe("missing"));
  it("is missing for a suspended installation, whatever it grants", () => expect(writeState(FULL, installation(FULL, true))).toBe("missing"));
  it("is missing or pending, never ready, when the installation reports nothing", () => expect(writeState(FULL, installation())).toBe("pending"));
});

describe("settings links", () => {
  it("points at the App's permissions page, under the organization or the user", () => {
    expect(appSettingsUrl({ slug: "orrery", ownerLogin: "acme", ownerType: "Organization" })).toBe("https://github.com/organizations/acme/settings/apps/orrery/permissions");
    expect(appSettingsUrl({ slug: "orrery", ownerLogin: "octo", ownerType: "User" })).toBe("https://github.com/settings/apps/orrery/permissions");
  });
  it("points at the installation's page, where its owner accepts", () => {
    expect(installationSettingsUrl({ id: 9, accountLogin: "acme", accountType: "Organization" })).toBe("https://github.com/organizations/acme/settings/installations/9");
    expect(installationSettingsUrl({ id: 9, accountLogin: "octo", accountType: "User" })).toBe("https://github.com/settings/installations/9");
  });
  it("cannot be pointed elsewhere by an odd login", () =>
    expect(appSettingsUrl({ slug: "a/../../x", ownerLogin: "a?b", ownerType: "Organization" })).toBe("https://github.com/organizations/a%3Fb/settings/apps/a%2F..%2F..%2Fx/permissions"));
});
