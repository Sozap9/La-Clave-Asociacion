import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  getMyBookings,
  getMiListaEspera,
  salirListaEspera,
  cancelBooking,
  retryBookingPayment,
  solicitarReembolso,
} from "../api/eventsApi";
import {
  Calendar,
  MapPin,
  Clock,
  Ticket,
  QrCode,
  X,
  AlertCircle,
  CheckCircle,
  XCircle,
  RotateCcw,
} from "lucide-react";
import Button from "../components/common/Button";
import Loader from "../components/common/Loader";
import EventDetail from "../components/events/EventDetail";
import FilterBar from "../components/UI/FilterBar";
import SearchInput from "../components/UI/SearchInput";
import Pagination from "../components/UI/Pagination";
import { usePagination } from "../hooks/usePagination";
import EmptyState from "../components/common/EmptyState";

// Un evento acaba en hora_fin, como en el backend; si hora_fin < hora_evento,
// acaba al día siguiente
const esEventoFinalizado = (booking) => {
  if (!booking?.fecha_evento) return false;
  const fechaEvento = new Date(booking.fecha_evento);
  const [horaInicioH, horaInicioM] = (booking.hora_evento || "00:00:00")
    .split(":")
    .map(Number);
  const [horaFinH, horaFinM] = (booking.hora_fin || "23:59:59")
    .split(":")
    .map(Number);
  const cruzaMedianoche =
    horaFinH * 60 + horaFinM < horaInicioH * 60 + horaInicioM;
  const finEvento = new Date(
    fechaEvento.getFullYear(),
    fechaEvento.getMonth(),
    fechaEvento.getDate() + (cruzaMedianoche ? 1 : 0),
    horaFinH || 0,
    horaFinM || 0,
    0
  );
  return finEvento <= new Date();
};

// La devolución se puede pedir hasta 1 hora antes del inicio, como en el backend
const MARGEN_DEVOLUCION_MS = 60 * 60 * 1000;

const esEntradaPagada = (booking) => Number(booking.precio_pagado) > 0;

// Pagó cuando ya no quedaba plaza y se le devolvió solo: la reserva nunca
// llegó a confirmarse, así que no tiene precio_pagado
const esPagoSinPlaza = (booking) =>
  booking.estado === "cancelada" &&
  booking.reembolso_estado === "aceptada" &&
  !esEntradaPagada(booking);

const puedePedirDevolucion = (booking) => {
  if (booking.estado !== "confirmada" || !esEntradaPagada(booking)) return false;
  if (booking.reembolso_estado) return false;
  const fecha = new Date(booking.fecha_evento);
  const [hora, minuto] = (booking.hora_evento || "00:00").split(":").map(Number);
  const inicio = new Date(
    fecha.getFullYear(),
    fecha.getMonth(),
    fecha.getDate(),
    hora || 0,
    minuto || 0,
  );
  return Date.now() < inicio.getTime() - MARGEN_DEVOLUCION_MS;
};

const MisEntradas = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [bookings, setBookings] = useState([]);
  const [filteredBookings, setFilteredBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("upcoming");
  const [searchTerm, setSearchTerm] = useState("");

  // Se lee antes de limpiar la URL
  const [cameFromSuccessfulPayment] = useState(
    () => searchParams.get("pago") === "exitoso"
  );

  const [pagoBookingId] = useState(() => searchParams.get("booking_id"));

  // ?ver={id} viene del email: se abre el QR de esa reserva
  const [verBookingId] = useState(() => searchParams.get("ver"));

  // Modal Evento
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [showEventModal, setShowEventModal] = useState(false);

  // Modal QR
  const [selectedBooking, setSelectedBooking] = useState(null);
  const [showQRModal, setShowQRModal] = useState(false);

  // Modal Cancelar
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [cancelSuccess, setCancelSuccess] = useState(false);

  // Modal Devolución
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [refundReason, setRefundReason] = useState("");
  const [requestingRefund, setRequestingRefund] = useState(false);
  const [refundSuccess, setRefundSuccess] = useState(false);
  const [refundError, setRefundError] = useState("");

  // Reanudar el pago de una reserva esperando_pago
  // Listas de espera en las que está el socio
  const [listaEspera, setListaEspera] = useState([]);
  const [saliendoListaId, setSaliendoListaId] = useState(null);

  const [payingBookingId, setPayingBookingId] = useState(null);
  const [payError, setPayError] = useState("");

  // Al volver atrás desde Stripe, el navegador puede restaurar la página
  // desde la bfcache con el botón en "Redirigiendo...": pageshow lo libera
  useEffect(() => {
    const handlePageShow = (event) => {
      if (event.persisted) {
        setPayingBookingId(null);
        fetchBookings();
      }
    };
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
    // eslint-disable-next-line
  }, []);

  // Quita ?pago y ?ver de la URL
  useEffect(() => {
    if (
      searchParams.get("pago") ||
      searchParams.get("ver") ||
      searchParams.get("booking_id")
    ) {
      setSearchParams({}, { replace: true });
    }
    // eslint-disable-next-line
  }, []);

  useEffect(() => {
    fetchBookings();
  }, []);

  // Tras pagar, el webhook tarda unos segundos: se recarga un par de veces
  useEffect(() => {
    if (!cameFromSuccessfulPayment) return;

    const retries = [3000, 6000, 10000];
    const timers = retries.map((ms) => setTimeout(() => fetchBookings(), ms));

    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line
  }, [cameFromSuccessfulPayment]);

  useEffect(() => {
    applyFilters();
  }, [filter, bookings, searchTerm]);

  useEffect(() => {
    if (!verBookingId || bookings.length === 0) return;

    const booking = bookings.find((b) => String(b.id) === String(verBookingId));
    if (booking) {
      setSelectedBooking(booking);
      setShowQRModal(true);
    }
    // eslint-disable-next-line
  }, [verBookingId, bookings]);

  const fetchBookings = async () => {
    setLoading(true);
    setError("");

    try {
      const token = localStorage.getItem("token");
      if (!token) {
        navigate("/login");
        return;
      }

      const result = await getMyBookings(token);

      try {
        const resultLista = await getMiListaEspera(token);
        setListaEspera(resultLista.success ? resultLista.data || [] : []);
      } catch {
        setListaEspera([]);
      }

      if (result.success) {
        // Las canceladas no se muestran, salvo las devueltas (en "Todos")
        const activeBookings = (result.data || []).filter(
          (b) => b.estado !== "cancelada" || b.reembolso_estado === "aceptada"
        );

        setBookings(activeBookings);
      } else {
        setError(result.message || "Error al cargar tus entradas");
      }
    } catch (err) {
      console.error("Error fetching bookings:", err);
      setError("Error de conexión. Intenta de nuevo.");
    } finally {
      setLoading(false);
    }
  };

  const applyFilters = () => {
    let filtered = [...bookings];

    if (searchTerm.trim()) {
      filtered = filtered.filter((b) =>
        b.evento_titulo.toLowerCase().includes(searchTerm.toLowerCase())
      );
    }

    switch (filter) {
      case "upcoming":
        filtered = filtered.filter(
          (b) =>
            (b.estado === "confirmada" ||
              b.estado === "esperando_pago" ||
              esPagoSinPlaza(b)) &&
            !esEventoFinalizado(b)
        );
        break;
      case "past":
        filtered = filtered.filter(
          (b) =>
            b.estado === "asistida" ||
            (b.estado === "confirmada" && esEventoFinalizado(b))
        );
        break;
      case "all":
        break;
      default:
        break;
    }

    filtered.sort(
      (a, b) => new Date(b.fecha_evento) - new Date(a.fecha_evento)
    );

    setFilteredBookings(filtered);
  };

  const handleViewEvent = (booking) => {
    const eventData = {
      id: booking.event_id,
      titulo: booking.evento_titulo,
      descripcion: booking.descripcion || "",
      descripcion_corta: booking.descripcion_corta || "",
      fecha_evento: booking.fecha_evento,
      hora_evento: booking.hora_evento,
      ubicacion: booking.ubicacion,
      direccion: booking.direccion || "",
      imagen_cartel_url: booking.imagen_cartel_url,
      aforo_maximo: booking.aforo_maximo || 0,
      entradas_disponibles: booking.entradas_disponibles || 0,
      precio_socio: booking.precio_socio || 0,
      precio_invitado: booking.precio_invitado || 0,
      permite_invitados: booking.permite_invitados || false,
      destacado: booking.destacado || false,
      edad_minima: booking.edad_minima || 18,
      tags: booking.tags,
      artistas: booking.artistas,
    };

    setSelectedEvent(eventData);
    setShowEventModal(true);
  };

  const handleViewQR = (booking, e) => {
    e.stopPropagation();
    setSelectedBooking(booking);
    setShowQRModal(true);
  };

  const handleCancelClick = (booking, e) => {
    e.stopPropagation();
    setSelectedBooking(booking);
    setShowCancelModal(true);
    setCancelReason("");
    setCancelSuccess(false);
  };

  const handleCancelBooking = async () => {
    setCancelling(true);

    try {
      const token = localStorage.getItem("token");
      const result = await cancelBooking(
        selectedBooking.id,
        token,
        cancelReason
      );

      if (result.success) {
        setCancelSuccess(true);
        setTimeout(() => {
          setShowCancelModal(false);
          fetchBookings();
        }, 1500);
      } else {
        alert(result.message || "Error al cancelar la reserva");
      }
    } catch (err) {
      alert("Error al cancelar la reserva. Intenta de nuevo.");
    } finally {
      setCancelling(false);
    }
  };

  const handleRefundClick = (booking, e) => {
    e.stopPropagation();
    setSelectedBooking(booking);
    setRefundReason("");
    setRefundError("");
    setRefundSuccess(false);
    setShowRefundModal(true);
  };

  const handleRequestRefund = async () => {
    setRequestingRefund(true);
    setRefundError("");

    try {
      const token = localStorage.getItem("token");
      const result = await solicitarReembolso(
        selectedBooking.id,
        token,
        refundReason
      );

      if (result.success) {
        setRefundSuccess(true);
        setTimeout(() => {
          setShowRefundModal(false);
          fetchBookings();
        }, 2500);
      } else {
        setRefundError(
          result.errors?.[0]?.message ||
            result.message ||
            "No se pudo enviar la solicitud"
        );
      }
    } catch {
      setRefundError("Error de conexión. Intenta de nuevo.");
    } finally {
      setRequestingRefund(false);
    }
  };

  const handlePayNow = async (booking, e) => {
    e.stopPropagation();
    setPayError("");
    setPayingBookingId(booking.id);

    // Si la redirección no llega, el botón se libera a los 10 s
    const safetyTimeout = setTimeout(() => {
      setPayingBookingId((current) => (current === booking.id ? null : current));
    }, 10000);

    try {
      const token = localStorage.getItem("token");
      const result = await retryBookingPayment(booking.id, token);

      if (result.success && result.data?.checkout_url) {
        window.location.href = result.data.checkout_url;
      } else {
        clearTimeout(safetyTimeout);
        setPayError(result.message || "No se pudo iniciar el pago");
        setPayingBookingId(null);
      }
    } catch (err) {
      clearTimeout(safetyTimeout);
      setPayError("Error de conexión. Intenta de nuevo.");
      setPayingBookingId(null);
    }
  };

  const handleSalirListaEspera = async (entrada, e) => {
    e.stopPropagation();
    if (!confirm("¿Seguro que quieres salir de la lista de espera? Perderás tu puesto.")) return;

    setSaliendoListaId(entrada.id);
    setPayError("");
    try {
      const token = localStorage.getItem("token");
      const result = await salirListaEspera(entrada.event_id, token);
      if (result.success) {
        setListaEspera((actual) => actual.filter((w) => w.id !== entrada.id));
      } else {
        setPayError(result.message || "No se pudo salir de la lista de espera");
      }
    } catch {
      setPayError("Error de conexión. Intenta de nuevo.");
    } finally {
      setSaliendoListaId(null);
    }
  };

  const formatPlazo = (fecha) =>
    new Date(fecha).toLocaleString("es-ES", {
      weekday: "long",
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    });

  const formatDate = (dateString) => {
    const date = new Date(dateString);
    return date.toLocaleDateString("es-ES", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };

  const formatTime = (timeString) => {
    if (!timeString) return "";
    return timeString.substring(0, 5);
  };

  const getStatusBadge = (estado) => {
    const badges = {
      confirmada: {
        text: "Confirmada",
        icon: CheckCircle,
        className: "bg-[#1a1a1a] text-gray-300 border-[#333333]",
      },
      esperando_pago: {
        text: "Pago Pendiente",
        icon: Clock,
        className: "bg-amber-500/10 text-amber-300 border-amber-500/40",
      },
      asistida: {
        text: "Asistida",
        icon: CheckCircle,
        className: "bg-[#1a1a1a] text-gray-300 border-[#333333]",
      },
      no_asistida: {
        text: "No Asistida",
        icon: AlertCircle,
        className: "bg-[#1a1a1a] text-gray-400 border-[#333333]",
      },
      reembolsada: {
        text: "Devuelta",
        icon: RotateCcw,
        className: "bg-[#1a1a1a] text-gray-400 border-[#333333]",
      },
      lista_espera: {
        text: "Lista de espera",
        icon: Clock,
        className: "bg-amber-500/10 text-amber-300 border-amber-500/40",
      },
    };

    const badge = badges[estado] || badges.confirmada;
    const Icon = badge.icon;

    return (
      <span
        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs 
                        font-medium border ${badge.className}`}
      >
        <Icon size={12} />
        {badge.text}
      </span>
    );
  };

  // Las pagadas no se cancelan: se pide la devolución
  const canCancel = (booking) => {
    const isFuture = !esEventoFinalizado(booking);
    // Las esperando_pago se pueden cancelar siempre
    if (booking.estado === "esperando_pago") return true;
    return (
      booking.estado === "confirmada" && isFuture && !esEntradaPagada(booking)
    );
  };

  // Se ven en Próximos y en Todos, como una entrada más
  const listaEsperaVisible =
    filter === "past"
      ? []
      : listaEspera.filter(
          (w) =>
            !searchTerm.trim() ||
            w.evento_titulo.toLowerCase().includes(searchTerm.toLowerCase())
        );

  const counts = {
    all: bookings.length + listaEspera.length,
    upcoming: listaEspera.length + bookings.filter(
      (b) =>
        (b.estado === "confirmada" ||
          b.estado === "esperando_pago" ||
          esPagoSinPlaza(b)) &&
        !esEventoFinalizado(b)
    ).length,
    past: bookings.filter(
      (b) =>
        b.estado === "asistida" ||
        (b.estado === "confirmada" && esEventoFinalizado(b))
    ).length,
  };

  // Filtros con su contador
  const entradaFilters = [
    { value: "upcoming", label: "Próximos", count: counts.upcoming },
    { value: "past",     label: "Pasados",  count: counts.past     },
    { value: "all",      label: "Todos",    count: counts.all      },
  ];

  // Texto vacío según el filtro
  const emptyTitle = searchTerm
    ? "No se encontraron eventos"
    : filter === "upcoming"
      ? "No tienes eventos próximos"
      : filter === "past"
        ? "No tienes eventos pasados"
        : "No tienes entradas";

  const emptySubtitle = searchTerm
    ? `No hay resultados para "${searchTerm}"`
    : filter !== "all"
      ? "Intenta con otro filtro"
      : "Reserva tu primera entrada para un evento";

  const { pageItems: paginatedBookings, page, pages, total, setPage } =
    usePagination(filteredBookings, 10);

  return (
    <div className="min-h-screen py-20 px-4 bg-black">
      <div className="container-custom max-w-6xl">
        {/* Cabecera */}
        <div className="mb-8 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6">
          <div>
            <h1 className="text-gradient mb-2 text-2xl md:text-4xl">Mis Entradas</h1>
            <p className="text-gray-400 text-sm md:text-lg">
              Gestiona tus reservas y entradas
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 lg:pt-1">
            <FilterBar
              customFilters={entradaFilters}
              activeFilter={filter}
              onFilterChange={setFilter}
              showCounts={true}
            />

            <div className="w-full sm:w-80">
              <SearchInput
                value={searchTerm}
                onChange={setSearchTerm}
                onClear={() => setSearchTerm("")}
                placeholder="Buscar por evento..."
                debounceMs={300}
              />
            </div>
          </div>
        </div>

        {/* Error */}
        {error && (
          <div className="bg-red-500/20 border border-red-500 text-red-200 px-4 py-3 rounded-lg mb-8">
            {error}
          </div>
        )}

        {cameFromSuccessfulPayment &&
          bookings
            .filter(
              (b) => String(b.id) === String(pagoBookingId) && esPagoSinPlaza(b)
            )
            .map((b) => (
              <div
                key={b.id}
                role="status"
                className="bg-yellow-500/20 border border-yellow-500 text-yellow-200 px-4 py-3 rounded-lg mb-8"
              >
                {b.reembolso_respuesta}
              </div>
            ))}

        {payError && (
          <div className="bg-red-500/20 border border-red-500 text-red-200 px-4 py-3 rounded-lg mb-8">
            {payError}
          </div>
        )}

        {/* Cargando */}
        {loading && <Loader size="lg" />}

        {/* Listas de espera */}
        {!loading && listaEsperaVisible.length > 0 && (
          <div className="space-y-4 mb-4">
            {listaEsperaVisible.map((entrada) => (
              <div
                key={`lista-${entrada.id}`}
                onClick={() => navigate(`/eventos?evento=${entrada.event_id}`)}
                className="bg-[#0a0a0a] border border-[#262626] rounded-xl overflow-hidden 
                          hover:border-primary-500/50 transition-all group cursor-pointer"
              >
                <div className="flex flex-col sm:flex-row sm:items-stretch">
                  {/* Imagen */}
                  <div className="relative sm:w-40 h-48 sm:h-auto flex-shrink-0 bg-[#1a1a1a] self-stretch">
                    {entrada.imagen_cartel_url ? (
                      <img
                        src={`${import.meta.env.VITE_BASE_URL}${entrada.imagen_cartel_url}`}
                        alt={entrada.evento_titulo}
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center">
                        <Ticket className="text-gray-600" size={32} />
                      </div>
                    )}
                  </div>

                  {/* Información */}
                  <div className="flex-1 p-5 flex flex-col justify-between">
                    <div className="flex items-start justify-between gap-4 mb-3">
                      <div className="flex-1">
                        <h3
                          className="text-xl font-light text-white mb-2 uppercase tracking-wide 
                                      group-hover:text-primary-300 transition-colors"
                        >
                          {entrada.evento_titulo}
                        </h3>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-400">
                          <div className="flex items-center gap-1.5">
                            <Calendar className="text-primary-300" size={14} />
                            <span>{formatDate(entrada.fecha_evento)}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Clock className="text-primary-300" size={14} />
                            <span>{formatTime(entrada.hora_evento)}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <MapPin className="text-primary-300" size={14} />
                            <span>{entrada.ubicacion}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex-shrink-0">
                        {getStatusBadge("lista_espera")}
                      </div>
                    </div>

                    <p className="mb-3 text-sm text-amber-300">
                      {entrada.estado === "notificado" && entrada.reservada_hasta
                        ? `Lista de espera · te guardamos la plaza hasta el ${formatPlazo(entrada.reservada_hasta)}`
                        : `Lista de espera · puesto ${entrada.puesto}`}
                    </p>

                    <div className="flex gap-2">
                      {entrada.estado === "notificado" && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/eventos?evento=${entrada.event_id}`);
                          }}
                          className="btn btn-primary text-sm px-4 py-2 flex items-center gap-2"
                        >
                          <Ticket size={16} />
                          Comprar entrada
                        </button>
                      )}

                      <button
                        onClick={(e) => handleSalirListaEspera(entrada, e)}
                        disabled={saliendoListaId === entrada.id}
                        className="btn btn-outline text-sm px-4 py-2 flex items-center gap-2 disabled:opacity-60"
                      >
                        <XCircle size={16} />
                        {saliendoListaId === entrada.id ? "Procesando..." : "Salir de la lista"}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Entradas */}
        {!loading && filteredBookings.length > 0 && (
          <div className="space-y-4">
            {paginatedBookings.map((booking) => (
              <div
                key={booking.id}
                onClick={() => handleViewEvent(booking)}
                className="bg-[#0a0a0a] border border-[#262626] rounded-xl overflow-hidden 
                          hover:border-primary-500/50 transition-all group cursor-pointer"
              >
                <div className="flex flex-col sm:flex-row sm:items-stretch">
                  {/* Imagen */}
                  <div className="relative sm:w-40 h-48 sm:h-auto flex-shrink-0 bg-[#1a1a1a] self-stretch">
                    {booking.imagen_cartel_url ? (
                      <img
                        src={`${import.meta.env.VITE_BASE_URL}${booking.imagen_cartel_url}`}
                        alt={booking.evento_titulo}
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center">
                        <Ticket className="text-gray-600" size={32} />
                      </div>
                    )}
                  </div>

                  {/* Información */}
                  <div className="flex-1 p-5 flex flex-col justify-between">
                    <div className="flex items-start justify-between gap-4 mb-3">
                      <div className="flex-1">
                        <h3
                          className="text-xl font-light text-white mb-2 uppercase tracking-wide 
                                      group-hover:text-primary-300 transition-colors"
                        >
                          {booking.evento_titulo}
                        </h3>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-400">
                          <div className="flex items-center gap-1.5">
                            <Calendar className="text-primary-300" size={14} />
                            <span>{formatDate(booking.fecha_evento)}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Clock className="text-primary-300" size={14} />
                            <span>{formatTime(booking.hora_evento)}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <MapPin className="text-primary-300" size={14} />
                            <span>{booking.ubicacion}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex-shrink-0">
                        {getStatusBadge(
                          booking.estado === "cancelada" &&
                            booking.reembolso_estado === "aceptada"
                            ? "reembolsada"
                            : booking.estado
                        )}
                      </div>
                    </div>

                    <div className="mb-3">
                      <span className="text-xs text-gray-500">Código: </span>
                      <span className="font-mono text-sm text-primary-300">
                        {booking.codigo_reserva}
                      </span>
                    </div>

                    {booking.estado === "confirmada" &&
                      booking.reembolso_estado === "pendiente" && (
                        <p className="mb-3 text-sm text-amber-300">
                          Devolución solicitada: la estamos revisando. Tu
                          entrada sigue siendo válida mientras tanto.
                        </p>
                      )}

                    {booking.estado === "confirmada" &&
                      booking.reembolso_estado === "rechazada" && (
                        <p className="mb-3 text-sm text-gray-400">
                          Devolución no aceptada
                          {booking.reembolso_respuesta
                            ? `: ${booking.reembolso_respuesta}`
                            : ""}
                        </p>
                      )}

                    {esPagoSinPlaza(booking) && booking.reembolso_respuesta && (
                      <p className="mb-3 text-sm text-gray-400">
                        {booking.reembolso_respuesta}
                      </p>
                    )}

                    <div className="flex gap-2">
                      {booking.estado === "confirmada" && (
                        <button
                          onClick={(e) => handleViewQR(booking, e)}
                          className="btn btn-primary text-sm px-4 py-2 flex items-center gap-2"
                        >
                          <QrCode size={16} />
                          Ver QR
                        </button>
                      )}

                      {booking.estado === "esperando_pago" && (
                        <button
                          onClick={(e) => handlePayNow(booking, e)}
                          disabled={payingBookingId === booking.id}
                          className="btn btn-primary text-sm px-4 py-2 flex items-center gap-2 disabled:opacity-60"
                        >
                          <Clock size={16} />
                          {payingBookingId === booking.id
                            ? "Redirigiendo..."
                            : "Pagar ahora"}
                        </button>
                      )}

                      {canCancel(booking) && (
                        <button
                          onClick={(e) => handleCancelClick(booking, e)}
                          className="btn btn-outline text-sm px-4 py-2 flex items-center gap-2"
                        >
                          <XCircle size={16} />
                          Cancelar
                        </button>
                      )}

                      {puedePedirDevolucion(booking) && (
                        <button
                          onClick={(e) => handleRefundClick(booking, e)}
                          className="btn btn-outline text-sm px-4 py-2 flex items-center gap-2"
                        >
                          <RotateCcw size={16} />
                          Solicitar devolución
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        <Pagination
          page={page}
          pages={pages}
          total={total}
          onPageChange={setPage}
          itemLabel="entradas"
        />

        {/* Sin resultados */}
        {!loading && filteredBookings.length === 0 && listaEsperaVisible.length === 0 && !error && (
          <EmptyState
            icon={Ticket}
            title={emptyTitle}
            subtitle={emptySubtitle}
            action={
              filter === "all" && !searchTerm ? (
                <Button variant="primary" to="/eventos">
                  Ver Eventos Disponibles
                </Button>
              ) : null
            }
          />
        )}
      </div>

      {/* Modal del evento */}
      <EventDetail
        event={selectedEvent}
        isOpen={showEventModal}
        onClose={() => setShowEventModal(false)}
      />

      {/* Modal del QR */}
      {showQRModal && selectedBooking && (
        <>
          <div
            className="fixed inset-0 bg-black/90 z-50"
            onClick={() => setShowQRModal(false)}
          />
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="bg-[#0a0a0a] max-w-md w-full border border-[#262626] p-6">
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-2xl font-light text-white uppercase tracking-wide">
                  Tu Entrada
                </h3>
                <button
                  onClick={() => setShowQRModal(false)}
                  className="text-gray-400 hover:text-white transition-colors"
                >
                  <X size={24} />
                </button>
              </div>

              <div className="text-center space-y-6">
                <div>
                  <p className="text-gray-500 text-xs uppercase tracking-widest mb-1">
                    Evento
                  </p>
                  <p className="text-white text-lg font-light uppercase tracking-wide">
                    {selectedBooking.evento_titulo}
                  </p>
                </div>

                <div className="bg-white p-6">
                  {selectedBooking.qr_code_url ? (
                    <>
                      <img
                        src={
                          selectedBooking.qr_code_url.startsWith("data:")
                            ? selectedBooking.qr_code_url
                            : `${import.meta.env.VITE_BASE_URL}${selectedBooking.qr_code_url}`
                        }
                        alt="QR Code"
                        className="w-full h-auto"
                        onError={(e) => {
                          console.error("Error cargando QR:", e);
                          console.error("URL completa:", e.target.src);
                          console.error(
                            "QR path en BD:",
                            selectedBooking.qr_code_url
                          );
                          e.target.style.display = "none";
                          e.target.nextElementSibling.style.display = "block";
                        }}
                      />
                      <div
                        style={{ display: "none" }}
                        className="py-12 text-gray-400 text-sm"
                      >
                        <p className="mb-2">Error al cargar QR</p>
                        <p className="text-xs text-red-400 mb-2">
                          Ruta: {selectedBooking.qr_code_url}
                        </p>
                        <p className="text-xs text-gray-500">
                          Verifica la consola del navegador (F12) para más
                          detalles
                        </p>
                      </div>
                    </>
                  ) : (
                    <div className="py-12 text-gray-400">
                      <p className="mb-2">QR no disponible</p>
                      <p className="text-xs text-gray-500">
                        El código QR no se generó correctamente para esta
                        reserva. Contacta con el administrador.
                      </p>
                    </div>
                  )}
                </div>

                <div className="bg-[#1a1a1a] border border-[#262626] p-4">
                  <p className="text-gray-500 text-xs uppercase tracking-widest mb-1">
                    Código de Reserva
                  </p>
                  <p className="text-primary-300 font-mono text-lg font-bold">
                    {selectedBooking.codigo_reserva}
                  </p>
                </div>

                <p className="text-gray-500 text-sm">
                  Muestra este código QR en la entrada del evento
                </p>

                <Button
                  variant="outline"
                  onClick={() => setShowQRModal(false)}
                  className="w-full"
                >
                  Cerrar
                </Button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Modal de cancelar */}
      {showCancelModal && selectedBooking && (
        <>
          <div
            className="fixed inset-0 bg-black/90 z-50"
            onClick={() => !cancelling && setShowCancelModal(false)}
          />
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="bg-[#0a0a0a] max-w-md w-full border border-[#262626] p-6">
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-2xl font-light text-white uppercase tracking-wide">
                  Cancelar Reserva
                </h3>
                <button
                  onClick={() => !cancelling && setShowCancelModal(false)}
                  className="text-gray-400 hover:text-white transition-colors"
                  disabled={cancelling}
                >
                  <X size={24} />
                </button>
              </div>

              {!cancelSuccess ? (
                <>
                  <div className="mb-6">
                    <p className="text-gray-500 text-xs uppercase tracking-widest mb-1">
                      Evento
                    </p>
                    <p className="text-white text-lg font-light uppercase tracking-wide">
                      {selectedBooking.evento_titulo}
                    </p>
                    <p className="text-gray-500 text-sm mt-1">
                      {formatDate(selectedBooking.fecha_evento)} —{" "}
                      {formatTime(selectedBooking.hora_evento)}
                    </p>
                  </div>

                  <div className="bg-[#1a1a1a] border border-[#262626] p-4 mb-6">
                    <p className="text-gray-400 text-sm">
                      Esta acción no se puede deshacer. Tu plaza quedará
                      disponible para otros socios.
                    </p>
                  </div>

                  <div className="mb-6">
                    <label className="block text-gray-500 text-xs uppercase tracking-widest mb-2">
                      Motivo de cancelación (opcional)
                    </label>
                    <textarea
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      className="input w-full h-24 resize-none"
                      placeholder="Ej: Conflicto de horario, cambio de planes..."
                      disabled={cancelling}
                    />
                  </div>

                  <div className="flex gap-3">
                    <Button
                      variant="outline"
                      onClick={() => setShowCancelModal(false)}
                      disabled={cancelling}
                      className="flex-1"
                    >
                      Mantener Reserva
                    </Button>
                    <Button
                      variant="primary"
                      onClick={handleCancelBooking}
                      disabled={cancelling}
                      className="flex-1 bg-red-600 hover:bg-red-700"
                    >
                      {cancelling ? "Cancelando..." : "Confirmar Cancelación"}
                    </Button>
                  </div>
                </>
              ) : (
                <div className="text-center py-8">
                  <CheckCircle className="text-primary-300 w-16 h-16 mx-auto mb-4" />
                  <h4 className="text-xl font-light text-white uppercase tracking-wide mb-2">
                    Reserva Cancelada
                  </h4>
                  <p className="text-gray-400">
                    Tu reserva ha sido cancelada exitosamente
                  </p>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* Modal de devolución */}
      {showRefundModal && selectedBooking && (
        <>
          <div
            className="fixed inset-0 bg-black/90 z-50"
            onClick={() => !requestingRefund && setShowRefundModal(false)}
          />
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="bg-[#0a0a0a] max-w-md w-full border border-[#262626] p-6">
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-2xl font-light text-white uppercase tracking-wide">
                  Solicitar devolución
                </h3>
                <button
                  onClick={() => !requestingRefund && setShowRefundModal(false)}
                  className="text-gray-400 hover:text-white transition-colors"
                  disabled={requestingRefund}
                >
                  <X size={24} />
                </button>
              </div>

              {!refundSuccess ? (
                <>
                  <div className="mb-6">
                    <p className="text-gray-500 text-xs uppercase tracking-widest mb-1">
                      Evento
                    </p>
                    <p className="text-white text-lg font-light uppercase tracking-wide">
                      {selectedBooking.evento_titulo}
                    </p>
                    <p className="text-gray-500 text-sm mt-1">
                      {formatDate(selectedBooking.fecha_evento)} —{" "}
                      {formatTime(selectedBooking.hora_evento)}
                    </p>
                  </div>

                  <div className="bg-[#1a1a1a] border border-[#262626] p-4 mb-6 space-y-2">
                    <p className="text-gray-400 text-sm">
                      La asociación revisará tu solicitud y te avisará por
                      email. Si se acepta, se te devolverán{" "}
                      {Number(selectedBooking.precio_pagado)
                        .toFixed(2)
                        .replace(".", ",")}{" "}
                      € a la tarjeta con la que pagaste y la entrada quedará
                      anulada.
                    </p>
                    <p className="text-gray-400 text-sm">
                      Mientras tanto tu entrada sigue siendo válida. Si la usas
                      en el evento, la solicitud se anula.
                    </p>
                  </div>

                  <div className="mb-6">
                    <label className="block text-gray-500 text-xs uppercase tracking-widest mb-2">
                      Motivo (opcional)
                    </label>
                    <textarea
                      value={refundReason}
                      onChange={(e) => setRefundReason(e.target.value)}
                      maxLength={500}
                      className="input w-full h-24 resize-none"
                      placeholder="Cuéntanos por qué no puedes venir..."
                      disabled={requestingRefund}
                    />
                  </div>

                  {refundError && (
                    <div className="bg-red-500/20 border border-red-500 text-red-200 px-4 py-3 rounded-lg mb-6 text-sm">
                      {refundError}
                    </div>
                  )}

                  <div className="flex gap-3">
                    <Button
                      variant="outline"
                      onClick={() => setShowRefundModal(false)}
                      disabled={requestingRefund}
                      className="flex-1"
                    >
                      Volver
                    </Button>
                    <Button
                      variant="primary"
                      onClick={handleRequestRefund}
                      disabled={requestingRefund}
                      className="flex-1"
                    >
                      {requestingRefund ? "Enviando..." : "Enviar solicitud"}
                    </Button>
                  </div>
                </>
              ) : (
                <div className="text-center py-8">
                  <CheckCircle className="text-primary-300 w-16 h-16 mx-auto mb-4" />
                  <h4 className="text-xl font-light text-white uppercase tracking-wide mb-2">
                    Solicitud enviada
                  </h4>
                  <p className="text-gray-400">
                    Te avisaremos por email cuando la revisemos
                  </p>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default MisEntradas;