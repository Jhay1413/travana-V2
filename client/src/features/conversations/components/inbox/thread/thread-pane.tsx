import type { ReactNode } from "react";
import type { Conversation, ConversationMessage } from "../../../types";
import { conversationFeatures, type SnoozePresetId } from "../lib";
import { LunaEnquiryBanner } from "./luna-enquiry-banner";
import { shouldShowLunaBanner } from "./luna-banner";
import { CreatedEnquiryBar } from "./created-enquiry-bar";
import { MessageList } from "./message-list";
import { ThreadHeader } from "./thread-header";
import { ThreadToolbar } from "./thread-toolbar";

export interface ThreadPaneProps {
  /** A deep link is still opening: neutral loading state instead of "Pick a conversation". */
  loading?: boolean;
  /** Merged with the optimistic overlay by the owner. */
  conversation: Conversation | null;
  messages: ConversationMessage[];
  isLoadingMessages: boolean;
  /** Older messages exist beyond the loaded ones (portal threads); shows "Load older messages". */
  hasOlderMessages?: boolean;
  onLoadOlderMessages?(): void;
  isLoadingOlderMessages?: boolean;
  typing: boolean | string;
  currentUser: { id: string; name: string } | null;
  staff: { id: string; name: string }[];
  staffLoading?: boolean;
  canTestAi: boolean;
  onAssign(userId: string | null): void;
  onSnooze(presetId: SnoozePresetId): void;
  onUnsnooze(): void;
  onDone(): void;
  onReopen(): void;
  isDone: boolean;
  /** Local-only; the owner implements it. */
  onMarkUnread(): void;
  onOpenClientPane(): void;
  showClientPaneButton: boolean;
  onCreateEnquiry(): void;
  /** True while the AI is drafting an enquiry; disables the menu item. */
  enquiryGenerating?: boolean;
  onCreateTicket(): void;
  clientId: string | null;
  onOpenTestAi(): void;
  /** Enquiry created from this chat this session; shows the green bar above the composer. */
  createdEnquiry?: { title: string; href: string };
  onDismissCreatedEnquiry?(): void;
  /** Luna banner hidden for this conversation this session. */
  lunaDismissed?: boolean;
  onDismissLuna?(): void;
  /** The owner mounts <Composer/> so drafts and attachments stay owner-controlled. */
  composer: ReactNode;
}

const SHELL = "flex min-w-0 flex-1 flex-col rounded-2xl border border-social-border bg-card";

export function ThreadPane({
  loading = false,
  conversation,
  messages,
  isLoadingMessages,
  hasOlderMessages = false,
  onLoadOlderMessages,
  isLoadingOlderMessages = false,
  typing,
  currentUser,
  staff,
  staffLoading,
  canTestAi,
  onAssign,
  onSnooze,
  onUnsnooze,
  onDone,
  onReopen,
  isDone,
  onMarkUnread,
  onOpenClientPane,
  showClientPaneButton,
  onCreateEnquiry,
  enquiryGenerating = false,
  onCreateTicket,
  clientId,
  onOpenTestAi,
  createdEnquiry,
  onDismissCreatedEnquiry,
  lunaDismissed = false,
  onDismissLuna,
  composer,
}: ThreadPaneProps) {
  if (!conversation && loading) {
    return (
      <div className={`${SHELL} items-center justify-center text-center`} data-testid="thread-loading">
        <div className="text-[13px] text-muted-foreground">Opening conversation…</div>
      </div>
    );
  }

  if (!conversation) {
    return (
      <div className={`${SHELL} items-center justify-center text-center`} data-testid="thread-empty">
        <div className="text-[16px] font-semibold">Pick a conversation</div>
        <div className="mt-1 text-[13px] text-muted-foreground">Choose a chat on the left to read it and reply.</div>
      </div>
    );
  }

  return (
    <div className={SHELL} data-testid="thread-pane">
      <ThreadHeader
        conversation={conversation}
        isDone={isDone}
        clientId={clientId}
        canTestAi={canTestAi}
        showClientPaneButton={showClientPaneButton}
        onSnooze={onSnooze}
        onUnsnooze={onUnsnooze}
        onDone={onDone}
        onReopen={onReopen}
        onMarkUnread={onMarkUnread}
        onOpenClientPane={onOpenClientPane}
        onCreateEnquiry={onCreateEnquiry}
        enquiryGenerating={enquiryGenerating}
        onCreateTicket={onCreateTicket}
        onOpenTestAi={onOpenTestAi}
      />
      <ThreadToolbar
        conversation={conversation}
        isDone={isDone}
        currentUser={currentUser}
        staff={staff}
        staffLoading={staffLoading}
        onAssign={onAssign}
      />
      <MessageList
        conversation={conversation}
        messages={messages}
        isLoading={isLoadingMessages}
        typing={typing}
        hasOlder={hasOlderMessages}
        onLoadOlder={onLoadOlderMessages}
        isLoadingOlder={isLoadingOlderMessages}
      />
      {conversationFeatures(conversation).createEnquiryFromChat &&
        shouldShowLunaBanner({
          conversationType: conversation.conversationType,
          clientLinked: !!clientId,
          enquiryCreated: !!createdEnquiry,
          dismissed: lunaDismissed,
        }) && <LunaEnquiryBanner onReview={onCreateEnquiry} onDismiss={() => onDismissLuna?.()} />}
      {createdEnquiry && <CreatedEnquiryBar href={createdEnquiry.href} onDismiss={() => onDismissCreatedEnquiry?.()} />}
      {composer}
    </div>
  );
}
