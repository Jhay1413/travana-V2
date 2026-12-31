import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { branchKeys, useBranches, useCreateBranch, useDeleteBranch, useUpdateBranch } from "@/features/organization";
import { requestErrorMessage } from "@/lib/request-error";
import { buildShopChanges, EMPTY_SHOP_DRAFTS, newShopForm, type ShopDrafts, type ShopForm } from "../lib/shop-changes";

export interface ShopFailure {
  key: string;
  title: string;
  message: string;
}

/** Shop edits held until the page is saved. Removing a shop is the one thing that happens at once. */
export function useShopDrafts() {
  const queryClient = useQueryClient();
  const query = useBranches();
  const create = useCreateBranch();
  const update = useUpdateBranch();
  const remove = useDeleteBranch();
  const [drafts, setDrafts] = useState<ShopDrafts>(EMPTY_SHOP_DRAFTS);
  const [saving, setSaving] = useState(false);
  const nextNew = useRef(1);

  const shops = (query.data ?? []).filter((b) => b.branchType !== "homeworker");
  const changes = buildShopChanges(shops, drafts);

  const edit = (id: string, form: ShopForm) => setDrafts((prev) => ({ ...prev, edits: { ...prev.edits, [id]: form } }));

  const editNew = (key: string, form: ShopForm) =>
    setDrafts((prev) => ({ ...prev, added: prev.added.map((s) => (s.key === key ? { key, form } : s)) }));

  const add = () => {
    const key = `new-${nextNew.current++}`;
    setDrafts((prev) => ({ ...prev, added: [...prev.added, { key, form: newShopForm() }] }));
  };

  const dropNew = (key: string) => setDrafts((prev) => ({ ...prev, added: prev.added.filter((s) => s.key !== key) }));

  const dropEdit = (id: string) =>
    setDrafts((prev) => {
      const { [id]: _dropped, ...edits } = prev.edits;
      return { ...prev, edits };
    });

  const removeShop = async (id: string) => {
    await remove.mutateAsync(id);
    dropEdit(id);
  };

  /** One branch at a time; a shop that fails stays as typed so it can be saved again. */
  const save = async (): Promise<ShopFailure[]> => {
    setSaving(true);
    const failures: ShopFailure[] = [];
    const updated: { id: string; form: ShopForm }[] = [];
    try {
      for (const change of changes) {
        try {
          if (change.kind === "create") {
            const branch = await create.mutateAsync(change.input);
            // Anything typed while it was being created carries over as an edit of the new branch.
            setDrafts((prev) => {
              const current = prev.added.find((s) => s.key === change.key)?.form;
              return {
                edits: current && current !== change.form ? { ...prev.edits, [branch.id]: current } : prev.edits,
                added: prev.added.filter((s) => s.key !== change.key),
              };
            });
          } else {
            await update.mutateAsync({ id: change.key, input: change.input });
            updated.push({ id: change.key, form: change.form });
          }
        } catch (err) {
          failures.push({ key: change.key, title: change.title, message: requestErrorMessage(err, "It couldn't be saved.") });
        }
      }
      // Wait for the fresh list before letting go of the typed values, so the old ones never flash back.
      if (updated.length > 0) await queryClient.invalidateQueries({ queryKey: branchKeys.list() });
      setDrafts((prev) => {
        const edits = { ...prev.edits };
        for (const { id, form } of updated) {
          if (edits[id] === form) delete edits[id];
        }
        return { ...prev, edits };
      });
    } finally {
      setSaving(false);
    }
    return failures;
  };

  return {
    shops,
    drafts,
    changes,
    dirty: changes.length > 0,
    loading: query.isLoading,
    loadError: query.isError ? requestErrorMessage(query.error, "Your shops couldn't be loaded.") : null,
    retry: () => void query.refetch(),
    saving,
    removing: remove.isPending,
    edit,
    editNew,
    add,
    dropNew,
    removeShop,
    save,
    reset: () => setDrafts(EMPTY_SHOP_DRAFTS),
  };
}

export type ShopDraftsState = ReturnType<typeof useShopDrafts>;
