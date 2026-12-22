import { Router } from 'express';
import { accommodationSettingsController } from './accommodation.controller';
import { validate } from '../../middlewares/validation.middleware';
import { validateCreateByRole } from '../travel-validator.helpers';
import {
  accommodationIdValidator, createAccommodationQuickAddValidator, createAccommodationValidator, updateAccommodationValidator,
} from './accommodation.validator';

const router = Router();

router.get('/', accommodationSettingsController.findAll);
router.get('/:id', validate(accommodationIdValidator), accommodationSettingsController.findById);
router.post('/', validateCreateByRole(createAccommodationQuickAddValidator, createAccommodationValidator), accommodationSettingsController.create);
router.patch('/:id', validate(updateAccommodationValidator), accommodationSettingsController.update);
router.delete('/:id', validate(accommodationIdValidator), accommodationSettingsController.remove);

export default router;
