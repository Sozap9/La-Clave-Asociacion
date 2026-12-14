import express from 'express';
import {
  createBooking,
  getMyBookings,
  getBooking,
  cancelBooking,
  getMyBookingStats,
  retryBookingPayment,
  getBookingQRImage,
  getMiDescuento,
  getMiListaEspera,
  salirListaEspera
} from '../controllers/bookingController.js';
import { solicitarReembolso } from '../controllers/reembolsoController.js';
import { authenticate } from '../middleware/authMiddleware.js';
import { isSocio } from '../middleware/roleMiddleware.js';
import { body, param } from 'express-validator';
import {
  createBookingValidator,
  bookingIdValidator,
  cancelBookingValidator
} from '../validators/bookingValidator.js';
import { handleValidationErrors } from '../middleware/validationMiddleware.js';

const router = express.Router();

// Imagen del QR para los emails: sin sesión, la protege el codigo_acceso de la URL
router.get('/qr/:id/:codigo.png', getBookingQRImage);

// Desde aquí, todo requiere sesión
router.use(authenticate);

// Reservas del propio socio

router.post(
  '/',
  isSocio,
  createBookingValidator,
  handleValidationErrors,
  createBooking
);

router.get('/me', isSocio, getMyBookings);

router.get('/me/stats', isSocio, getMyBookingStats);

// Lista de espera del socio
router.get('/lista-espera/me', isSocio, getMiListaEspera);

router.delete(
  '/lista-espera/:eventId',
  isSocio,
  param('eventId').isInt({ min: 1 }).withMessage('ID de evento no válido').toInt(),
  handleValidationErrors,
  salirListaEspera
);

// Precio especial que un admin le haya enviado al socio para ese evento
router.get(
  '/descuento/:eventId',
  isSocio,
  param('eventId').isInt({ min: 1 }).withMessage('ID de evento no válido').toInt(),
  handleValidationErrors,
  getMiDescuento
);

router.get(
  '/:id',
  isSocio,
  bookingIdValidator,
  handleValidationErrors,
  getBooking
);

router.post(
  '/:id/pagar',
  isSocio,
  bookingIdValidator,
  handleValidationErrors,
  retryBookingPayment
);

// Pedir la devolución de una entrada pagada (la acepta o rechaza un admin)
router.post(
  '/:id/reembolso',
  isSocio,
  bookingIdValidator,
  body('motivo')
    .optional({ nullable: true, checkFalsy: true })
    .trim()
    .isLength({ max: 500 }).withMessage('El motivo no puede superar 500 caracteres'),
  handleValidationErrors,
  solicitarReembolso
);

router.delete(
  '/:id',
  isSocio,
  cancelBookingValidator,
  handleValidationErrors,
  cancelBooking
);

// Las rutas de reservas del admin están en adminRoutes.js

export default router;