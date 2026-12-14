import Booking from '../models/Booking.js';
import Event from '../models/Event.js';
import Socio from '../models/Socio.js';
import SolicitudReembolso from '../models/SolicitudReembolso.js';
import { query } from '../config/database.js';
import logger from '../config/logger.js';
import { registrarActividad, getIpFromRequest } from '../utils/activityLogger.js';
import { inicioEvento } from '../utils/horaMadrid.js';
import {
  ReembolsoError,
  buscarPagoDeReserva,
  reembolsarReserva,
} from '../services/reembolsoService.js';
import {
  enviarAvisoSolicitudAdmins,
  enviarReembolsoAceptado,
  enviarReembolsoRechazado,
} from '../services/reembolsoEmailService.js';

// Se puede pedir hasta 1 hora antes de que empiece el evento
const MARGEN_SOLICITUD_MS = 60 * 60 * 1000;

const euros = (importe) => `${Number(importe || 0).toFixed(2)} €`;

const responderError = (res, error, contexto) => {
  if (error instanceof ReembolsoError) {
    return res.status(error.statusCode).json({ success: false, message: error.message });
  }
  logger.error(`Error en ${contexto}:`, error);
  return res.status(500).json({ success: false, message: 'Error al procesar la devolución' });
};

/**
 * Pedir la devolución de una entrada pagada
 * POST /api/bookings/:id/reembolso
 * Body: { motivo }
 */
export const solicitarReembolso = async (req, res) => {
  try {
    const { id } = req.params;
    const motivo = (req.body.motivo || '').trim() || null;

    const booking = await Booking.findById(id);
    const socio = await Socio.findByUserId(req.user.id);
    if (!booking || booking.socio_id !== socio?.id) {
      return res.status(404).json({ success: false, message: 'Reserva no encontrada' });
    }

    if (booking.estado === 'asistida') {
      return res.status(400).json({
        success: false,
        message: 'Esta entrada ya se usó en el evento: no se puede devolver',
      });
    }
    if (booking.estado !== 'confirmada') {
      return res.status(400).json({
        success: false,
        message: 'Solo se puede pedir la devolución de una entrada confirmada',
      });
    }

    const pago = await buscarPagoDeReserva(booking.id);
    if (!pago || pago.estado === 'reembolsado') {
      return res.status(400).json({
        success: false,
        message: 'Esta entrada no tiene un pago que devolver',
      });
    }

    const limite = inicioEvento(booking.fecha_evento, booking.hora_evento).getTime() - MARGEN_SOLICITUD_MS;
    if (Date.now() >= limite) {
      return res.status(400).json({
        success: false,
        message: 'La devolución se puede pedir hasta 1 hora antes del inicio del evento',
      });
    }

    const anterior = await SolicitudReembolso.findUltimaByBooking(booking.id);
    if (anterior?.estado === 'pendiente') {
      return res.status(409).json({
        success: false,
        message: 'Ya has pedido la devolución de esta entrada. Te avisaremos por email.',
      });
    }
    if (anterior?.estado === 'rechazada') {
      return res.status(409).json({
        success: false,
        message: 'La devolución de esta entrada ya se revisó. Si tienes dudas, escríbenos desde Contacto.',
      });
    }

    const solicitud = await SolicitudReembolso.create({
      bookingId: booking.id,
      socioId: socio.id,
      motivo,
    });

    enviarAvisoSolicitudAdmins(solicitud).catch((error) =>
      logger.error('Error enviando el aviso de devolución a los admins:', error),
    );

    registrarActividad({
      userId: req.user.id,
      accion: 'crear',
      entidadTipo: 'pago',
      entidadId: solicitud.id,
      descripcion: `${solicitud.nombre} ${solicitud.apellidos} pidió la devolución de su entrada para "${solicitud.evento_titulo}" (${euros(solicitud.precio_pagado)})`,
      ipAddress: getIpFromRequest(req),
    });

    return res.status(201).json({
      success: true,
      message: 'Solicitud enviada. Te avisaremos por email cuando la revisemos.',
      data: { id: solicitud.id, estado: solicitud.estado },
    });
  } catch (error) {
    return responderError(res, error, 'solicitarReembolso');
  }
};

/**
 * Listar solicitudes de devolución
 * GET /api/admin/reembolsos?estado=&search=&page=&limit=
 */
export const listarReembolsos = async (req, res) => {
  try {
    const { estado = 'pendiente', search, page, limit } = req.query;
    const data = await SolicitudReembolso.findAll({ estado, search, page, limit });
    return res.json({ success: true, data });
  } catch (error) {
    logger.error('Error en listarReembolsos:', error);
    return res.status(500).json({ success: false, message: 'Error al cargar las devoluciones' });
  }
};

/**
 * Número de solicitudes pendientes (para el menú)
 * GET /api/admin/reembolsos/pendientes/count
 */
export const contarReembolsosPendientes = async (req, res) => {
  try {
    const total = await SolicitudReembolso.countPendientes();
    return res.json({ success: true, data: { total } });
  } catch (error) {
    logger.error('Error en contarReembolsosPendientes:', error);
    return res.status(500).json({ success: false, message: 'Error al obtener el contador' });
  }
};

/**
 * Aceptar: se devuelve el dinero en Stripe y se anula la entrada
 * PUT /api/admin/reembolsos/:id/aceptar
 */
export const aceptarReembolso = async (req, res) => {
  try {
    const solicitud = await SolicitudReembolso.findById(req.params.id);
    if (!solicitud) {
      return res.status(404).json({ success: false, message: 'Solicitud no encontrada' });
    }
    if (solicitud.estado !== 'pendiente') {
      return res.status(400).json({
        success: false,
        message: `Esta solicitud ya está ${solicitud.estado}`,
      });
    }

    const booking = await Booking.findById(solicitud.booking_id);
    if (booking.estado === 'asistida') {
      await SolicitudReembolso.resolver(solicitud.id, {
        estado: 'anulada',
        adminId: req.user.id,
        respuesta: 'La entrada se usó en el evento',
      });
      return res.status(400).json({
        success: false,
        message: 'Esta entrada ya se usó en el evento: la solicitud queda anulada',
      });
    }

    const { importe, refundId } = await reembolsarReserva(booking, 'Devolución aceptada');

    const resuelta = await SolicitudReembolso.resolver(solicitud.id, {
      estado: 'aceptada',
      adminId: req.user.id,
      importe,
      refundId,
    });

    // Si otro admin la aceptó a la vez, el aviso ya lo envió él
    if (!resuelta) {
      return res.json({ success: true, message: 'Esta devolución ya estaba hecha' });
    }

    enviarReembolsoAceptado(solicitud, importe).catch((error) =>
      logger.error('Error enviando el email de devolución aceptada:', error),
    );

    registrarActividad({
      userId: req.user.id,
      accion: 'aprobar',
      entidadTipo: 'pago',
      entidadId: solicitud.id,
      descripcion: `Devolución de ${euros(importe)} a ${solicitud.nombre} ${solicitud.apellidos} por "${solicitud.evento_titulo}"`,
      ipAddress: getIpFromRequest(req),
    });

    return res.json({
      success: true,
      message: `Devolución de ${euros(importe)} realizada. Se ha avisado al socio por email.`,
      data: { importe },
    });
  } catch (error) {
    return responderError(res, error, 'aceptarReembolso');
  }
};

/**
 * Rechazar con un motivo que se envía al socio
 * PUT /api/admin/reembolsos/:id/rechazar
 * Body: { respuesta }
 */
export const rechazarReembolso = async (req, res) => {
  try {
    const respuesta = (req.body.respuesta || '').trim();

    const solicitud = await SolicitudReembolso.findById(req.params.id);
    if (!solicitud) {
      return res.status(404).json({ success: false, message: 'Solicitud no encontrada' });
    }

    const resuelta = await SolicitudReembolso.resolver(solicitud.id, {
      estado: 'rechazada',
      adminId: req.user.id,
      respuesta,
    });
    if (!resuelta) {
      return res.status(400).json({
        success: false,
        message: `Esta solicitud ya está ${solicitud.estado}`,
      });
    }

    enviarReembolsoRechazado(solicitud, respuesta).catch((error) =>
      logger.error('Error enviando el email de devolución rechazada:', error),
    );

    registrarActividad({
      userId: req.user.id,
      accion: 'rechazar',
      entidadTipo: 'pago',
      entidadId: solicitud.id,
      descripcion: `Devolución rechazada a ${solicitud.nombre} ${solicitud.apellidos} por "${solicitud.evento_titulo}"`,
      ipAddress: getIpFromRequest(req),
    });

    return res.json({ success: true, message: 'Solicitud rechazada. Se ha avisado al socio por email.' });
  } catch (error) {
    return responderError(res, error, 'rechazarReembolso');
  }
};

/**
 * El admin devuelve una entrada desde la lista de reservas, sin solicitud del
 * socio: sirve también para eventos pasados si la entrada no se usó. Anula la
 * reserva si seguía activa y queda registrada en Devoluciones como aceptada.
 * POST /api/admin/bookings/:id/reembolsar
 * Body: { motivo? }
 */
export const reembolsarReservaAdmin = async (req, res) => {
  try {
    const motivo = (req.body?.motivo || '').trim() || null;

    const booking = await Booking.findById(req.params.id);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Reserva no encontrada' });
    }
    if (booking.es_invitacion) {
      return res.status(400).json({ success: false, message: 'Las invitaciones no tienen pago que devolver' });
    }

    const { importe, refundId } = await reembolsarReserva(
      booking,
      motivo || 'Cancelada y reembolsada por el administrador',
    );

    // Si el socio la había pedido, su solicitud queda aceptada; si no, se crea
    // una para que conste en Devoluciones y en Mis entradas
    const pendiente = await SolicitudReembolso.findUltimaByBooking(booking.id);
    const solicitudId =
      pendiente?.estado === 'pendiente'
        ? pendiente.id
        : (await SolicitudReembolso.create({
            bookingId: booking.id,
            socioId: booking.socio_id,
            motivo: 'Devolución hecha por la asociación',
          })).id;

    await SolicitudReembolso.resolver(solicitudId, {
      estado: 'aceptada',
      adminId: req.user.id,
      respuesta: motivo,
      importe,
      refundId,
    });

    const solicitud = await SolicitudReembolso.findById(solicitudId);
    enviarReembolsoAceptado(solicitud, importe, motivo).catch((error) =>
      logger.error('Error enviando el email de devolución:', error),
    );

    registrarActividad({
      userId: req.user.id,
      accion: 'cancelar',
      entidadTipo: 'reserva',
      entidadId: booking.id,
      descripcion: `Reserva ${booking.codigo_reserva} de ${solicitud.nombre} ${solicitud.apellidos} cancelada y reembolsada (${euros(importe)})${motivo ? `: ${motivo}` : ''}`,
      ipAddress: getIpFromRequest(req),
    });

    return res.json({
      success: true,
      message: `Devolución de ${euros(importe)} realizada. Se ha avisado al socio por email.`,
      data: { importe },
    });
  } catch (error) {
    return responderError(res, error, 'reembolsarReservaAdmin');
  }
};

/**
 * Devolver todas las entradas pagadas de un evento cancelado
 * POST /api/admin/events/:id/reembolsar
 */
export const reembolsarEvento = async (req, res) => {
  try {
    const event = await Event.findById(req.params.id);
    if (!event) {
      return res.status(404).json({ success: false, message: 'Evento no encontrado' });
    }
    if (event.estado !== 'cancelled') {
      return res.status(400).json({
        success: false,
        message: 'Solo se pueden devolver todas las entradas de un evento cancelado',
      });
    }

    // Las asistidas no se devuelven y las invitaciones no se pagaron
    const reservas = await query(
      `SELECT b.*, u.nombre, u.apellidos, u.email
       FROM bookings b
       INNER JOIN socios s ON b.socio_id = s.id
       INNER JOIN users u ON s.user_id = u.id
       WHERE b.event_id = ? AND b.estado IN ('confirmada', 'cancelada') AND b.es_invitacion = 0`,
      [event.id],
    );

    let reembolsadas = 0;
    let importeTotal = 0;
    const fallidas = [];

    for (const booking of reservas) {
      const pago = await buscarPagoDeReserva(booking.id);
      if (!pago || pago.estado === 'reembolsado') continue;

      try {
        const { importe, refundId } = await reembolsarReserva(booking, 'Evento cancelado');
        reembolsadas += 1;
        importeTotal += importe;

        await SolicitudReembolso.cerrarPendientesDeBooking(booking.id, {
          estado: 'aceptada',
          adminId: req.user.id,
          respuesta: 'Evento cancelado',
          importe,
          refundId,
        });

        const datosEmail = {
          ...booking,
          evento_titulo: event.titulo,
          fecha_evento: event.fecha_evento,
        };
        enviarReembolsoAceptado(
          datosEmail,
          importe,
          'El evento se ha cancelado y te devolvemos el importe de tu entrada.',
        ).catch((error) =>
          logger.error('Error enviando el email de devolución por evento cancelado:', error),
        );
      } catch (error) {
        fallidas.push({
          codigo_reserva: booking.codigo_reserva,
          socio: `${booking.nombre} ${booking.apellidos}`,
          error: error.message,
        });
      }
    }

    registrarActividad({
      userId: req.user.id,
      accion: 'cancelar',
      entidadTipo: 'evento',
      entidadId: event.id,
      descripcion: `Devueltas ${reembolsadas} entrada${reembolsadas !== 1 ? 's' : ''} de "${event.titulo}" (${euros(importeTotal)})${fallidas.length ? `; ${fallidas.length} con error` : ''}`,
      ipAddress: getIpFromRequest(req),
    });

    const message = reembolsadas === 0 && fallidas.length === 0
      ? 'No quedaba ninguna entrada pagada por devolver'
      : `Devueltas ${reembolsadas} entrada${reembolsadas !== 1 ? 's' : ''} (${euros(importeTotal)})` +
        (fallidas.length ? `. ${fallidas.length} no se pudieron devolver: revísalas en Stripe.` : '');

    return res.json({
      success: fallidas.length === 0,
      message,
      data: { reembolsadas, importe_total: importeTotal, fallidas },
    });
  } catch (error) {
    return responderError(res, error, 'reembolsarEvento');
  }
};

export default {
  solicitarReembolso,
  listarReembolsos,
  contarReembolsosPendientes,
  aceptarReembolso,
  rechazarReembolso,
  reembolsarEvento,
};
