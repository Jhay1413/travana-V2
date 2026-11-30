/** Where to send someone whose sign-in failed because the email is not verified yet; null for any other error. */
export function emailNotVerifiedTarget(error: unknown, typedEmail: string): string | null {
  if (typeof error !== "object" || error === null) return null;
  const { code, data } = error as { code?: unknown; data?: unknown };
  if (code !== "EMAIL_NOT_VERIFIED") return null;
  let email = typedEmail;
  if (typeof data === "object" && data !== null) {
    const fromServer = (data as { email?: unknown }).email;
    if (typeof fromServer === "string" && fromServer !== "") email = fromServer;
  }
  return `/verify-email?email=${encodeURIComponent(email)}`;
}
