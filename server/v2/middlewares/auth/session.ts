import * as client from "openid-client";
import { Strategy, type VerifyFunction } from "openid-client/passport";

import passport from "passport";
import session from "express-session";
import type { Express, RequestHandler } from "express";
import memoize from "memoizee";
import connectPg from "connect-pg-simple";
import { authStorage } from "./storage";
import { sessionDb } from "../../config/session-database";
import { resolveAccountBlock } from "./resolve-account-block";
import { getUserId } from "../../utils/get-user-id";
import { activityLogService } from "../../modules/activity-log/activity-log.service";
import { requestInfoOf } from "../../modules/activity-log/activity-log.request-context";

const getOidcConfig = memoize(
  async () => {
    return await client.discovery(
      new URL(process.env.ISSUER_URL ?? "https://replit.com/oidc"),
      process.env.REPL_ID!
    );
  },
  { maxAge: 3600 * 1000 }
);

export function getSession() {
  const sessionTtl = 7 * 24 * 60 * 60 * 1000; // 1 week
  const pgStore = connectPg(session);
  const sessionStore = new pgStore({
    pool: sessionDb,
    createTableIfMissing: false,
    ttl: sessionTtl,
    tableName: "sessions",
  });
  return session({
    secret: process.env.SESSION_SECRET!,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      // `secure` requires HTTPS; over plain http://localhost the browser would
      // drop the cookie and the session wouldn't persist. Enable only in prod.
      secure: process.env.NODE_ENV === "production",
      maxAge: sessionTtl,
    },
  });
}

function updateUserSession(
  user: any,
  tokens: client.TokenEndpointResponse & client.TokenEndpointResponseHelpers
) {
  user.claims = tokens.claims();
  user.access_token = tokens.access_token;
  user.refresh_token = tokens.refresh_token;
  user.expires_at = user.claims?.exp;
}

async function upsertUser(claims: any) {
  // returns the stored user so the caller can check the account's standing
  const firstName = claims["first_name"] || "";
  const lastName = claims["last_name"] || "";
  const name = [firstName, lastName].filter(Boolean).join(" ") || claims["email"] || "User";

  return authStorage.upsertUser({
    id: claims["sub"],
    name,
    email: claims["email"] || "",
    firstName: firstName || "",
    lastName: lastName || "",
    phoneNumber: "",
    image: claims["profile_image_url"] || null,
    role: "Agent",
  });
}

/** OIDC verify step: upserts the user, then refuses deactivated or suspended accounts. */
export async function verifyOidcLogin(
  tokens: client.TokenEndpointResponse & client.TokenEndpointResponseHelpers,
  verified: passport.AuthenticateCallback,
): Promise<void> {
  const user = {};
  updateUserSession(user, tokens);
  const stored = await upsertUser(tokens.claims());
  if (await resolveAccountBlock(stored, false)) {
    verified(null, false);
    return;
  }
  verified(null, user);
}

export async function setupAuth(app: Express) {
  app.set("trust proxy", 1);
  app.use(getSession());
  app.use(passport.initialize());
  app.use(passport.session());

  passport.serializeUser((user: Express.User, cb) => cb(null, user));
  passport.deserializeUser((user: Express.User, cb) => cb(null, user));

  // Replit OIDC is optional — only wired up when REPL_ID is configured (e.g. on
  // Replit). For local dev without REPL_ID the app still runs and supports
  // email/password auth; the OIDC login/callback routes are simply skipped.
  let config: Awaited<ReturnType<typeof getOidcConfig>> | undefined;
  if (process.env.REPL_ID) {
    config = await getOidcConfig();

    const verify: VerifyFunction = verifyOidcLogin;

    // Keep track of registered strategies
    const registeredStrategies = new Set<string>();

    // Helper function to ensure strategy exists for a domain
    const ensureStrategy = (domain: string) => {
      const strategyName = `replitauth:${domain}`;
      if (!registeredStrategies.has(strategyName)) {
        const strategy = new Strategy(
          {
            name: strategyName,
            config: config!,
            scope: "openid email profile offline_access",
            callbackURL: `https://${domain}/api/callback`,
          },
          verify
        );
        passport.use(strategy);
        registeredStrategies.add(strategyName);
      }
    };

    app.get("/api/login", (req, res, next) => {
      ensureStrategy(req.hostname);
      passport.authenticate(`replitauth:${req.hostname}`, {
        prompt: "login consent",
        scope: ["openid", "email", "profile", "offline_access"],
      })(req, res, next);
    });

    app.get("/api/callback", (req, res, next) => {
      ensureStrategy(req.hostname);
      passport.authenticate(`replitauth:${req.hostname}`, {
        successReturnToOrRedirect: "/",
        failureRedirect: "/api/login",
      })(req, res, next);
    });
  } else {
    console.warn("[auth] REPL_ID not set — Replit OIDC disabled; email/password auth only.");
  }

  app.get("/api/logout", (req, res, next) => {
    const user = req.user as { authType?: string } | undefined;
    const isOidcUser = !!user && user.authType !== "password";
    // Activity log: who signed out (read before the session goes). Fire-and-forget, never blocks the redirect.
    const signedOutUserId = getUserId(req);
    if (signedOutUserId) void activityLogService.recordSignOut(signedOutUserId, requestInfoOf(req));
    const host = req.headers.host ?? req.hostname;
    const homeUrl = `${req.protocol}://${host}/`;

    req.logout((logoutErr) => {
      if (logoutErr) return next(logoutErr);
      req.session.destroy((destroyErr) => {
        if (destroyErr) return next(destroyErr);
        res.clearCookie("connect.sid");
        if (isOidcUser && config) {
          return res.redirect(
            client.buildEndSessionUrl(config, {
              client_id: process.env.REPL_ID!,
              post_logout_redirect_uri: homeUrl,
            }).href
          );
        }
        return res.redirect(homeUrl);
      });
    });
  });
}

export const isAuthenticated: RequestHandler = async (req, res, next) => {
  const user = req.user as any;

  if (!req.isAuthenticated() || !user) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  if (user.authType === "password") {
    return next();
  }

  if (!user.expires_at) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  const now = Math.floor(Date.now() / 1000);
  if (now <= user.expires_at) {
    return next();
  }

  const refreshToken = user.refresh_token;
  if (!refreshToken) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }

  try {
    const config = await getOidcConfig();
    const tokenResponse = await client.refreshTokenGrant(config, refreshToken);
    updateUserSession(user, tokenResponse);
    return next();
  } catch (error) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
};
