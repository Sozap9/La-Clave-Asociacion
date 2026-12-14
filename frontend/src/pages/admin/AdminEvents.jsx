import { useState, useEffect, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import {
  getAllEventsAdmin,
  deleteEvent,
  togglePublishEvent,
  toggleFeatureEvent,
  cancelEvent,
  reembolsarEvento,
} from "../../api/adminApi";
import {
  Calendar,
  MapPin,
  Users,
  Edit,
  Trash2,
  Eye,
  EyeOff,
  Star,
  Ban,
  RotateCcw,
} from "lucide-react";
import FilterBar from "../../components/UI/FilterBar";
import SearchInput from "../../components/UI/SearchInput";
import Pagination from "../../components/UI/Pagination";
import { usePagination } from "../../hooks/usePagination";
import Button from "../../components/common/Button";
import Loader from "../../components/common/Loader";
import AdminCard from "../../components/admin/AdminCard.jsx";

const AdminEvents = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [events, setEvents] = useState([]);
  const { pageItems: paginatedEvents, page, pages, total, setPage } =
    usePagination(events, 10);
  const [expandedEventId, setExpandedEventId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [deletingId, setDeletingId] = useState(null);
  const [processingId, setProcessingId] = useState(null);

  const [filters, setFilters] = useState({
    status: "all",
    search: "",
    featured: undefined,
  });

  const eventRefs = useRef({});

  useEffect(() => {
    fetchEvents();
  }, [filters.status, filters.featured]);

  useEffect(() => {
    const t = setTimeout(() => {
      fetchEvents();
    }, 350);
    return () => clearTimeout(t);
  }, [filters.search]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const open = params.get("open");
    if (open) setExpandedEventId(Number(open));
  }, [location.search]);

  const fetchEvents = async () => {
    setLoading(true);
    setError("");
    setSuccess("");

    try {
      const params = {};
      // Todos de una vez: próximos y pasados se filtran en el cliente
      params.limit = 100;

      if (filters.status === "draft" || filters.status === "cancelled") {
        params.estado = filters.status;
      }

      if (filters.featured) {
        params.destacado = "true";
      }

      if (filters.search) params.search = filters.search;

      const result = await getAllEventsAdmin(params);

      if (result.success) {
        let eventsArr = Array.isArray(result.data) ? result.data : [];

        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);

        if (filters.status === "upcoming") {
          eventsArr = eventsArr.filter((e) => {
            if (!e.fecha_evento) return false;
            const d = new Date(e.fecha_evento);
            return (
              d >= startOfToday &&
              e.estado !== "draft" &&
              e.estado !== "cancelled"
            );
          });
        } else if (filters.status === "past") {
          eventsArr = eventsArr.filter((e) => {
            if (!e.fecha_evento) return false;
            const d = new Date(e.fecha_evento);
            return d < startOfToday && e.estado !== "draft";
          });
        }

        if (filters.featured && params.destacado !== "true") {
          eventsArr = eventsArr.filter(
            (e) => e.destacado === 1 || e.destacado === true
          );
        }

        setEvents(eventsArr);
      } else {
        setError(result.message || "Error al cargar eventos");
        setEvents([]);
      }
    } catch (err) {
      console.error("Error en fetchEvents:", err);
      setError("Error de conexión");
      setEvents([]);
    } finally {
      setLoading(false);
    }
  };

  // "Ver todos" abre la página pública de eventos
  const handleViewAll = () => {
    navigate("/eventos");
  };

  const handleDelete = async (id) => {
    if (!confirm("¿Estás seguro de eliminar este evento?")) return;

    setDeletingId(id);
    try {
      const result = await deleteEvent(id);
      if (result.success) {
        setSuccess("Evento eliminado exitosamente");
        setEvents(events.filter((e) => e.id !== id));
      } else {
        setError(result.message || "Error al eliminar evento");
      }
    } catch (err) {
      setError("Error de conexión");
    } finally {
      setDeletingId(null);
    }
  };

  // Anula sus reservas; el dinero se devuelve después con "Reembolsar entradas"
  const handleCancelEvent = async (event) => {
    const motivo = window.prompt(
      `¿Cancelar "${event.titulo}"? Se anularán todas sus reservas.\n\nMotivo (opcional):`,
      "",
    );
    if (motivo === null) return;

    setProcessingId(event.id);
    try {
      const result = await cancelEvent(event.id, motivo.trim());
      if (result.success) {
        // fetchEvents limpia los avisos: el mensaje va después
        await fetchEvents();
        setSuccess(
          'Evento cancelado. Para devolver el dinero de las entradas, pulsa "Reembolsar entradas".',
        );
      } else {
        setError(result.message || "Error al cancelar el evento");
      }
    } catch {
      setError("Error de conexión");
    } finally {
      setProcessingId(null);
    }
  };

  const handleRefundAll = async (event) => {
    if (
      !window.confirm(
        `Se devolverá en Stripe el dinero de todas las entradas pagadas de "${event.titulo}" que no se hayan devuelto ya, y se avisará a cada socio por email. ¿Continuar?`,
      )
    )
      return;

    setProcessingId(event.id);
    setError("");
    setSuccess("");
    try {
      const result = await reembolsarEvento(event.id);
      const fallidas = result.data?.fallidas || [];
      if (result.success) {
        setSuccess(result.message);
      } else {
        setError(
          [
            result.message || "Error al devolver las entradas",
            ...fallidas.map((f) => `${f.codigo_reserva} (${f.socio}): ${f.error}`),
          ].join("\n"),
        );
      }
    } catch {
      setError("Error de conexión");
    } finally {
      setProcessingId(null);
    }
  };

  const handleTogglePublish = async (id) => {
    try {
      const result = await togglePublishEvent(id);
      if (result.success) {
        setSuccess(result.message);
        fetchEvents();
      } else {
        setError(result.message || "Error al cambiar estado");
      }
    } catch (err) {
      setError("Error de conexión");
    }
  };

  const handleToggleFeatured = async (id) => {
    try {
      const result = await toggleFeatureEvent(id);
      if (result.success) {
        setSuccess(result.message);
        fetchEvents();
      } else {
        setError(result.message || "Error al cambiar destacado");
      }
    } catch (err) {
      setError("Error de conexión");
    }
  };

  const formatDate = (dateString) => {
    const date = new Date(dateString);
    return date.toLocaleDateString("es-ES", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  };

  // Pasado = fecha_evento antes de hoy
  const isEventPast = (event) => {
    if (!event.fecha_evento) return false;
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    return new Date(event.fecha_evento) < startOfToday;
  };

  const getEmptyMessage = () => {
    if (filters.featured) return "No hay eventos destacados disponibles";
    if (filters.status === "upcoming")
      return "No hay eventos próximos disponibles";
    if (filters.status === "past") return "No hay eventos pasados";
    if (filters.status === "all") return "No hay eventos disponibles";
    return "No se encontraron eventos";
  };

  const getStatusBadge = (event) => {
    const isPublished = event.visible_desde !== null;
    const estado = event.estado;

    if (estado === "draft") {
      return { text: "Borrador", color: "gray" };
    } else if (estado === "scheduled" && isPublished) {
      return { text: "Publicado", color: "green" };
    } else if (estado === "scheduled" && !isPublished) {
      return { text: "Programado", color: "blue" };
    } else if (estado === "active") {
      return { text: "En curso", color: "primary" };
    } else if (estado === "completed") {
      return { text: "Finalizado", color: "gray" };
    } else if (estado === "cancelled") {
      return { text: "Cancelado", color: "red" };
    }
    return { text: estado || "Desconocido", color: "gray" };
  };

  if (loading && events.length === 0) return <Loader fullScreen />;

  return (
    <div className="p-4 md:p-8 bg-black min-h-screen">
      {/* Cabecera */}
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6 mb-8">
        <div>
          <h1 className="text-gradient mb-2 text-2xl md:text-4xl">Gestión de eventos</h1>
          <p className="text-gray-400 text-sm md:text-lg">
            Administra todos tus eventos.
          </p>
        </div>

        <div className="flex items-center gap-4">
          <Button
            variant="primary"
            onClick={() => navigate("/admin/eventos/nuevo")}
          >
            Crear Evento
          </Button>
          <Button variant="primary" onClick={handleViewAll}>
            Ver todos
          </Button>
        </div>
      </div>

      {/* Avisos */}
      {error && (
        <div className="bg-red-500/20 border border-red-500 text-red-200 px-4 py-3 rounded-lg mb-6 whitespace-pre-line">
          {error}
          <button
            onClick={() => setError("")}
            className="float-right font-bold"
          >
            ×
          </button>
        </div>
      )}

      {success && (
        <div className="bg-green-500/20 border border-green-500 text-green-200 px-4 py-3 rounded-lg mb-6">
          {success}
          <button
            onClick={() => setSuccess("")}
            className="float-right font-bold"
          >
            ×
          </button>
        </div>
      )}

      {/* Filtros */}
      <div className="mb-12">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-end gap-3 sm:gap-4 mb-8">
          <FilterBar
            filters={{ status: filters.status, featured: filters.featured }}
            onFilterChange={(f) => setFilters(f)}
            includeCancelled
          />

          <div className="w-full sm:w-80">
            <SearchInput
              value={filters.search}
              onChange={(val) => setFilters({ ...filters, search: val })}
              onClear={() => setFilters({ ...filters, search: "" })}
              placeholder="Buscar eventos por nombre..."
              debounceMs={350}
            />
          </div>
        </div>
      </div>

      {/* Eventos */}
      {events.length === 0 ? (
        <div className="text-center py-20">
          <Calendar className="mx-auto mb-4 text-gray-600" size={48} />
          <h3 className="text-2xl font-bold text-white mb-2">
            No se encontraron eventos
          </h3>
          <p className="text-gray-400 text-lg mb-4">{getEmptyMessage()}</p>
          {filters.search && (
            <p className="text-gray-500 text-sm mt-2">
              Intenta con otra búsqueda
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {paginatedEvents.map((event) => {
            const isPublished = event.visible_desde !== null;
            const isFeatured = event.destacado === 1;
            const isExpanded = expandedEventId === event.id;
            const statusBadge = getStatusBadge(event);
            const isPast = isEventPast(event);

            return (
              <AdminCard
                key={event.id}
                image={
                  event.imagen_cartel_url
                    ? `${import.meta.env.VITE_BASE_URL}${event.imagen_cartel_url}`
                    : null
                }
                imageAlt={event.titulo}
                imageSize="md"
                title={event.titulo}
                subtitle={
                  <span className={isExpanded ? "" : "line-clamp-2"}>
                    {event.descripcion}
                  </span>
                }
                badges={[
                  statusBadge,
                  ...(isFeatured
                    ? [
                        {
                          text: "Destacado",
                          color: "primary",
                          icon: <Star size={14} fill="currentColor" />,
                        },
                      ]
                    : []),
                ]}
                actions={[
                  {
                    icon: isPublished ? <EyeOff size={20} /> : <Eye size={20} />,
                    onClick: () => handleTogglePublish(event.id),
                    color: "primary",
                    title: isPublished ? "Despublicar" : "Publicar",
                  },
                  {
                    icon: (
                      <Star
                        size={20}
                        fill={isFeatured ? "currentColor" : "none"}
                      />
                    ),
                    onClick: () => handleToggleFeatured(event.id),
                    color: isFeatured ? "primary" : "gray",
                    title: isFeatured ? "Quitar destacado" : "Destacar",
                  },
                  {
                    icon: <Edit size={20} />,
                    onClick: () =>
                      navigate(`/admin/eventos/editar/${event.id}`),
                    color: "primary",
                    title: "Editar",
                  },
                  ...(event.estado === "cancelled"
                    ? [
                        {
                          icon: <RotateCcw size={20} />,
                          onClick: () => handleRefundAll(event),
                          color: "green",
                          title: "Reembolsar entradas",
                          disabled: processingId === event.id,
                        },
                      ]
                    : event.estado !== "draft" && !isPast
                      ? [
                          {
                            icon: <Ban size={20} />,
                            onClick: () => handleCancelEvent(event),
                            color: "red",
                            title: "Cancelar evento",
                            disabled: processingId === event.id,
                          },
                        ]
                      : []),
                  {
                    icon: <Trash2 size={20} />,
                    onClick: () => handleDelete(event.id),
                    color: "red",
                    title: "Eliminar",
                    disabled: deletingId === event.id,
                  },
                ]}
                fields={[
                  {
                    icon: <Calendar size={14} className="text-primary-300" />,
                    label: "Fecha",
                    value: formatDate(event.fecha_evento),
                  },
                  {
                    icon: <MapPin size={14} className="text-primary-300" />,
                    label: "Ubicación",
                    value: event.ubicacion || "No especificada",
                  },
                  {
                    icon: <Users size={14} className="text-primary-300" />,
                    label: "Asistencia",
                    value: `${
                      (isPast ? event.entradas_asistidas : event.confirmed_bookings) || 0
                    }/${event.aforo_maximo || 0}`,
                  },
                ]}
                columns={3}
                highlight={isExpanded}
              />
            );
          })}

          <Pagination
            page={page}
            pages={pages}
            total={total}
            onPageChange={setPage}
            itemLabel="eventos"
          />
        </div>
      )}
    </div>
  );
};

export default AdminEvents;