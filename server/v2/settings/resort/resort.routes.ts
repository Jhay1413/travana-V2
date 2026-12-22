import { Router } from 'express';
import { resortSettingsController } from './resort.controller';
import { validate } from '../../middlewares/validation.middleware';
import { validateCreateByRole } from '../travel-validator.helpers';
import { createResortQuickAddValidator, createResortValidator, resortIdValidator, updateResortValidator } from './resort.validator';

const router = Router();
router.get('/', resortSettingsController.list);
router.get('/:id', validate(resortIdValidator), resortSettingsController.getById);
router.post('/', validateCreateByRole(createResortQuickAddValidator, createResortValidator), resortSettingsController.create);
router.patch('/:id', validate(updateResortValidator), resortSettingsController.update);
router.delete('/:id', validate(resortIdValidator), resortSettingsController.remove);
export default router;
