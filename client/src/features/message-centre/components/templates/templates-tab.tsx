import { useMemo, useState } from "react";
import { useDeleteTemplate, useMessageTemplates, useSyncTemplates } from "../../api/use-templates";
import { useMessageCentreOverview } from "../../api/use-overview";
import { apiErrorMessage } from "../../lib/api-error";
import { blockedChangeNote, contentFingerprint } from "../../lib/template-editor";
import { resolveSelection, selectionAfterWrite } from "../../lib/template-list";
import { useDiscardGuard } from "../../state/dirty-guard";
import type { MessageTemplateItem } from "../../types";
import { LINK_BUTTON, NOTE_BOX } from "../classes";
import { ConnectionBanner } from "../connection-banner";
import { Segmented } from "../segmented";
import { StatusBanner } from "../status-banner";
import { DeleteTemplateDialog } from "./delete-template-dialog";
import { TemplateEditor } from "./template-editor";
import { TemplateList } from "./template-list";

type DeleteWhat = "template" | "changes";

const NO_ITEMS: readonly MessageTemplateItem[] = [];

export function TemplatesTab() {
  const overview = useMessageCentreOverview();
  const guard = useDiscardGuard();

  const numbers = useMemo(() => overview.data?.connection.numbers ?? [], [overview.data]);
  const connection = overview.data?.connection.state;

  const [chosenChannel, setChosenChannel] = useState<string | null>(null);
  const channelId = chosenChannel && numbers.some((n) => n.id === chosenChannel) ? chosenChannel : (numbers[0]?.id ?? null);

  const templates = useMessageTemplates(channelId);
  const sync = useSyncTemplates();
  const remove = useDeleteTemplate();

  const items = templates.data?.items ?? NO_ITEMS;
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const current = resolveSelection(items, selectedKey);
  const showingNew = selectedKey === "new" || (!templates.isLoading && items.length === 0);
  const item = showingNew ? null : current;

  const [notice, setNotice] = useState<string | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<DeleteWhat | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const select = (key: string) => {
    if (key === item?.key) return;
    guard(() => {
      setSelectedKey(key);
      setNotice(null);
      setEditorError(null);
    });
  };

  const startNew = () => {
    guard(() => {
      setSelectedKey("new");
      setNotice(null);
      setEditorError(null);
    });
  };

  const pickNumber = (id: string) => {
    if (id === channelId) return;
    guard(() => {
      setChosenChannel(id);
      setSelectedKey(null);
      setNotice(null);
      setEditorError(null);
    });
  };

  const onSync = async () => {
    if (!channelId) return;
    setEditorError(null);
    try {
      await sync.mutateAsync(channelId);
      setNotice("Checked with Meta. The list is up to date.");
    } catch (err) {
      setNotice(null);
      setEditorError(apiErrorMessage(err, "We couldn’t reach Meta just now. Please try again."));
    }
  };

  const blockedChange = blockedChangeNote(item) !== null;

  const confirmDelete = async () => {
    if (!item || !channelId || !deleting) return;
    setDeleteError(null);
    const target =
      deleting === "changes" && item.pendingChange
        ? ({ kind: "draft", draftId: item.pendingChange.draftId } as const)
        : item.liveTemplateId
          ? ({ kind: "live", templateId: item.liveTemplateId, channelId } as const)
          : item.draftId
            ? ({ kind: "draft", draftId: item.draftId } as const)
            : null;
    if (!target) return;
    try {
      await remove.mutateAsync(target);
      setDeleting(null);
      if (deleting === "template") setSelectedKey(null);
      setNotice(deleting === "changes" ? (blockedChange ? "Change abandoned. The current version stays as it is." : "Unsent changes discarded.") : `${item.name} deleted.`);
    } catch (err) {
      setDeleteError(apiErrorMessage(err));
    }
  };

  const deleteText =
    deleting === "changes" && blockedChange
      ? { title: "Abandon this change?", description: "The current version stays live and keeps sending. The new version is removed.", confirm: "Abandon this change" }
      : deleting === "changes"
      ? { title: "Discard these changes?", description: "The approved version stays as it is. Your edits are removed.", confirm: "Discard changes" }
      : item?.liveTemplateId
        ? {
            title: "Delete this template?",
            description: `${item.name} is removed from Meta and can’t be used again. If it is used for a message that sends on its own, you will be told where.`,
            confirm: "Delete template",
          }
        : { title: "Delete this draft?", description: "The draft is removed. Nothing was sent to Meta.", confirm: "Delete draft" };

  const listError = templates.isError ? apiErrorMessage(templates.error, "We couldn’t load your templates.") : null;

  return (
    <div className="flex flex-col gap-[22px]" data-testid="templates-tab">
      {overview.data ? (
        <ConnectionBanner state={overview.data.connection.state} numbers={overview.data.connection.numbers} />
      ) : overview.isError ? (
        <div className={NOTE_BOX} role="alert" data-testid="templates-connection-error">
          We couldn&rsquo;t check your WhatsApp connection.{" "}
          <button type="button" className={LINK_BUTTON} onClick={() => void overview.refetch()} data-testid="templates-connection-retry">
            Try again
          </button>
        </div>
      ) : (
        <div className={NOTE_BOX} role="status" data-testid="templates-connection-loading">
          Checking your WhatsApp connection...
        </div>
      )}

      {numbers.length > 1 ? (
        <div data-testid="templates-number-picker">
          <Segmented
            ariaLabel="WhatsApp number"
            value={channelId ?? ""}
            options={numbers.map((n) => ({ value: n.id, label: n.number ?? n.name }))}
            onChange={pickNumber}
          />
        </div>
      ) : null}

      {notice ? (
        <div data-testid="templates-notice">
          <StatusBanner>{notice}</StatusBanner>
        </div>
      ) : null}

      <div className="flex flex-wrap items-start gap-[22px]">
        <TemplateList
          items={items}
          loading={templates.isLoading && channelId !== null}
          error={listError}
          selectedKey={showingNew ? "new" : (item?.key ?? null)}
          syncing={sync.isPending}
          canSync={channelId !== null}
          onSelect={select}
          onNew={startNew}
          onSync={() => void onSync()}
          onRetry={() => void templates.refetch()}
        />
        {channelId && !templates.isLoading && !templates.isError ? (
          <TemplateEditor
            key={`${channelId}|${contentFingerprint(item)}`}
            item={item}
            items={items}
            channelId={channelId}
            connection={connection}
            error={editorError}
            onError={setEditorError}
            onNotice={setNotice}
            onSaved={(saved) => setSelectedKey((current) => selectionAfterWrite(saved, current))}
            onRequestDelete={(what) => {
              setDeleteError(null);
              setDeleting(what);
            }}
          />
        ) : (
          <div className={`${NOTE_BOX} flex-[2_1_640px]`} data-testid="templates-editor-unavailable">
            {channelId ? "The editor opens as soon as your templates have loaded." : "Connect a WhatsApp number to write templates."}
          </div>
        )}
      </div>

      <DeleteTemplateDialog
        open={deleting !== null && item !== null}
        title={deleteText.title}
        description={deleteText.description}
        confirmLabel={deleteText.confirm}
        busy={remove.isPending}
        error={deleteError}
        onConfirm={() => void confirmDelete()}
        onCancel={() => {
          setDeleting(null);
          setDeleteError(null);
        }}
      />
    </div>
  );
}
