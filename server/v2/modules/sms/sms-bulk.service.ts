import { maskLoginCodes } from '../../utils/mask-login-code';
import { usageService } from '../usage/usage.service';
import { smsRepository } from './sms.repository';
import { attachChargeToMessage, consumeSmsCredit, normalisePhone, sendSms } from './sms.service';

export type BulkSmsRecipient = Awaited<ReturnType<typeof smsRepository.resolveRecipients>>[number];

export interface BulkSmsInput {
  /** null = platform admin without an organisation context: nothing is billed or counted. */
  orgId: string | null;
  userId: string;
  performerName: string | null;
  templateId: string | null;
  templateName: string | null;
  triggerSource: string;
  clients: BulkSmsRecipient[];
  composeBody: (client: BulkSmsRecipient) => Promise<string>;
}

export interface BulkSmsResultRow {
  clientId: string;
  status: 'sent' | 'failed' | 'skipped_optout' | 'skipped_no_phone';
  sid?: string;
  overage?: boolean;
  error?: string;
}

export interface BulkSmsOutcome {
  sent: number;
  skipped: number;
  failed: number;
  results: BulkSmsResultRow[];
}

/**
 * A staff send to many clients, one at a time: opt-in and phone checks, credit consumed, sent, logged in
 * sms_messages (sent, failed or skipped), charge attached. Each text that goes out is counted for the sender.
 */
export async function sendBulkSms(input: BulkSmsInput): Promise<BulkSmsOutcome> {
  const { orgId, userId } = input;
  let sent = 0; let skipped = 0; let failed = 0;
  const results: BulkSmsResultRow[] = [];

  for (const c of input.clients) {
    const body = await input.composeBody(c);
    const phone = normalisePhone(c.phoneNumber);
    const clientName = `${c.firstName ?? ''} ${c.surename ?? ''}`.trim();
    const msgBase = { templateId: input.templateId, templateName: input.templateName, clientId: c.id, clientName, body: maskLoginCodes(body), providerMessageId: null, providerError: null, costCents: null, triggeredBy: userId, triggeredByName: input.performerName, triggerSource: input.triggerSource };

    if (!c.smsOptIn) {
      await smsRepository.createMessage({ ...msgBase, toPhone: phone || c.phoneNumber || '', status: 'skipped_optout' });
      skipped++; results.push({ clientId: c.id, status: 'skipped_optout' }); continue;
    }
    if (!phone) {
      await smsRepository.createMessage({ ...msgBase, toPhone: c.phoneNumber || '', status: 'skipped_no_phone' });
      skipped++; results.push({ clientId: c.id, status: 'skipped_no_phone' }); continue;
    }
    // Credit gate: counts only attempted sends (post opt-in + phone checks).
    // platform_admin without an org context isn't billed against any tenant.
    const credit = orgId ? await consumeSmsCredit(orgId) : { enabled: false, overage: false, chargeId: null };
    try {
      const result = await sendSms({ to: phone, body });
      await usageService.recordUsage({ orgId, metric: 'sms', type: 'manual', source: 'manual', userId, channel: 'sms' });
      const msg = await smsRepository.createMessage({ ...msgBase, toPhone: phone, status: 'sent', providerMessageId: result.sid });
      if (credit.chargeId && msg?.id) await attachChargeToMessage(credit.chargeId, msg.id);
      sent++; results.push({ clientId: c.id, status: 'sent', sid: result.sid, overage: credit.overage });
    } catch (err) {
      const message = (err as { message?: string })?.message;
      const msg = await smsRepository.createMessage({ ...msgBase, toPhone: phone, status: 'failed', providerError: message || String(err) });
      if (credit.chargeId && msg?.id) await attachChargeToMessage(credit.chargeId, msg.id);
      failed++; results.push({ clientId: c.id, status: 'failed', error: message });
    }
  }
  return { sent, skipped, failed, results };
}
