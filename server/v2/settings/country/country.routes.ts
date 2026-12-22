import { Router } from 'express';
import { countrySettingsController } from './country.controller';
import { validate } from '../../middlewares/validation.middleware';
import { validateCreateByRole } from '../travel-validator.helpers';
import {
  countryIdValidator, createCountryQuickAddValidator, createCountryValidator, updateCountryValidator,
} from './country.validator';

const router = Router();

router.get('/', countrySettingsController.findAll);
router.get('/:id', validate(countryIdValidator), countrySettingsController.findById);
router.post('/', validateCreateByRole(createCountryQuickAddValidator, createCountryValidator), countrySettingsController.create);
router.patch('/:id', validate(updateCountryValidator), countrySettingsController.update);
router.delete('/:id', validate(countryIdValidator), countrySettingsController.remove);

export default router;
