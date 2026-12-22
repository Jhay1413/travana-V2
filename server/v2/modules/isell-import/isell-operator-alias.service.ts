import { ISELL_IMPORT_ROLES } from "@shared/isell-import/isell-import.contract";
import { ISELL_OPERATOR_ALIAS_LIMITS, ISELL_OPERATOR_ALIAS_ROLES, type IsellOperatorAliasView, type RememberIsellOperatorInput } from "@shared/isell-import/isell-operator-alias.contract";
import { normaliseSupplierKey } from "@shared/isell-import/isell-supplier-name";
import { AppError } from "../../utils/error-handler";
import { hasAnyRole, holdsHomeworkerRole, type OrgRole, type Scope } from "../../utils/scope";
import { activityLogService } from "../activity-log/activity-log.service";
import { tourOperatorLinkService } from "../tour-operator/tour-operator-link.service";
import { isellOperatorAliasRepository, type AliasWithOperator } from "./isell-operator-alias.repository";

// Remembering which of the agency's tour operators an iSell supplier name means. Never creates an operator or a link: only an
// operator the agency already has linked can be remembered, and a remembered one that is later unlinked is simply not used.

const toView = (row: AliasWithOperator): IsellOperatorAliasView => ({ id: row.id, supplierText: row.supplierText, operatorId: row.tourOperatorId, operatorName: row.operatorName, createdAt: row.createdAt.toISOString() });

function assertMayRemember(scope: Scope): void {
  if (!scope.orgId) throw new AppError("Select an organisation first", 400);
  if (holdsHomeworkerRole(scope) || !hasAnyRole(scope.orgRoles, [...ISELL_IMPORT_ROLES])) throw new AppError("You do not have permission to do this", 403);
}

function assertMayManage(scope: Scope, roles: readonly OrgRole[]): void {
  if (!scope.orgId) throw new AppError("Select an organisation first", 400);
  if (holdsHomeworkerRole(scope) || !hasAnyRole(scope.orgRoles, [...roles])) throw new AppError("You do not have permission to do this", 403);
}

export const isellOperatorAliasService = {
  /**
   * The agency's remembered operator for an iSell supplier name: its id, only while that operator is still linked to the agency
   * (otherwise the memory is ignored and the staff pick again). Null when nothing is remembered.
   */
  async resolve(orgId: string, supplierText: string | null): Promise<string | null> {
    const key = normaliseSupplierKey(supplierText);
    if (!key) return null;
    const row = await isellOperatorAliasRepository.findByKey(orgId, key);
    if (!row) return null;
    return (await tourOperatorLinkService.isOperatorLinked(orgId, row.tourOperatorId)) ? row.tourOperatorId : null;
  },

  /** Saves (or replaces) the memory for this supplier name. The operator must be one the agency has linked. */
  async remember(scope: Scope, input: RememberIsellOperatorInput, now: Date = new Date()): Promise<IsellOperatorAliasView[]> {
    assertMayRemember(scope);
    const orgId = scope.orgId;
    const supplierText = input.supplierText.replace(/\s+/g, " ").trim().slice(0, ISELL_OPERATOR_ALIAS_LIMITS.supplierTextMax);
    const supplierKey = normaliseSupplierKey(supplierText);
    if (!supplierKey) throw new AppError("There is no iSell supplier name to remember", 400);
    await tourOperatorLinkService.assertOperatorsLinked({ orgId }, [input.tourOperatorId]);
    const row = await isellOperatorAliasRepository.upsert({ orgId, supplierKey, supplierText, tourOperatorId: input.tourOperatorId, createdBy: scope.userId, now });
    activityLogService.recordEntity(scope, "isell.operator_alias.saved", { type: "isell_operator_alias", id: row.id, label: supplierText }, { summary: `Remembered iSell operator "${supplierText}"` });
    return (await isellOperatorAliasRepository.list(orgId)).map(toView);
  },

  async list(scope: Scope): Promise<IsellOperatorAliasView[]> {
    assertMayManage(scope, ISELL_OPERATOR_ALIAS_ROLES);
    return (await isellOperatorAliasRepository.list(scope.orgId)).map(toView);
  },

  async remove(scope: Scope, id: string): Promise<void> {
    assertMayManage(scope, ["org_admin"]);
    const row = await isellOperatorAliasRepository.remove(scope.orgId, id);
    if (!row) throw new AppError("Remembered operator not found", 404);
    activityLogService.recordEntity(scope, "isell.operator_alias.removed", { type: "isell_operator_alias", id: row.id, label: row.supplierText }, { summary: `Forgot iSell operator "${row.supplierText}"` });
  },
};
