import { query, transaction } from '../config/database.js';
import logger from '../config/logger.js';
import Event from '../models/Event.js';
import EmailService from './emailService.js';
import { inicioEvento } from '../utils/horaMadrid.js';

// Tiempo que se guarda la plaza al avisado (nunca más allá del inicio)
export const HORAS_PLAZO_LISTA_ESPERA = 24;

// Segundos de plazo que le quedan al avisado, medidos en MySQL para no
// depender de la zona horaria del servidor
export const sqlSegundosPlazo = (alias = 'w') =>
  `GREATEST(TIMESTAMPDIFF(SECOND, NOW(), ${alias}.fecha_notificacion + INTERVAL ${HORAS_PLAZO_LISTA_ESPERA} HOUR), 0)`;

// Hasta cuándo tiene el avisado su plaza guardada (nunca después del inicio)
export const plazoListaEspera = (segundosRestantes, event) => {
  const limite = new Date(Date.now() + Number(segundosRestantes) * 1000);
  const inicio = inicioEvento(event.fecha_evento, event.hora_evento);
  return limite < inicio ? limite : inicio;
};

let enMarcha = false;

/**
 * Lista de espera, por orden:
 * 1. Al empezar el evento (o si deja de estar publicado) la lista se cierra.
 * 2. Al avisado que no compra en su plazo se le quita y su plaza pasa al siguiente.
 * 3. Por cada plaza libre se avisa por email al siguiente de la lista, y esa
 *    plaza queda guardada para él durante el plazo.
 */
export const procesarListaEspera = async () => {
  if (enMarcha) return;
  enMarcha = true;

  try {
    const activas = await query(
      `SELECT w.id, w.event_id, w.estado,
              ${sqlSegundosPlazo('w')} AS segundos_plazo,
              e.estado AS evento_estado, e.fecha_evento, e.hora_evento
       FROM waiting_list w
       INNER JOIN events e ON w.event_id = e.id
       WHERE w.estado IN ('esperando', 'notificado')`,
    );
    if (activas.length === 0) return;

    const ahora = new Date();
    const eventosAbiertos = new Set();

    for (const entrada of activas) {
      const cerrada =
        entrada.evento_estado !== 'scheduled' ||
        inicioEvento(entrada.fecha_evento, entrada.hora_evento) <= ahora;
      const plazoVencido =
        entrada.estado === 'notificado' && Number(entrada.segundos_plazo) <= 0;

      if (cerrada || plazoVencido) {
        await query(
          `UPDATE waiting_list SET estado = 'expirado'
           WHERE id = ? AND estado IN ('esperando', 'notificado')`,
          [entrada.id],
        );
      } else {
        eventosAbiertos.add(entrada.event_id);
      }
    }

    for (const eventId of eventosAbiertos) {
      await avisarSiguientes(eventId);
    }
  } catch (error) {
    logger.error('Error procesando la lista de espera:', error);
  } finally {
    enMarcha = false;
  }
};

// Avisa a tantos de la lista como plazas libres haya sin guardar
const avisarSiguientes = async (eventId) => {
  const avisados = await transaction(async (conn) => {
    const plazas = await Event.plazasLibresParaCompra(conn, eventId);
    if (!plazas || plazas.estado !== 'scheduled') return [];

    const cuantos = Math.min(plazas.libresParaLista, plazas.esperando);
    if (cuantos <= 0) return [];

    const [siguientes] = await conn.execute(
      `SELECT id, socio_id FROM waiting_list
       WHERE event_id = ? AND estado = 'esperando'
       ORDER BY posicion ASC
       LIMIT ${Number(cuantos)}
       FOR UPDATE`,
      [eventId],
    );

    for (const entrada of siguientes) {
      await conn.execute(
        `UPDATE waiting_list
         SET estado = 'notificado', notificado = 1, fecha_notificacion = NOW()
         WHERE id = ?`,
        [entrada.id],
      );
    }
    return siguientes;
  });

  if (avisados.length === 0) return;

  const event = await Event.findById(eventId);

  for (const entrada of avisados) {
    try {
      const [fila] = await query(
        `SELECT ${sqlSegundosPlazo('w')} AS segundos_plazo, u.id, u.nombre, u.apellidos, u.email
         FROM waiting_list w
         INNER JOIN socios s ON w.socio_id = s.id
         INNER JOIN users u ON s.user_id = u.id
         WHERE w.id = ?`,
        [entrada.id],
      );
      if (!fila) continue;

      await EmailService.sendPlazaListaEspera(
        fila,
        event,
        plazoListaEspera(fila.segundos_plazo, event),
      );
    } catch (error) {
      logger.error('Error avisando a la lista de espera:', error);
    }
  }

  logger.info('Lista de espera avisada', { eventId, avisados: avisados.length });
};

export default { procesarListaEspera, plazoListaEspera, sqlSegundosPlazo, HORAS_PLAZO_LISTA_ESPERA };
