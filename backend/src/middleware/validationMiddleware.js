import { validationResult } from 'express-validator';

// Devuelve 400 con los errores de express-validator; va justo antes del controlador
export const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  
  if (!errors.isEmpty()) {
    // Las contraseñas no vuelven en la respuesta
    const formattedErrors = errors.array().map(error => {
      const field = error.path || error.param;
      return {
        field,
        message: error.msg,
        ...(!/password/i.test(field || '') && { value: error.value })
      };
    });

    return res.status(400).json({
      success: false,
      message: 'Error de validación',
      errors: formattedErrors
    });
  }
  
  next();
};