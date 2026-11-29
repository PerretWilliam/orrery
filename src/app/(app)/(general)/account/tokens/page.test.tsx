import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "../../../../../../messages/en.json";

vi.mock("@/features/agents/components/tokens-content", () => ({ TokensContent: () => <p>content</p> }));

import TokensPage from "./page";

describe("tokens page", () => {
  it("renders the content", () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TokensPage searchParams={Promise.resolve({})} />
      </NextIntlClientProvider>,
    );
    expect(container).toHaveTextContent("content");
  });
});
