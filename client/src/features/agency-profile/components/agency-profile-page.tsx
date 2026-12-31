import { useRef, useState } from "react";
import { profileCompleteness } from "@shared/agency-profile/completeness";
import type { AgencyImageSlot } from "@shared/agency-profile/agency-profile.contract";
import { requestErrorMessage } from "@/lib/request-error";
import { useAgencyProfile, useDiscardStagedImage, useUpdateAgencyProfile, useUploadBrandImage } from "../api/use-agency-profile";
import { useLeaveGuard } from "../hooks/use-leave-guard";
import { useProfileForm } from "../hooks/use-profile-form";
import { useShopDrafts } from "../hooks/use-shop-drafts";
import { buildPatch, findSaveProblem, IMAGE_SLOT_FIELDS, rebaseDraft, settleUploads, toProfileData, type ProfileFormState } from "../lib/profile-form";
import { fileSummary, IMAGE_SLOTS, MAX_IMAGE_BYTES, TOO_LARGE_MESSAGE } from "../lib/profile-view";
import { findShopProblem } from "../lib/shop-changes";
import type { ProfileTabId, StatusMessage } from "../types";
import { BusinessDetailsTab } from "./business-details-tab";
import { PAGE_FRAME } from "./classes";
import { ContactSocialTab } from "./contact-social-tab";
import { LeaveDialog } from "./leave-dialog";
import { LegalWordingTab } from "./legal-wording-tab";
import { LivePreview } from "./live-preview";
import { LogosColoursTab } from "./logos-colours-tab";
import { ProfileHeader } from "./profile-header";
import { ProfileTabs } from "./profile-tabs";
import { SaveBar } from "./save-bar";
import { ShopsHoursTab } from "./shops-hours-tab";
import { StatusBanner } from "./status-banner";

type SlotNotes = Partial<Record<AgencyImageSlot, string>>;
type SlotWarnings = Partial<Record<AgencyImageSlot, string[]>>;

/** /agency/profile: the agency's logos, colours, business details and shops. */
export function AgencyProfilePage() {
  const query = useAgencyProfile();
  const { saved, draft, dirty, set, reset, applySaved } = useProfileForm(query.data);
  const update = useUpdateAgencyProfile();
  const upload = useUploadBrandImage();
  const discardStaged = useDiscardStagedImage();
  const shops = useShopDrafts();
  const anyDirty = dirty || shops.dirty;
  const leaveGuard = useLeaveGuard(anyDirty);

  const [tab, setTab] = useState<ProfileTabId>("brand");
  const [status, setStatus] = useState<StatusMessage | null>(null);
  const [uploading, setUploading] = useState<ReadonlySet<AgencyImageSlot>>(new Set());
  const [fileNotes, setFileNotes] = useState<SlotNotes>({});
  const [warnings, setWarnings] = useState<SlotWarnings>({});
  /** Uploaded this visit and not yet saved or removed from storage. */
  const staged = useRef<string[]>([]);

  /** The draft as it is now, for reading after a save has been awaited. */
  const latestDraft = useRef(draft);
  latestDraft.current = draft;

  const removeUnused = (savedForm: ProfileFormState, currentDraft: ProfileFormState = savedForm) => {
    const { discard: unused, staged: waiting } = settleUploads(staged.current, savedForm, currentDraft);
    for (const url of unused) discardStaged.mutate(url);
    staged.current = waiting;
  };

  const clearSlotNotes = (slot: AgencyImageSlot) => {
    setFileNotes((prev) => ({ ...prev, [slot]: undefined }));
    setWarnings((prev) => ({ ...prev, [slot]: undefined }));
  };

  const change: typeof set = (key, value) => {
    setStatus(null);
    set(key, value);
  };

  const pickImage = async (slot: AgencyImageSlot, file: File) => {
    if (file.size > MAX_IMAGE_BYTES) {
      setStatus({ kind: "warn", text: TOO_LARGE_MESSAGE });
      return;
    }
    setStatus(null);
    clearSlotNotes(slot);
    setUploading((prev) => new Set(prev).add(slot));
    try {
      const result = await upload.mutateAsync({ slot, file });
      staged.current.push(result.url);
      set(IMAGE_SLOT_FIELDS[slot], result.url);
      setFileNotes((prev) => ({ ...prev, [slot]: fileSummary(file.name, file.size) }));
      setWarnings((prev) => ({ ...prev, [slot]: result.warnings }));
      const label = IMAGE_SLOTS.find((s) => s.slot === slot)?.label ?? "Image";
      setStatus({ kind: "ok", text: `${label} added.` });
    } catch (err) {
      setStatus({ kind: "warn", text: requestErrorMessage(err, "That image couldn't be uploaded. Please try again.") });
    } finally {
      setUploading((prev) => {
        const next = new Set(prev);
        next.delete(slot);
        return next;
      });
    }
  };

  const removeImage = (slot: AgencyImageSlot) => {
    clearSlotNotes(slot);
    change(IMAGE_SLOT_FIELDS[slot], "");
  };

  const save = async () => {
    if (!saved || !draft || !anyDirty) return;
    const patch = dirty ? buildPatch(saved, draft) : null;
    const problem = patch ? findSaveProblem(draft, patch) : null;
    const shopProblem = findShopProblem(shops.changes);
    if (problem || shopProblem) {
      setTab(problem?.tab ?? "places");
      setStatus({ kind: "warn", text: problem?.message ?? shopProblem ?? "" });
      return;
    }
    setStatus(null);
    if (patch) {
      try {
        const result = await update.mutateAsync(patch);
        const next = applySaved(draft, result);
        removeUnused(next, rebaseDraft(draft, latestDraft.current ?? draft, next));
      } catch (err) {
        setStatus({ kind: "warn", text: requestErrorMessage(err, "Your changes couldn't be saved. Please try again.") });
        return;
      }
    }
    const failures = await shops.save();
    if (failures.length > 0) {
      setTab("places");
      const list = failures.map((f) => `${f.title}: ${f.message}`).join("; ");
      setStatus({ kind: "warn", text: `Not saved: ${list}` });
      return;
    }
    setStatus({ kind: "ok", text: "Saved." });
  };

  const discard = () => {
    if (!saved || !anyDirty) return;
    removeUnused(saved);
    reset();
    shops.reset();
    setFileNotes({});
    setWarnings({});
    setStatus({ kind: "ok", text: "Changes discarded." });
  };

  if (!saved || !draft) {
    return (
      <div className={PAGE_FRAME} data-testid="profile-page">
        {query.isError ? (
          <div className="rounded-[18px] border border-[#FECACA] bg-[#FEF2F2] p-6 text-[#B91C1C]" role="alert" data-testid="profile-error">
            {requestErrorMessage(query.error, "Your business profile couldn't be loaded.")}{" "}
            <button type="button" className="cursor-pointer font-semibold underline" onClick={() => void query.refetch()}>
              Try again
            </button>
          </div>
        ) : (
          <p className="py-16 text-center text-[#4B5563]">Loading your business profile...</p>
        )}
      </div>
    );
  }

  const completeness = profileCompleteness(toProfileData(draft));
  const saving = update.isPending || shops.saving;

  return (
    <div className={PAGE_FRAME} data-testid="profile-page">
      <ProfileHeader completeness={completeness} />
      {status ? <StatusBanner status={status} /> : null}
      <ProfileTabs active={tab} tabMissing={completeness.tabMissing} onSelect={setTab} />
      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[1.5_1_600px] flex-col gap-5">
          {tab === "brand" ? (
            <LogosColoursTab
              form={draft}
              uploading={uploading}
              saving={saving}
              fileNotes={fileNotes}
              warnings={warnings}
              onChange={change}
              onPickImage={(slot, file) => void pickImage(slot, file)}
              onRemoveImage={removeImage}
            />
          ) : tab === "details" ? (
            <BusinessDetailsTab form={draft} onChange={change} />
          ) : tab === "contact" ? (
            <ContactSocialTab form={draft} onChange={change} />
          ) : tab === "places" ? (
            <ShopsHoursTab state={shops} />
          ) : (
            <LegalWordingTab form={draft} onChange={change} />
          )}
          <SaveBar dirty={anyDirty} saving={saving} uploading={uploading.size > 0} onSave={() => void save()} onDiscard={discard} />
        </div>
        <LivePreview form={draft} />
      </div>
      <LeaveDialog
        open={leaveGuard.open}
        onStay={leaveGuard.stay}
        onLeave={() => {
          removeUnused(saved);
          leaveGuard.leave();
        }}
      />
    </div>
  );
}
