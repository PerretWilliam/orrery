import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import messages from "../../../../../messages/en.json";
import Issues from "./github-issues";
import PullRequests from "./github-pull-requests";
import Releases from "./github-releases";
import WorkflowRuns from "./github-workflow-runs";

const wrap = (node: React.ReactNode) => render(<NextIntlClientProvider locale="en" messages={messages}>{node}</NextIntlClientProvider>);
const items = [
  { key: "#1", title: "<b>Crash</b>", state: "open", by: "ada", url: "https://github.com/a/b/issues/1", at: "2026-01-05T10:00:00Z" },
  { key: "#2", title: "Odd link", state: "closed", by: null, url: "", at: "not a date" },
  { key: "#3", title: "No date", state: "open", by: null, url: "https://evil.test/x", at: null },
];

describe("GitHub widgets", () => {
  it("list items as text, with the link only for github.com, the date and the state", () => {
    const { container } = wrap(<Issues widget={{ type: "github.issues", title: "Issues" } as never} data={items} />);
    expect(screen.getByText("Issues")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "#1 <b>Crash</b>" });
    expect(link).toHaveAttribute("href", "https://github.com/a/b/issues/1");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(container.querySelector("b")).toBeNull();
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByText("ada")).toBeInTheDocument();
    expect(screen.getByText("Jan 5, 2026")).toBeInTheDocument();
    expect(screen.getByText("Closed")).toBeInTheDocument();
    expect(screen.getByText("#3 No date")).toBeInTheDocument();
  });
  const first = () => screen.getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell")[0].textContent?.split(" ")[0]);
  it("sorts by any column, numbers in numeric order and empty cells last, keeping the host's order until asked", () => {
    wrap(<Issues widget={{ type: "github.issues" } as never} data={[{ ...items[0], key: "#10" }, items[1], { ...items[2], key: "#9" }]} />);
    expect(first()).toEqual(["#10", "#2", "#9"]);
    fireEvent.click(screen.getByRole("button", { name: "Sort by Title" }));
    expect(first()).toEqual(["#2", "#9", "#10"]);
    for (const name of ["Sort by Author", "Sort by Updated"]) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(first()[0]).toBe("#10");
    }
    fireEvent.click(screen.getByRole("button", { name: "Sort by State" }));
    expect(first()[0]).toBe("#2");
    expect(screen.getByRole("columnheader", { name: /State/ })).toHaveAttribute("aria-sort", "ascending");
  });
  it("searches every column, and says when nothing matches", () => {
    wrap(<Issues widget={{ type: "github.issues" } as never} data={items} />);
    const box = screen.getByRole("searchbox", { name: "Search rows" });
    fireEvent.change(box, { target: { value: "ada" } });
    expect(first()).toEqual(["#1"]);
    expect(screen.getByText("1 row")).toBeInTheDocument();
    fireEvent.change(box, { target: { value: "zzz" } });
    expect(screen.getByText("No row matches your search.")).toBeInTheDocument();
  });
  it("write states in words, sorted and searched as shown, a state they do not know included", () => {
    wrap(<WorkflowRuns widget={{ type: "github.workflow_runs" } as never} data={["in_progress", "timed_out", "prerelease", "brand_new_state"].map((state, i) => ({ ...items[0], key: `#${i + 1}`, state }))} />);
    for (const text of ["In progress", "Timed out", "Pre-release", "Brand new state"]) expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByText(/_/)).toBeNull();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "timed out" } });
    expect(first()).toEqual(["#2"]);
  });
  it("show the author's avatar through this instance, initials without one, and Bot when GitHub says so", () => {
    const { container } = wrap(
      <Issues
        widget={{ type: "github.issues" } as never}
        data={[
          { ...items[0], avatar: "https://avatars.githubusercontent.com/u/1?v=4" },
          { ...items[1], key: "#2", by: "dependabot[bot]", bot: true, avatar: "https://evil.test/u/1" },
        ]}
      />,
    );
    const images = [...container.querySelectorAll("img")].map((img) => img.getAttribute("src"));
    expect(images.every((src) => src?.startsWith("/_next/image?url=https%3A%2F%2Favatars.githubusercontent.com"))).toBe(true);
    expect(screen.getByText("DE")).toBeInTheDocument();
    expect(screen.getByText("Bot")).toBeInTheDocument();
    expect(screen.getAllByText("Bot")).toHaveLength(1);
  });
  it("draw the list without a title when the file gives none", () => {
    wrap(<PullRequests widget={{ type: "github.pull_requests" } as never} data={items} />);
    expect(screen.getByText("#2 Odd link")).toBeInTheDocument();
  });
  it("show the empty state for no items or a malformed answer, for runs and releases too", () => {
    wrap(<WorkflowRuns widget={{ type: "github.workflow_runs", title: "Runs" } as never} data={[]} />);
    wrap(<Releases widget={{ type: "github.releases" } as never} data={"nope"} />);
    expect(screen.getAllByText("Nothing to show yet.")).toHaveLength(2);
  });
});

describe("a GitHub list on its own page", () => {
  // The box measures 130 px, its head and each row 40 px: two rows fit.
  let height = 130;
  let resize = () => {};
  const observed = vi.fn();
  beforeAll(() => {
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  });
  const measure = () => {
    height = 130;
    observed.mockClear();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resize = callback;
        }
        observe() {
          observed();
          resize();
        }
        disconnect() {}
      },
    );
    vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(() => height);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ height: 40 } as DOMRect);
  };
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  const list = (count: number) => Array.from({ length: count }, (_, i) => ({ key: `#${i + 1}`, title: `Item ${i + 1}`, state: "open", by: null, url: "", at: null }));
  const own = (count: number) =>
    wrap(
      <div data-layout="single">
        <Issues widget={{ type: "github.issues" } as never} data={list(count)} />
      </div>,
    );
  const shown = () => screen.getAllByRole("row").slice(1).map((row) => row.textContent?.split(" ")[0]);

  it("shows the rows that fit, and pages through the others", () => {
    measure();
    own(5);
    expect(shown()).toEqual(["#1", "#2"]);
    expect(screen.getByText("5 rows")).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous page" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(shown()).toEqual(["#3", "#4"]);
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(shown()).toEqual(["#5"]);
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
    expect(screen.getByText("Page 2 of 3")).toBeInTheDocument();
  });
  it("goes back to the first page for a search or a new order", async () => {
    measure();
    own(5);
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await act(async () => fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Item" } }));
    expect(screen.getByText("Page 1 of 3")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sort by Title" })));
    expect(screen.getByText("Page 1 of 3")).toBeInTheDocument();
  });
  it("follows the height of the window, and keeps its size while the page is hidden", () => {
    measure();
    own(5);
    height = 0;
    act(() => resize());
    expect(shown()).toHaveLength(2);
    height = 250;
    act(() => resize());
    expect(shown()).toHaveLength(5);
    expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
    height = 50;
    act(() => resize());
    expect(shown()).toEqual(["#1"]);
  });
  it("shows every row of a list in a grid, which scrolls instead", () => {
    measure();
    wrap(<Issues widget={{ type: "github.issues" } as never} data={list(5)} />);
    expect(shown()).toHaveLength(5);
    expect(observed).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
  });
});
