import express from 'express';
import {
  registerBasic,
  registerSocio,
  crearSolicitud,
  login,
  refreshToken,
  logout,
  forgotPassword,
  resetPassword
} from '../controllers/authController.js';
import { confirmarCambioEmail } from '../controllers/emailCambioController.js';
import { authenticate } from '../middleware/authMiddleware.js';
import {
  loginLimiter,
  registroLimiter,
  recuperacionLimiter
} from '../middleware/rateLimiter.js';
import {
  registerBasicValidator,
  registerSocioValidator,
  loginValidator,
  solicitudSocioValidator
} from '../validators/authValidator.js';
import { handleValidationErrors } from '../middleware/validationMiddleware.js';
import { uploadSolicitudDNI } from '../config/multer.js';
import { borrarSubidasSiFalla } from '../utils/documentos.js';
import { body } from 'express-validator';

const router = express.Router();

// Públicas

router.post(
  '/register/basic',
  registroLimiter,
  registerBasicValidator,
  handleValidationErrors,
  registerBasic
);

router.post(
  '/register/socio',
  registroLimiter,
  registerSocioValidator,
  handleValidationErrors,
  registerSocio
);

// FormData: campos de texto + dni_front (imagen) + dni_back (imagen)
router.post(
  '/solicitud-socio',
  registroLimiter,
  borrarSubidasSiFalla,
  // Multer antes del validador: hasta entonces req.body no tiene los campos
  uploadSolicitudDNI.fields([
    { name: 'dni_front', maxCount: 1 },
    { name: 'dni_back',  maxCount: 1 }
  ]),
  solicitudSocioValidator,
  handleValidationErrors,
  crearSolicitud
);

router.post(
  '/login',
  loginLimiter,
  loginValidator,
  handleValidationErrors,
  login
);

router.post('/refresh-token', refreshToken);

// Recuperar contraseña

router.post(
  '/forgot-password',
  recuperacionLimiter,
  [
    body('email')
      .trim()
      .isEmail().withMessage('Email inválido')
      .toLowerCase()
  ],
  handleValidationErrors,
  forgotPassword
);

router.post(
  '/reset-password',
  recuperacionLimiter,
  [
    body('token')
      .notEmpty().withMessage('Token es requerido'),
    body('newPassword')
      .isLength({ min: 8 }).withMessage('La contraseña debe tener al menos 8 caracteres')
      .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
      .withMessage('La contraseña debe contener mayúscula, minúscula y número')
  ],
  handleValidationErrors,
  resetPassword
);

// Enlace del correo para confirmar un cambio de email (sin sesión)
router.post('/confirmar-email', recuperacionLimiter, confirmarCambioEmail);

// Con sesión

router.post('/logout', authenticate, logout);

export default router;