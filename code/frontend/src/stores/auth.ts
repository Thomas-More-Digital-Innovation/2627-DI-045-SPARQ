import { create } from "zustand";

/** The logged-in user, as the backend returns it (GET /auth/me). */
export interface User {
  email: string;
  first_name: string;
  last_name: string;
  is_admin: boolean;
}

interface AuthStore {
  user: User | null;
  setUser: (user: User | null) => void;
}

// Not persisted: the HttpOnly session cookie is the source of truth.
export const useAuth = create<AuthStore>()((set) => ({
  user: null,
  setUser: (user) => set({ user }),
}));
