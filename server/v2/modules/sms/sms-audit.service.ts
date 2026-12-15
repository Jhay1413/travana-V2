import { activityLogService } from "../activity-log/activity-log.service";
import type { ActivityContext } from "../activity-log/activity-log.types";

const TEMPLATE_ACTION = "settings.template.change";

/** What the sms controller reports to the activity log: names, counts and channel only, never message text. */
export const smsAuditService = {
  templateCreated(ctx: ActivityContext, row: { id: string; name: string }): void {
    activityLogService.recordEntity(ctx, TEMPLATE_ACTION, { type: "sms-template", id: row.id, label: row.name }, { summary: `Created the text message template ${row.name}` });
  },

  templateEdited(ctx: ActivityContext, row: { id: string; name: string }, changedFields: string[]): void {
    activityLogService.recordEntity(ctx, TEMPLATE_ACTION, { type: "sms-template", id: row.id, label: row.name }, { summary: `Edited the text message template ${row.name}`, metadata: { fields: changedFields } });
  },

  templateDeleted(ctx: ActivityContext, id: string, name: string | null | undefined): void {
    activityLogService.recordEntity(ctx, TEMPLATE_ACTION, { type: "sms-template", id, label: name }, { summary: `Deleted the text message template ${name ?? ""}`.trim() });
  },

  /** One bulk or single send: channel, purpose and counts only. */
  messagesSent(
    ctx: ActivityContext,
    info: { recipients: number; singleClientId: string | null; purpose: string; sent: number; skipped: number; failed: number },
  ): void {
    activityLogService.recordEntity(
      ctx,
      "message.send",
      { type: "sms", id: info.recipients === 1 ? info.singleClientId : null },
      {
        summary: `Sent a text message to ${info.recipients} client${info.recipients === 1 ? "" : "s"}`,
        metadata: { channel: "sms", purpose: info.purpose, recipients: info.recipients, sent: info.sent, skipped: info.skipped, failed: info.failed },
      },
    );
  },
};
