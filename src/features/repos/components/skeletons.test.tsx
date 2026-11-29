import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "../../../../messages/en.json";
import { CardsLoading, CenteredSkeleton, ProjectSkeleton, ShellSkeleton } from "./skeletons";

describe("skeletons", () => {
  it.each([ProjectSkeleton, CenteredSkeleton, ShellSkeleton])("%o is announced once as loading", (Component) => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Component />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("status", { name: "Loading…" })).toHaveAttribute("aria-busy", "true");
  });

  it("writes what is known of a settings page, and only blocks the rest", () => {
    const show = (heading: string | null, cards: (string | null)[]) =>
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <CardsLoading heading={heading} cards={cards} />
        </NextIntlClientProvider>,
      );
    const named = show("Agent tokens", ["Your tokens", null]);
    expect(screen.getByRole("status", { name: "Loading…" })).toHaveTextContent("Agent tokensYour tokens");
    expect(named.container.querySelectorAll('[data-slot="card"]')).toHaveLength(2);
    named.unmount();
    const blank = show(null, [null]);
    expect(blank.container.textContent).toBe("");
    blank.unmount();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <CardsLoading section heading="Agent tokens" intro="For your agents." cards={[]} />
        <CardsLoading section heading={null} cards={[]} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("For your agents.")).toBeInTheDocument();
  });

  it("draws no word and no image before the first page, which would be painted ahead of it", () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ShellSkeleton />
      </NextIntlClientProvider>,
    );
    expect(container.textContent).toBe("");
    expect(container.querySelector("img")).toBeNull();
  });
});
