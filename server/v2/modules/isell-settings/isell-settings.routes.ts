import { Router } from "express";
import { noResponseLog } from "../../middlewares/no-response-log";
import { requireOrgRole } from "../../middlewares/auth/require-org-role";
import { validate } from "../../middlewares/validation.middleware";
import { isellSettingsController as c } from "./isell-settings.controller";
import { isellCredentialsController as cred } from "./isell-credentials.controller";
import { isellTestLoginLimiter } from "./isell-credentials.limiter";
import { isellOwnerCredentialsValidator } from "./isell-settings.validator";

// Mounted at /api/v2/isell-settings behind the staff auth chain. Owner only (org_admin). The mode and the connection are set by
// a Super Admin; the owner may read them and manage the agency's OWN iSell login (write-only: save, remove, Test login).
const router = Router();
router.use(requireOrgRole(["org_admin"]));
router.use(noResponseLog);

router.get("/", c.ownerView);

router.get("/credentials", cred.get);
router.put("/credentials", validate(isellOwnerCredentialsValidator), cred.save);
router.delete("/credentials", cred.remove);
router.post("/test-login", isellTestLoginLimiter, cred.testLogin);

export default router;
