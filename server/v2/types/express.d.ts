import type { User } from '@shared/schema';

declare global {
  namespace Express {
    interface Request {
      orgId:    string;
      branchId: string | null;
      orgRole:  string;          // primary role (highest-ranked from orgRoles) — back-compat
      orgRoles: string[];        // full union of the user's roles for this org
      branchType: 'shop' | 'homeworker' | null;  // partition of the caller's active branch
      ownsHomeworkerBranch: boolean;              // true only inside their own homeworker branch
      impersonating?: boolean;                    // platform admin acting inside an org (session impersonation)
      /** Set by requireIntegrationToken: the Bearer token that authenticated this machine request (orgId is null for the platform token). */
      integrationToken?: { id: string; orgId: string | null; kind: "isell_check" | "isell_platform" };
      user?: User & { authType?: string; userId?: string; claims?: { sub?: string } };
    }
  }
}

export {};
