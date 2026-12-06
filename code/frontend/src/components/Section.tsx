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
      {/* They scroll sideways on narrow phones instead of wrapping. */}
      <nav className="-mx-5 -mt-3 mb-8 flex gap-6 overflow-x-auto border-b border-line px-5 sm:mx-0 sm:px-0 [scrollbar-width:none]">
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end
            className="-mb-px inline-flex shrink-0 items-center gap-2 border-b-2 border-transparent py-3 text-sm font-medium whitespace-nowrap text-muted transition hover:text-ink aria-[current=page]:border-ink aria-[current=page]:text-ink"
          >
            <tab.icon className="size-4" />
            {tab.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </section>
  );
}
