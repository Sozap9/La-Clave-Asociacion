import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

const limite = (windowMs, max, message) => rateLimit({
  windowMs,
  max,
  message: { success: false, message },
  standardHeaders: true,
  legacyHeaders: false
});

// Con sesión cuenta por usuario; sin sesión, por IP
const porUsuarioOIp = (req) =>
  req.user?.id ? `user-${req.user.id}` : ipKeyGenerator(req.ip);

// Login: solo cuentan los intentos fallidos
export const loginLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  message: {
    success: false,
    message: 'Demasiados intentos de inicio de sesión. Inténtalo de nuevo en unos minutos.'
  },
  standardHeaders: true,
  legacyHeaders: false
});

// Solicitud de socio y registros
export const registroLimiter = limite(
  60 * 60 * 1000,
  10,
  'Demasiadas solicitudes desde esta conexión. Inténtalo más tarde.'
);

// Formulario de contacto: cada mensaje es un email a los admins
export const contactoLimiter = limite(
  60 * 60 * 1000,
  5,
  'Has enviado varios mensajes seguidos. Inténtalo de nuevo más tarde.'
);

// Recuperar contraseña y confirmar cambio de email (enlaces del correo)
export const recuperacionLimiter = limite(
  15 * 60 * 1000,
  10,
  'Demasiados intentos. Inténtalo de nuevo en unos minutos.'
);

// Cambio de contraseña y de email con sesión
export const cuentaLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: porUsuarioOIp,
  message: {
    success: false,
    message: 'Demasiados intentos. Inténtalo de nuevo en unos minutos.'
  },
  standardHeaders: true,
  legacyHeaders: false
});

// API general. Las rutas del admin tienen su propio límite (adminLimiter)
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  skip: (req) => req.originalUrl.startsWith('/api/admin'),
  message: {
    success: false,
    message: 'Demasiadas peticiones. Por favor, inténtalo más tarde.'
  },
  standardHeaders: true,
  legacyHeaders: false
});

// Panel del admin, incluido el escaneo de entradas en la puerta
export const adminLimiter = limite(
  15 * 60 * 1000,
  3000,
  'Demasiadas peticiones. Por favor, inténtalo más tarde.'
);

// Operaciones sensibles de usuarios
export const strictLimiter = limite(
  30 * 60 * 1000,
  3,
  'Has excedido el límite de intentos. Por favor, inténtalo más tarde.'
);

// Subidas de archivos
export const uploadLimiter = limite(
  30 * 60 * 1000,
  10,
  'Has excedido el límite de subidas. Por favor, inténtalo más tarde.'
);

// Borrados y cancelaciones del admin
export const adminStrictLimiter = limite(
  60 * 60 * 1000,
  1000,
  'Has excedido el límite de operaciones administrativas. Por favor, inténtalo más tarde.'
);

export default {
  loginLimiter,
  registroLimiter,
  contactoLimiter,
  recuperacionLimiter,
  cuentaLimiter,
  apiLimiter,
  adminLimiter,
  strictLimiter,
  uploadLimiter,
  adminStrictLimiter
};
