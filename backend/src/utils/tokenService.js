import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRE = process.env.JWT_EXPIRE || '30d';
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET;
const JWT_REFRESH_EXPIRE = process.env.JWT_REFRESH_EXPIRE || '30d';

// Token de acceso
export const generateAccessToken = (payload) => {
  const tokenPayload = {
    id: payload.id,
    email: payload.email,
    role: payload.role,
    tv: payload.tv || 0
  };
  
  return jwt.sign(tokenPayload, JWT_SECRET, {
    expiresIn: JWT_EXPIRE,
    issuer: 'la-clave-api'
  });
};

// Refresh token
export const generateRefreshToken = (payload) => {
  return jwt.sign(payload, JWT_REFRESH_SECRET, {
    expiresIn: JWT_REFRESH_EXPIRE,
    issuer: 'la-clave-api'
  });
};

// Verificar token de acceso
export const verifyAccessToken = (token) => {
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      throw new Error('Tu sesión ha expirado. Vuelve a iniciar sesión para continuar.');
    }
    if (error.name === 'JsonWebTokenError') {
      throw new Error('Token inválido');
    }
    throw error;
  }
};

// Verificar refresh token
export const verifyRefreshToken = (token) => {
  try {
    return jwt.verify(token, JWT_REFRESH_SECRET);
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      throw new Error('Tu sesión ha expirado. Vuelve a iniciar sesión para continuar.');
    }
    if (error.name === 'JsonWebTokenError') {
      throw new Error('Refresh token inválido');
    }
    throw error;
  }
};

// Devuelve { accessToken, refreshToken }. tv es la versión de sesión del
// usuario: al cambiar la contraseña sube y los tokens anteriores dejan de valer.
export const generateTokens = (user) => {
  const tv = Number(user.token_version) || 0;
  const payload = {
    id: user.id,
    email: user.email,
    role: user.role,
    tv
  };

  return {
    accessToken: generateAccessToken(payload),
    refreshToken: generateRefreshToken({ id: user.id, tv })
  };
};

// ¿Sigue valiendo la sesión del token? (los tokens anteriores a esto no
// llevan tv y cuentan como versión 0)
export const sesionVigente = (decoded, user) =>
  (Number(decoded?.tv) || 0) === (Number(user?.token_version) || 0);

export const MENSAJE_SESION_CERRADA = 'Tu contraseña ha cambiado. Vuelve a iniciar sesión.';

// Decodifica sin verificar (para depurar)
export const decodeToken = (token) => {
  return jwt.decode(token);
};

export default {
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  generateTokens,
  sesionVigente,
  decodeToken
};