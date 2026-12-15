import { ImapFlow } from "imapflow";
import nodemailer from "nodemailer";
import { simpleParser } from "mailparser";
import { emailRepository } from "./email.repository";
import { encrypt, decrypt } from "../../utils/encryption";
import { AppError } from "../../utils/error-handler";
import { sanitizeEmailHtml } from "../../utils/sanitize-email-html";
import type { EmailAccount, EmailAttachment, EmailMessage, EmailMessageFull, MailboxFolder, SendEmailPayload } from "./email.types";
import { activityLogService } from "../activity-log/activity-log.service";

function buildImapClient(account: EmailAccount): ImapFlow {
  return new ImapFlow({
    host: account.imapHost,
    port: account.imapPort,
    secure: account.secure,
    auth: {
      user: account.username,
      pass: decrypt(account.encryptedPassword),
    },
    logger: false,
  });
}

async function withImap<T>(account: EmailAccount, fn: (client: ImapFlow) => Promise<T>): Promise<T> {
  const client = buildImapClient(account);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.logout().catch(() => {});
  }
}

async function loadOwnedAccount(id: string, userId: string): Promise<EmailAccount> {
  const account = await emailRepository.findById(id);
  if (!account || account.userId !== userId) {
    throw new AppError("Email account not found", 404);
  }
  return account;
}

export const emailService = {
  async getSharedAccount(userId: string): Promise<Omit<EmailAccount, "encryptedPassword"> | null> {
    const accounts = await emailRepository.findAllByUserId(userId);
    const first = accounts[0];
    if (!first) return null;
    const { encryptedPassword: _pwd, ...rest } = first;
    return rest;
  },

  async listAccounts(userId: string, actingUserId: string): Promise<Omit<EmailAccount, "encryptedPassword">[]> {
    if (userId !== actingUserId) {
      throw new AppError("You can only list your own email accounts", 403);
    }
    const accounts = await emailRepository.findAllByUserId(userId);
    return accounts.map(({ encryptedPassword: _pwd, ...rest }) => rest);
  },

  async getAccount(id: string, userId: string): Promise<Omit<EmailAccount, "encryptedPassword">> {
    const account = await loadOwnedAccount(id, userId);
    const { encryptedPassword: _pwd, ...rest } = account;
    return rest;
  },

  async createAccount(data: {
    label: string;
    emailAddress: string;
    imapHost: string;
    imapPort: number;
    smtpHost: string;
    smtpPort: number;
    secure: boolean;
    username: string;
    password: string;
  }, actingUserId: string): Promise<Omit<EmailAccount, "encryptedPassword">> {
    const { password, ...rest } = data;
    const encryptedPassword = encrypt(password);
    const account = await emailRepository.create({ ...rest, userId: actingUserId, encryptedPassword });
    const { encryptedPassword: _pwd, ...safeAccount } = account;
    return safeAccount;
  },

  async updateAccount(
    id: string,
    userId: string,
    data: Partial<{
      label: string;
      emailAddress: string;
      imapHost: string;
      imapPort: number;
      smtpHost: string;
      smtpPort: number;
      secure: boolean;
      username: string;
      password: string;
    }>,
    actingUserId: string,
  ): Promise<Omit<EmailAccount, "encryptedPassword">> {
    await loadOwnedAccount(id, userId);

    const { password, ...rest } = data;
    const updateData: Record<string, unknown> = { ...rest };
    if (password) updateData.encryptedPassword = encrypt(password);

    const updated = await emailRepository.update(id, updateData as never);
    if (!updated) throw new AppError("Email account not found", 404);

    const { encryptedPassword: _pwd, ...safeAccount } = updated;
    return safeAccount;
  },

  async deleteAccount(id: string, userId: string): Promise<void> {
    await loadOwnedAccount(id, userId);
    await emailRepository.remove(id);
  },

  async testConnection(id: string, userId: string): Promise<{ success: boolean; message: string }> {
    const account = await loadOwnedAccount(id, userId);

    try {
      await withImap(account, async (client) => {
        await client.mailboxOpen("INBOX");
      });
      return { success: true, message: "Connection successful" };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Connection failed";
      throw new AppError(`IMAP connection failed: ${message}`, 502);
    }
  },

  async listFolders(id: string, userId: string): Promise<MailboxFolder[]> {
    const account = await loadOwnedAccount(id, userId);

    return withImap(account, async (client) => {
      const list = await client.list();
      return list.map((mb) => ({
        path: mb.path,
        name: mb.name,
        delimiter: mb.delimiter ?? "/",
        flags: mb.flags,
      }));
    });
  },

  async fetchMessages(
    id: string,
    userId: string,
    folder = "INBOX",
    page = 1,
    pageSize = 50,
  ): Promise<{ messages: EmailMessage[]; totalCount: number; page: number; pageSize: number; totalPages: number }> {
    const account = await loadOwnedAccount(id, userId);
    const safePage = Math.max(1, Math.floor(page));
    const safePageSize = Math.max(1, Math.min(200, Math.floor(pageSize)));

    return withImap(account, async (client) => {
      const mailbox = await client.mailboxOpen(folder);
      const totalCount = mailbox.exists;
      const totalPages = Math.max(1, Math.ceil(totalCount / safePageSize));
      if (totalCount === 0) {
        return { messages: [], totalCount: 0, page: safePage, pageSize: safePageSize, totalPages: 1 };
      }

      const end = totalCount - (safePage - 1) * safePageSize;
      const start = Math.max(1, end - safePageSize + 1);
      if (end < 1) {
        return { messages: [], totalCount, page: safePage, pageSize: safePageSize, totalPages };
      }
      const range = `${start}:${end}`;

      const messages: EmailMessage[] = [];
      for await (const msg of client.fetch(range, { envelope: true, flags: true })) {
        const envelope = msg.envelope ?? {};
        messages.push({
          uid: msg.uid,
          subject: envelope.subject ?? null,
          from: (envelope.from ?? []).map((a) => ({ name: a.name ?? "", address: a.address ?? "" })),
          to: (envelope.to ?? []).map((a) => ({ name: a.name ?? "", address: a.address ?? "" })),
          date: envelope.date ?? null,
          messageId: envelope.messageId ?? null,
          flags: Array.from(msg.flags ?? []) as unknown as Set<string>,
        });
      }

      return {
        messages: messages.reverse(),
        totalCount,
        page: safePage,
        pageSize: safePageSize,
        totalPages,
      };
    });
  },

  async fetchMessageById(id: string, userId: string, uid: number, folder = "INBOX"): Promise<EmailMessageFull> {
    const account = await loadOwnedAccount(id, userId);

    return withImap(account, async (client) => {
      await client.mailboxOpen(folder);

      let result: EmailMessageFull | null = null;

      for await (const msg of client.fetch({ uid: uid }, { envelope: true, flags: true, source: true }, { uid: true })) {
        const envelope = msg.envelope ?? {};
        const source = msg.source ?? Buffer.alloc(0);

        const parsed = await simpleParser(source);

        const attachments: EmailAttachment[] = (parsed.attachments ?? []).map((att) => ({
          filename: att.filename ?? "attachment",
          contentType: att.contentType ?? "application/octet-stream",
          size: att.size ?? att.content?.length ?? 0,
          content: att.content.toString("base64"),
        }));

        result = {
          uid: msg.uid,
          subject: envelope.subject ?? null,
          from: (envelope.from ?? []).map((a) => ({ name: a.name ?? "", address: a.address ?? "" })),
          to: (envelope.to ?? []).map((a) => ({ name: a.name ?? "", address: a.address ?? "" })),
          date: envelope.date ?? null,
          messageId: envelope.messageId ?? null,
          flags: Array.from(msg.flags ?? []) as unknown as Set<string>,
          html: parsed.html ? sanitizeEmailHtml(parsed.html) : null,
          text: parsed.text || null,
          attachments,
        };
      }

      if (!result) throw new AppError("Message not found", 404);
      return result;
    });
  },

  async sendEmail(id: string, userId: string, payload: SendEmailPayload): Promise<{ messageId: string }> {
    const account = await loadOwnedAccount(id, userId);

    const transporter = nodemailer.createTransport({
      host: account.smtpHost,
      port: account.smtpPort,
      secure: account.smtpPort === 465,
      auth: {
        user: account.username,
        pass: decrypt(account.encryptedPassword),
      },
    });

    try {
      const info = await transporter.sendMail({
        from: `<${account.emailAddress}>`,
        to: Array.isArray(payload.to) ? payload.to.join(", ") : payload.to,
        cc: payload.cc ? (Array.isArray(payload.cc) ? payload.cc.join(", ") : payload.cc) : undefined,
        bcc: payload.bcc ? (Array.isArray(payload.bcc) ? payload.bcc.join(", ") : payload.bcc) : undefined,
        replyTo: payload.replyTo,
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
      });

      const recipients = Array.isArray(payload.to) ? payload.to.length : 1;
      activityLogService.recordFromRequest({ action: "message.send", entityType: "email", summary: "Sent an email", metadata: { channel: "email", recipients } });
      return { messageId: info.messageId };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Send failed";
      throw new AppError(`SMTP send failed: ${message}`, 502);
    }
  },
};
