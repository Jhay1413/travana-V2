import type { AnchorHTMLAttributes, MouseEvent } from "react";
import { Link, useLocation } from "wouter";
import { scrollToHash, splitHref } from "../lib/marketing-scroll";

type MarketingLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { href: string };

/**
 * An in-app link (no page load). A link to the page we are already on ("/#story" from Home, or the logo on Home)
 * only scrolls, because the router sees no change of path and would otherwise do nothing.
 */
export function MarketingLink({ href, onClick, ...rest }: MarketingLinkProps) {
  const [location] = useLocation();

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented) return;
    const target = splitHref(href);
    if (target.path === location) {
      // Already on this page: the router sees no change, so scroll (to the anchor, or to the top without one).
      event.preventDefault();
      if (target.hash || window.location.hash) window.history.pushState(null, "", href);
      scrollToHash(target.hash);
    }
  };

  return <Link href={href} onClick={handleClick} {...rest} />;
}
