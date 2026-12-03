/** A group of a page's widgets, under its heading from the file (rendered as text). A page without sections has one, unheaded. */
export function WidgetSection({ title, children }: { title: string | undefined; children: React.ReactNode }) {
  if (title === undefined) return children;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}
