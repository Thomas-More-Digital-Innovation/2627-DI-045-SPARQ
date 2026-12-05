import { NavLink, Outlet } from "react-router";

/** A page with a title and tabs; the tab's page renders below (Outlet). */
export function Section({ title, tabs }: { title: string; tabs: { to: string; label: string }[] }) {
  return (
    <section className="mx-auto w-full max-w-4xl px-5 pt-12 pb-20">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      <nav className="mt-6 mb-8 flex gap-1 border-b border-line">
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end
            className="-mb-px border-b-2 border-transparent px-4 py-2.5 text-sm text-muted transition hover:text-ink aria-[current=page]:border-ink aria-[current=page]:text-ink"
          >
            {tab.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </section>
  );
}
