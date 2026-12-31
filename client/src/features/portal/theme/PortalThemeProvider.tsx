import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { usePortalBranding } from "../api/use-portal-branding";
import { NEUTRAL_BRANDING, type PortalBranding, type PortalTheme } from "../api/portal-branding";
import { loadHeadingFont, loadPortalFonts } from "./portal-fonts";
import { portalThemeVars } from "./portal-theme-vars";
import "./portal-theme.css";

interface PortalThemeValue {
  branding: PortalBranding;
}

const PortalThemeContext = createContext<PortalThemeValue>({ branding: NEUTRAL_BRANDING });

/** Where Radix overlays (dialogs, sheets) should mount so they sit inside the themed wrapper. */
const PortalOverlayContainerContext = createContext<HTMLElement | null>(null);

/**
 * Knows the agency's branding for the portal and loads the portal fonts. It renders
 * no wrapper of its own: screens that use the new look wrap themselves in
 * PortalThemeScope, so legacy pages are untouched and :root is never written to.
 */
export function PortalThemeProvider({ children }: { children: ReactNode }) {
  const { branding } = usePortalBranding();

  useEffect(() => {
    loadPortalFonts();
  }, []);

  // The legacy `brandColor` is never used. An agency's colours and font come only from `branding.theme` (PortalThemeScope).
  const value = useMemo<PortalThemeValue>(() => ({ branding }), [branding]);

  return <PortalThemeContext.Provider value={value}>{children}</PortalThemeContext.Provider>;
}

export function usePortalTheme(): PortalThemeValue {
  return useContext(PortalThemeContext);
}

export function usePortalBrandingValue(): PortalBranding {
  return useContext(PortalThemeContext).branding;
}

/** The element overlays should portal into, or null (Radix then uses document.body). */
export function usePortalOverlayContainer(): HTMLElement | null {
  return useContext(PortalOverlayContainerContext);
}

/**
 * The `.portal-theme` wrapper: redefines the shared tokens for everything inside it and gives Radix overlays a container
 * inside itself so they are themed too. The colours are the design's own unless the agency has saved a theme, whose
 * values are set inline on this element only. `theme` defaults to the provider's agency (pages outside it pass their own).
 */
export function PortalThemeScope({ children, className = "", theme }: { children: ReactNode; className?: string; theme?: PortalTheme | null }) {
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const contextTheme = useContext(PortalThemeContext).branding.theme;
  const active = theme === undefined ? contextTheme : theme;
  const vars = portalThemeVars(active);

  const headingFont = active?.headingFont ?? null;
  useEffect(() => {
    loadHeadingFont(headingFont);
  }, [headingFont]);

  return (
    <div
      ref={setContainer}
      className={`portal-theme min-h-dvh ${className}`}
      style={active ? (vars as CSSProperties) : undefined}
      data-portal-main={vars["--portal-navy"] ? "" : undefined}
      data-portal-button={vars["--portal-amber"] ? "" : undefined}
    >
      <PortalOverlayContainerContext.Provider value={container}>{children}</PortalOverlayContainerContext.Provider>
    </div>
  );
}
