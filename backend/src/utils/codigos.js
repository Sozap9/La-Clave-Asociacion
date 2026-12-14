import crypto from 'crypto';

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

// Caracteres aleatorios con crypto (Math.random se puede predecir)
const aleatorio = (longitud) =>
  Array.from({ length: longitud }, () => ALFABETO[crypto.randomInt(ALFABETO.length)]).join('');

// Código secreto de la entrada: va en el QR y en el enlace de su imagen
export const generarCodigoAcceso = () =>
  `ACC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;

// Código visible de la reserva: LCV-AAAAMM-XXXXXX
export const generarCodigoReserva = () => {
  const ahora = new Date();
  const mes = String(ahora.getMonth() + 1).padStart(2, '0');
  return `LCV-${ahora.getFullYear()}${mes}-${aleatorio(6)}`;
};

export default { generarCodigoAcceso, generarCodigoReserva };
