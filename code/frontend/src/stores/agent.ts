import { create } from "zustand";
import { persist } from "zustand/middleware";

const MAX_RECENT = 4;

interface AgentChoice {
  agentId: number | null; // null: the first agent
  recent: number[]; // last chosen first: shown first when there are many agents
  choose: (agentId: number) => void;
}

// Which agent the user talks to; kept in this browser. The backend checks that it is
// allowed (shared or the user's own).
export const useAgentChoice = create<AgentChoice>()(
  persist(
    (set) => ({
      agentId: null,
      recent: [],
      choose: (agentId) =>
        set((s) => ({ agentId, recent: [agentId, ...s.recent.filter((id) => id !== agentId)].slice(0, MAX_RECENT) })),
    }),
    { name: "sparq-agent" },
  ),
);
