import { create } from "zustand";
import { persist } from "zustand/middleware";

interface AgentChoice {
  agentId: number | null; // null: Sparq itself
  choose: (agentId: number | null) => void;
}

// Which agent the user talks to; kept in this browser. The backend checks that it is
// allowed (shared or the user's own) and falls back to Sparq when it is not.
export const useAgentChoice = create<AgentChoice>()(
  persist((set) => ({ agentId: null, choose: (agentId) => set({ agentId }) }), { name: "sparq-agent" }),
);
