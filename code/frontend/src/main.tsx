import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import { PipecatClientAudio, PipecatClientProvider } from "@pipecat-ai/client-react";

import { client } from "./lib/pipecat";
import { router } from "./router";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PipecatClientProvider client={client}>
      <RouterProvider router={router} />
      <PipecatClientAudio />
    </PipecatClientProvider>
  </StrictMode>,
);
