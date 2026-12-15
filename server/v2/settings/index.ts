import { Router } from 'express';
import destinationRoutes from './destination/destination.routes';
import resortRoutes from './resort/resort.routes';
import accommodationRoutes from './accommodation/accommodation.routes';
import boardBasisRoutes from './board-basis/board-basis.routes';
import roomTypeRoutes from './room-type/room-type.routes';
import parkRoutes from './park/park.routes';
import lodgeRoutes from './lodge/lodge.routes';
import cottageRoutes from './cottage/cottage.routes';
import cruiseRoutes from './cruise/cruise.routes';
import accommodationTypeRoutes from './accommodation-type/accommodation-type.routes';
import tourOperatorSettingsRoutes from './tour-operator/tour-operator-settings.routes';
import tagSettingsRoutes from './tag/tag.routes';
import airportRoutes from './airport/airport.routes';
import countryRoutes from './country/country.routes';
import packageTypeRoutes from './package-type/package-type.routes';
import cruiseExtraRoutes from './cruise-extra/cruise-extra.routes';
import cruiseVoyageRoutes from './cruise-voyage/cruise-voyage.routes';
import deletionCodeRoutes from './deletion-code/deletion-code.routes';
import { settingsWriteGuard } from './settings-write-guard';
import catalogueHistoryRoutes from './catalogue-history/catalogue-history.routes';
import { catalogueRecorder } from './catalogue-history/catalogue-history.middleware';

const router = Router();
// Writes need an admin role (plus the everyday quick-adds); reads stay open. See settings-write-guard.ts.
router.use(settingsWriteGuard);
// The change log is read by the Super Admin only (its router checks that itself).
router.use('/changes', catalogueHistoryRoutes);
// Remembers who added / edited / deleted each shared catalogue entry, and from which agency.
router.use(catalogueRecorder);

router.use('/destinations',       destinationRoutes);
router.use('/resorts',            resortRoutes);
router.use('/accommodations',     accommodationRoutes);
router.use('/board-basis',        boardBasisRoutes);
router.use('/room-types',         roomTypeRoutes);
router.use('/parks',              parkRoutes);
router.use('/lodges',             lodgeRoutes);
router.use('/cottages',           cottageRoutes);
router.use('/cruise',             cruiseRoutes);
router.use('/accommodation-types',accommodationTypeRoutes);
router.use('/tour-operators',     tourOperatorSettingsRoutes);
router.use('/tags',               tagSettingsRoutes);
router.use('/airports',           airportRoutes);
router.use('/countries',          countryRoutes);
router.use('/package-types',      packageTypeRoutes);
router.use('/cruise-extras',      cruiseExtraRoutes);
router.use('/cruise-voyages',     cruiseVoyageRoutes);
router.use('/deletion-codes',     deletionCodeRoutes);
export default router;
