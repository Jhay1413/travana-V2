import { useEffect } from "react";
import { useAgency } from "@/hooks/use-agency";
import { useHasOrg } from "@/hooks/use-has-org";
import { formatHsl, hexToHslParts, pickForegroundHsl } from "@/lib/color";

export function BrandingApplier() {
  const { agency } = useAgency();
  // A user with no agency (a deal finder) keeps the default theme; there is no brand colour to apply.
  const hasOrg = useHasOrg();
  useEffect(() => {
    const root = document.documentElement;
    const vars = [
      "--primary",
      "--ring",
      "--sidebar-primary",
      "--sidebar-ring",
    ];
    const fgVars = ["--primary-foreground", "--sidebar-primary-foreground"];
    if (!hasOrg) {
      // Clear what a previous agency session in this tab left behind.
      root.style.removeProperty("--agency-brand");
      vars.forEach((v) => root.style.removeProperty(v));
      fgVars.forEach((v) => root.style.removeProperty(v));
      return;
    }
    root.style.setProperty("--agency-brand", agency.brandColor);

    const parts = hexToHslParts(agency.brandColor);

    if (!parts) {
      vars.forEach((v) => root.style.removeProperty(v));
      fgVars.forEach((v) => root.style.removeProperty(v));
      return;
    }

    const value = formatHsl(parts.h, parts.s, parts.l);
    vars.forEach((v) => root.style.setProperty(v, value));
    const fg = pickForegroundHsl(parts.l);
    fgVars.forEach((v) => root.style.setProperty(v, fg));
  }, [agency.brandColor, hasOrg]);
  return null;
}
