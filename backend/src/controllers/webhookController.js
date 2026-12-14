import { verifyWebhook, refundPayment } from "../config/payment.js";
import { query, transaction } from "../config/database.js";
import { finEvento } from "../utils/horaMadrid.js";
import Socio from "../models/Socio.js";
import Booking from "../models/Booking.js";
import SolicitudReembolso from "../models/SolicitudReembolso.js";
import DescuentoPersonal from "../models/DescuentoPersonal.js";
import Event from "../models/Event.js";
import User from "../models/User.js";
import EmailService from "../services/emailService.js";
import { generateQRCodeBase64 } from "../utils/qrCodeGenerator.js";
import logger from "../config/logger.js";
import { registrarActividad } from "../utils/activityLogger.js";

/**
 * Webhook de Stripe
 * POST /api/webhooks/stripe
 */
export const handleStripeWebhook = async (req, res) => {
  const sig = req.headers["stripe-signature"];

  let event;

  try {
    event = verifyWebhook(req.body, sig);
  } catch (err) {
    logger.error("Error verificando webhook:", { error: err.message });
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    switch (event.type) {
      case "checkout.session.completed":
        await handleCheckoutSessionCompleted(event.data.object);
        break;

      case "checkout.session.expired":
        await handleCheckoutSessionExpired(event.data.object);
        break;

      case "invoice.payment_succeeded":
        await handlePaymentSucceeded(event.data.object);
        break;

      case "invoice.payment_failed":
        await handlePaymentFailed(event.data.object);
        break;

      case "customer.subscription.deleted":
        await handleSubscriptionDeleted(event.data.object);
        break;

      case "customer.subscription.updated":
        await handleSubscriptionUpdated(event.data.object);
        break;

      case "charge.refunded":
        await handleChargeRefunded(event.data.object);
        break;

      default:
        logger.debug(`Evento no manejado: ${event.type}`);
    }

    return res.status(200).json({ received: true });
  } catch (error) {
    logger.error("Error procesando webhook:", error);
    return res.status(500).json({ error: "Error procesando webhook" });
  }
};

// Mensaje que ve el socio en Mis entradas si pagó cuando ya no quedaba plaza
const MENSAJE_PAGO_SIN_PLAZA =
  "Tu pago llegó cuando ya no quedaban plazas para este evento, así que no se ha podido emitir la entrada. Te hemos devuelto el importe completo a la tarjeta con la que pagaste; puede tardar entre 5 y 10 días en aparecer en tu cuenta.";

const MOTIVO_PAGO_SIN_PLAZA = "Pago recibido sin plaza disponible (devolución automática)";

/**
 * Checkout pagado: confirma la reserva (hasta aquí sigue esperando_pago).
 * Todo en una transacción con la reserva bloqueada, e idempotente, porque
 * Stripe reintenta los webhooks. Casos especiales:
 * - La reserva ya estaba pagada (dos ventanas de pago abiertas): se devuelve
 *   el segundo cobro.
 * - La reserva se anuló antes de llegar el pago: se confirma si aún hay
 *   plaza y el evento sigue en pie; si no, se devuelve el importe.
 */
async function handleCheckoutSessionCompleted(session) {
  try {
    const bookingId = session.metadata?.booking_id;
    if (!bookingId) {
      logger.warn(
        "checkout.session.completed sin booking_id en metadata — se ignora (probablemente de otro flujo de Stripe)",
        { sessionId: session.id },
      );
      return;
    }

    const paymentIntent = session.payment_intent;
    const importe = (session.amount_total || 0) / 100;

    const resultado = await transaction(async (conn) => {
      const [bookings] = await conn.execute(
        `SELECT * FROM bookings WHERE id = ? FOR UPDATE`,
        [bookingId],
      );
      const booking = bookings[0];
      if (!booking) return { tipo: "inexistente" };

      // Reintento de Stripe: este cobro ya está registrado
      const [previos] = await conn.execute(
        `SELECT * FROM payments WHERE stripe_payment_intent_id = ? LIMIT 1`,
        [paymentIntent],
      );
      if (previos.length > 0) return { tipo: "repetido", booking, pago: previos[0] };

      let tipo = "confirmar";
      if (["confirmada", "asistida"].includes(booking.estado)) {
        tipo = "duplicado";
      } else if (booking.estado !== "esperando_pago") {
        const aforo = await Event.plazasLibresParaCompra(conn, booking.event_id, booking.socio_id);
        const [eventos] = await conn.execute(
          `SELECT fecha_evento, hora_evento, hora_fin FROM events WHERE id = ?`,
          [booking.event_id],
        );
        const terminado =
          eventos.length === 0 ||
          finEvento(eventos[0].fecha_evento, eventos[0].hora_evento, eventos[0].hora_fin) <= new Date();
        const hayPlaza =
          aforo && aforo.estado === "scheduled" && !terminado &&
          aforo.libres >= booking.numero_entradas;
        tipo = hayPlaza ? "confirmar" : "sin_plaza";
      }

      // El segundo cobro no lleva booking_id: así charge.refunded no anula
      // la reserva buena y las devoluciones no lo confunden con el pago real
      const metadata = {
        event_id: session.metadata?.event_id,
        checkout_session_id: session.id,
        ...(tipo === "duplicado"
          ? { booking_duplicado: bookingId }
          : { booking_id: bookingId }),
        ...(tipo !== "confirmar" && { devolucion_automatica: tipo }),
      };

      const [pagoInsertado] = await conn.execute(
        `INSERT INTO payments (
          socio_id, stripe_payment_intent_id, amount, currency, tipo_pago,
          descripcion, estado, fecha_pago, metadata, created_at
        ) VALUES (?, ?, ?, 'EUR', 'entrada_evento', ?, 'exitoso', NOW(), ?, NOW())`,
        [
          booking.socio_id,
          paymentIntent,
          importe,
          `Entrada a evento (booking ${bookingId})`,
          JSON.stringify(metadata),
        ],
      );

      if (tipo === "confirmar") {
        // Se guarda el importe pagado: el email de confirmación lo muestra
        await conn.execute(
          `UPDATE bookings
           SET estado = 'confirmada', precio_pagado = ?,
               fecha_cancelacion = NULL, motivo_cancelacion = NULL
           WHERE id = ?`,
          [importe, bookingId],
        );

        // Aquí se descuenta el aforo público (no al reservar)
        await conn.execute(
          `UPDATE events SET entradas_disponibles = entradas_disponibles - ?,
                              entradas_reservadas = entradas_reservadas + ?
           WHERE id = ?`,
          [booking.numero_entradas, booking.numero_entradas, booking.event_id],
        );

        // Con entrada pagada ya no está en la lista de espera
        await Booking.marcarListaEsperaConvertida(conn, booking.socio_id, booking.event_id);
      }

      return {
        tipo,
        booking,
        pago: { id: pagoInsertado.insertId, stripe_payment_intent_id: paymentIntent, metadata },
      };
    });

    if (resultado.tipo === "inexistente") {
      logger.error("checkout.session.completed: booking no encontrada", { bookingId });
      return;
    }

    if (resultado.tipo === "repetido") {
      // Si quedó a medias una devolución automática, se termina ahora
      await completarDevolucionAutomatica(resultado.pago, resultado.booking);
      logger.info("Pago ya registrado, se ignora reintento de webhook", { bookingId });
      return;
    }

    if (resultado.tipo !== "confirmar") {
      await completarDevolucionAutomatica(resultado.pago, resultado.booking);
      return;
    }

    const { booking } = resultado;

    await DescuentoPersonal.marcarUsado(bookingId).catch((error) =>
      logger.error("No se pudo marcar el descuento como usado:", error),
    );

    const event = await Event.findById(booking.event_id);
    const bookingWithQR = await Booking.findById(bookingId);

    try {
      const qrData = `LACLAVE-${bookingId}-${bookingWithQR.codigo_acceso}`;
      // En base64: Railway borra los archivos del disco al reiniciar
      const qrCode = await generateQRCodeBase64(qrData, bookingId);
      await Booking.saveQRCode(bookingId, qrCode);
    } catch (qrError) {
      logger.error("Error generando QR tras pago confirmado:", qrError);
    }

    let purchaserUser = null;
    try {
      const socio = await Socio.findById(booking.socio_id);
      purchaserUser = socio ? await User.findById(socio.user_id) : null;
      const finalBooking = await Booking.findById(bookingId);
      if (purchaserUser && event) {
        await EmailService.sendBookingConfirmation(finalBooking, event, purchaserUser);
      }
    } catch (emailError) {
      logger.error("Error enviando email de confirmación tras pago:", emailError);
    }

    registrarActividad({
      userId: purchaserUser?.id || null,
      accion: "crear",
      entidadTipo: "pago",
      entidadId: bookingId,
      descripcion: `${purchaserUser ? `${purchaserUser.nombre} ${purchaserUser.apellidos}` : "Un socio"} compró ${booking.numero_entradas} entrada${booking.numero_entradas !== 1 ? "s" : ""} para "${event?.titulo || "un evento"}" (${importe.toFixed(2)} €)`,
      ipAddress: null, // llamada de Stripe, sin IP de usuario
    });

    logger.info("Pago de entrada confirmado vía Stripe Checkout:", {
      bookingId,
      sessionId: session.id,
      paymentIntent,
    });
  } catch (error) {
    logger.error("Error en handleCheckoutSessionCompleted:", error);
    throw error;
  }
}

/**
 * Devuelve en Stripe un cobro que no debe quedarse (segundo pago de la misma
 * reserva, o pago sin plaza). Si Stripe falla, el error sube y Stripe
 * reintenta el webhook, que vuelve a pasar por aquí.
 */
async function completarDevolucionAutomatica(pago, booking) {
  const metadata =
    typeof pago.metadata === "string" ? JSON.parse(pago.metadata || "{}") : pago.metadata || {};
  const motivo = metadata.devolucion_automatica;
  if (!motivo || pago.estado === "reembolsado") return;

  let refund = null;
  try {
    refund = await refundPayment(pago.stripe_payment_intent_id, {
      booking_id: String(booking.id),
      motivo: motivo === "duplicado" ? "pago_duplicado" : "sin_plaza",
    });
  } catch (error) {
    if (error.code !== "charge_already_refunded") throw error;
  }

  const [actual] = await query(`SELECT amount FROM payments WHERE id = ?`, [pago.id]);
  const importe = Number(actual?.amount || 0);

  await query(
    `UPDATE payments
     SET estado = 'reembolsado', fecha_reembolso = NOW(),
         metadata = JSON_SET(COALESCE(metadata, '{}'), '$.amount_refunded', ?)
     WHERE id = ? AND estado <> 'reembolsado'`,
    [importe, pago.id],
  );

  // El pago sin plaza queda como devolución aceptada: el socio ve el aviso en
  // Mis entradas y el admin lo tiene en Devoluciones
  if (motivo === "sin_plaza") {
    const ultima = await SolicitudReembolso.findUltimaByBooking(booking.id);
    if (ultima?.estado !== "aceptada") {
      const solicitud = await SolicitudReembolso.create({
        bookingId: booking.id,
        socioId: booking.socio_id,
        motivo: MOTIVO_PAGO_SIN_PLAZA,
      });
      await SolicitudReembolso.resolver(solicitud.id, {
        estado: "aceptada",
        adminId: null,
        respuesta: MENSAJE_PAGO_SIN_PLAZA,
        importe,
        refundId: refund?.id || null,
      });
    }
  }

  registrarActividad({
    userId: null,
    accion: "cancelar",
    entidadTipo: "pago",
    entidadId: booking.id,
    descripcion:
      motivo === "duplicado"
        ? `Devuelto automáticamente un segundo pago de la reserva ${booking.codigo_reserva} (${importe.toFixed(2)} €)`
        : `Devuelto automáticamente el pago de la reserva ${booking.codigo_reserva}: llegó sin plaza disponible (${importe.toFixed(2)} €)`,
    ipAddress: null,
  });

  logger.warn("Pago devuelto automáticamente", {
    bookingId: booking.id,
    motivo,
    paymentIntent: pago.stripe_payment_intent_id,
  });
}

/**
 * Checkout caducado sin pagar: se cancela la reserva, salvo que el socio haya
 * abierto otro intento de pago después (updated_at se renueva al reintentar)
 */
async function handleCheckoutSessionExpired(session) {
  try {
    const bookingId = session.metadata?.booking_id;
    if (!bookingId) return;

    const result = await query(
      `UPDATE bookings
       SET estado = 'cancelada', fecha_cancelacion = NOW(),
           motivo_cancelacion = 'Pago no completado a tiempo'
       WHERE id = ? AND estado = 'esperando_pago'
         AND COALESCE(updated_at, created_at) <= FROM_UNIXTIME(? + 60)`,
      [bookingId, session.created],
    );

    // No hay aforo que devolver: solo se descuenta al pagar
    if (result.affectedRows > 0) {
      logger.info("Reserva cancelada por Checkout Session expirada:", {
        bookingId,
        sessionId: session.id,
      });
    }
  } catch (error) {
    logger.error("Error en handleCheckoutSessionExpired:", error);
    throw error;
  }
}

/**
 * Cuota pagada
 */
async function handlePaymentSucceeded(invoice) {
  try {
    const customerId = invoice.customer;
    const subscriptionId = invoice.subscription;
    const amountPaid = invoice.amount_paid / 100; // céntimos a euros

    const socioSql =
      "SELECT * FROM socios WHERE stripe_customer_id = ? LIMIT 1";
    const socios = await query(socioSql, [customerId]);

    if (socios.length === 0) {
      logger.warn("Socio no encontrado para customer de Stripe", { customerId });
      return;
    }

    const socio = socios[0];

    await Socio.registrarPagoExitoso(socio.id);

    await query(
      `
      INSERT INTO payments (
        socio_id, tipo_pago, amount, currency,
        stripe_payment_intent_id, stripe_invoice_id,
        estado, fecha_pago
      ) VALUES (?, 'cuota_mensual', ?, 'EUR', ?, ?, 'exitoso', NOW())
    `,
      [socio.id, amountPaid, invoice.payment_intent, invoice.id],
    );

    logger.info(`Pago exitoso procesado para socio ${socio.numero_socio}`);

    // Pendiente: email de confirmación de pago
  } catch (error) {
    logger.error("Error en handlePaymentSucceeded:", error);
    throw error;
  }
}

/**
 * Cuota fallida
 */
async function handlePaymentFailed(invoice) {
  try {
    const customerId = invoice.customer;
    const amountDue = invoice.amount_due / 100;

    const socioSql =
      "SELECT * FROM socios WHERE stripe_customer_id = ? LIMIT 1";
    const socios = await query(socioSql, [customerId]);

    if (socios.length === 0) {
      logger.warn("Socio no encontrado para customer de Stripe", { customerId });
      return;
    }

    const socio = socios[0];

    await Socio.incrementarPagosFallidos(socio.id);

    await query(
      `
      INSERT INTO payments (
        socio_id, tipo_pago, amount, currency,
        stripe_invoice_id, estado, error_mensaje, fecha_pago
      ) VALUES (?, 'cuota_mensual', ?, 'EUR', ?, 'fallido', ?, NOW())
    `,
      [socio.id, amountDue, invoice.id, "Pago rechazado"],
    );

    // Moroso a partir de 3 fallos
    const socioActualizado = await Socio.findById(socio.id);

    if (socioActualizado.pagos_fallidos >= 3) {
      await Socio.marcarComoMoroso(socio.id);
      logger.warn(`Socio ${socio.numero_socio} marcado como moroso`);
      // Pendiente: email de suspensión
    } else {
      logger.warn(
        `Pago fallido #${socioActualizado.pagos_fallidos} para socio ${socio.numero_socio}`,
      );
      // Pendiente: email para actualizar el método de pago
    }
  } catch (error) {
    logger.error("Error en handlePaymentFailed:", error);
    throw error;
  }
}

/**
 * Suscripción cancelada
 */
async function handleSubscriptionDeleted(subscription) {
  try {
    const customerId = subscription.customer;

    const socioSql =
      "SELECT * FROM socios WHERE stripe_customer_id = ? LIMIT 1";
    const socios = await query(socioSql, [customerId]);

    if (socios.length === 0) {
      logger.warn("Socio no encontrado para customer de Stripe", { customerId });
      return;
    }

    const socio = socios[0];

    await Socio.darDeBaja(socio.id, "Suscripción cancelada en Stripe");

    // Vuelve a usuario básico
    await query("UPDATE users SET role = ? WHERE id = ?", [
      "basico",
      socio.user_id,
    ]);

    logger.info(`Suscripción cancelada para socio ${socio.numero_socio}`);

    // Pendiente: email de confirmación de baja
  } catch (error) {
    logger.error("Error en handleSubscriptionDeleted:", error);
    throw error;
  }
}

/**
 * Suscripción actualizada
 */
async function handleSubscriptionUpdated(subscription) {
  try {
    const customerId = subscription.customer;
    const status = subscription.status;

    const socioSql =
      "SELECT * FROM socios WHERE stripe_customer_id = ? LIMIT 1";
    const socios = await query(socioSql, [customerId]);

    if (socios.length === 0) {
      logger.warn("Socio no encontrado para customer de Stripe", { customerId });
      return;
    }

    const socio = socios[0];

    if (status === "active") {
      await query("UPDATE socios SET estado = ? WHERE id = ?", [
        "activo",
        socio.id,
      ]);
      logger.info(`Suscripción activa para socio ${socio.numero_socio}`);
    } else if (status === "past_due") {
      await Socio.marcarComoMoroso(socio.id);
      logger.warn(`Suscripción vencida para socio ${socio.numero_socio}`);
    } else if (status === "canceled" || status === "unpaid") {
      await Socio.darDeBaja(socio.id, `Suscripción ${status}`);
      logger.info(`Suscripción ${status} para socio ${socio.numero_socio}`);
    }
  } catch (error) {
    logger.error("Error en handleSubscriptionUpdated:", error);
    throw error;
  }
}

/**
 * Reembolso (charge.refunded, total o parcial): marca el pago, cancela la
 * reserva y devuelve el aforo. Idempotente.
 */
async function handleChargeRefunded(charge) {
  try {
    const paymentIntentId = charge.payment_intent;
    if (!paymentIntentId) {
      logger.warn("charge.refunded sin payment_intent asociado — se ignora", {
        chargeId: charge.id,
      });
      return;
    }

    const isFullyRefunded = charge.amount_refunded >= charge.amount;
    const amountRefunded = (charge.amount_refunded || 0) / 100;

    const payments = await query(
      `SELECT * FROM payments WHERE stripe_payment_intent_id = ? LIMIT 1`,
      [paymentIntentId],
    );

    if (payments.length === 0) {
      logger.warn("charge.refunded: no se encontró payment con ese payment_intent", {
        paymentIntentId,
        chargeId: charge.id,
      });
      return;
    }

    const payment = payments[0];

    if (payment.estado === "reembolsado") {
      logger.info("Pago ya estaba marcado como reembolsado, se ignora reintento de webhook", {
        paymentId: payment.id,
      });
      return;
    }

    await query(
      `UPDATE payments SET estado = ?, fecha_reembolso = NOW(), metadata = JSON_SET(COALESCE(metadata, '{}'), '$.amount_refunded', ?) WHERE id = ?`,
      [isFullyRefunded ? "reembolsado" : "reembolsado_parcial", amountRefunded, payment.id],
    );

    // Si era una entrada, se cancela la reserva y se devuelve la plaza
    let bookingId = null;
    try {
      const metadata = typeof payment.metadata === "string" ? JSON.parse(payment.metadata) : payment.metadata;
      bookingId = metadata?.booking_id || null;
    } catch (parseError) {
      logger.warn("No se pudo parsear metadata del payment al procesar reembolso", {
        paymentId: payment.id,
      });
    }

    if (bookingId && isFullyRefunded) {
      const booking = await Booking.findById(bookingId);

      // Solo si sigue confirmada: si la web ya la anuló, la plaza ya se liberó
      const cancelada = booking
        ? await query(
            `UPDATE bookings
             SET estado = 'cancelada', fecha_cancelacion = NOW(), motivo_cancelacion = ?
             WHERE id = ? AND estado = 'confirmada'`,
            ["Pago reembolsado en Stripe", bookingId],
          )
        : null;

      if (cancelada?.affectedRows > 0) {
        await query(
          `UPDATE events SET entradas_disponibles = entradas_disponibles + ?,
                              entradas_reservadas = GREATEST(entradas_reservadas - ?, 0)
           WHERE id = ?`,
          [booking.numero_entradas, booking.numero_entradas, booking.event_id],
        );

        logger.info("Reserva cancelada y aforo liberado por reembolso:", {
          bookingId,
          chargeId: charge.id,
          amountRefunded,
        });
      }

      if (booking) {
        await SolicitudReembolso.cerrarPendientesDeBooking(bookingId, {
          estado: "aceptada",
          respuesta: "Devuelta desde Stripe",
          importe: amountRefunded,
        });
      }
    }

    let refundedUser = null;
    try {
      const socio = payment.socio_id ? await Socio.findById(payment.socio_id) : null;
      refundedUser = socio ? await User.findById(socio.user_id) : null;
    } catch (lookupError) {
      logger.warn("No se pudo resolver el usuario del pago reembolsado para el log de actividad", {
        paymentId: payment.id,
      });
    }

    registrarActividad({
      userId: refundedUser?.id || null,
      accion: "cancelar",
      entidadTipo: "pago",
      entidadId: payment.id,
      descripcion: `Reembolso ${isFullyRefunded ? "total" : "parcial"} de ${amountRefunded.toFixed(2)} € a ${refundedUser ? `${refundedUser.nombre} ${refundedUser.apellidos}` : "un socio"}`,
      ipAddress: null,
    });

    logger.info("Reembolso procesado:", {
      paymentId: payment.id,
      chargeId: charge.id,
      amountRefunded,
      isFullyRefunded,
    });
  } catch (error) {
    logger.error("Error en handleChargeRefunded:", error);
    throw error;
  }
}

export default {
  handleStripeWebhook,
};