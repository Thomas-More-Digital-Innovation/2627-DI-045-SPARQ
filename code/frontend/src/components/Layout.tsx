import { Link, NavLink, Outlet } from "react-router";

import logo from "../assets/logo-dark.png";
import { useT } from "../i18n";
import { logout } from "../lib/api";
import { client } from "../lib/pipecat";
import { useAuth } from "../stores/auth";
import { BotIcon, ChatIcon, LogoutIcon, MicIcon, SlidersIcon } from "./icons";
import { logoutButton } from "./ui";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lavender";

// Computers: icon and label in the header. The current page stays highlighted.
const topLink =
  `inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-muted transition hover:bg-field ` +
  `hover:text-ink aria-[current=page]:bg-field aria-[current=page]:text-ink ${focus}`;

// Phones: a tab bar at the bottom, in reach of the thumb; the current tab gets a tinted pill.
const tabLink =
  `group flex flex-1 flex-col items-center gap-1 pt-2 pb-1 text-xs text-muted transition ` +
  `aria-[current=page]:font-medium aria-[current=page]:text-ink ${focus}`;
const tabPill =
  "flex h-8 w-14 items-center justify-center rounded-full transition group-aria-[current=page]:bg-field";

/** Logs out (also ends a running conversation) and goes to the login page. */
export function useSignOut() {
  return async () => {
    // A failing disconnect (e.g. no conversation) must not stop the logout itself.
    await client.disconnect().catch(() => {});
    try {
      await logout();
    } finally {
      // A full page load, not a route change: what was said stays in memory (the Pipecat
      // client only clears it when the next conversation starts), and whoever logs in next
      // in this tab must not see it. Also clears every other in-memory state.
      window.location.assign("/login");
    }
  };
}

export function Layout() {
  const t = useT();
  const user = useAuth((s) => s.user);
  const signOut = useSignOut();

  const links = user
    ? [
        { to: "/", label: t.header.talk, icon: MicIcon, end: true },
        { to: "/conversations", label: t.header.conversations, icon: ChatIcon },
        { to: "/agents", label: t.header.agents, icon: BotIcon },
        ...(user.is_admin ? [{ to: "/manage", label: t.manage.nav, icon: SlidersIcon }] : []),
      ]
    : [];

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 border-b border-line bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-5 sm:py-4">
          <Link to="/" aria-label={t.header.home} className="shrink-0">
            <img src={logo} alt="Sparq" className="h-6 mix-blend-multiply" />
          </Link>
          {user && (
            <div className="flex items-center gap-2">
              <nav className="hidden items-center gap-1 md:flex" aria-label={t.header.menu}>
                {links.map(({ to, label, icon: Icon, end }) => (
                  <NavLink key={to} to={to} end={end} className={topLink}>
                    <Icon className="size-4" />
                    {label}
                  </NavLink>
                ))}
                <button onClick={signOut} className={`${logoutButton} ml-2 py-2`} title={t.header.logout}>
                  <LogoutIcon className="size-4" />
                  {t.header.logout}
                </button>
              </nav>
              <Link
                to="/settings"
                title={`${user.first_name} ${user.last_name}${user.is_admin ? " (admin)" : ""}`}
                aria-label={t.header.settings}
                className={`relative flex size-10 shrink-0 items-center justify-center rounded-full bg-lavender-soft text-sm font-medium text-lavender-deep transition hover:ring-2 hover:ring-lavender ${focus}`}
              >
                {user.first_name[0]}
                {user.last_name[0]}
                {user.is_admin && (
                  <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-canvas bg-teal" />
                )}
              </Link>
            </div>
          )}
        </div>
      </header>

      {/* pb: room for the tab bar on phones. */}
      <main className={`flex flex-1 flex-col ${user ? "pb-20 md:pb-0 [body:has([data-composer]:focus-within)_&]:pb-0" : ""}`}>
        <Outlet />
      </main>

      {user && (
        <nav
          aria-label={t.header.menu}
          // Hidden while you type a message: the box then sits right above the keyboard.
          className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-white/90 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden [body:has([data-composer]:focus-within)_&]:hidden"
        >
          {links.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={tabLink}>
              <span className={tabPill}>
                <Icon />
              </span>
              {label}
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}
