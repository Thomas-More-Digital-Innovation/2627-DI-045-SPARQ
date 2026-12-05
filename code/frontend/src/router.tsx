import { createBrowserRouter, redirect } from "react-router";

import { Layout } from "./components/Layout";
import { fetchMe, listAgents, listUsers } from "./lib/api";
import { Agents, AgentsError } from "./pages/Agents";
import { Login } from "./pages/Login";
import { NotFound } from "./pages/NotFound";
import { Manage } from "./pages/manage/Manage";
import { Users, UsersError } from "./pages/manage/Users";
import { Settings } from "./pages/Settings";
import { Talk } from "./pages/Talk";
import { useAuth } from "./stores/auth";

const currentUser = () => useAuth.getState().user ?? fetchMe();

export const router = createBrowserRouter([
  {
    path: "/login",
    Component: Login,
    hydrateFallbackElement: <></>, // blank while the session is checked
    loader: async () => ((await currentUser()) ? redirect("/") : null),
  },
  {
    Component: Layout,
    hydrateFallbackElement: <></>, // blank while the session is checked
    // Every page below needs a logged-in user.
    loader: async () => ((await currentUser()) ? null : redirect("/login")),
    children: [
      { index: true, Component: Talk, loader: () => listAgents().catch(() => []) },
      { path: "agents", Component: Agents, loader: listAgents, ErrorBoundary: AgentsError },
      { path: "settings", Component: Settings },
      {
        path: "manage",
        Component: Manage,
        // The backend checks too; this only keeps non-admins out of the screens.
        loader: async () => ((await currentUser())?.is_admin ? null : redirect("/")),
        children: [
          { index: true, loader: () => redirect("users") },
          {
            path: "users",
            Component: Users,
            loader: listUsers,
            ErrorBoundary: UsersError,
          },
        ],
      },
      { path: "*", Component: NotFound },
    ],
  },
]);
