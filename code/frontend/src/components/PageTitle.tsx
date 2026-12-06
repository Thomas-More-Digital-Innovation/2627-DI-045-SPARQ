/** The title of a page and an optional intro line. */
export function PageTitle({ title, intro }: { title: string; intro?: string }) {
  return (
    <header className="mb-8">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{title}</h1>
      {intro && <p className="mt-1.5 max-w-2xl text-muted">{intro}</p>}
    </header>
  );
}
