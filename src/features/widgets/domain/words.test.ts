import { describe, expect, it } from "vitest";
import { words } from "./words";

describe("words", () => {
  it.each([
    ["active", "Active"],
    ["in_progress", "In progress"],
    ["timed-out", "Timed out"],
    ["ON_HOLD", "On hold"],
  ])("writes the code %j as %j", (value, text) => expect(words(value)).toBe(text));
  it.each(["", "EUR", "In review", "eu-west-1", "v2", "McKay", "_private", "a__b", "<b>x</b>"])("leaves %j as it is", (value) => expect(words(value)).toBe(value));
});
