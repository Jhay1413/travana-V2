import { AppError } from '../../utils/error-handler';
import { platformAdminRepository } from './platform-admin.repository';
import { botConfigService, type BotStatus } from '../bot-config/bot-config.service';
import type { BotConfigInput } from '../bot-config/bot-config.repository';
import { knowledgeBaseService } from '../knowledge-base/knowledge-base.service';
import type { KbCreateInput, KbUpdateInput } from '../knowledge-base/knowledge-base.repository';
import type { OrgKnowledgeBase } from '@shared/schema';

/**
 * The AI Assistant (bot persona, rules, auto-reply, knowledge base) is edited by the Super Admin only,
 * per agency. These wrap the existing bot-config / knowledge-base services with an explicit org id
 * (never the caller's scope) after checking that the organisation exists.
 */
async function assertOrgExists(orgId: string): Promise<void> {
  if (!(await platformAdminRepository.orgExists(orgId))) throw new AppError('Organization not found', 404);
}

export const platformAdminAiService = {
  async getBotConfig(orgId: string): Promise<BotStatus> {
    await assertOrgExists(orgId);
    return botConfigService.getStatus(orgId);
  },

  async updateBotConfig(orgId: string, data: BotConfigInput, userId: string | null): Promise<BotStatus> {
    await assertOrgExists(orgId);
    return botConfigService.update(orgId, data, userId);
  },

  async enableBot(orgId: string, mode: string | undefined): Promise<BotStatus> {
    await assertOrgExists(orgId);
    return botConfigService.enable(orgId, mode);
  },

  async disableBot(orgId: string): Promise<BotStatus> {
    await assertOrgExists(orgId);
    return botConfigService.disable(orgId);
  },

  async setBotMode(orgId: string, mode: string): Promise<BotStatus> {
    await assertOrgExists(orgId);
    return botConfigService.setMode(orgId, mode);
  },

  async listKnowledge(orgId: string): Promise<OrgKnowledgeBase[]> {
    await assertOrgExists(orgId);
    return knowledgeBaseService.list(orgId);
  },

  async createKnowledge(orgId: string, data: KbCreateInput, userId: string | null): Promise<OrgKnowledgeBase> {
    await assertOrgExists(orgId);
    return knowledgeBaseService.create(orgId, data, userId);
  },

  async updateKnowledge(orgId: string, entryId: string, data: KbUpdateInput): Promise<OrgKnowledgeBase> {
    await assertOrgExists(orgId);
    return knowledgeBaseService.update(orgId, entryId, data);
  },

  async removeKnowledge(orgId: string, entryId: string): Promise<void> {
    await assertOrgExists(orgId);
    return knowledgeBaseService.remove(orgId, entryId);
  },
};
