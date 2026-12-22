import { AppError } from '../../utils/error-handler';
import { organizationSeatRepository } from './organization-seat.repository';
import type { SeatUsage } from './organization.types';

/** The smaller of two limits, where null means unlimited. */
export function effectiveSeatCap(current: number | null, pending: number | null): number | null {
  if (current === null) return pending;
  if (pending === null) return current;
  return Math.min(current, pending);
}

export const organizationSeatService = {
  async getUsage(orgId: string): Promise<SeatUsage> {
    const { limit, activeMembers, pendingInvites } = await organizationSeatRepository.countUsage(orgId);
    const used = activeMembers + pendingInvites;
    return {
      limit,
      activeMembers,
      pendingInvites,
      used,
      available: limit === null ? null : Math.max(limit - used, 0),
    };
  },

  /**
   * 409 when active members + pending invites already fill the plan. No role is exempt.
   * While a downgrade is scheduled the cap is the smaller of the current and the coming plan's limit, so nobody can be
   * invited into a seat that disappears at renewal.
   */
  async assertSeatAvailable(orgId: string): Promise<void> {
    const usage = await this.getUsage(orgId);
    const pendingLimit = await organizationSeatRepository.findPendingSeatLimit(orgId);
    const cap = effectiveSeatCap(usage.limit, pendingLimit);
    if (cap !== null && usage.used >= cap) {
      throw new AppError(
        cap < (usage.limit ?? Infinity)
          ? `All ${cap} seats of your coming plan are in use (the plan change takes effect at renewal)`
          : `All ${cap} seats are in use`,
        409,
      );
    }
  },
};
