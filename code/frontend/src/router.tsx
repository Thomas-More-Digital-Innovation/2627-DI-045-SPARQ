import { createBrowserRouter, redirect } from "react-router";

import { Layout } from "./components/Layout";
import { fetchMe } from "./lib/api";
import { Login } from "./pages/Login";
import { NotFound } from "./pages/NotFound";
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
      { index: true, Component: Talk },
      { path: "settings", Component: Settings },
      { path: "*", Component: NotFound },
    ],
  },
]);
