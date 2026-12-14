import { query, transaction } from '../config/database.js';
import { refundPayment } from '../config/payment.js';
import logger from '../config/logger.js';

// Errores que se muestran tal cual al admin o al socio
export class ReembolsoError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

// Pago con tarjeta de una entrada. Las gratuitas no tienen nada que devolver.
// El webhook guarda la reserva en metadata, no en booking_id.
export const buscarPagoDeReserva = async (bookingId) => {
  const pagos = await query(
    `SELECT * FROM payments
     WHERE tipo_pago = 'entrada_evento'
       AND (booking_id = ? OR JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.booking_id')) = ?)
       AND amount > 0
       AND stripe_payment_intent_id IS NOT NULL
       AND stripe_payment_intent_id NOT LIKE 'free-%'
     ORDER BY id DESC
     LIMIT 1`,
    [bookingId, String(bookingId)],
  );
  return pagos[0] || null;
};

/**
 * Devuelve en Stripe el pago de una reserva, lo marca como reembolsado, anula
 * la reserva y libera su plaza. El webhook charge.refunded llega después y no
 * repite nada, porque el pago ya figura como reembolsado.
 * @returns {Object} { importe, refundId }
 */
export const reembolsarReserva = async (booking, motivoCancelacion) => {
  if (booking.estado === 'asistida') {
    throw new ReembolsoError('Esta entrada ya se usó en el evento: no se puede devolver');
  }

  const pago = await buscarPagoDeReserva(booking.id);
  if (!pago) {
    throw new ReembolsoError('Esta reserva no tiene un pago con tarjeta que devolver');
  }
  if (pago.estado === 'reembolsado') {
    throw new ReembolsoError('Esta entrada ya está reembolsada');
  }

  let refund = null;
  try {
    refund = await refundPayment(pago.stripe_payment_intent_id, {
      booking_id: String(booking.id),
    });
  } catch (error) {
    // Ya devuelto desde el panel de Stripe: solo falta reflejarlo aquí
    if (error.code !== 'charge_already_refunded') {
      logger.error('Stripe no pudo hacer el reembolso', {
        bookingId: booking.id,
        code: error.code,
        error: error.message,
      });
      throw new ReembolsoError(
        `Stripe no ha podido hacer la devolución: ${error.message}`,
        502,
      );
    }
  }

  const importe = refund ? refund.amount / 100 : Number(pago.amount);

  await transaction(async (conn) => {
    await conn.execute(
      `UPDATE payments
       SET estado = 'reembolsado', fecha_reembolso = NOW(),
           metadata = JSON_SET(COALESCE(metadata, '{}'), '$.amount_refunded', ?)
       WHERE id = ? AND estado <> 'reembolsado'`,
      [importe, pago.id],
    );

    // Solo una reserva confirmada ocupaba plaza
    const [cancelada] = await conn.execute(
      `UPDATE bookings
       SET estado = 'cancelada', fecha_cancelacion = NOW(), motivo_cancelacion = ?
       WHERE id = ? AND estado = 'confirmada'`,
      [motivoCancelacion, booking.id],
    );

    if (cancelada.affectedRows > 0 && !booking.es_invitacion) {
      await conn.execute(
        `UPDATE events
         SET entradas_reservadas = GREATEST(entradas_reservadas - ?, 0),
             entradas_disponibles = entradas_disponibles + ?
         WHERE id = ?`,
        [booking.numero_entradas, booking.numero_entradas, booking.event_id],
      );
    }
  });

  logger.info('Entrada reembolsada', {
    bookingId: booking.id,
    importe,
    refundId: refund?.id || null,
  });

  return { importe, refundId: refund?.id || null };
};

export default { ReembolsoError, buscarPagoDeReserva, reembolsarReserva };
