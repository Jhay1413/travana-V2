import { useEffect, type CSSProperties, type ReactNode } from "react";
import { useLocation } from "wouter";
import { loadMarketingFonts } from "../lib/marketing-fonts";
import { scrollToHash } from "../lib/marketing-scroll";
import "./marketing.css";

interface MarketingLayoutProps {
  children: ReactNode;
  /** The sign-in page stretches the page to the full screen height. */
  fullHeight?: boolean;
}

const BASE_STYLE: CSSProperties = { fontFamily: "Inter, system-ui, sans-serif", color: "#1F2937", background: "#FFFFFF" };
const FULL_HEIGHT_STYLE: CSSProperties = { ...BASE_STYLE, minHeight: "100vh", display: "flex", flexDirection: "column" };

/**
 * The wrapper every marketing page sits in: scopes the design's styles, loads its fonts, and scrolls to the top
 * (or to the #anchor in the address) whenever the page changes.
 */
export function MarketingLayout({ children, fullHeight = false }: MarketingLayoutProps) {
  const [location] = useLocation();

  useEffect(() => {
    loadMarketingFonts();
  }, []);

  useEffect(() => {
    scrollToHash(window.location.hash);
  }, [location]);

  return (
    <div className="marketing-site" style={fullHeight ? FULL_HEIGHT_STYLE : BASE_STYLE}>
      {children}
    </div>
  );
}
