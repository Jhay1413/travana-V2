import type { scraperService } from './scraper.service';

type ImportPageResult = Awaited<ReturnType<typeof scraperService.importFromPage>>;

/**
 * The message and the data of a successful page import, exactly as POST /scrapers/import-page answers it. Shared with
 * the Deal finder import so both endpoints stay byte-identical.
 */
export function buildImportPageResponse(
  result: ImportPageResult,
  options: { audience?: 'agency' | 'no-org' } = {},
): { data: Record<string, unknown>; message: string } {
  // A caller with no agency (a Deal finder) cannot approve specs, so its wording never points at Supplier Scrapers.
  const baseMessage =
    options.audience === 'no-org'
      ? result.created || result.specGenerated || result.specNeedsReview
        ? `Imported deal from ${result.supplierName}. This supplier's page couldn't be read automatically, so please check the fields.`
        : `Imported deal from ${result.supplierName}`
      : result.created
        ? `Created supplier "${result.supplierName}" from this page and generated its extraction spec — approve it in Supplier Scrapers.`
        : result.specRestored
          ? `Reused the saved extraction spec for "${result.supplierName}" — nothing was regenerated.`
          : result.specGenerated
            ? `Learned an extraction spec for "${result.supplierName}" from this page — approve it in Supplier Scrapers.`
            : result.specNeedsReview
              ? `Imported from ${result.supplierName} using an UNAPPROVED extraction spec — check the fields, then approve it in Supplier Scrapers.`
              : `Imported deal from ${result.supplierName}`;
  // Additive: only when the AI fallback filled something, so an import without
  // AI help returns exactly what it always did.
  const aiMessage = result.aiFilled.length ? `${baseMessage.replace(/\.$/, '')}. Some fields were read by AI from the page — check them.` : baseMessage;
  // Additive text only: the service's notes (e.g. why the cruise section is missing), joined onto the message.
  const message = result.notes.reduce((text, note) => `${text.replace(/\.$/, '')}. ${note}`, aiMessage);
  // Same backward-compatible shape as `scrape` above: the quote's fields stay
  // at the top level of `data` (client/src/features/quote/api/use-page-capture-import.ts
  // reads `data` as the quote directly), `validation` is additive.
  //
  // `picks` is ONLY present when the capture carried field-picker picks
  // (input.picked) — see importFromPage/applyPickedFields. It is spread in
  // the same additive way as `validation`: an older client that has never
  // heard of `picks` just ignores the key. The client-side guard that
  // matters is the other direction — use-page-capture-import.ts treats a
  // picker payload that comes back WITHOUT a `picks` key as a hard error,
  // specifically so a future regression here can't silently reproduce the
  // whitelist bug this feature fixes. `applied`/`problems`/`preserved` are
  // reshaped to match SupplierScraperPicksResult (supplier-scraper feature)
  // so the client can render both paths with the same component.
  const data = {
    ...result.quote,
    validation: result.validation,
    ...(result.aiFilled.length ? { aiFilled: result.aiFilled } : {}),
    ...(result.picks
      ? {
          picks: {
            supplierKey: result.supplierKey,
            applied: result.picks.applied,
            problems: result.picks.problems,
            preserved: result.picks.preserved,
            // Reflects the spec's actual review state after the picks
            // were merged (scraperService.importFromPage), not a
            // hardcoded flag — a verified pick never itself flags a spec
            // for review (see applyPickedFields), so this is only true
            // when the OTHER, non-picked part of the spec still does
            // (e.g. an AI spec this same call just generated).
            specNeedsReview: result.specNeedsReview,
          },
        }
      : {}),
  };
  return { data, message };
}
