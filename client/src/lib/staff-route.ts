import type { AuthStatus } from "@/stores/auth-store";

export const LOGIN_PATH = "/login";
export const FORGOT_PASSWORD_PATH = "/forgot-password";

export type StaffRoute = "loading" | "redirect-home" | "redirect-login" | "home" | "login" | "app";

interface StaffRouteInput {
  location: string;
  /** The confirmed session status (not the optimistic one). */
  status: AuthStatus;
  /** useAuth().isLoading: nothing known and no saved user. */
  isLoading: boolean;
  /** useAuth().isAuthenticated: optimistic, true for a saved user while the check is still pending. */
  isAuthenticated: boolean;
  /** A one-time reason the last session ended (suspended, deactivated) is waiting to be shown. */
  hasAuthNotice: boolean;
}

function withoutTrailingSlash(path: string): string {
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
}

/**
 * What the staff host shows once the public pages have been handled.
 * /login waits for the confirmed status, so a saved user whose session is dead still sees the form.
 * Signed-out "/" is the marketing home, unless a session just ended with a reason to show: that goes to /login.
 * Any other signed-out path is a deep link and shows the sign-in form.
 */
export function staffRouteFor(input: StaffRouteInput): StaffRoute {
  const path = withoutTrailingSlash(input.location);
  if (path === LOGIN_PATH) {
    if (input.status === "authenticated") return "redirect-home";
    if (input.status === "unknown") return "loading";
    return "login";
  }
  if (input.isLoading) return "loading";
  if (!input.isAuthenticated) {
    if (path !== "/") return "login";
    return input.hasAuthNotice ? "redirect-login" : "home";
  }
  return "app";
}
