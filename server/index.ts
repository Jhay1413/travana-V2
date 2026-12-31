import express, { type Request, Response, NextFunction } from "express";
import { serveStatic } from "./static";
import { createServer } from "http";
import routes from "./routes/index";
import v2Routes from "./v2/routes/index";
import { setupAuth, registerAuthRoutes } from "./v2/middlewares/auth";
import { errorHandler } from "./middlewares/error.middleware";
import quotePublicRoutes from "./v2/modules/quote/quote-public.routes";
import { publicQuoteHeaders } from "./v2/middlewares/public-quote-headers";
import { createRequestLogger } from "./v2/middlewares/request-log";
import { hostApiGate } from "./v2/middlewares/host-routing";
import { portalServiceWorker } from "./v2/middlewares/portal-sw";
import websitePublicRoutes from "./routes/website-public.routes";
import portalRoutes from "./routes/portal.routes";
import { warmPool } from "./v2/config/database";
import { startImageUpscaleWorker } from "./v2/modules/image-upscale/image-upscale.worker";
import { startDepartureSweepScheduler } from "./v2/modules/sms/sms.cron";
import { startQuietHoursReleaseScheduler } from "./v2/modules/auto-messages/quiet-hours/quiet-hours.cron";
import { startScheduledMessageScheduler } from "./v2/modules/auto-messages/scheduled/scheduled-messages.cron";
import { startActivityLogRetentionScheduler } from "./v2/modules/activity-log/activity-log.retention";
import { startIsellCheckRetentionScheduler } from "./v2/modules/isell-check/isell-check.retention";
import { startIsellImportRetentionScheduler } from "./v2/modules/isell-import/isell-import.retention";
import { startIsellCheckDispatchScheduler } from "./v2/modules/isell-check/isell-check.cron";
import { startIsellPlatformWakeScheduler } from "./v2/modules/isell-check/isell-check.platform-wake";
import { startIsellReaderWorker } from "./v2/modules/isell-reader/isell-reader.worker";
import { startBillingReconcileScheduler } from "./v2/modules/billing/billing-reconcile.cron";
import { startUsageAlertScheduler } from "./v2/modules/usage/usage-alert.cron";
import { stripeSetupWarning } from "./v2/config/stripe";
// Registers the out-of-hours automatic message at boot (the inbound hooks import it too; this makes it explicit).
import "./v2/modules/auto-messages/out-of-hours/out-of-hours.register";

const app = express();
const httpServer = createServer(app);

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

app.use(
  express.json({
    limit: "10mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use(express.urlencoded({ extended: false }));

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

app.use(createRequestLogger((line) => log(line)));

(async () => {
  // Two-host set-up (PORTAL_BASE_URL): on the portal host only the portal and public-quote APIs are answered. A no-op
  // when the setting is unset. The page redirects live in front of the SPA fallback (static.ts / vite.ts).
  app.use(hostApiGate);

  // The page itself is never cached or indexed and does not leak its address in Referer (the router sets the same for the API).
  app.use("/view-quote", publicQuoteHeaders);
  app.use("/api/public/quote", quotePublicRoutes);
  app.use("/api/public/website", websitePublicRoutes);
  app.use("/api/portal", portalRoutes);

  // Facebook webhook & callback must be public (Facebook calls these directly)
  const { Router } = await import("express");
  const { facebookController } = await import("./controllers/facebook.controller");
  const fbPublicRouter = Router();
  fbPublicRouter.get("/webhook", facebookController.verifyWebhook);
  fbPublicRouter.post("/webhook", facebookController.receiveWebhook);
  fbPublicRouter.get("/callback", facebookController.callback);
  app.use("/api/facebook", fbPublicRouter);

  await setupAuth(app);
  registerAuthRoutes(app);

  // v2 routes mounted under /api/v2/* (parallel to v1 at /api/*)
  app.use("/api/v2", v2Routes);

  app.use("/api", routes);

  // Every real API router is mounted above: an unknown /api path is a JSON 404, never the app's HTML page (the static / Vite
  // catch-all below would answer 200 with index.html, which hides a wrong method or address from API clients).
  app.use("/api", (_req, res) => {
    res.status(404).json({ success: false, message: "Not found" });
  });

  const path = await import("path");
  app.use("/avatars", express.static(path.default.join(process.cwd(), "public", "avatars")));
  app.use("/uploads", express.static(path.default.join(process.cwd(), "public", "uploads")));
  app.use("/mockup-previews", express.static(path.default.join(process.cwd(), "public", "mockup-previews")));
  app.get(/^\/mockup-previews\/sandbox(\/.*)?$/, (_req, res) => {
    res.sendFile(path.default.join(process.cwd(), "public", "mockup-previews", "sandbox", "index.html"));
  });
  // Travana has no OAuth server. MCP clients (Grok, Cursor) probe these discovery addresses before connecting; a JSON 404
  // tells them to use the Bearer token header instead of getting the app's HTML page and failing the sign-in.
  app.get(/^\/\.well-known\/(oauth-authorization-server|oauth-protected-resource|openid-configuration)(\/.*)?$/, (_req, res) => {
    res.status(404).json({ error: "not_found", message: "No OAuth here: send Authorization: Bearer <token>." });
  });
  app.get("/privacy-policy", (_req, res) => res.sendFile(path.default.join(process.cwd(), "public", "privacy-policy.html")));
  app.get("/data-deletion", (_req, res) => res.sendFile(path.default.join(process.cwd(), "public", "privacy-policy.html")));

  app.use(errorHandler);

  if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  } else {
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }

  const port = parseInt(process.env.PORT || "5000", 10);
  httpServer.listen(
    {
      port,
      host: "0.0.0.0",
      // SO_REUSEPORT is not supported on Windows (listen throws ENOTSUP).
      // Keep it on for prod/Replit; disable on win32 for local dev.
      reusePort: process.platform !== "win32",
    },
    () => {
      log(`serving on port ${port}`);

      // Open the first DB connections one at a time now, so the first page load
      // does not have to open a dozen in parallel (see v2/config/database.ts).
      void warmPool();

      // Fail upscale jobs a dead process left mid-run and re-queue the unstarted ones.
      startImageUpscaleWorker();

      // 09:00 UK departure reminder texts. OFF unless SMS_DEPARTURE_SWEEP_ENABLED=true (it texts real clients).
      startDepartureSweepScheduler(process.env, log);

      // 08:00 UK release of messages held overnight by quiet hours (nothing is ever held unless an agency switched them on).
      startQuietHoursReleaseScheduler(log);
      // 09:00 UK quote follow-up / welcome home / birthday messages. Scheduled in production only; each agency's switches on the Messages page decide what is sent.
      startScheduledMessageScheduler(process.env, log);

      // 03:30 UK daily purge of activity-log rows older than the retention window (7 days).
      startActivityLogRetentionScheduler(log);

      // 03:45 UK daily purge of iSell booking checks older than 24 months.
      startIsellCheckRetentionScheduler(log);

      // 03:50 UK daily clearing of expired "New booking from HAY" check data (the 7-day encrypted hold).
      startIsellImportRetentionScheduler(log);

      // 07:00 UK daily iSell booking checks: records which bookings are due, tells each agency's Grok routine. OFF unless ISELL_CHECK_CRON_ENABLED=true.
      startIsellCheckDispatchScheduler(process.env, log);
      startIsellPlatformWakeScheduler(process.env, log);
      // Every 2 minutes: Travana's own iSell reader works through the open check requests. OFF unless ISELL_READER_ENABLED=true.
      startIsellReaderWorker(process.env, log);

      // 02:15 UK nightly Stripe reconcile (missed webhooks, stuck events). OFF unless BILLING_RECONCILE_CRON_ENABLED=true.
      startBillingReconcileScheduler(process.env, log);
      // Hourly at :05 UK: emails agency owners at 80% of / over a monthly allowance. OFF unless USAGE_ALERTS_CRON_ENABLED=true.
      startUsageAlertScheduler(process.env, log);
      const stripeWarning = stripeSetupWarning();
      if (stripeWarning) console.warn(stripeWarning);
    },
  );
})();
