import { useMemo, useState } from "react";
import { AlertTriangle, Check, CheckCircle2, HelpCircle, Loader2, RotateCcw } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useApproveSupplierSpec, useUpdateSupplierScraper } from "../api/use-supplier-scrapers";
import type { SupplierScraper } from "../types";
import { RepairCandidatesList } from "./RepairCandidatesList";
import { RepairedFieldsList } from "./RepairedFieldsList";

interface FieldRule {
  from?: string;
  jsonPath?: string;
  regex?: string;
  urlSegment?: number;
  transform?: string;
  // Provenance (EXTRACTION_STATUS.md §4.3, the field picker). A rule the human
  // PICKED was derived from a click and verified to reproduce the exact value
  // they confirmed on the real page. A GENERATED rule (the AI path) has only
  // passed shape checks — it has never been proven to produce a correct value
  // on any real page. All optional: a spec built before picker mode shipped
  // carries none of this, and every check below treats that absence as
  // "unknown provenance", not as "generated" — so an older spec renders
  // exactly as it did before this metadata existed.
  origin?: "picked" | "generated" | "ai-repaired";
  verifiedValue?: string;
  strategy?: string;
  pickedAt?: string;
}

// An AI-generated spec is learned from ONE page, so its rules are routinely
// pinned to that deal's own values — a literal board basis, this hotel's name,
// one airport code. Such a rule extracts nothing on the next deal, or worse,
// stamps the first deal's value on every later one. Surfacing the rules that
// look pinned is the whole point of the review step.
function looksOverfitted(rule: FieldRule): boolean {
  const pattern = rule.regex ?? "";
  if (!pattern) return false;
  // A regex with no capture-group wildcard is matching a fixed phrase.
  const hasWildcard = /\[|\\d|\\w|\\s|\.\+|\.\*|\+|\*/.test(pattern);
  const looksLikeProse = /[A-Z][a-z]+\s+[A-Z][a-z]+/.test(pattern);
  return !hasWildcard || (looksLikeProse && !/\|/.test(pattern));
}

interface FlightsSectionInfo {
  startLabel: string;
  endLabel?: string;
  pickedAt?: string;
}

type FlightsSectionKey = "flightsSection" | "flightsOutboundSection" | "flightsReturnSection" | "itinerarySection";

const FLIGHTS_SECTION_ROWS: { key: FlightsSectionKey; title: string }[] = [
  { key: "flightsSection", title: "Flights section" },
  { key: "flightsOutboundSection", title: "Outbound flights section" },
  { key: "flightsReturnSection", title: "Return flights section" },
  { key: "itinerarySection", title: "Itinerary section" },
];

interface SupplierSpecReviewDialogProps {
  scraper: SupplierScraper | null;
  onOpenChange: (open: boolean) => void;
}

export function SupplierSpecReviewDialog({ scraper, onOpenChange }: SupplierSpecReviewDialogProps) {
  const approveMutation = useApproveSupplierSpec();
  const updateMutation = useUpdateSupplierScraper();
  const { toast } = useToast();
  const [showRaw, setShowRaw] = useState(false);

  const config = (scraper?.config ?? {}) as {
    extraction?: { fields?: Record<string, FieldRule>; constants?: Record<string, unknown>; flightsSection?: FlightsSectionInfo; flightsOutboundSection?: FlightsSectionInfo; flightsReturnSection?: FlightsSectionInfo; itinerarySection?: FlightsSectionInfo } & Record<string, unknown>;
    specNeedsReview?: boolean;
  };
  const spec = config.extraction;
  const needsReview = config.specNeedsReview === true;

  const rules = useMemo(() => Object.entries(spec?.fields ?? {}), [spec]);
  // A rule the human picked was already verified against a value they
  // confirmed on the real page — the overfitting heuristic exists to catch
  // rules that were never proven, so a picked rule is exempt from it. Rules
  // with no `origin` at all (every spec generated before picker mode shipped)
  // fall through to the heuristic exactly as before.
  const suspect = useMemo(
    () => rules.filter(([, r]) => r.origin !== "picked" && looksOverfitted(r)).map(([k]) => k),
    [rules],
  );
  // Only render provenance UI when the spec actually carries it — an older
  // spec with none of these keys must look exactly as it did before this
  // metadata existed.
  const hasProvenance = useMemo(() => rules.some(([, r]) => r.origin != null), [rules]);
  const pickedCount = useMemo(() => rules.filter(([, r]) => r.origin === "picked").length, [rules]);
  const generatedCount = useMemo(() => rules.filter(([, r]) => r.origin === "generated").length, [rules]);

  const sectionRows = FLIGHTS_SECTION_ROWS.filter((r) => spec?.[r.key]);

  // The server replaces config.extraction wholesale on update (scraper.service.ts
  // update), so removing the section = sending the spec back without that key.
  const removeFlightsSection = (key: FlightsSectionKey, title: string) => {
    if (!scraper || !spec) return;
    const rest: Record<string, unknown> = { ...spec };
    delete rest[key];
    updateMutation.mutate(
      { id: scraper.id, input: { config: { extraction: rest } } },
      {
        onSuccess: () => toast({ title: `${title} removed`, description: scraper.supplierName }),
        onError: (err: unknown) =>
          toast({
            title: `Could not remove the ${title.toLowerCase()}`,
            description: err instanceof Error ? err.message : "Please try again.",
            variant: "destructive",
          }),
      },
    );
  };

  const submit = (approve: boolean) => {
    if (!scraper) return;
    approveMutation.mutate(
      { id: scraper.id, approve },
      {
        onSuccess: () => {
          toast({
            title: approve ? "Spec approved" : "Sent back for review",
            description: scraper.supplierName,
          });
          onOpenChange(false);
        },
        onError: (err: unknown) =>
          toast({
            title: "Could not update the spec",
            description: err instanceof Error ? err.message : "Please try again.",
            variant: "destructive",
          }),
      },
    );
  };

  return (
    <Dialog open={!!scraper} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-[720px]">
        <DialogHeader>
          <DialogTitle>Extraction spec — {scraper?.supplierName}</DialogTitle>
          <DialogDescription>
            These rules were generated by AI from a single captured page, and decide what every future import from
            this supplier reads. Approving marks them checked; it doesn't change how they run.
          </DialogDescription>
        </DialogHeader>

        {!spec ? (
          <p className="text-sm text-black/60">
            No spec yet — capture a deal page for this supplier and one will be generated.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  needsReview ? "bg-amber-500/15 text-amber-700" : "bg-emerald-500/15 text-emerald-700"
                }`}
              >
                {needsReview ? "Needs review" : "Approved"}
              </span>
              <span className="text-xs text-black/45">{rules.length} field rules</span>
              {hasProvenance && (
                <span className="flex items-center gap-1.5 text-xs text-black/45">
                  <span className="flex items-center gap-1 text-emerald-700">
                    <CheckCircle2 className="h-3 w-3" /> {pickedCount} verified
                  </span>
                  <span className="text-black/25">·</span>
                  <span className="flex items-center gap-1 text-black/50">
                    <HelpCircle className="h-3 w-3" /> {generatedCount} unverified
                  </span>
                </span>
              )}
            </div>

            {suspect.length > 0 && (
              <div className="flex gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div className="text-xs text-black/70">
                  <strong>Check these before approving:</strong> {suspect.join(", ")}.
                  <div className="mt-1 text-black/50">
                    Their patterns look pinned to the one deal the spec was learned from, so they may extract nothing
                    — or the wrong value — on the next deal.
                  </div>
                </div>
              </div>
            )}

            {sectionRows.map(({ key, title }) => {
              const section = spec?.[key];
              if (!section) return null;
              return (
                <div key={key} className="flex items-start justify-between gap-3 rounded-xl border border-black/10 px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-black/70">{title}</div>
                    <div className="text-black/50">
                      Starts at &ldquo;{section.startLabel}&rdquo;
                      {section.endLabel ? <> and ends at &ldquo;{section.endLabel}&rdquo;</> : null}
                      {section.pickedAt && !Number.isNaN(Date.parse(section.pickedAt))
                        ? ` · picked ${new Date(section.pickedAt).toLocaleDateString()}`
                        : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeFlightsSection(key, title)}
                    disabled={updateMutation.isPending}
                    className="shrink-0 rounded-lg border border-black/10 bg-white/70 px-2 py-1 text-[11px] font-medium text-black/60 transition hover:bg-black/5 disabled:opacity-50"
                  >
                    Remove
                  </button>
                </div>
              );
            })}

            <div className="overflow-hidden rounded-xl border border-black/10">
              <div
                className={`grid gap-2 border-b border-black/5 bg-black/[0.02] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-black/50 ${
                  hasProvenance ? "grid-cols-[150px_60px_100px_1fr]" : "grid-cols-[150px_60px_1fr]"
                }`}
              >
                <div>Field</div>
                <div>Source</div>
                {hasProvenance && <div>Verified?</div>}
                <div>Rule</div>
              </div>
              <div className="divide-y divide-black/5">
                {rules.map(([name, rule]) => (
                  <div
                    key={name}
                    className={`grid items-start gap-2 px-3 py-2 text-xs ${
                      hasProvenance ? "grid-cols-[150px_60px_100px_1fr]" : "grid-cols-[150px_60px_1fr]"
                    }`}
                  >
                    <div className={`font-medium ${suspect.includes(name) ? "text-amber-700" : "text-black/70"}`}>
                      {name}
                    </div>
                    <div className="text-black/45">{rule.jsonPath ? "json" : (rule.from ?? "text")}</div>
                    {hasProvenance && (
                      <div>
                        {rule.origin === "picked" && (
                          <span
                            className="flex w-fit items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700"
                            title={
                              rule.pickedAt
                                ? `Picked and verified against a value confirmed on the real page (${new Date(rule.pickedAt).toLocaleString()}).`
                                : "Picked and verified against a value confirmed on the real page."
                            }
                          >
                            <CheckCircle2 className="h-3 w-3" /> Verified
                          </span>
                        )}
                        {rule.origin === "generated" && (
                          <span
                            className="flex w-fit items-center gap-1 rounded-full bg-black/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-black/50"
                            title="AI-generated: only passed shape checks — never proven to produce a correct value on a real page."
                          >
                            <HelpCircle className="h-3 w-3" /> Unverified
                          </span>
                        )}
                        {rule.origin === "ai-repaired" && (
                          <span
                            className="flex w-fit items-center gap-1 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700"
                            title="Promoted automatically from a repair candidate after validation; rolled back automatically if it keeps failing."
                          >
                            <HelpCircle className="h-3 w-3" /> Auto-repaired
                          </span>
                        )}
                        {rule.origin == null && <span className="text-black/25">—</span>}
                      </div>
                    )}
                    <div className="min-w-0 break-all font-mono text-[10px] text-black/60">
                      {rule.jsonPath ?? rule.regex ?? (rule.urlSegment != null ? `segment ${rule.urlSegment}` : "—")}
                      {rule.transform ? <span className="text-black/35"> → {rule.transform}</span> : null}
                      {rule.verifiedValue && (
                        <div className="mt-1 text-black/40">
                          Verified value: <span className="text-black/60">&ldquo;{rule.verifiedValue}&rdquo;</span>
                        </div>
                      )}
                      {rule.strategy && <div className="text-black/35">Strategy: {rule.strategy}</div>}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <RepairedFieldsList config={scraper?.config} />

            <RepairCandidatesList config={scraper?.config} />

            <button
              type="button"
              onClick={() => setShowRaw((v) => !v)}
              className="text-xs font-medium text-black/50 hover:text-black/70"
            >
              {showRaw ? "Hide" : "Show"} raw JSON
            </button>
            {showRaw && (
              <textarea
                readOnly
                value={JSON.stringify(spec, null, 2)}
                onFocus={(e) => e.currentTarget.select()}
                className="h-56 w-full rounded-xl border border-black/10 bg-white/70 p-2 font-mono text-[10px] text-black/60"
              />
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          {spec && !needsReview && (
            <button
              type="button"
              onClick={() => submit(false)}
              disabled={approveMutation.isPending}
              className="flex items-center gap-1.5 rounded-xl border border-black/10 bg-white/70 px-3 py-1.5 text-xs font-medium text-black/60 transition hover:bg-black/5 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Send back for review
            </button>
          )}
          {spec && needsReview && (
            <button
              type="button"
              onClick={() => submit(true)}
              disabled={approveMutation.isPending}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-700 disabled:opacity-50"
            >
              {approveMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              Approve spec
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
