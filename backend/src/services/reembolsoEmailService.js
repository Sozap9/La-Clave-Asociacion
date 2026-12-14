import {
  noreplyTransporter,
  adminTransporter,
  fromNoreply,
  fromAdmin,
} from '../config/mailer.js';
import logger from '../config/logger.js';

const escapar = (texto = '') =>
  String(texto)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const euros = (importe) => `${Number(importe || 0).toFixed(2).replace('.', ',')} €`;

const fechaEvento = (fecha) =>
  fecha
    ? new Date(fecha).toLocaleDateString('es-ES', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'Europe/Madrid',
      })
    : '';

const plantilla = (titulo, cuerpo) => `
  <!DOCTYPE html>
  <html>
  <head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
  <body style="margin: 0; padding: 0; font-family: Arial, sans-serif; background-color: #0a0a0a;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #0a0a0a;">
      <tr>
        <td align="center" style="padding: 40px 20px;">
          <table width="600" cellpadding="0" cellspacing="0" style="background-color: #1a1a1a; border-radius: 12px; overflow: hidden;">
            <tr>
              <td style="background: linear-gradient(135deg, #f59e0b 0%, #fbbf24 100%); padding: 40px 30px; text-align: center;">
                <h1 style="color: #ffffff; margin: 0; font-size: 28px; font-weight: bold;">${titulo}</h1>
              </td>
            </tr>
            <tr>
              <td style="padding: 40px 30px; color: #e5e5e5; font-size: 15px; line-height: 1.6;">${cuerpo}</td>
            </tr>
            <tr>
              <td style="background-color: #0a0a0a; padding: 30px; text-align: center; border-top: 1px solid #2a2a2a;">
                <p style="margin: 0; color: #666; font-size: 12px;">© ${new Date().getFullYear()} La Clave Asociación. Todos los derechos reservados.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
  </html>
`;

const datosEntrada = (solicitud) => `
  <div style="background-color: #2a2a2a; padding: 20px; border-radius: 8px; margin: 20px 0;">
    <p style="margin: 5px 0; font-size: 14px;"><strong style="color: #f59e0b;">Evento:</strong> ${escapar(solicitud.evento_titulo)}</p>
    <p style="margin: 5px 0; font-size: 14px;"><strong style="color: #f59e0b;">Fecha:</strong> ${fechaEvento(solicitud.fecha_evento)}</p>
    <p style="margin: 5px 0; font-size: 14px;"><strong style="color: #f59e0b;">Reserva:</strong> ${escapar(solicitud.codigo_reserva)}</p>
  </div>
`;

// A los admins: nueva solicitud de devolución
export const enviarAvisoSolicitudAdmins = async (solicitud) => {
  const adminEmails = (process.env.ADMIN_NOTIFICATION_EMAILS || '')
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);

  if (adminEmails.length === 0) {
    logger.warn('ADMIN_NOTIFICATION_EMAILS no configurado: aviso de devolución no enviado');
    return;
  }

  const url = `${process.env.FRONTEND_URL}/admin/reservas/devoluciones`;

  await adminTransporter.sendMail({
    from: fromAdmin(),
    to: adminEmails.join(', '),
    subject: 'Nueva solicitud de devolución',
    html: plantilla(
      'Solicitud de devolución',
      `<p style="margin: 0 0 10px 0;"><strong>${escapar(solicitud.nombre)} ${escapar(solicitud.apellidos)}</strong> ha pedido la devolución de su entrada (${euros(solicitud.precio_pagado)}).</p>
       ${datosEntrada(solicitud)}
       ${solicitud.motivo ? `<p style="margin: 0 0 20px 0;"><strong style="color: #f59e0b;">Motivo:</strong> ${escapar(solicitud.motivo)}</p>` : ''}
       <p style="text-align: center; margin: 30px 0 0 0;">
         <a href="${url}" style="display: inline-block; background: #f59e0b; color: #ffffff; text-decoration: none; padding: 14px 28px; border-radius: 8px; font-weight: bold;">Ver devoluciones</a>
       </p>`,
    ),
  });
};

// Al socio: devolución hecha
export const enviarReembolsoAceptado = async (solicitud, importe, motivoAsociacion = null) => {
  await noreplyTransporter.sendMail({
    from: fromNoreply(),
    to: solicitud.email,
    subject: `Devolución de tu entrada — ${solicitud.evento_titulo}`,
    html: plantilla(
      'Devolución realizada',
      `<p style="margin: 0 0 20px 0;">Hola <strong>${escapar(solicitud.nombre)}</strong>, te hemos devuelto <strong>${euros(importe)}</strong> por tu entrada.</p>
       ${datosEntrada(solicitud)}
       ${motivoAsociacion ? `<p style="margin: 0 0 20px 0;">${escapar(motivoAsociacion)}</p>` : ''}
       <p style="margin: 0 0 20px 0;">El dinero vuelve a la misma tarjeta con la que pagaste. Según tu banco, puede tardar entre 5 y 10 días en aparecer.</p>
       <p style="margin: 0; color: #999; font-size: 13px;">La entrada queda anulada y su código QR ya no es válido.</p>`,
    ),
  });
};

// Al socio: devolución rechazada
export const enviarReembolsoRechazado = async (solicitud, respuesta) => {
  await noreplyTransporter.sendMail({
    from: fromNoreply(),
    to: solicitud.email,
    subject: `Tu solicitud de devolución — ${solicitud.evento_titulo}`,
    html: plantilla(
      'Solicitud de devolución',
      `<p style="margin: 0 0 20px 0;">Hola <strong>${escapar(solicitud.nombre)}</strong>, hemos revisado tu solicitud de devolución y no podemos aceptarla.</p>
       ${datosEntrada(solicitud)}
       <p style="margin: 0 0 20px 0;"><strong style="color: #f59e0b;">Motivo:</strong> ${escapar(respuesta)}</p>
       <p style="margin: 0; color: #999; font-size: 13px;">Tu entrada sigue siendo válida. Si tienes dudas, escríbenos desde el formulario de contacto de la web.</p>`,
    ),
  });
};

export default {
  enviarAvisoSolicitudAdmins,
  enviarReembolsoAceptado,
  enviarReembolsoRechazado,
};
