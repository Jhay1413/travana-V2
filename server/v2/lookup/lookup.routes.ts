import { Router } from 'express';
import { validate } from '../middlewares/validation.middleware';
import { lookupController } from './lookup.controller';
import { accommodationsValidator, destinationsValidator, idsOnlyValidator, resortsValidator } from './lookup.validator';

const router = Router();

// Pickers for the quote / booking / enquiry forms. Items the Super Admin hid (and everything under a hidden
// country, destination or resort) are left out, unless asked for by ?ids= so a saved value still shows.
router.get('/countries', validate(idsOnlyValidator), lookupController.countries);
router.get('/destinations', validate(destinationsValidator), lookupController.destinations);
router.get('/resorts', validate(resortsValidator), lookupController.resorts);
router.get('/accommodations', validate(accommodationsValidator), lookupController.accommodations);
router.get('/board-basis', validate(idsOnlyValidator), lookupController.boardBasis);
router.get('/parks', lookupController.parks);
router.get('/lodges', lookupController.lodges);
router.get('/package-types', validate(idsOnlyValidator), lookupController.packageTypes);
router.get('/accommodation-types', lookupController.accommodationTypes);
router.get('/cottages', lookupController.cottages);
router.get('/room-types', validate(idsOnlyValidator), lookupController.roomTypes);
router.get('/accommodation-images', lookupController.accommodationImages);
router.get('/lodge-images', lookupController.lodgeImages);
router.get('/cruise-lines', lookupController.cruiseLines);
router.get('/ships', lookupController.ships);
router.get('/cruise-itineraries', lookupController.cruiseItineraries);

export default router;
