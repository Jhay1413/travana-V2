import { Router } from 'express';
import { airportController } from './airport.controller';
import { requireAnyOrgRole } from '../../middlewares/auth/require-org-role';
import { validate } from '../../middlewares/validation.middleware';
import { CATALOGUE_ADMIN_ROLES, EVERYDAY_WRITER_ROLES } from '../../settings/settings-write-guard';
import { createCatalogueRecorder } from '../../settings/catalogue-history/catalogue-history.middleware';
import { createAirportSchema, deleteAirportSchema } from './airport.validator';

const router = Router();

// This router writes the same shared airport table as /settings/airports, so it
// follows the same rules: the quote and enquiry forms quick-add an airport (POST,
// everyday staff roles), but removing one is a Super Admin job. Both are recorded in Catalogue changes, by a recorder mounted per route AFTER the role check so a refused request is never recorded.
const recordCatalogue = createCatalogueRecorder('/airports');
router.get('/', airportController.listAirports);
router.get('/most-used-departure', airportController.mostUsedDeparture);
router.post('/', requireAnyOrgRole(EVERYDAY_WRITER_ROLES), validate(createAirportSchema), recordCatalogue, airportController.createAirport);
router.delete('/:id', requireAnyOrgRole(CATALOGUE_ADMIN_ROLES), validate(deleteAirportSchema), recordCatalogue, airportController.deleteAirport);

export default router;
