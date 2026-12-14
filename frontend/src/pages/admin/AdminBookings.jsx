import { useState, useEffect } from 'react';
import { Ticket, Calendar, User, ChevronDown, ArrowLeft } from 'lucide-react';
import Loader from '../../components/common/Loader';
import FilterBar from '../../components/UI/FilterBar';
import SearchInput from '../../components/UI/SearchInput';
import Pagination from '../../components/UI/Pagination';
import { usePagination } from '../../hooks/usePagination';
import InvitarSocioModal from '../../components/admin/InvitarSocioModal';

const API_URL = import.meta.env.VITE_API_URL;

const AdminBookings = () => {
  const [events, setEvents] = useState([]);
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [showEventSelector, setShowEventSelector] = useState(false);
  const [eventSearchTerm, setEventSearchTerm] = useState('');
  const [eventStatusFilter, setEventStatusFilter] = useState('all');
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [selectedBooking, setSelectedBooking] = useState(null);

  // Descuentos enviados que el socio todavía no ha comprado
  const [descuentosPendientes, setDescuentosPendientes] = useState([]);
  const [anulandoDescuentoId, setAnulandoDescuentoId] = useState(null);
  // Lista de espera del evento, por orden
  const [listaEspera, setListaEspera] = useState([]);

  // Modal de invitación o entrada con descuento (componente compartido)
  const [showInviteModal, setShowInviteModal] = useState(false);

  useEffect(() => { fetchEvents(); }, []);
  useEffect(() => { if (selectedEvent) fetchBookings(selectedEvent.id); }, [selectedEvent]);

  const fetchEvents = async () => {
    setLoadingEvents(true);
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_URL}/admin/events?limit=100`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const result = await response.json();
      if (result.success) {
        const sortedEvents = (result.data || []).sort((a, b) =>
          new Date(b.fecha_evento) - new Date(a.fecha_evento)
        );
        setEvents(sortedEvents);
      } else {
        setError(result.message || 'Error al cargar eventos');
      }
    } catch (err) {
      console.error('Error en fetchEvents:', err);
      setError('Error de conexión al cargar eventos');
    } finally {
      setLoadingEvents(false);
    }
  };

  const fetchBookings = async (eventId) => {
    setLoading(true);
    setError('');
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_URL}/admin/bookings/event/${eventId}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const result = await response.json();
      if (result.success) {
        setBookings(result.data || []);
        setDescuentosPendientes(result.descuentos_pendientes || []);
        setListaEspera(result.lista_espera || []);
      } else {
        setError(result.message || 'Error al cargar reservas');
        setBookings([]);
        setDescuentosPendientes([]);
        setListaEspera([]);
      }
    } catch (err) {
      console.error('Error en fetchBookings:', err);
      setError('Error de conexión');
      setBookings([]);
    } finally {
      setLoading(false);
    }
  };

  const handleCancelBooking = async (bookingId) => {
    if (!confirm('¿Estás seguro de cancelar esta reserva?')) return;
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_URL}/admin/bookings/${bookingId}/cancel`, {
        method: 'PATCH',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ motivo: 'Cancelada por administrador' })
      });
      const result = await response.json();
      if (result.success) {
        alert('Reserva cancelada exitosamente');
        fetchBookings(selectedEvent.id);
      } else {
        alert(result.message || 'Error al cancelar reserva');
      }
    } catch (err) {
      alert('Error de conexión');
    }
  };

  // Pagada con tarjeta y sin devolver: se cancela devolviendo el dinero
  const esPagadaSinDevolver = (booking) =>
    !booking.es_invitacion &&
    Number(booking.importe_pagado) > 0 &&
    booking.pago_estado !== 'reembolsado';

  const [refundingId, setRefundingId] = useState(null);

  const handleRefundBooking = async (booking) => {
    const importe = Number(booking.importe_pagado).toFixed(2).replace('.', ',');
    const motivo = prompt(
      `${booking.estado === 'confirmada' ? 'Se cancelará la entrada y se' : 'Se'} devolverán ${importe} € a ${booking.socio_nombre} ${booking.socio_apellidos} en Stripe, y se le avisará por email.\n\nMotivo para el socio (opcional):`,
      ''
    );
    if (motivo === null) return;

    setRefundingId(booking.id);
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_URL}/admin/bookings/${booking.id}/reembolsar`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ motivo: motivo.trim() })
      });
      const result = await response.json();
      alert(result.errors?.[0]?.message || result.message || (result.success ? 'Devolución realizada' : 'Error al hacer la devolución'));
      if (result.success) fetchBookings(selectedEvent.id);
    } catch {
      alert('Error de conexión');
    } finally {
      setRefundingId(null);
    }
  };

  // Modal de reenviar entrada (QR nuevo y email)
  const [resendModalBooking, setResendModalBooking] = useState(null);
  const [resendStatus, setResendStatus] = useState('idle'); // idle | sending | success | error
  const [resendMessage, setResendMessage] = useState('');

  const handleResendTicket = async () => {
    if (!resendModalBooking) return;
    setResendStatus('sending');
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_URL}/admin/bookings/${resendModalBooking.id}/reenviar`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
      const result = await response.json();
      if (result.success) {
        setResendStatus('success');
        setResendMessage(result.message || 'Entrada reenviada');
      } else {
        setResendStatus('error');
        setResendMessage(result.message || 'Error al reenviar la entrada');
      }
    } catch (err) {
      setResendStatus('error');
      setResendMessage('Error de conexión');
    }
  };

  const closeResendModal = () => {
    setResendModalBooking(null);
    setResendStatus('idle');
    setResendMessage('');
  };

  const handleAnularDescuento = async (descuento) => {
    if (!confirm(`¿Anular el descuento de ${descuento.socio_nombre} ${descuento.socio_apellidos}? Ya no podrá comprar la entrada a ese precio.`)) return;
    setAnulandoDescuentoId(descuento.id);
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_URL}/admin/descuentos/${descuento.id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const result = await response.json();
      if (!result.success) alert(result.message || 'Error al anular el descuento');
      fetchBookings(selectedEvent.id);
    } catch {
      alert('Error de conexión');
    } finally {
      setAnulandoDescuentoId(null);
    }
  };

  // Filtros por tipo de entrada, además de por estado
  const FILTROS_TIPO = {
    invitacion: (b) => Boolean(b.es_invitacion),
    descuento: (b) => b.descuento_precio !== null && b.descuento_precio !== undefined,
    reembolsada: (b) => b.pago_estado === 'reembolsado',
  };

  const formatEuros = (valor) => `${Number(valor).toFixed(2).replace('.', ',')} €`;

  const filteredBookings = Array.isArray(bookings) ? bookings.filter(booking => {
    if (filter === 'lista_espera') return false;
    if (FILTROS_TIPO[filter]) {
      if (!FILTROS_TIPO[filter](booking)) return false;
    } else if (filter !== 'all' && booking.estado !== filter) return false;
    if (search) {
      const searchLower = search.toLowerCase();
      return (
        booking.codigo_reserva?.toLowerCase().includes(searchLower) ||
        booking.socio_nombre?.toLowerCase().includes(searchLower) ||
        booking.socio_apellidos?.toLowerCase().includes(searchLower) ||
        booking.socio_email?.toLowerCase().includes(searchLower)
      );
    }
    return true;
  }) : [];

  const {
    pageItems: paginatedBookings,
    page: bookingsPage,
    pages: bookingsPages,
    total: bookingsTotal,
    setPage: setBookingsPage,
  } = usePagination(filteredBookings, 20);

  const getEstadoBadge = (estado) => {
    const styles = {
      confirmada: 'bg-green-500/20 text-green-300 border border-green-500/30',
      cancelada:  'bg-red-500/20 text-red-300 border border-red-500/30',
      asistida:   'bg-blue-500/20 text-blue-300 border border-blue-500/30'
    };
    return styles[estado] || 'bg-gray-500/20 text-gray-300 border border-gray-500/30';
  };

  const formatDate = (dateString) => {
    if (!dateString) return 'N/A';
    return new Date(dateString).toLocaleDateString('es-ES', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  };

  const formatEventDate = (dateString) => {
    if (!dateString) return 'N/A';
    return new Date(dateString).toLocaleDateString('es-ES', {
      day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  };

  const formatEventDateShort = (dateString) => {
    if (!dateString) return 'N/A';
    return new Date(dateString).toLocaleDateString('es-ES', {
      day: '2-digit', month: 'short', year: 'numeric'
    });
  };

  const filteredEvents = events.filter(event => {
    const now = new Date();
    const eventDate = new Date(event.fecha_evento);
    if (eventStatusFilter === 'upcoming' && eventDate < now) return false;
    if (eventStatusFilter === 'past' && eventDate >= now) return false;
    if (eventSearchTerm) {
      const searchLower = eventSearchTerm.toLowerCase();
      return (
        event.titulo?.toLowerCase().includes(searchLower) ||
        event.descripcion?.toLowerCase().includes(searchLower) ||
        event.ubicacion?.toLowerCase().includes(searchLower)
      );
    }
    return true;
  });

  const {
    pageItems: paginatedEvents,
    page: eventsPage,
    pages: eventsPages,
    total: eventsTotal,
    setPage: setEventsPage,
  } = usePagination(filteredEvents, 12);

  if (loadingEvents) return <Loader fullScreen />;

  if (!selectedEvent) {
    return (
      <div className="p-4 md:p-8 bg-black min-h-screen">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6 mb-8">
          <div>
            <h1 className="text-gradient mb-2 text-2xl md:text-4xl">Gestión de Reservas</h1>
            <p className="text-gray-400 text-sm md:text-lg">Selecciona un evento para ver sus reservas</p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
            <FilterBar
              filters={{ status: eventStatusFilter, featured: undefined }}
              onFilterChange={(f) => setEventStatusFilter(f.status || 'all')}
            />

            <div className="w-full sm:w-80">
              <SearchInput
                value={eventSearchTerm}
                onChange={(val) => setEventSearchTerm(val)}
                onClear={() => setEventSearchTerm('')}
                placeholder="Buscar eventos por nombre..."
              />
            </div>
          </div>
        </div>

        {error && (
          <div className="bg-red-500/20 border border-red-500 text-red-200 px-4 py-3 rounded-lg mb-6">{error}</div>
        )}

        {filteredEvents.length === 0 ? (
          <div className="bg-[#1a1a1a] border border-[#262626] rounded-xl p-12 text-center">
            <Calendar className="mx-auto mb-4 text-gray-600" size={48} />
            <p className="text-gray-400 text-lg">
              {eventSearchTerm ? 'No se encontraron eventos con esos criterios' : 'No hay eventos disponibles'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {paginatedEvents.map((event) => {
              const isPast = new Date(event.fecha_evento) < new Date();
              return (
                <button
                  key={event.id}
                  onClick={() => setSelectedEvent(event)}
                  className="bg-[#1a1a1a] border border-[#262626] rounded-xl p-6 hover:border-primary-500/50 transition-all text-left group"
                >
                  {event.imagen_url && (
                    <div className="mb-4 rounded-lg overflow-hidden">
                      <img src={event.imagen_url} alt={event.titulo} className="w-full h-40 object-cover group-hover:scale-105 transition-transform duration-300" />
                    </div>
                  )}
                  <h3 className="text-xl font-bold text-white mb-2 group-hover:text-primary-300 transition-colors">{event.titulo}</h3>
                  <div className="flex items-center gap-2 text-gray-400 text-sm mb-2">
                    <Calendar size={16} className="text-primary-300" />
                    <span>{formatEventDate(event.fecha_evento)}</span>
                  </div>
                  {event.ubicacion && <p className="text-gray-500 text-sm mb-3">{event.ubicacion}</p>}
                  <div className="flex items-center justify-between mt-4 pt-4 border-t border-[#262626]">
                    <span className={`text-xs font-medium ${isPast ? 'text-gray-500' : 'text-primary-300'}`}>
                      {isPast ? 'Evento finalizado' : 'Evento próximo'}
                    </span>
                    <ChevronDown className="text-primary-300 transform -rotate-90" size={20} />
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <Pagination
          page={eventsPage}
          pages={eventsPages}
          total={eventsTotal}
          onPageChange={setEventsPage}
          itemLabel="eventos"
        />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 bg-black min-h-screen">
      <div className="mb-8">
        <button
          onClick={() => { setSelectedEvent(null); setBookings([]); setSearch(''); setFilter('all'); }}
          className="flex items-center gap-2 text-gray-400 hover:text-white transition-colors mb-4 group"
        >
          <ArrowLeft size={20} className="group-hover:-translate-x-1 transition-transform" />
          <span>Volver a eventos</span>
        </button>

        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6">
          <div className="flex-1">
            <h1 className="text-gradient mb-2 text-2xl md:text-4xl">{selectedEvent.titulo}</h1>
            <div className="flex items-center gap-4 text-gray-400">
              <div className="flex items-center gap-2">
                <Calendar size={16} className="text-primary-300" />
                <span>{formatEventDate(selectedEvent.fecha_evento)}</span>
              </div>
              {selectedEvent.ubicacion && <span className="text-gray-500">• {selectedEvent.ubicacion}</span>}
            </div>
            <p className="text-gray-400 text-lg mt-2">
              {Array.isArray(bookings) ? `${bookings.length} reserva${bookings.length !== 1 ? 's' : ''} total${bookings.length !== 1 ? 'es' : ''}` : 'Cargando reservas...'}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
            <FilterBar
              customFilters={[
                { value: 'all',       label: 'Todas',      count: bookings.length },
                { value: 'confirmada',label: 'Confirmadas',count: bookings.filter(b => b.estado === 'confirmada').length },
                { value: 'asistida',  label: 'Asistidas',  count: bookings.filter(b => b.estado === 'asistida').length },
                { value: 'cancelada', label: 'Canceladas', count: bookings.filter(b => b.estado === 'cancelada').length },
                { value: 'invitacion', label: 'Invitaciones', count: bookings.filter(FILTROS_TIPO.invitacion).length },
                { value: 'descuento', label: 'Descuento', count: bookings.filter(FILTROS_TIPO.descuento).length + descuentosPendientes.length },
                { value: 'reembolsada', label: 'Reembolsadas', count: bookings.filter(FILTROS_TIPO.reembolsada).length },
                { value: 'lista_espera', label: 'Lista de espera', count: listaEspera.length },
              ]}
              activeFilter={filter}
              onFilterChange={(value) => setFilter(value)}
              showCounts={true}
            />

            <div className="w-full sm:w-80">
              <SearchInput
                value={search}
                onChange={(val) => setSearch(val)}
                onClear={() => setSearch('')}
                placeholder="Buscar por código, nombre o email..."
              />
            </div>

            <button
              onClick={() => setShowInviteModal(true)}
              className="px-4 py-3 bg-primary-600 hover:bg-primary-700 text-white rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap"
            >
              <User size={18} />
              Invitar socio
            </button>

            <button
              onClick={() => setShowEventSelector(true)}
              className="px-4 py-3 bg-[#1a1a1a] border border-[#262626] hover:bg-[#262626] text-white rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap"
            >
              <Calendar size={18} />
              Cambiar evento
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="bg-red-500/20 border border-red-500 text-red-200 px-4 py-3 rounded-lg mb-6">{error}</div>
      )}

      {loading ? (
        <Loader fullScreen />
      ) : (
        <>
          {filter === 'lista_espera' && (
            listaEspera.length === 0 ? (
              <div className="bg-[#1a1a1a] border border-[#262626] rounded-xl p-12 text-center">
                <Ticket className="mx-auto mb-4 text-gray-600" size={48} />
                <p className="text-gray-400 text-lg">No hay nadie en la lista de espera</p>
              </div>
            ) : (
              <div className="bg-[#1a1a1a] border border-[#262626] rounded-xl p-6 mb-4">
                <h3 className="text-white font-bold mb-1">Lista de espera</h3>
                <p className="text-gray-500 text-sm mb-4">
                  Cada plaza que se libera se guarda al siguiente de la lista y se le avisa por email.
                </p>
                <div className="space-y-2">
                  {listaEspera
                    .filter((w) => {
                      if (!search) return true;
                      const s = search.toLowerCase();
                      return (
                        w.nombre?.toLowerCase().includes(s) ||
                        w.apellidos?.toLowerCase().includes(s) ||
                        w.email?.toLowerCase().includes(s)
                      );
                    })
                    .map((w) => (
                      <div key={w.id} className="bg-[#0a0a0a] border border-[#262626] rounded-lg p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <span className="text-primary-300 font-bold w-8 text-center">{w.puesto}</span>
                          <div>
                            <p className="text-white text-sm font-semibold">{w.nombre} {w.apellidos}</p>
                            <p className="text-gray-500 text-xs">{w.email} • Apuntado el {formatDate(w.fecha_registro)}</p>
                          </div>
                        </div>
                        {w.estado === 'notificado' ? (
                          <span className="px-3 py-1 rounded-full text-xs font-medium bg-green-500/20 text-green-300 border border-green-500/30">
                            Avisado · plaza guardada hasta {formatDate(w.reservada_hasta)}
                          </span>
                        ) : (
                          <span className="px-3 py-1 rounded-full text-xs font-medium bg-yellow-500/20 text-yellow-300 border border-yellow-500/30">
                            Esperando
                          </span>
                        )}
                      </div>
                    ))}
                </div>
              </div>
            )
          )}

          {filter === 'descuento' && descuentosPendientes.length > 0 && (
            <div className="bg-[#1a1a1a] border border-[#262626] rounded-xl p-6 mb-4">
              <h3 className="text-white font-bold mb-1">Descuentos enviados sin comprar</h3>
              <p className="text-gray-500 text-sm mb-4">
                El socio todavía no ha comprado la entrada. Valen hasta el inicio del evento.
              </p>
              <div className="space-y-2">
                {descuentosPendientes.map((d) => (
                  <div key={d.id} className="bg-[#0a0a0a] border border-[#262626] rounded-lg p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <p className="text-white text-sm font-semibold">{d.socio_nombre} {d.socio_apellidos}</p>
                      <p className="text-gray-500 text-xs">{d.socio_email} • Enviado el {formatDate(d.created_at)}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="px-3 py-1 rounded-full text-xs font-medium bg-yellow-500/20 text-yellow-300 border border-yellow-500/30">
                        {formatEuros(d.precio)}
                      </span>
                      <button
                        onClick={() => handleAnularDescuento(d)}
                        disabled={anulandoDescuentoId === d.id}
                        className="px-3 py-1.5 bg-[#262626] hover:bg-[#333333] disabled:opacity-50 text-white rounded-lg text-sm transition-colors"
                      >
                        {anulandoDescuentoId === d.id ? 'Anulando...' : 'Anular'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {filteredBookings.length === 0 ? (
            filter !== 'lista_espera' &&
            !(filter === 'descuento' && descuentosPendientes.length > 0 && !search) && (
              <div className="bg-[#1a1a1a] border border-[#262626] rounded-xl p-12 text-center">
                <Ticket className="mx-auto mb-4 text-gray-600" size={48} />
                <p className="text-gray-400 text-lg">
                  {search ? 'No se encontraron reservas con esos criterios' : 'No hay reservas en esta categoría'}
                </p>
              </div>
            )
          ) : (
            <div className="space-y-4">
              {paginatedBookings.map((booking) => (
                <div key={booking.id} className="bg-[#1a1a1a] border border-[#262626] rounded-xl p-6 hover:border-primary-500/50 transition-all">
                  <div className="flex items-start justify-between">
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-3">
                        <Ticket className="text-primary-300" size={24} />
                        <h3 className="text-xl font-bold text-white">{booking.codigo_reserva || `Reserva #${booking.id}`}</h3>
                      </div>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
                        <div>
                          <p className="text-gray-500 text-xs mb-1">Usuario</p>
                          <p className="text-white text-sm">
                            {booking.socio_nombre && booking.socio_apellidos
                              ? `${booking.socio_nombre} ${booking.socio_apellidos}`
                              : booking.socio_email || 'N/A'}
                          </p>
                        </div>
                        <div>
                          <p className="text-gray-500 text-xs mb-1">Estado</p>
                          <div className="flex flex-wrap gap-1.5">
                            <span className={`px-3 py-1 rounded-full text-xs font-medium ${getEstadoBadge(booking.estado)}`}>{booking.estado}</span>
                            {Boolean(booking.es_invitacion) && (
                              <span className="px-3 py-1 rounded-full text-xs font-medium bg-purple-500/20 text-purple-300 border border-purple-500/30">Invitación</span>
                            )}
                            {FILTROS_TIPO.descuento(booking) && (
                              <span className="px-3 py-1 rounded-full text-xs font-medium bg-yellow-500/20 text-yellow-300 border border-yellow-500/30">Descuento {formatEuros(booking.descuento_precio)}</span>
                            )}
                            {FILTROS_TIPO.reembolsada(booking) && (
                              <span className="px-3 py-1 rounded-full text-xs font-medium bg-gray-500/20 text-gray-300 border border-gray-500/30">Reembolsada</span>
                            )}
                          </div>
                        </div>
                        <div>
                          <p className="text-gray-500 text-xs mb-1">Entradas</p>
                          <p className="text-white text-sm">{booking.numero_entradas || 1}</p>
                        </div>
                        <div>
                          <p className="text-gray-500 text-xs mb-1">Fecha Reserva</p>
                          <p className="text-white text-sm">{formatDate(booking.created_at)}</p>
                        </div>
                      </div>
                      {booking.fecha_asistencia && (
                        <div className="flex items-center gap-2 text-gray-300 text-sm">
                          <Calendar size={16} className="text-primary-300" />
                          <span>Asistencia: {formatDate(booking.fecha_asistencia)}</span>
                        </div>
                      )}
                    </div>
                    <div className="flex flex-col gap-2 ml-4">
                      {booking.estado === 'confirmada' && (
                        <>
                          <button
                            onClick={() => setResendModalBooking(booking)}
                            className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white rounded-lg text-sm transition-colors"
                          >
                            Reenviar
                          </button>
                          {esPagadaSinDevolver(booking) ? (
                            <button
                              onClick={() => handleRefundBooking(booking)}
                              disabled={refundingId === booking.id}
                              className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-lg text-sm transition-colors"
                            >
                              {refundingId === booking.id ? 'Reembolsando...' : 'Cancelar y reembolsar'}
                            </button>
                          ) : (
                            <button onClick={() => handleCancelBooking(booking.id)} className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm transition-colors">
                              Cancelar
                            </button>
                          )}
                        </>
                      )}
                      {booking.estado === 'cancelada' && esPagadaSinDevolver(booking) && (
                        <button
                          onClick={() => handleRefundBooking(booking)}
                          disabled={refundingId === booking.id}
                          className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-lg text-sm transition-colors"
                        >
                          {refundingId === booking.id ? 'Reembolsando...' : 'Reembolsar'}
                        </button>
                      )}
                      <button onClick={() => setSelectedBooking(booking)} className="px-4 py-2 bg-[#262626] hover:bg-[#333333] text-white rounded-lg text-sm transition-colors">
                        Ver Detalles
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <Pagination
            page={bookingsPage}
            pages={bookingsPages}
            total={bookingsTotal}
            onPageChange={setBookingsPage}
            itemLabel="reservas"
          />
        </>
      )}

      {/* Selector de eventos */}
      {showEventSelector && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4" onClick={() => setShowEventSelector(false)}>
          <div className="bg-[#1a1a1a] border border-[#262626] rounded-xl p-8 max-w-4xl w-full max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
              <h2 className="text-2xl font-bold text-white">Seleccionar Evento</h2>
              <button onClick={() => setShowEventSelector(false)} className="text-gray-400 hover:text-white text-2xl">×</button>
            </div>
            <div className="grid gap-4">
              {events.map((event) => {
                const isPast = new Date(event.fecha_evento) < new Date();
                const isSelected = selectedEvent?.id === event.id;
                return (
                  <button
                    key={event.id}
                    onClick={() => { setSelectedEvent(event); setShowEventSelector(false); }}
                    className={`bg-[#0a0a0a] border rounded-xl p-4 hover:border-primary-500/50 transition-all text-left flex items-start gap-4 ${isSelected ? 'border-primary-500' : 'border-[#262626]'}`}
                  >
                    {event.imagen_url && <img src={event.imagen_url} alt={event.titulo} className="w-24 h-24 object-cover rounded-lg" />}
                    <div className="flex-1">
                      <h3 className="text-lg font-bold text-white mb-1">{event.titulo}</h3>
                      <div className="flex items-center gap-2 text-gray-400 text-sm">
                        <Calendar size={14} className="text-primary-300" />
                        <span>{formatEventDateShort(event.fecha_evento)}</span>
                        {isPast && <span className="text-gray-600">• Finalizado</span>}
                      </div>
                      {event.ubicacion && <p className="text-gray-500 text-sm mt-1">{event.ubicacion}</p>}
                    </div>
                    {isSelected && (
                      <div className="text-primary-300">
                        <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                        </svg>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Detalle de la reserva */}
      {selectedBooking && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4" onClick={() => setSelectedBooking(null)}>
          <div className="bg-[#1a1a1a] border border-[#262626] rounded-xl p-8 max-w-2xl w-full" onClick={(e) => e.stopPropagation()}>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
              <h2 className="text-2xl font-bold text-white">Detalles de Reserva</h2>
              <button onClick={() => setSelectedBooking(null)} className="text-gray-400 hover:text-white text-2xl">×</button>
            </div>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-gray-500 text-sm mb-1">Código de Reserva</p>
                  <p className="text-white font-mono">{selectedBooking.codigo_reserva || 'N/A'}</p>
                </div>
                <div>
                  <p className="text-gray-500 text-sm mb-1">Estado</p>
                  <span className={`px-3 py-1 rounded-full text-xs font-medium ${getEstadoBadge(selectedBooking.estado)}`}>{selectedBooking.estado}</span>
                </div>
              </div>
              <div>
                <p className="text-gray-500 text-sm mb-1">Evento</p>
                <p className="text-white text-lg font-semibold">{selectedEvent.titulo}</p>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-gray-500 text-sm mb-1">Usuario</p>
                  <p className="text-white">{selectedBooking.socio_nombre} {selectedBooking.socio_apellidos}</p>
                  <p className="text-gray-400 text-sm">{selectedBooking.socio_email}</p>
                </div>
                <div>
                  <p className="text-gray-500 text-sm mb-1">Número de Socio</p>
                  <p className="text-white">{selectedBooking.numero_socio || 'No aplica'}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-gray-500 text-sm mb-1">Entradas</p>
                  <p className="text-white">{selectedBooking.numero_entradas || 1}</p>
                </div>
                <div>
                  <p className="text-gray-500 text-sm mb-1">Fecha de Reserva</p>
                  <p className="text-white">{formatDate(selectedBooking.created_at)}</p>
                </div>
              </div>
              {selectedBooking.fecha_asistencia && (
                <div>
                  <p className="text-gray-500 text-sm mb-1">Fecha de Asistencia</p>
                  <p className="text-white">{formatDate(selectedBooking.fecha_asistencia)}</p>
                </div>
              )}
            </div>
            <div className="mt-6 flex gap-3">
              <button onClick={() => setSelectedBooking(null)} className="flex-1 px-4 py-2 bg-[#262626] hover:bg-[#333333] text-white rounded-lg transition-colors">Cerrar</button>
              {esPagadaSinDevolver(selectedBooking) &&
              ['confirmada', 'cancelada'].includes(selectedBooking.estado) ? (
                <button
                  onClick={() => { handleRefundBooking(selectedBooking); setSelectedBooking(null); }}
                  className="flex-1 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors"
                >
                  {selectedBooking.estado === 'confirmada' ? 'Cancelar y reembolsar' : 'Reembolsar'}
                </button>
              ) : selectedBooking.estado === 'confirmada' && (
                <button
                  onClick={() => { handleCancelBooking(selectedBooking.id); setSelectedBooking(null); }}
                  className="flex-1 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors"
                >
                  Cancelar Reserva
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Reenviar entrada */}
      {resendModalBooking && (
        <div
          className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4"
          onClick={() => resendStatus !== 'sending' && closeResendModal()}
        >
          <div
            className="bg-[#1a1a1a] border border-[#262626] rounded-xl p-8 max-w-md w-full"
            onClick={(e) => e.stopPropagation()}
          >
            {resendStatus === 'idle' && (
              <>
                <h2 className="text-xl font-bold text-white mb-2">Reenviar entrada</h2>
                <p className="text-gray-400 text-sm mb-1">
                  Se va a regenerar el QR y reenviar el email de confirmación a:
                </p>
                <p className="text-white font-semibold mb-1">
                  {resendModalBooking.socio_nombre} {resendModalBooking.socio_apellidos}
                </p>
                <p className="text-gray-500 text-sm mb-6 font-mono">
                  {resendModalBooking.socio_email}
                </p>
                <div className="flex gap-3">
                  <button
                    onClick={closeResendModal}
                    className="flex-1 px-4 py-2 bg-[#262626] hover:bg-[#333333] text-white rounded-lg transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={handleResendTicket}
                    className="flex-1 px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white rounded-lg transition-colors"
                  >
                    Reenviar
                  </button>
                </div>
              </>
            )}

            {resendStatus === 'sending' && (
              <div className="py-6 text-center">
                <Loader size="md" />
                <p className="text-gray-400 text-sm mt-4">Regenerando QR y enviando email...</p>
              </div>
            )}

            {resendStatus === 'success' && (
              <div className="text-center">
                <p className="text-green-400 text-lg font-semibold mb-2">Entrada reenviada</p>
                <p className="text-gray-400 text-sm mb-6">{resendMessage}</p>
                <button
                  onClick={closeResendModal}
                  className="w-full px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white rounded-lg transition-colors"
                >
                  Cerrar
                </button>
              </div>
            )}

            {resendStatus === 'error' && (
              <div className="text-center">
                <p className="text-red-400 text-lg font-semibold mb-2">No se pudo reenviar</p>
                <p className="text-gray-400 text-sm mb-6">{resendMessage}</p>
                <div className="flex gap-3">
                  <button
                    onClick={closeResendModal}
                    className="flex-1 px-4 py-2 bg-[#262626] hover:bg-[#333333] text-white rounded-lg transition-colors"
                  >
                    Cerrar
                  </button>
                  <button
                    onClick={handleResendTicket}
                    className="flex-1 px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white rounded-lg transition-colors"
                  >
                    Reintentar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Invitar a un socio */}
      <InvitarSocioModal
        isOpen={showInviteModal}
        onClose={() => setShowInviteModal(false)}
        event={selectedEvent}
        onSent={() => fetchBookings(selectedEvent.id)}
      />
    </div>
  );
};

export default AdminBookings;