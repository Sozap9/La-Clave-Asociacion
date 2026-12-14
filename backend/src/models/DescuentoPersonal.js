import { query } from '../config/database.js';
import logger from '../config/logger.js';
import { inicioEvento } from '../utils/horaMadrid.js';

// Tabla descuentos_personales: precio especial para un socio en un evento.
// Sirve para una entrada, hasta que empieza el evento, y se compra por Stripe
// como una entrada normal (ocupa aforo).
class DescuentoPersonal {

  // Descuento sin usar del socio para ese evento, si el evento no ha empezado
  static async vigente(socioId, event) {
    try {
      if (!event || inicioEvento(event.fecha_evento, event.hora_evento) <= new Date()) {
        return null;
      }
      const rows = await query(
        `SELECT * FROM descuentos_personales
         WHERE socio_id = ? AND event_id = ? AND estado = 'pendiente'
         LIMIT 1`,
        [socioId, event.id],
      );
      return rows[0] || null;
    } catch (error) {
      // Sin la tabla creada, las compras siguen funcionando al precio normal
      if (error.code === 'ER_NO_SUCH_TABLE') return null;
      logger.error('Error en DescuentoPersonal.vigente:', error);
      throw error;
    }
  }

  // Uno por socio y evento: si ya había uno, se sustituye por el nuevo precio
  static async guardar({ socioId, eventId, precio, creadoPor }) {
    try {
      await query(
        `INSERT INTO descuentos_personales (socio_id, event_id, precio, estado, creado_por)
         VALUES (?, ?, ?, 'pendiente', ?)
         ON DUPLICATE KEY UPDATE
           precio = VALUES(precio),
           estado = 'pendiente',
           booking_id = NULL,
           creado_por = VALUES(creado_por),
           created_at = NOW()`,
        [socioId, eventId, precio, creadoPor],
      );
      const rows = await query(
        `SELECT * FROM descuentos_personales WHERE socio_id = ? AND event_id = ? LIMIT 1`,
        [socioId, eventId],
      );
      return rows[0] || null;
    } catch (error) {
      logger.error('Error en DescuentoPersonal.guardar:', error);
      throw error;
    }
  }

  // La reserva creada con el descuento (dentro de la transacción de la compra)
  static async vincularReserva(conn, descuentoId, bookingId) {
    await conn.execute(
      `UPDATE descuentos_personales SET booking_id = ?
       WHERE id = ? AND estado = 'pendiente'`,
      [bookingId, descuentoId],
    );
  }

  // Pago confirmado: el descuento ya no se puede volver a usar
  static async marcarUsado(bookingId) {
    try {
      await query(
        `UPDATE descuentos_personales SET estado = 'usado'
         WHERE booking_id = ? AND estado = 'pendiente'`,
        [bookingId],
      );
    } catch (error) {
      logger.error('Error en DescuentoPersonal.marcarUsado:', error);
      throw error;
    }
  }

  static async anular(id) {
    try {
      const result = await query(
        `UPDATE descuentos_personales SET estado = 'anulado'
         WHERE id = ? AND estado = 'pendiente'`,
        [id],
      );
      return result.affectedRows > 0;
    } catch (error) {
      logger.error('Error en DescuentoPersonal.anular:', error);
      throw error;
    }
  }

  // Descuentos de un evento con el socio, para el panel de reservas
  static async listarPorEvento(eventId) {
    try {
      return await query(
        `SELECT d.id, d.socio_id, d.precio, d.estado, d.booking_id, d.created_at,
                u.nombre AS socio_nombre, u.apellidos AS socio_apellidos,
                u.email AS socio_email, s.numero_socio
         FROM descuentos_personales d
         INNER JOIN socios s ON d.socio_id = s.id
         INNER JOIN users u ON s.user_id = u.id
         WHERE d.event_id = ?
         ORDER BY d.created_at DESC`,
        [eventId],
      );
    } catch (error) {
      if (error.code === 'ER_NO_SUCH_TABLE') return [];
      logger.error('Error en DescuentoPersonal.listarPorEvento:', error);
      throw error;
    }
  }
}

export default DescuentoPersonal;
