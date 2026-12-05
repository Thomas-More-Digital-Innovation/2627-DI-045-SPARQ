import { Link, NavLink, Outlet, useNavigate } from "react-router";

import logo from "../assets/logo-dark.png";
import { useT } from "../i18n";
import { logout } from "../lib/api";
import { client } from "../lib/pipecat";
import { useAuth } from "../stores/auth";
import { ghostButton } from "./ui";

// The current page's link stays highlighted.
const navLink = `${ghostButton} aria-[current=page]:bg-field aria-[current=page]:text-ink`;

export function Layout() {
  const t = useT();
  const user = useAuth((s) => s.user);
  const navigate = useNavigate();

  async function signOut() {
    // A failing disconnect (e.g. no conversation) must not stop the logout itself.
    await client.disconnect().catch(() => {});
    try {
      await logout();
    } finally {
      navigate("/login");
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-10 bg-canvas/80 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
          <Link to="/" aria-label={t.header.home}>
            <img src={logo} alt="Sparq" className="h-6 mix-blend-multiply" />
          </Link>
          {user && (
            <div className="flex items-center gap-2">
              <NavLink to="/conversations" className={navLink}>
                {t.header.conversations}
              </NavLink>
              <NavLink to="/agents" className={navLink}>
                {t.header.agents}
              </NavLink>
              {user.is_admin && (
                <NavLink to="/manage" className={navLink}>
                  {t.manage.nav}
                </NavLink>
              )}
              <button onClick={signOut} className={ghostButton}>
                {t.header.logout}
              </button>
              <Link
                to="/settings"
                title={`${user.first_name} ${user.last_name}${user.is_admin ? " (admin)" : ""}`}
                aria-label={t.header.settings}
                className="relative flex size-9 items-center justify-center rounded-full bg-lavender-soft text-sm font-medium transition hover:ring-2 hover:ring-lavender"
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
      <main className="flex flex-1 flex-col">
        <Outlet />
      </main>
    </div>
  );
}
