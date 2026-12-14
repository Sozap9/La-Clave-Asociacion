import { useState, useEffect, useCallback } from "react";
import {
  RefreshCw,
  CheckCircle,
  XCircle,
  Eye,
  Clock,
  X,
  Calendar,
  Mail,
  Ticket,
  RotateCcw,
  Ban,
} from "lucide-react";
import {
  getReembolsos,
  aceptarReembolso,
  rechazarReembolso,
} from "../../api/adminApi";
import FilterBar from "../../components/UI/FilterBar";
import SearchInput from "../../components/UI/SearchInput";
import Pagination from "../../components/UI/Pagination";
import AdminCard from "../../components/admin/AdminCard";

const reembolsoFilters = [
  { value: "pendiente", label: "Pendientes" },
  { value: "aceptada", label: "Devueltas" },
  { value: "rechazada", label: "Rechazadas" },
  { value: "all", label: "Todas" },
];

const ESTADO_CONFIG = {
  pendiente: { label: "Pendiente", color: "yellow", icon: <Clock size={11} /> },
  aceptada: { label: "Devuelta", color: "green", icon: <CheckCircle size={11} /> },
  rechazada: { label: "Rechazada", color: "red", icon: <XCircle size={11} /> },
  anulada: { label: "Anulada", color: "gray", icon: <Ban size={11} /> },
};

const euros = (importe) =>
  `${Number(importe || 0).toFixed(2).replace(".", ",")} €`;

const formatFecha = (fecha) =>
  fecha ? new Date(fecha).toLocaleDateString("es-ES") : "—";

// Modal de detalle
const ReembolsoModal = ({ solicitud, onClose, onResuelta }) => {
  const [respuesta, setRespuesta] = useState("");
  const [showReject, setShowReject] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleAceptar = async () => {
    if (
      !window.confirm(
        `Se devolverán ${euros(solicitud.precio_pagado)} en Stripe y la entrada quedará anulada. ¿Continuar?`,
      )
    )
      return;

    setLoading(true);
    setError("");
    try {
      const res = await aceptarReembolso(solicitud.id);
      if (res.success) onResuelta(res.message);
      else setError(res.message || "Error al hacer la devolución");
    } catch {
      setError("Error de conexión");
    } finally {
      setLoading(false);
    }
  };

  const handleRechazar = async () => {
    if (!respuesta.trim()) {
      setError("El motivo es obligatorio: se envía al socio");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await rechazarReembolso(solicitud.id, respuesta.trim());
      if (res.success) onResuelta(res.message);
      else setError(res.errors?.[0]?.message || res.message || "Error al rechazar");
    } catch {
      setError("Error de conexión");
    } finally {
      setLoading(false);
    }
  };

  const cfg = ESTADO_CONFIG[solicitud.estado] || ESTADO_CONFIG.pendiente;
  const entradaUsada = solicitud.booking_estado === "asistida";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div className="bg-[#1a1a1a] border border-[#262626] rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl">
        {/* Cabecera */}
        <div className="flex items-center justify-between p-6 border-b border-[#262626]">
          <div>
            <h2 className="text-xl font-bold text-white">
              {solicitud.nombre} {solicitud.apellidos}
            </h2>
            <p className="text-gray-400 text-sm mt-0.5">
              Devolución #{solicitud.id}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border bg-[#111] text-gray-300 border-[#262626]">
              {cfg.icon}
              {cfg.label}
            </span>
            <button
              onClick={onClose}
              className="p-2 text-gray-500 hover:text-white hover:bg-[#2a2a2a] rounded-lg transition-colors"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6">
          <section>
            <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
              Entrada
            </h3>
            <div className="grid grid-cols-2 gap-3 text-sm">
              {[
                ["Evento", solicitud.evento_titulo],
                ["Fecha del evento", formatFecha(solicitud.fecha_evento)],
                ["Reserva", solicitud.codigo_reserva],
                ["Importe pagado", euros(solicitud.precio_pagado)],
                ["Email", solicitud.email],
                ["Solicitada", solicitud.created_at ? new Date(solicitud.created_at).toLocaleString("es-ES") : "—"],
              ].map(([label, value]) => (
                <div key={label} className="bg-[#111] rounded-xl p-3 border border-[#262626]">
                  <p className="text-gray-500 text-xs mb-0.5">{label}</p>
                  <p className="text-white font-medium break-all">{value || "—"}</p>
                </div>
              ))}
            </div>
          </section>

          <section>
            <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
              Motivo del socio
            </h3>
            <div className="bg-[#111] border border-[#262626] rounded-xl p-3">
              <p className="text-white text-sm leading-relaxed whitespace-pre-line break-words">
                {solicitud.motivo || "—"}
              </p>
            </div>
          </section>

          {solicitud.estado !== "pendiente" && (
            <section className="bg-[#111] border border-[#262626] rounded-xl p-4 text-sm space-y-1">
              <p className="text-gray-500 text-xs">
                Revisada el{" "}
                {solicitud.fecha_revision
                  ? new Date(solicitud.fecha_revision).toLocaleString("es-ES")
                  : "—"}
              </p>
              {solicitud.estado === "aceptada" && (
                <p className="text-green-400">Devuelto: {euros(solicitud.importe)}</p>
              )}
              {solicitud.respuesta_admin && (
                <p className="text-gray-300">
                  <span className="text-gray-500">Motivo: </span>
                  {solicitud.respuesta_admin}
                </p>
              )}
            </section>
          )}

          {entradaUsada && solicitud.estado === "pendiente" && (
            <div className="bg-yellow-500/10 border border-yellow-500/30 text-yellow-300 px-4 py-3 rounded-xl text-sm">
              Esta entrada ya se usó en el evento: no se puede devolver.
            </div>
          )}

          {error && (
            <div className="bg-red-500/10 border border-red-500/30 text-red-400 px-4 py-3 rounded-xl text-sm">
              {error}
            </div>
          )}

          {/* Acciones, solo si está pendiente */}
          {solicitud.estado === "pendiente" && (
            <section className="space-y-3 pt-2 border-t border-[#262626]">
              {!showReject ? (
                <div className="flex gap-3">
                  <button
                    onClick={handleAceptar}
                    disabled={loading || entradaUsada}
                    className="flex-1 flex items-center justify-center gap-2 bg-green-600 hover:bg-green-500 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-colors"
                  >
                    <RotateCcw size={18} />
                    {loading ? "Devolviendo..." : `Devolver ${euros(solicitud.precio_pagado)}`}
                  </button>
                  <button
                    onClick={() => setShowReject(true)}
                    className="flex-1 flex items-center justify-center gap-2 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-400 font-semibold py-3 rounded-xl transition-colors"
                  >
                    <XCircle size={18} />
                    Rechazar
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <textarea
                    value={respuesta}
                    onChange={(e) => setRespuesta(e.target.value)}
                    maxLength={500}
                    placeholder="Motivo del rechazo (obligatorio, se envía al socio)..."
                    rows={3}
                    className="w-full bg-[#111] border border-[#262626] focus:border-red-500/50 text-white rounded-xl p-3 text-sm resize-none outline-none placeholder-gray-600"
                  />
                  <div className="flex gap-3">
                    <button
                      onClick={() => {
                        setShowReject(false);
                        setError("");
                      }}
                      className="flex-1 py-3 rounded-xl border border-[#262626] text-gray-400 hover:bg-[#2a2a2a] transition-colors font-semibold"
                    >
                      Cancelar
                    </button>
                    <button
                      onClick={handleRechazar}
                      disabled={loading}
                      className="flex-1 flex items-center justify-center gap-2 bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-colors"
                    >
                      <XCircle size={18} />
                      {loading ? "Rechazando..." : "Confirmar rechazo"}
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
};

// Página
const AdminReembolsos = () => {
  const [solicitudes, setSolicitudes] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [filters, setFilters] = useState({
    estado: "pendiente",
    search: "",
    page: 1,
    limit: 20,
  });
  const [searchInput, setSearchInput] = useState("");
  const [selected, setSelected] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await getReembolsos(filters);
      if (res.success) {
        setSolicitudes(res.data.solicitudes || []);
        setPagination(res.data.pagination || { total: 0, page: 1, pages: 1 });
      } else {
        setError(res.message || "Error al cargar las devoluciones");
      }
    } catch {
      setError("Error de conexión");
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  const handleResuelta = (message) => {
    setSelected(null);
    setSuccess(message || "");
    load();
  };

  return (
    <div className="p-4 md:p-8 bg-black min-h-screen">
      {/* Cabecera */}
      <div className="mb-8 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6">
        <div>
          <h1 className="text-gradient mb-2 text-2xl md:text-4xl">Devoluciones</h1>
          <p className="text-gray-200 text-sm md:text-lg">
            Solicitudes de devolución de entradas
          </p>
          <p className="text-gray-400 text-sm md:text-lg">
            {pagination.total} solicitud{pagination.total !== 1 ? "es" : ""}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
          <FilterBar
            customFilters={reembolsoFilters}
            activeFilter={filters.estado}
            onFilterChange={(estado) => setFilters((f) => ({ ...f, estado, page: 1 }))}
          />

          <div className="w-full sm:w-80">
            <SearchInput
              value={searchInput}
              onChange={(v) => setSearchInput(v)}
              onDebounced={(value) => setFilters((f) => ({ ...f, search: value, page: 1 }))}
              onClear={() => {
                setSearchInput("");
                setFilters((f) => ({ ...f, search: "", page: 1 }));
              }}
              placeholder="Buscar por socio, evento o reserva..."
              debounceMs={350}
            />
          </div>

          <button
            onClick={load}
            className="flex items-center gap-2 px-4 py-3 bg-[#1a1a1a] hover:bg-[#2a2a2a] border border-[#262626] text-gray-400 hover:text-white rounded-lg transition-colors text-sm whitespace-nowrap"
          >
            <RefreshCw size={15} />
            Actualizar
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-500/20 border border-red-500 text-red-200 px-4 py-3 rounded-lg mb-6">
          {error}
        </div>
      )}

      {success && (
        <div className="bg-green-500/20 border border-green-500 text-green-200 px-4 py-3 rounded-lg mb-6">
          {success}
          <button onClick={() => setSuccess("")} className="float-right font-bold">
            ×
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-20 text-gray-500">
          <RefreshCw size={20} className="animate-spin mr-3" /> Cargando...
        </div>
      ) : solicitudes.length === 0 ? (
        <div className="bg-[#1a1a1a] border border-[#262626] rounded-xl p-12 text-center">
          <RotateCcw className="mx-auto mb-4 text-gray-600" size={48} />
          <p className="text-gray-400 text-lg">No hay devoluciones para mostrar</p>
        </div>
      ) : (
        <div className="space-y-4">
          {solicitudes.map((s) => {
            const cfg = ESTADO_CONFIG[s.estado] || ESTADO_CONFIG.pendiente;
            return (
              <AdminCard
                key={s.id}
                avatar={
                  <div className="w-12 h-12 bg-gradient-to-br from-primary-500 to-primary-700 rounded-full flex items-center justify-center">
                    <span className="text-white font-bold text-lg">
                      {s.nombre?.charAt(0).toUpperCase() || "?"}
                    </span>
                  </div>
                }
                title={`${s.nombre || ""} ${s.apellidos || ""}`.trim() || s.email}
                subtitle={`${s.evento_titulo} · ${euros(s.precio_pagado)}`}
                badges={[{ text: cfg.label, color: cfg.color, icon: cfg.icon }]}
                fields={[
                  { icon: <Mail size={13} />, label: "Email", value: s.email || "—" },
                  { icon: <Ticket size={13} />, label: "Reserva", value: s.codigo_reserva || "—" },
                  { icon: <Calendar size={13} />, label: "Evento", value: formatFecha(s.fecha_evento) },
                ]}
                columns={3}
                actions={[
                  {
                    icon: <Eye size={20} />,
                    onClick: () => setSelected(s),
                    color: "primary",
                    title: "Ver detalle",
                  },
                ]}
              />
            );
          })}
        </div>
      )}

      <Pagination
        page={pagination.page}
        pages={pagination.pages}
        total={pagination.total}
        onPageChange={(p) => setFilters((f) => ({ ...f, page: p }))}
        itemLabel="solicitudes"
      />

      {selected && (
        <ReembolsoModal
          solicitud={selected}
          onClose={() => setSelected(null)}
          onResuelta={handleResuelta}
        />
      )}
    </div>
  );
};

export default AdminReembolsos;
