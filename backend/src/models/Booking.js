import { query } from '../config/database.js';
import { v4 as uuidv4 } from 'uuid';
import logger from '../config/logger.js';
import { sqlSegundosPlazo } from '../services/listaEsperaService.js';

// Tabla bookings y lista de espera
class Booking {
  // Buscar reserva por ID
  static async findById(id) {
    try {
      const sql = `
        SELECT 
          b.*,
          e.titulo as evento_titulo,
          e.fecha_evento,
          e.hora_evento,
          e.ubicacion,
          s.numero_socio,
          u.nombre as socio_nombre,
          u.apellidos as socio_apellidos,
          u.email as socio_email
        FROM bookings b
        INNER JOIN events e ON b.event_id = e.id
        INNER JOIN socios s ON b.socio_id = s.id
        INNER JOIN users u ON s.user_id = u.id
        WHERE b.id = ?
        LIMIT 1
      `;
      const results = await query(sql, [id]);
      return results.length > 0 ? results[0] : null;
    } catch (error) {
      logger.error('Error en findById:', error);
      throw error;
    }
  }

  /**
   * Buscar por el código del QR (LACLAVE-{id}-{codigo_acceso}); también
   * comprueba que el id coincida
   */
  static async findByAccessCode(bookingId, codigoAcceso) {
    try {
      const sql = `
        SELECT 
          b.*,
          e.titulo as evento_titulo,
          e.fecha_evento,
          DATE_FORMAT(e.fecha_evento, '%Y-%m-%d') as fecha_evento_dia,
          e.hora_evento,
          e.hora_fin,
          e.ubicacion,
          s.numero_socio,
          u.nombre as socio_nombre,
          u.apellidos as socio_apellidos
        FROM bookings b
        INNER JOIN events e ON b.event_id = e.id
        INNER JOIN socios s ON b.socio_id = s.id
        INNER JOIN users u ON s.user_id = u.id
        WHERE b.id = ? AND b.codigo_acceso = ?
        LIMIT 1
      `;
      const results = await query(sql, [bookingId, codigoAcceso]);
      return results.length > 0 ? results[0] : null;
    } catch (error) {
      logger.error('Error en findByAccessCode:', error);
      throw error;
    }
  }


  // Buscar por codigo_reserva
  static async findByCode(codigoReserva) {
    try {
      const sql = `
        SELECT 
          b.*,
          e.titulo as evento_titulo,
          e.fecha_evento,
          DATE_FORMAT(e.fecha_evento, '%Y-%m-%d') as fecha_evento_dia,
          e.hora_evento,
          e.hora_fin,
          e.ubicacion,
          s.numero_socio,
          u.nombre as socio_nombre,
          u.apellidos as socio_apellidos
        FROM bookings b
        INNER JOIN events e ON b.event_id = e.id
        INNER JOIN socios s ON b.socio_id = s.id
        INNER JOIN users u ON s.user_id = u.id
        WHERE b.codigo_reserva = ?
        LIMIT 1
      `;
      const results = await query(sql, [codigoReserva]);
      return results.length > 0 ? results[0] : null;
    } catch (error) {
      logger.error('Error en findByCode:', error);
      throw error;
    }
  }

  // Reserva activa de un socio para un evento
  static async findBySocioAndEvent(socioId, eventId) {
    try {
      // Cuenta también esperando_pago (no se abre otra mientras la primera está
      // pendiente) y asistida (quien ya entró no puede comprar otra)
      const sql = `
        SELECT * FROM bookings 
        WHERE socio_id = ? AND event_id = ? AND estado IN ('confirmada', 'asistida', 'esperando_pago')
        LIMIT 1
      `;
      const results = await query(sql, [socioId, eventId]);
      return results.length > 0 ? results[0] : null;
    } catch (error) {
      logger.error('Error en findBySocioAndEvent:', error);
      throw error;
    }
  }

  // Crear reserva
  static async create(bookingData) {
    try {
      const {
        socio_id,
        event_id,
        numero_entradas = 1,
        tipo_entrada = 'socio',
        precio_pagado = 0.00
      } = bookingData;

      // Formato LCV-YYYYMM-XXXXXXXX
      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      const randomPart = uuidv4().substring(0, 8).toUpperCase();
      const codigo_reserva = `LCV-${year}${month}-${randomPart}`;

      const sql = `
        INSERT INTO bookings (
          socio_id, event_id, codigo_reserva, numero_entradas,
          tipo_entrada, precio_pagado, estado
        ) VALUES (?, ?, ?, ?, ?, ?, 'confirmada')
      `;

      const values = [
        socio_id,
        event_id,
        codigo_reserva,
        numero_entradas,
        tipo_entrada,
        precio_pagado
      ];

      const result = await query(sql, values);
      return await this.findById(result.insertId);
    } catch (error) {
      logger.error('Error en create:', error);
      throw error;
    }
  }

  // Cancelar reserva
  static async cancel(id, motivo = null) {
    try {
      const sql = `
        UPDATE bookings 
        SET estado = 'cancelada', 
            fecha_cancelacion = NOW(),
            motivo_cancelacion = ?
        WHERE id = ?
      `;
      await query(sql, [motivo, id]);
      return true;
    } catch (error) {
      logger.error('Error en cancel:', error);
      throw error;
    }
  }

  // Marcar reserva como asistida
  // Solo pasa de confirmada a asistida: si dos lectores escanean a la vez,
  // el segundo no cambia nada y devuelve false
  static async markAsAttended(id) {
  try {
    const sql = `
      UPDATE bookings 
      SET fecha_asistencia = NOW(), asistencia = 1, estado = 'asistida'
      WHERE id = ? AND estado = 'confirmada'
    `;
    const result = await query(sql, [id]);
    return result.affectedRows > 0;
  } catch (error) {
    logger.error('Error en markAsAttended:', error);
    throw error;
  }
}

  // Guardar el QR
  static async saveQRCode(id, qrUrl) {
    try {
      const sql = 'UPDATE bookings SET qr_code_url = ? WHERE id = ?';
      await query(sql, [qrUrl, id]);
      return true;
    } catch (error) {
      logger.error('Error en saveQRCode:', error);
      throw error;
    }
  }

  // Reservas de un socio con los datos del evento
  static async getBySocio(socioId, estado = null) {
    try {
      let sql = `
        SELECT 
          b.*,
          e.id as event_id,
          e.titulo as evento_titulo,
          e.descripcion,
          e.fecha_evento,
          e.hora_evento,
          e.hora_fin,
          e.ubicacion,
          e.aforo_maximo,
          e.entradas_disponibles,
          e.imagen_cartel_url,
          e.precio_socio,
          e.precio_invitado,
          e.permite_invitados,
          e.destacado,
          sr.estado AS reembolso_estado,
          sr.respuesta_admin AS reembolso_respuesta
        FROM bookings b
        INNER JOIN events e ON b.event_id = e.id
        LEFT JOIN solicitudes_reembolso sr ON sr.id = (
          SELECT MAX(id) FROM solicitudes_reembolso WHERE booking_id = b.id
        )
        WHERE b.socio_id = ?
      `;

      const params = [socioId];

      if (estado) {
        sql += ' AND b.estado = ?';
        params.push(estado);
      }

      sql += ' ORDER BY e.fecha_evento DESC';

      return await query(sql, params);
    } catch (error) {
      logger.error('Error en getBySocio:', error);
      throw error;
    }
  }

  // Reservas de un evento
  static async getByEvent(eventId, estado = null) {
    try {
      let sql = `
        SELECT 
          b.*,
          s.numero_socio,
          u.nombre as socio_nombre,
          u.apellidos as socio_apellidos,
          u.email as socio_email,
          u.telefono as socio_telefono
        FROM bookings b
        INNER JOIN socios s ON b.socio_id = s.id
        INNER JOIN users u ON s.user_id = u.id
        WHERE b.event_id = ?
      `;

      const params = [eventId];

      if (estado) {
        sql += ' AND b.estado = ?';
        params.push(estado);
      }

      sql += ' ORDER BY b.created_at DESC';

      return await query(sql, params);
    } catch (error) {
      logger.error('Error en getByEvent:', error);
      throw error;
    }
  }

  // Reservas confirmadas de un evento
  static async countConfirmedByEvent(eventId) {
    try {
      const sql = `
        SELECT COUNT(*) as total 
        FROM bookings 
        WHERE event_id = ? AND estado = 'confirmada'
      `;
      const results = await query(sql, [eventId]);
      return results[0].total;
    } catch (error) {
      logger.error('Error en countConfirmedByEvent:', error);
      throw error;
    }
  }

  // Estadísticas de reservas de un socio
  static async getSocioStats(socioId) {
    try {
      const sql = `
        SELECT 
          COUNT(*) as total_reservas,
          COUNT(CASE WHEN estado = 'confirmada' THEN 1 END) as reservas_activas,
          COUNT(CASE WHEN estado = 'asistida' THEN 1 END) as eventos_asistidos,
          COUNT(CASE WHEN estado = 'cancelada' THEN 1 END) as reservas_canceladas,
          COUNT(CASE WHEN estado = 'no_asistida' THEN 1 END) as no_asistencias
        FROM bookings
        WHERE socio_id = ?
      `;
      const results = await query(sql, [socioId]);
      return results[0];
    } catch (error) {
      logger.error('Error en getSocioStats:', error);
      throw error;
    }
  }

  // Lista de espera. Puesto real: cuántos siguen activos por delante (o a la
  // par) en ese evento. Las plazas se avisan por orden (listaEsperaService).
  static sqlPuesto = `(SELECT COUNT(*) FROM waiting_list w2
     WHERE w2.event_id = w.event_id
       AND w2.estado IN ('esperando', 'notificado')
       AND w2.posicion <= w.posicion)`;

  // Lista de espera: apuntar al final. Si ya estuvo (avisado sin comprar,
  // salió o compró y canceló) se reutiliza su fila: hay una por socio y evento.
  static async addToWaitingList(socioId, eventId) {
    try {
      const positionResult = await query(
        `SELECT COALESCE(MAX(posicion), 0) + 1 as next_position
         FROM waiting_list
         WHERE event_id = ?`,
        [eventId],
      );
      const nextPosition = positionResult[0].next_position;

      await query(
        `INSERT INTO waiting_list (socio_id, event_id, posicion, estado)
         VALUES (?, ?, ?, 'esperando')
         ON DUPLICATE KEY UPDATE
           posicion = VALUES(posicion),
           estado = 'esperando',
           notificado = 0,
           fecha_notificacion = NULL,
           fecha_registro = NOW()`,
        [socioId, eventId, nextPosition],
      );

      const entrada = await this.checkWaitingList(socioId, eventId);
      return {
        id: entrada?.id,
        position: entrada?.puesto,
        socio_id: socioId,
        event_id: eventId
      };
    } catch (error) {
      logger.error('Error en addToWaitingList:', error);
      throw error;
    }
  }

  // Lista de espera: entrada activa del socio en el evento, con su puesto
  static async checkWaitingList(socioId, eventId) {
    try {
      const sql = `
        SELECT w.*, ${this.sqlPuesto} AS puesto, ${sqlSegundosPlazo('w')} AS segundos_plazo
        FROM waiting_list w
        WHERE w.socio_id = ? AND w.event_id = ? AND w.estado IN ('esperando', 'notificado')
        LIMIT 1
      `;
      const results = await query(sql, [socioId, eventId]);
      return results.length > 0 ? results[0] : null;
    } catch (error) {
      logger.error('Error en checkWaitingList:', error);
      throw error;
    }
  }

  // Lista de espera de un evento (admin), por orden
  static async getWaitingListByEvent(eventId) {
    try {
      const sql = `
        SELECT 
          w.*,
          ${this.sqlPuesto} AS puesto, ${sqlSegundosPlazo('w')} AS segundos_plazo,
          s.numero_socio,
          u.nombre,
          u.apellidos,
          u.email
        FROM waiting_list w
        INNER JOIN socios s ON w.socio_id = s.id
        INNER JOIN users u ON s.user_id = u.id
        WHERE w.event_id = ? AND w.estado IN ('esperando', 'notificado')
        ORDER BY w.posicion ASC
      `;
      return await query(sql, [eventId]);
    } catch (error) {
      logger.error('Error en getWaitingListByEvent:', error);
      throw error;
    }
  }

  // Listas de espera en las que está el socio (Mis entradas)
  static async getWaitingListBySocio(socioId) {
    try {
      const sql = `
        SELECT 
          w.id, w.event_id, w.estado, w.fecha_registro, w.fecha_notificacion,
          ${this.sqlPuesto} AS puesto, ${sqlSegundosPlazo('w')} AS segundos_plazo,
          e.titulo AS evento_titulo, e.fecha_evento, e.hora_evento, e.hora_fin,
          e.ubicacion, e.imagen_cartel_url
        FROM waiting_list w
        INNER JOIN events e ON w.event_id = e.id
        WHERE w.socio_id = ? AND w.estado IN ('esperando', 'notificado')
          AND e.estado = 'scheduled'
        ORDER BY e.fecha_evento ASC
      `;
      return await query(sql, [socioId]);
    } catch (error) {
      logger.error('Error en getWaitingListBySocio:', error);
      throw error;
    }
  }

  // El socio compra: sale de la lista (dentro de la transacción de la compra)
  static async marcarListaEsperaConvertida(conn, socioId, eventId) {
    await conn.execute(
      `UPDATE waiting_list SET estado = 'convertido'
       WHERE socio_id = ? AND event_id = ? AND estado IN ('esperando', 'notificado')`,
      [socioId, eventId],
    );
  }

  // Lista de espera: salir. Si tenía una plaza guardada, pasa al siguiente.
  static async removeFromWaitingList(socioId, eventId) {
    try {
      const result = await query(
        `UPDATE waiting_list SET estado = 'expirado'
         WHERE socio_id = ? AND event_id = ? AND estado IN ('esperando', 'notificado')`,
        [socioId, eventId],
      );
      return result.affectedRows > 0;
    } catch (error) {
      logger.error('Error en removeFromWaitingList:', error);
      throw error;
    }
  }
}

export default Booking;
