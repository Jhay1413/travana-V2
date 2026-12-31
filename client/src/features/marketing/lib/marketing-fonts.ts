let started = false;

/**
 * Montserrat and Inter (the reference design's families and weights), bundled with the app and downloaded the first
 * time a marketing page mounts, so the CRM never loads them and nothing is asked of Google.
 */
export function loadMarketingFonts(load: () => Promise<unknown> = importMarketingFonts): void {
  if (started) return;
  started = true;
  load().catch(() => {
    started = false;
  });
}

function importMarketingFonts(): Promise<unknown> {
  return Promise.all([
    import("@fontsource/montserrat/500.css"),
    import("@fontsource/montserrat/600.css"),
    import("@fontsource/montserrat/700.css"),
    import("@fontsource/montserrat/800.css"),
    import("@fontsource/inter/400.css"),
    import("@fontsource/inter/500.css"),
    import("@fontsource/inter/600.css"),
    import("@fontsource/inter/700.css"),
  ]);
}
