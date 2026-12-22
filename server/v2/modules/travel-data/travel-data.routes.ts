import { Router } from 'express';
import { requireAnyOrgRole } from '../../middlewares/auth/require-org-role';
import { validate } from '../../middlewares/validation.middleware';
import { CATALOGUE_ADMIN_ROLES } from '../../settings/settings-write-guard';
import { travelDataController } from './travel-data.controller';
import {
  hotelsValidator, importValidator, placesValidator, resortHotelsValidator, searchValidator, typesValidator, usageValidator,
} from './travel-data.validator';

const router = Router();

// Reads: agency owners and platform admins. Edits live on /settings/<entity> (Super Admin only).
const readers = requireAnyOrgRole(['org_admin', 'platform_admin']);
// Export and import touch the whole shared catalogue: Super Admin only.
const superAdmin = requireAnyOrgRole(CATALOGUE_ADMIN_ROLES);

router.get('/overview', readers, travelDataController.overview);
router.get('/places', readers, validate(placesValidator), travelDataController.places);
router.get('/resorts/:id/hotels', readers, validate(resortHotelsValidator), travelDataController.resortHotels);
router.get('/hotels', readers, validate(hotelsValidator), travelDataController.hotels);
router.get('/search', readers, validate(searchValidator), travelDataController.search);
router.get('/types/:kind', readers, validate(typesValidator), travelDataController.types);
router.get('/usage/:level/:id', readers, validate(usageValidator), travelDataController.usage);
router.get('/export.csv', superAdmin, travelDataController.exportCsv);
router.post('/import', superAdmin, validate(importValidator), travelDataController.importCsv);

export default router;
