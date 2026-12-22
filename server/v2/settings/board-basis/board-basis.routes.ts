import { Router } from 'express';
import { boardBasisSettingsController } from './board-basis.controller';
import { validate } from '../../middlewares/validation.middleware';
import { validateCreateByRole } from '../travel-validator.helpers';
import {
  boardBasisIdValidator, createBoardBasisQuickAddValidator, createBoardBasisValidator, updateBoardBasisValidator,
} from './board-basis.validator';

const router = Router();

router.get('/', boardBasisSettingsController.findAll);
router.get('/:id', validate(boardBasisIdValidator), boardBasisSettingsController.findById);
router.post('/', validateCreateByRole(createBoardBasisQuickAddValidator, createBoardBasisValidator), boardBasisSettingsController.create);
router.patch('/:id', validate(updateBoardBasisValidator), boardBasisSettingsController.update);
router.delete('/:id', validate(boardBasisIdValidator), boardBasisSettingsController.remove);

export default router;
