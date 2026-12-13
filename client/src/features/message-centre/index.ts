export { MessageCentrePage } from "./components/message-centre-page";
export { MESSAGE_CENTRE_PAGE_ROLES, canManageMessages } from "./lib/roles";

// Shared contract, API keys and hooks
export * from "./types";
export { MESSAGE_CENTRE_ENDPOINTS } from "./api/endpoints";
export { messageCentreKeys, useMessageCentreOverview } from "./api/use-overview";

// Automatic messages: what the Integrations page reads and the test send it reuses
export { useAutoMessages, useSendAutoTest } from "./api/use-auto-messages";
export { NOTE_COLOR, TEST_SEND_KEYS, stateNote, type StateNote } from "./lib/auto-messages";
export { apiErrorMessage } from "./lib/api-error";

// Page state a tab can use
export { useDiscardGuard, useRegisterDirty } from "./state/dirty-guard";
export { useTabNavigation } from "./state/tab-navigation";
export { isDirty, sameValue } from "./lib/dirty";
export { counterText, limitText } from "./lib/limited-input";
export { PILL_INFO, pillLabel, type PillStatus } from "./lib/pill-status";

// Primitives
export { Hero } from "./components/hero";
export { TabList, type TabItem } from "./components/tab-list";
export { StatusPill } from "./components/status-pill";
export { Segmented, type SegmentedOption } from "./components/segmented";
export { Chip } from "./components/chip";
export { Switch } from "./components/switch";
export { PhonePreview } from "./components/phone-preview";
export { CharCounter, LimitedInput, LimitedTextarea } from "./components/char-counter";
export { DetailChips } from "./components/detail-chips";
export { DiscardDialog } from "./components/discard-dialog";
export { ListButton } from "./components/list-button";
export { StatusBanner } from "./components/status-banner";
export { ConnectionBanner } from "./components/connection-banner";
export * as messageClasses from "./components/classes";
