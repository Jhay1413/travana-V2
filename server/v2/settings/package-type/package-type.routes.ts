import { Router } from 'express';
import { packageTypeSettingsController } from './package-type.controller';
import { validate } from '../../middlewares/validation.middleware';
import {
  createPackageTypeValidator, packageTypeIdValidator, updatePackageTypeValidator,
} from './package-type.validator';

const router = Router();

router.get('/', packageTypeSettingsController.findAll);
router.get('/:id', validate(packageTypeIdValidator), packageTypeSettingsController.findById);
router.post('/', validate(createPackageTypeValidator), packageTypeSettingsController.create);
router.patch('/:id', validate(updatePackageTypeValidator), packageTypeSettingsController.update);
router.delete('/:id', validate(packageTypeIdValidator), packageTypeSettingsController.remove);

export default router;
