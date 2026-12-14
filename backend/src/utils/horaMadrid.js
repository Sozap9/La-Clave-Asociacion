// Las fechas y horas de los eventos están en hora de Madrid, y el servidor
// puede ir en UTC: estas funciones dan el instante real

const offsetMadridMinutos = (instante) => {
  const zona = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Madrid',
    timeZoneName: 'shortOffset',
  })
    .formatToParts(instante)
    .find((parte) => parte.type === 'timeZoneName')?.value;

  const match = zona?.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!match) return 0;
  const minutos = Number(match[2]) * 60 + Number(match[3] || 0);
  return match[1] === '-' ? -minutos : minutos;
};

// Instante de inicio de un evento (fecha_evento + hora_evento en Madrid)
export const inicioEvento = (fechaEvento, horaEvento) => {
  const fecha = new Date(fechaEvento);
  const [hora, minuto] = (horaEvento || '00:00').split(':').map(Number);
  const comoUtc = Date.UTC(
    fecha.getFullYear(),
    fecha.getMonth(),
    fecha.getDate(),
    hora || 0,
    minuto || 0,
  );
  return new Date(comoUtc - offsetMadridMinutos(new Date(comoUtc)) * 60000);
};

// Instante de fin (hora_fin; si es menor que la de inicio, acaba al día siguiente)
export const finEvento = (fechaEvento, horaEvento, horaFin) => {
  const inicio = inicioEvento(fechaEvento, horaEvento);
  const fin = inicioEvento(fechaEvento, horaFin || '23:59');
  if (fin < inicio) fin.setTime(fin.getTime() + 24 * 60 * 60 * 1000);
  return fin;
};

export default { inicioEvento, finEvento };
