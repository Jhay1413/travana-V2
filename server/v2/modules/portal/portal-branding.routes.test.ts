import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

vi.mock("./portal-branding.repository", () => ({
  portalBrandingRepository: { findActiveBySlug: vi.fn(), findForClient: vi.fn(), findActiveAgentForClient: vi.fn() },
}));
vi.mock("./portal.middleware", () => ({
  portalAuthAllowingPinChange: (req: { portalClient?: unknown }, _res: unknown, next: () => void) => {
    req.portalClient = { clientId: "c1", email: "a@b.com" };
    next();
  },
  isPortalRequest: () => true,
}));

import { portalBrandingRouter } from "./portal-branding.routes";
import { portalBrandingRepository } from "./portal-branding.repository";

const org = {
  name: "Sunny Travel",
  logoUrl: null,
  brandColor: "#1a5fb4",
  settings: {
    branding: { hubThemeEnabled: true },
    profile: { emergencyPhone: "07700 900999", complaintsEmail: "complaints@sunny.example" },
    billing: { vatNumber: "GB123" },
  },
};

let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(portalBrandingRouter);
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => vi.resetAllMocks());

describe("portal branding over HTTP", () => {
  it("GET /branding/:slug never carries the emergency number or complaints email", async () => {
    vi.mocked(portalBrandingRepository.findActiveBySlug).mockResolvedValue(org);
    const res = await fetch(`${base}/branding/sunny`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.theme).toEqual({ main: "#1a5fb4", button: null, text: null, headingFont: null });
    expect(body).not.toHaveProperty("emergencyPhone");
    expect(body).not.toHaveProperty("complaintsEmail");
    expect(JSON.stringify(body)).not.toContain("GB123");
  });

  it("GET /branding (signed in) carries them", async () => {
    vi.mocked(portalBrandingRepository.findForClient).mockResolvedValue({ orgId: "o1", slug: "sunny", org });
    const res = await fetch(`${base}/branding`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ slug: "sunny", emergencyPhone: "07700 900999", complaintsEmail: "complaints@sunny.example" });
  });
});
