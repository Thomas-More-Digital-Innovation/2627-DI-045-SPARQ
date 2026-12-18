import { createBrowserRouter, redirect } from "react-router";

import { Layout } from "./components/Layout";
import {
  fetchMe, getAppKinds, getCatalog, getSummaryChoice, getUsage, listAgents, listApps, listMyApps, listConnectorNames, listConnectors, listConversations, listUsers,
} from "./lib/api";
import { Agents, AgentsError } from "./pages/Agents";
import { Conversations, ConversationsError } from "./pages/Conversations";
import { Login } from "./pages/Login";
import { NotFound } from "./pages/NotFound";
import { Apps, AppsError } from "./pages/manage/Apps";
import { Connectors, ConnectorsError } from "./pages/manage/Connectors";
import { Manage } from "./pages/manage/Manage";
import { PERIODS, Usage, UsageError } from "./pages/manage/Usage";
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
      {
        path: "agents",
        Component: Agents,
        loader: async () => {
          const [agents, connectors, apps] = await Promise.all([listAgents(), listConnectorNames(), listMyApps()]);
          return { agents, connectors, apps };
        },
        ErrorBoundary: AgentsError,
      },
      {
        path: "conversations",
        Component: Conversations,
        loader: async () => {
          const [conversations, agents] = await Promise.all([listConversations(), listAgents()]);
          return { conversations, agents };
        },
        ErrorBoundary: ConversationsError,
      },
      { path: "settings", Component: Settings },
      {
        path: "manage",
        Component: Manage,
        // The backend checks too; this only keeps non-admins out of the screens.
        loader: async () => ((await currentUser())?.is_admin ? null : redirect("/")),
        children: [
          { index: true, loader: () => redirect("usage") },
          {
            path: "usage",
            Component: Usage,
            loader: ({ request }) => {
              const days = Number(new URL(request.url).searchParams.get("days"));
              return getUsage(PERIODS.includes(days) ? days : 30);
            },
            ErrorBoundary: UsageError,
          },
          {
            path: "users",
            Component: Users,
            loader: listUsers,
            ErrorBoundary: UsersError,
          },
          {
            path: "connectors",
            Component: Connectors,
            loader: async () => {
              const [catalog, connectors, summary] = await Promise.all([
                getCatalog(), listConnectors(), getSummaryChoice(),
              ]);
              return { catalog, connectors, summary };
            },
            ErrorBoundary: ConnectorsError,
          },
          {
            path: "apps",
            Component: Apps,
            loader: async () => {
              const [apps, kinds] = await Promise.all([listApps(), getAppKinds()]);
              return { apps, kinds };
            },
            ErrorBoundary: AppsError,
          },
        ],
      },
      { path: "*", Component: NotFound },
    ],
  },
]);
