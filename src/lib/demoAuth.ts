export type AuthUser = { farmerId: number; name: string; mobile: string };
const KEY = "bhoomi_auth";

export function setAuthUser(u: AuthUser) {
  if (typeof window !== "undefined") {
    window.sessionStorage.setItem(KEY, JSON.stringify(u));
    window.localStorage.removeItem(KEY);
    window.dispatchEvent(new Event("bhoomi-auth-updated"));
  }
}
export function getAuthUser(): AuthUser | null {
  if (typeof window === "undefined") return null;
  try {
    const v = window.sessionStorage.getItem(KEY) ?? window.localStorage.getItem(KEY);
    return v ? JSON.parse(v) : null;
  } catch {
    return null;
  }
}
export function clearAuth() {
  if (typeof window !== "undefined") {
    window.sessionStorage.removeItem(KEY);
    localStorage.removeItem(KEY);
    window.sessionStorage.removeItem("bhoomi_session_verified_at");
    window.dispatchEvent(new Event("bhoomi-auth-cleared"));
  }
}
export function isDemoLoggedIn() { return !!getAuthUser()?.farmerId; }

export async function apiLogin(mobile: string, password: string) {
  const res = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mobile, password }) });
  return res.json();
}
