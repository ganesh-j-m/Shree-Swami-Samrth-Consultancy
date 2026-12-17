import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "./api";

export type Role = "SUPER_ADMIN" | "ADMIN" | "STUDENT" | "COLLEGE";
export interface User {
  id: string; loginId: string; fullName: string | null; role: Role; mustChangePassword: boolean;
  permissions?: string[]; collegeScope?: number[]; student?: { id: string; status: string } | null;
}
interface Ctx {
  user: User | null; loading: boolean;
  login(loginId: string, password: string): Promise<User>;
  logout(): Promise<void>; refresh(): Promise<void>;
  can(permission: string): boolean;
}
const AuthCtx = createContext<Ctx>(null!);
export const useAuth = () => useContext(AuthCtx);
export const homeFor = (role: Role) => (role === "STUDENT" ? "/student" : role === "COLLEGE" ? "/college" : "/admin");

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try { setUser((await api.get("/auth/me")).user); } catch { setUser(null); }
  }, []);

  useEffect(() => {
    refresh().finally(() => setLoading(false));
    const expired = () => setUser(null);
    const pw = () => setUser((u) => (u ? { ...u, mustChangePassword: true } : u));
    window.addEventListener("auth:expired", expired);
    window.addEventListener("auth:password-change", pw);
    return () => { window.removeEventListener("auth:expired", expired); window.removeEventListener("auth:password-change", pw); };
  }, [refresh]);

  const value = useMemo<Ctx>(() => ({
    user, loading, refresh,
    async login(loginId, password) {
      const r = await api.post("/auth/login", { loginId, password });
      setUser(r.user);
      await refresh();
      return r.user;
    },
    async logout() { await api.post("/auth/logout").catch(() => {}); setUser(null); },
    can: (p) => !!user && (user.role === "SUPER_ADMIN" || !!user.permissions?.includes(p) || !!user.permissions?.includes("*")),
  }), [user, loading, refresh]);

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
