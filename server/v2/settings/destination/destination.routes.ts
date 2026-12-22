import { Router } from 'express';
import { destinationSettingsController } from './destination.controller';
import { validate } from '../../middlewares/validation.middleware';
import { validateCreateByRole } from '../travel-validator.helpers';
import {
  createDestinationQuickAddValidator, createDestinationValidator, destinationIdValidator, updateDestinationValidator,
} from './destination.validator';

const router = Router();

router.get('/', destinationSettingsController.list);
router.get('/:id', validate(destinationIdValidator), destinationSettingsController.getById);
router.post('/', validateCreateByRole(createDestinationQuickAddValidator, createDestinationValidator), destinationSettingsController.create);
router.patch('/:id', validate(updateDestinationValidator), destinationSettingsController.update);
router.delete('/:id', validate(destinationIdValidator), destinationSettingsController.remove);

export default router;
