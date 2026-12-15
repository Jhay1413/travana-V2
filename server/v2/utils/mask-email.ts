/** "jane.smith@example.com" becomes "***@example.com": an address is never shown or stored whole where only a hint is needed. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 0) return "***";
  const domain = email.slice(at + 1).trim().toLowerCase().slice(0, 100);
  return `***@${domain || "unknown"}`;
}
