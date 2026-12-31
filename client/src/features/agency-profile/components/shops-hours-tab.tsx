import { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { requestErrorMessage } from "@/lib/request-error";
import type { ShopDraftsState } from "../hooks/use-shop-drafts";
import { toShopForm } from "../lib/shop-changes";
import { CARD, CARD_TITLE, FOCUS } from "./classes";
import { ShopCard } from "./shop-card";

export function ShopsHoursTab({ state }: { state: ShopDraftsState }) {
  const { toast } = useToast();
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);

  const confirmRemove = async () => {
    if (!removing) return;
    const { id, name } = removing;
    setRemoving(null);
    try {
      await state.removeShop(id);
      toast({ title: `${name} removed` });
    } catch (err) {
      toast({ title: `${name} couldn't be removed`, description: requestErrorMessage(err, "Please try again."), variant: "destructive" });
    }
  };

  return (
    <section aria-labelledby="profile-shops" className={`${CARD} flex flex-col gap-3.5`}>
      <div>
        <h2 id="profile-shops" className={CARD_TITLE}>Shops and opening hours</h2>
        <p className="m-0 mt-0.5 text-[13px] text-[#4B5563]">Shown on quotes, the Customer Hub and in out-of-hours replies.</p>
      </div>

      {state.loading ? <p className="m-0 text-[13px] text-[#4B5563]">Loading your shops...</p> : null}
      {state.loadError ? (
        <p className="m-0 text-[13px] text-[#B91C1C]" role="alert">
          {state.loadError}{" "}
          <button type="button" className="cursor-pointer font-semibold underline" onClick={state.retry}>
            Try again
          </button>
        </p>
      ) : null}

      {state.shops.map((branch) => (
        <ShopCard
          key={branch.id}
          id={branch.id}
          form={state.drafts.edits[branch.id] ?? toShopForm(branch)}
          archived={!branch.isActive}
          isDefault={branch.isDefault}
          onChange={(form) => state.edit(branch.id, form)}
          onRemove={() => setRemoving({ id: branch.id, name: branch.name })}
        />
      ))}
      {state.drafts.added.map(({ key, form }) => (
        <ShopCard key={key} id={key} form={form} onChange={(next) => state.editNew(key, next)} onRemove={() => state.dropNew(key)} />
      ))}

      <button
        type="button"
        onClick={state.add}
        disabled={state.loading || Boolean(state.loadError)}
        className={`min-h-12 cursor-pointer rounded-[14px] border-[1.5px] border-dashed border-[#F59E0B] bg-[#FFFBF5] font-semibold text-[#B45309] disabled:cursor-default disabled:opacity-50 ${FOCUS}`}
        data-testid="button-add-shop"
      >
        + Add a shop or office
      </button>

      <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent className="max-w-[460px] rounded-[20px] border-[#E3E8EF] p-6 sm:rounded-[20px]" data-testid="profile-remove-shop-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[18px] font-semibold">Remove {removing?.name}?</AlertDialogTitle>
            <AlertDialogDescription className="text-[14px] leading-relaxed text-[#4B5563]">
              This removes it straight away, here and on the Branches page. It can&rsquo;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2.5">
            <AlertDialogCancel className="mt-0 min-h-11 rounded-xl border border-[#E3E8EF] bg-white font-semibold">Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void confirmRemove()}
              className="min-h-11 rounded-xl border-0 bg-[#B91C1C] font-bold text-white hover:bg-[#B91C1C]"
              data-testid="button-confirm-remove-shop"
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
