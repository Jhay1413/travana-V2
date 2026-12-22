import { Router } from 'express';
import { roomTypeSettingsController } from './room-type.controller';
import { validate } from '../../middlewares/validation.middleware';
import { validateCreateByRole } from '../travel-validator.helpers';
import {
  createRoomTypeQuickAddValidator, createRoomTypeValidator, roomTypeIdValidator, updateRoomTypeValidator,
} from './room-type.validator';

const router = Router();

router.get('/', roomTypeSettingsController.findAll);
router.get('/:id', validate(roomTypeIdValidator), roomTypeSettingsController.findById);
router.post('/', validateCreateByRole(createRoomTypeQuickAddValidator, createRoomTypeValidator), roomTypeSettingsController.create);
router.patch('/:id', validate(updateRoomTypeValidator), roomTypeSettingsController.update);
router.delete('/:id', validate(roomTypeIdValidator), roomTypeSettingsController.remove);

export default router;
