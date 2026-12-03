import { Fragment, type ReactNode } from "react";
import { extractPath } from "@/features/config/domain/json-path";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { parseMarkdown, type Block, type Inline } from "../../domain/markdown";
import type { WidgetProps } from "../../domain/types";
import { WidgetEmpty } from "../widget-states";

const inlines = (nodes: readonly Inline[]): ReactNode =>
  nodes.map((node, index) => {
    switch (node.type) {
      case "text":
        return <Fragment key={index}>{node.text}</Fragment>;
      case "strong":
        return <strong key={index}>{inlines(node.children)}</strong>;
      case "em":
        return <em key={index}>{inlines(node.children)}</em>;
      case "code":
        return <code key={index} className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[0.85em]">{node.text}</code>;
      case "link":
        return (
          <a key={index} href={node.href} target="_blank" rel="noopener noreferrer nofollow" className="font-medium text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary">
            {inlines(node.children)}
          </a>
        );
    }
  });

/** The page has its h1 and its sections their h2: a note's headings come below them, smallest last. */
const HEADINGS = [
  { tag: "h3", className: "text-base font-semibold tracking-tight" },
  { tag: "h4", className: "text-sm font-semibold" },
  { tag: "h5", className: "text-sm font-medium" },
  { tag: "h6", className: "text-sm font-medium" },
  { tag: "h6", className: "text-sm font-medium" },
  { tag: "h6", className: "text-sm font-medium" },
] as const;

function block(node: Block, index: number): ReactNode {
  switch (node.type) {
    case "heading": {
      const { tag: Tag, className } = HEADINGS[node.level - 1];
      return (
        <Tag key={index} className={`${className} not-first:mt-2`}>
          {inlines(node.children)}
        </Tag>
      );
    }
    case "paragraph":
      return <p key={index} className="leading-relaxed">{inlines(node.children)}</p>;
    case "quote":
      return <blockquote key={index} className="rounded-r-md border-l-2 border-primary/50 bg-muted/50 py-1.5 pl-3 text-muted-foreground">{inlines(node.children)}</blockquote>;
    case "list": {
      const Tag = node.ordered ? "ol" : "ul";
      return (
        <Tag key={index} className={`${node.ordered ? "list-decimal" : "list-disc"} flex flex-col gap-1 pl-5 marker:text-muted-foreground`}>
          {node.items.map((item, at) => (
            <li key={at}>{inlines(item)}</li>
          ))}
        </Tag>
      );
    }
    case "code":
      return (
        <pre key={index} className="overflow-x-auto rounded-lg border bg-muted/60 px-3 py-2 font-mono text-xs leading-relaxed">
          <code>{node.text}</code>
        </pre>
      );
    case "rule":
      return <hr key={index} className="my-1" />;
  }
}

/** Sanitized by construction: the text becomes a tree of known elements (see `parseMarkdown`), never HTML, so a source cannot inject markup. */
export default function Markdown({ widget, data }: WidgetProps<"markdown">) {
  const found = widget.content ?? (widget.path === undefined ? undefined : extractPath(data, widget.path));
  const blocks = typeof found === "string" ? parseMarkdown(found) : [];
  if (blocks.length === 0) return <WidgetEmpty title={widget.title} />;
  return (
    <Card className="h-full">
      {widget.title ? (
        <CardHeader>
          <CardTitle>{widget.title}</CardTitle>
        </CardHeader>
      ) : null}
      <CardContent className="flex flex-col gap-3 text-sm">{blocks.map(block)}</CardContent>
    </Card>
  );
}
