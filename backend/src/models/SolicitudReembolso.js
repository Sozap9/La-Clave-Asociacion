import { query } from '../config/database.js';
import logger from '../config/logger.js';

// Tabla solicitudes_reembolso: el socio pide la devolución de una entrada
// pagada y un admin la acepta (se reembolsa en Stripe) o la rechaza
class SolicitudReembolso {

  // Datos de la solicitud con su reserva, evento y socio
  static async findById(id) {
    try {
      const sql = `
        SELECT sr.*,
               b.codigo_reserva, b.numero_entradas, b.precio_pagado, b.estado AS booking_estado,
               b.event_id,
               e.titulo AS evento_titulo, e.fecha_evento, e.hora_evento, e.estado AS evento_estado,
               u.id AS user_id, u.nombre, u.apellidos, u.email,
               s.numero_socio,
               a.nombre AS admin_nombre
        FROM solicitudes_reembolso sr
        INNER JOIN bookings b ON sr.booking_id = b.id
        INNER JOIN events e ON b.event_id = e.id
        INNER JOIN socios s ON sr.socio_id = s.id
        INNER JOIN users u ON s.user_id = u.id
        LEFT JOIN users a ON sr.revisado_por = a.id
        WHERE sr.id = ?
        LIMIT 1
      `;
      const results = await query(sql, [id]);
      return results.length > 0 ? results[0] : null;
    } catch (error) {
      logger.error('Error en SolicitudReembolso.findById:', error);
      throw error;
    }
  }

  // Listado con filtros y paginación
  static async findAll({ estado, search, page = 1, limit = 20 } = {}) {
    try {
      // Enteros, porque se interpolan en el SQL
      const safePage = Math.max(1, parseInt(page) || 1);
      const safeLimit = Math.min(100, Math.max(1, parseInt(limit) || 20));
      const offset = (safePage - 1) * safeLimit;

      const conditions = [];
      const values = [];

      if (estado && estado !== 'all') {
        conditions.push('sr.estado = ?');
        values.push(estado);
      }

      if (search && search.trim()) {
        conditions.push(
          '(u.nombre LIKE ? OR u.apellidos LIKE ? OR u.email LIKE ? OR e.titulo LIKE ? OR b.codigo_reserva LIKE ?)',
        );
        const like = `%${search.trim()}%`;
        values.push(like, like, like, like, like);
      }

      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const from = `
        FROM solicitudes_reembolso sr
        INNER JOIN bookings b ON sr.booking_id = b.id
        INNER JOIN events e ON b.event_id = e.id
        INNER JOIN socios s ON sr.socio_id = s.id
        INNER JOIN users u ON s.user_id = u.id
      `;

      const [{ total }] = await query(`SELECT COUNT(*) AS total ${from} ${where}`, values);

      const solicitudes = await query(
        `
        SELECT sr.*,
               b.codigo_reserva, b.numero_entradas, b.precio_pagado, b.estado AS booking_estado,
               e.titulo AS evento_titulo, e.fecha_evento, e.hora_evento, e.estado AS evento_estado,
               u.nombre, u.apellidos, u.email
        ${from}
        ${where}
        ORDER BY (sr.estado = 'pendiente') DESC, sr.created_at DESC
        LIMIT ${safeLimit} OFFSET ${offset}
        `,
        values,
      );

      return {
        solicitudes,
        pagination: {
          total: Number(total),
          page: safePage,
          limit: safeLimit,
          pages: Math.max(1, Math.ceil(Number(total) / safeLimit)),
        },
      };
    } catch (error) {
      logger.error('Error en SolicitudReembolso.findAll:', error);
      throw error;
    }
  }

  static async countPendientes() {
    try {
      const results = await query(
        `SELECT COUNT(*) AS total FROM solicitudes_reembolso WHERE estado = 'pendiente'`,
      );
      return Number(results[0].total);
    } catch (error) {
      logger.error('Error en SolicitudReembolso.countPendientes:', error);
      throw error;
    }
  }

  // Última solicitud de una reserva (o null)
  static async findUltimaByBooking(bookingId) {
    try {
      const results = await query(
        `SELECT * FROM solicitudes_reembolso WHERE booking_id = ? ORDER BY id DESC LIMIT 1`,
        [bookingId],
      );
      return results.length > 0 ? results[0] : null;
    } catch (error) {
      logger.error('Error en SolicitudReembolso.findUltimaByBooking:', error);
      throw error;
    }
  }

  static async create({ bookingId, socioId, motivo }) {
    try {
      const result = await query(
        `INSERT INTO solicitudes_reembolso (booking_id, socio_id, motivo) VALUES (?, ?, ?)`,
        [bookingId, socioId, motivo || null],
      );
      return await this.findById(result.insertId);
    } catch (error) {
      logger.error('Error en SolicitudReembolso.create:', error);
      throw error;
    }
  }

  // Solo cambia si sigue pendiente: dos admins a la vez no la resuelven dos veces
  static async resolver(id, { estado, adminId, respuesta = null, importe = null, refundId = null }) {
    try {
      const result = await query(
        `UPDATE solicitudes_reembolso
         SET estado = ?, revisado_por = ?, respuesta_admin = ?, importe = ?,
             stripe_refund_id = ?, fecha_revision = NOW()
         WHERE id = ? AND estado = 'pendiente'`,
        [estado, adminId, respuesta, importe, refundId, id],
      );
      return result.affectedRows > 0;
    } catch (error) {
      logger.error('Error en SolicitudReembolso.resolver:', error);
      throw error;
    }
  }

  // La entrada se ha usado o reembolsado por otra vía: la pendiente ya no aplica
  static async cerrarPendientesDeBooking(bookingId, { estado, adminId = null, respuesta = null, importe = null, refundId = null }) {
    try {
      await query(
        `UPDATE solicitudes_reembolso
         SET estado = ?, revisado_por = ?, respuesta_admin = ?, importe = ?,
             stripe_refund_id = ?, fecha_revision = NOW()
         WHERE booking_id = ? AND estado = 'pendiente'`,
        [estado, adminId, respuesta, importe, refundId, bookingId],
      );
    } catch (error) {
      logger.error('Error en SolicitudReembolso.cerrarPendientesDeBooking:', error);
      throw error;
    }
  }
}

export default SolicitudReembolso;
