import { Link, Outlet, useNavigate } from "react-router";

import logo from "../assets/logo-dark.png";
import { logout } from "../lib/api";
import { client } from "../lib/pipecat";
import { useAuth } from "../stores/auth";
import { ghostButton } from "./ui";

export function Layout() {
  const user = useAuth((s) => s.user);
  const navigate = useNavigate();

  async function signOut() {
    try {
      await client.disconnect();
      await logout();
    } finally {
      navigate("/login");
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-10 bg-canvas/80 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
          <Link to="/" aria-label="Sparq, home">
            <img src={logo} alt="Sparq" className="h-6 mix-blend-multiply" />
          </Link>
          {user && (
            <div className="flex items-center gap-2">
              <button onClick={signOut} className={ghostButton}>
                Uitloggen
              </button>
              <span
                title={`${user.first_name} ${user.last_name}${user.is_admin ? " (admin)" : ""}`}
                className="relative flex size-9 items-center justify-center rounded-full bg-lavender-soft text-sm font-medium"
              >
                {user.first_name[0]}
                {user.last_name[0]}
                {user.is_admin && (
                  <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-canvas bg-teal" />
                )}
              </span>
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
