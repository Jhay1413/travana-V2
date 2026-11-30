import { describe, expect, it } from "vitest";
import { staffRouteFor } from "./staff-route";

const base = { location: "/", status: "unauthenticated" as const, isLoading: false, isAuthenticated: false, hasAuthNotice: false };

describe("staffRouteFor", () => {
  it("shows the form on /login once the check says there is no session", () => {
    expect(staffRouteFor({ ...base, location: "/login" })).toBe("login");
    expect(staffRouteFor({ ...base, location: "/login/" })).toBe("login");
  });

  it("waits on /login while the session check is pending, even with a saved user", () => {
    expect(staffRouteFor({ ...base, location: "/login", status: "unknown", isAuthenticated: true })).toBe("loading");
    expect(staffRouteFor({ ...base, location: "/login", status: "unknown", isLoading: true })).toBe("loading");
  });

  it("sends a confirmed session away from /login", () => {
    expect(staffRouteFor({ ...base, location: "/login", status: "authenticated", isAuthenticated: true })).toBe("redirect-home");
  });

  it("shows the marketing home at signed-out /", () => {
    expect(staffRouteFor(base)).toBe("home");
  });

  it("sends signed-out / to /login when a session-ended notice is waiting", () => {
    expect(staffRouteFor({ ...base, hasAuthNotice: true })).toBe("redirect-login");
  });

  it("shows the sign-in form for a signed-out deep link", () => {
    expect(staffRouteFor({ ...base, location: "/clients" })).toBe("login");
    expect(staffRouteFor({ ...base, location: "/clients", hasAuthNotice: true })).toBe("login");
  });

  it("holds on the loading screen while nothing is known", () => {
    expect(staffRouteFor({ ...base, status: "unknown", isLoading: true })).toBe("loading");
    expect(staffRouteFor({ ...base, location: "/clients", status: "unknown", isLoading: true })).toBe("loading");
  });

  it("lets a signed-in user into the app", () => {
    expect(staffRouteFor({ ...base, status: "authenticated", isAuthenticated: true })).toBe("app");
    expect(staffRouteFor({ ...base, location: "/clients", status: "unknown", isAuthenticated: true })).toBe("app");
  });
});
