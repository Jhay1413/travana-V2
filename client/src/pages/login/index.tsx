import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { useLocation } from "wouter";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { useLogin } from "@/hooks/mutations";
import { clearAuthNotice, peekAuthNotice } from "@/lib/auth-notice";
import { MARKETING_LINKS, MarketingFooter, MarketingHeader, MarketingLayout, MarketingLink } from "@/features/marketing";
import { emailNotVerifiedTarget } from "@/lib/login-error";
import { FORGOT_PASSWORD_PATH } from "@/lib/staff-route";

const LABEL: CSSProperties = { display: "block", marginBottom: "8px", fontSize: "14px", fontWeight: 600, color: "#1F2937" };
const FIELD: CSSProperties = {
  display: "block",
  width: "100%",
  minHeight: "48px",
  padding: "0 14px",
  borderRadius: "10px",
  border: "1px solid #C9D2DF",
  background: "#FFFFFF",
  color: "#1F2937",
  font: "inherit",
  fontSize: "15px",
  boxSizing: "border-box",
};

/** The staff sign-in page. */
export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const loginMutation = useLogin();
  // Why the last session ended (suspended or deactivated); shown once.
  const [authNotice] = useState(() => peekAuthNotice(typeof window === "undefined" ? null : window.sessionStorage));
  useEffect(() => {
    clearAuthNotice(typeof window === "undefined" ? null : window.sessionStorage);
  }, []);
  const [, setLocation] = useLocation();

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    loginMutation.mutate(
      { email, password },
      {
        onError: (err: unknown) => {
          const target = emailNotVerifiedTarget(err, email);
          if (target) setLocation(target);
        },
      },
    );
  };

  return (
    <MarketingLayout fullHeight>
      <MarketingHeader page="login" />
      <main style={{ flex: 1, background: "#012C5F", color: "#FFFFFF", padding: "64px 0 96px" }}>
        <div className="wrap">
          <div style={{ maxWidth: "440px", margin: "0 auto", background: "#FFFFFF", color: "#1F2937", borderRadius: "20px", padding: "32px" }}>
            <h1 className="h" data-testid="marketing-login-heading" style={{ fontSize: "30px", color: "#012C5F", marginBottom: "24px" }}>
              Sign in
            </h1>
            {authNotice && (
              <p
                role="alert"
                data-testid="text-auth-notice"
                style={{ margin: "0 0 20px", borderRadius: "10px", background: "#FDF0E4", color: "#7A3F12", padding: "10px 14px", fontSize: "14px", fontWeight: 600 }}
              >
                {authNotice}
              </p>
            )}
            <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
              <div>
                <label htmlFor="email" style={LABEL}>
                  Email
                </label>
                <input
                  id="email"
                  type="email"
                  placeholder="you@example.com"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  style={FIELD}
                  data-testid="input-email"
                />
              </div>
              <div>
                <label htmlFor="password" style={LABEL}>
                  Password
                </label>
                <div style={{ position: "relative" }}>
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    style={{ ...FIELD, paddingRight: "48px" }}
                    data-testid="input-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    style={{
                      position: "absolute",
                      right: "12px",
                      top: "50%",
                      transform: "translateY(-50%)",
                      display: "flex",
                      border: 0,
                      background: "transparent",
                      color: "#6B7686",
                      cursor: "pointer",
                      padding: 0,
                    }}
                    data-testid="button-toggle-password"
                  >
                    {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                  </button>
                </div>
              </div>

              {loginMutation.isError && (
                <p data-testid="text-login-error" style={{ margin: 0, color: "#B91C1C", fontSize: "14px" }}>
                  {loginMutation.error?.message || "Invalid email or password"}
                </p>
              )}

              <button
                type="submit"
                className="bo"
                disabled={loginMutation.isPending}
                data-testid="button-login"
                style={{ width: "100%", border: 0, font: "inherit", fontSize: "15px", fontWeight: 700, cursor: "pointer", opacity: loginMutation.isPending ? 0.7 : 1 }}
              >
                {loginMutation.isPending ? <Loader2 size={20} className="animate-spin" /> : "Sign In"}
              </button>
            </form>

            <div style={{ marginTop: "16px", textAlign: "center", fontSize: "14px" }}>
              <a href={FORGOT_PASSWORD_PATH} data-testid="link-forgot-password">
                Forgot your password?
              </a>
            </div>
            <div style={{ marginTop: "12px", textAlign: "center", fontSize: "14px" }}>
              <MarketingLink href={MARKETING_LINKS.startAgency} data-testid="link-start-agency" style={{ fontWeight: 700 }}>
                Start your agency
              </MarketingLink>
            </div>
          </div>
        </div>
      </main>
      <MarketingFooter variant="compact" />
    </MarketingLayout>
  );
}
