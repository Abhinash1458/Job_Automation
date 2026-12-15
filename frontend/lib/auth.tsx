"use client";
import { createContext, useContext, useEffect, useState } from "react";
import { api, ApiError, clearToken, getToken, setToken } from "./api";

type User = { id: number; email: string; full_name: string };
type AuthCtx = {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name: string) => Promise<void>;
  logout: () => void;
};

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!getToken()) {
      setLoading(false);
      return;
    }
    api
      .me()
      .then(setUser)
      // Only a rejected token signs you out; a dropped connection shouldn't.
      .catch((e) => { if (e instanceof ApiError && e.status === 401) clearToken(); })
      .finally(() => setLoading(false));
  }, []);

  async function login(email: string, password: string) {
    const res = await api.login(email, password);
    setToken(res.access_token);
    setUser(res.user);
  }
  async function register(email: string, password: string, name: string) {
    const res = await api.register(email, password, name);
    setToken(res.access_token);
    setUser(res.user);
  }
  function logout() {
    clearToken();
    // A full load, so nothing of this user's stays in memory.
    window.location.assign("/dashboard");
  }

  return (
    <Ctx.Provider value={{ user, loading, login, register, logout }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth must be used within AuthProvider");
  return c;
}
