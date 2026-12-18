import type { ComponentType } from "react";
import { NavLink, Outlet } from "react-router";

import { PageTitle } from "./PageTitle";

type Icon = ComponentType<{ className?: string }>;

/** A page with a title and tabs; the tab's page renders below (Outlet). */
export function Section({ title, tabs }: {
  title: string;
  tabs: { to: string; label: string; icon: Icon }[];
}) {
  return (
    <section className="mx-auto w-full max-w-4xl px-5 pt-8 pb-20 sm:pt-12">
      <PageTitle title={title} />
      {/* On narrow phones they go on to a second line. */}
      <nav className="-mt-3 mb-8 flex flex-wrap gap-x-5 border-b border-line sm:gap-x-6">
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end
            className="-mb-px inline-flex shrink-0 items-center gap-2 border-b-2 border-transparent py-3 text-sm font-medium whitespace-nowrap text-muted transition hover:text-ink aria-[current=page]:border-ink aria-[current=page]:text-ink"
          >
            {/* Without icons on phones, so every tab fits. */}
            <tab.icon className="hidden size-4 sm:block" />
            {tab.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </section>
  );
}
