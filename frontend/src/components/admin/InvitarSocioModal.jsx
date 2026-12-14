import { useState, useEffect } from 'react';
import { Calendar } from 'lucide-react';
import Loader from '../common/Loader';

const API_URL = import.meta.env.VITE_API_URL;

const TIPOS = [
  { value: 'invitacion', label: 'Invitación gratis' },
  { value: 'descuento', label: 'Entrada con descuento' },
];

// Invitación (0 €) o entrada con descuento para un socio. Sin `event`, el
// primer paso es elegir uno de los próximos eventos publicados; con `socio`
// (desde la ficha del socio) no se busca socio.
const InvitarSocioModal = ({ isOpen, onClose, event = null, socio: socioFijo = null, onSent }) => {
  const [eventoElegido, setEventoElegido] = useState(null);
  const [eventos, setEventos] = useState([]);
  const [loadingEventos, setLoadingEventos] = useState(false);
  const [busquedaEvento, setBusquedaEvento] = useState('');

  const [socioSearchTerm, setSocioSearchTerm] = useState('');
  const [socioResults, setSocioResults] = useState([]);
  const [loadingSocioSearch, setLoadingSocioSearch] = useState(false);
  const [socioBuscado, setSocioBuscado] = useState(null);

  const [tipo, setTipo] = useState('invitacion');
  const [numeroEntradas, setNumeroEntradas] = useState(1);
  const [precio, setPrecio] = useState('');
  const [status, setStatus] = useState('idle'); // idle | sending | success | error
  const [message, setMessage] = useState('');

  const evento = event || eventoElegido;
  const socio = socioFijo || socioBuscado;
  const esDescuento = tipo === 'descuento';
  const precioDescuento = parseFloat(String(precio).replace(',', '.'));
  const precioDescuentoValido = Number.isFinite(precioDescuento) && precioDescuento >= 0.5;

  // Próximos eventos publicados, solo si hay que elegir uno
  useEffect(() => {
    if (!isOpen || event) return;
    let cancelado = false;
    const cargar = async () => {
      setLoadingEventos(true);
      try {
        const token = localStorage.getItem('token');
        const response = await fetch(`${API_URL}/admin/events?limit=100`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const result = await response.json();
        if (cancelado) return;
        const hoy = new Date();
        hoy.setHours(0, 0, 0, 0);
        setEventos(
          (result.data || [])
            .filter((e) => e.estado === 'scheduled' && new Date(e.fecha_evento) >= hoy)
            .sort((a, b) => new Date(a.fecha_evento) - new Date(b.fecha_evento))
        );
      } catch (err) {
        console.error('Error cargando eventos:', err);
        if (!cancelado) setEventos([]);
      } finally {
        if (!cancelado) setLoadingEventos(false);
      }
    };
    cargar();
    return () => { cancelado = true; };
  }, [isOpen, event]);

  // Búsqueda de socio con debounce
  useEffect(() => {
    if (!isOpen || !socioSearchTerm.trim()) {
      setSocioResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setLoadingSocioSearch(true);
      try {
        const token = localStorage.getItem('token');
        const response = await fetch(`${API_URL}/admin/socios?search=${encodeURIComponent(socioSearchTerm)}`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const result = await response.json();
        setSocioResults(result.success ? result.data?.socios || [] : []);
      } catch (err) {
        console.error('Error buscando socios:', err);
        setSocioResults([]);
      } finally {
        setLoadingSocioSearch(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [socioSearchTerm, isOpen]);

  const cerrar = () => {
    setEventoElegido(null);
    setBusquedaEvento('');
    setSocioSearchTerm('');
    setSocioResults([]);
    setSocioBuscado(null);
    setTipo('invitacion');
    setNumeroEntradas(1);
    setPrecio('');
    setStatus('idle');
    setMessage('');
    onClose();
  };

  const enviar = async () => {
    if (!socio || !evento) return;
    if (esDescuento && !precioDescuentoValido) return;
    setStatus('sending');
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_URL}/admin/bookings/${esDescuento ? 'descuento' : 'invitacion'}`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(
          esDescuento
            ? { socio_id: socio.id, event_id: evento.id, precio: precioDescuento }
            : { socio_id: socio.id, event_id: evento.id, numero_entradas: numeroEntradas }
        )
      });
      const result = await response.json();
      if (result.success) {
        setStatus('success');
        setMessage(result.message || (esDescuento ? 'Descuento enviado' : 'Invitación enviada'));
        onSent?.();
      } else {
        setStatus('error');
        setMessage(
          result.errors?.[0]?.message ||
          result.message ||
          (esDescuento ? 'Error al enviar el descuento' : 'Error al enviar la invitación')
        );
      }
    } catch {
      setStatus('error');
      setMessage('Error de conexión');
    }
  };

  if (!isOpen) return null;

  const formatFecha = (fecha) =>
    new Date(fecha).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });

  const eventosFiltrados = eventos.filter((e) =>
    !busquedaEvento.trim() || e.titulo?.toLowerCase().includes(busquedaEvento.trim().toLowerCase())
  );

  return (
    <div
      className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4"
      onClick={() => status !== 'sending' && cerrar()}
    >
      <div
        className="bg-[#1a1a1a] border border-[#262626] rounded-xl p-8 max-w-md w-full max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {status === 'idle' && (
          <>
            <h2 className="text-xl font-bold text-white mb-4">Invitar socio</h2>

            {!evento ? (
              <>
                <label className="text-gray-400 text-sm mb-2 block">Elige el evento</label>
                <input
                  type="text"
                  value={busquedaEvento}
                  onChange={(e) => setBusquedaEvento(e.target.value)}
                  placeholder="Buscar evento..."
                  className="input w-full mb-3"
                  autoFocus
                />
                <div className="max-h-72 overflow-y-auto space-y-2">
                  {loadingEventos && (
                    <p className="text-gray-500 text-sm text-center py-4">Cargando eventos...</p>
                  )}
                  {!loadingEventos && eventosFiltrados.length === 0 && (
                    <p className="text-gray-500 text-sm text-center py-4">No hay próximos eventos publicados</p>
                  )}
                  {eventosFiltrados.map((e) => (
                    <button
                      key={e.id}
                      onClick={() => setEventoElegido(e)}
                      className="w-full bg-[#0a0a0a] border border-[#262626] hover:border-primary-500/50 rounded-lg p-3 text-left transition-colors"
                    >
                      <p className="text-white text-sm font-semibold">{e.titulo}</p>
                      <p className="text-gray-500 text-xs flex items-center gap-1.5">
                        <Calendar size={12} className="text-primary-300" />
                        {formatFecha(e.fecha_evento)}
                        {e.ubicacion ? ` • ${e.ubicacion}` : ''}
                      </p>
                    </button>
                  ))}
                </div>
                <button
                  onClick={cerrar}
                  className="w-full mt-4 px-4 py-2 bg-[#262626] hover:bg-[#333333] text-white rounded-lg transition-colors"
                >
                  Cancelar
                </button>
              </>
            ) : (
              <>
                {!event && (
                  <div className="bg-[#0a0a0a] border border-[#262626] rounded-lg p-3 mb-4 flex items-start justify-between gap-3">
                    <div>
                      <p className="text-white text-sm font-semibold">{evento.titulo}</p>
                      <p className="text-gray-500 text-xs">{formatFecha(evento.fecha_evento)}</p>
                    </div>
                    <button
                      onClick={() => setEventoElegido(null)}
                      className="text-gray-400 hover:text-white text-sm whitespace-nowrap"
                    >
                      Cambiar
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 mb-4">
                  {TIPOS.map((opcion) => (
                    <button
                      key={opcion.value}
                      onClick={() => setTipo(opcion.value)}
                      className={`px-3 py-2 rounded-lg text-sm transition-colors border ${
                        tipo === opcion.value
                          ? 'bg-primary-600 border-primary-600 text-white'
                          : 'bg-[#0a0a0a] border-[#262626] text-gray-300 hover:border-primary-500/50'
                      }`}
                    >
                      {opcion.label}
                    </button>
                  ))}
                </div>

                <p className="text-gray-400 text-sm mb-6">
                  {esDescuento ? (
                    <>Envía al socio un precio especial para <span className="text-white font-semibold">{evento.titulo}</span>. Lo compra él desde la web (una entrada, ocupa aforo) y vale hasta el inicio del evento.</>
                  ) : (
                    <>Envía una entrada gratuita para <span className="text-white font-semibold">{evento.titulo}</span>, con QR válido para el check-in, igual que una reserva normal.</>
                  )}
                </p>

                {!socio ? (
                  <>
                    <label className="text-gray-400 text-sm mb-2 block">Buscar socio</label>
                    <input
                      type="text"
                      value={socioSearchTerm}
                      onChange={(e) => setSocioSearchTerm(e.target.value)}
                      placeholder="Nombre, email o número de socio..."
                      className="input w-full mb-3"
                      autoFocus
                    />
                    <div className="max-h-64 overflow-y-auto space-y-2">
                      {loadingSocioSearch && (
                        <p className="text-gray-500 text-sm text-center py-4">Buscando...</p>
                      )}
                      {!loadingSocioSearch && socioSearchTerm.trim() && socioResults.length === 0 && (
                        <p className="text-gray-500 text-sm text-center py-4">Sin resultados</p>
                      )}
                      {socioResults.map((s) => (
                        <button
                          key={s.id}
                          onClick={() => setSocioBuscado(s)}
                          className="w-full bg-[#0a0a0a] border border-[#262626] hover:border-primary-500/50 rounded-lg p-3 text-left transition-colors"
                        >
                          <p className="text-white text-sm font-semibold">{s.nombre} {s.apellidos}</p>
                          <p className="text-gray-500 text-xs">{s.email} {s.numero_socio ? `• ${s.numero_socio}` : ''}</p>
                        </button>
                      ))}
                    </div>
                    <button
                      onClick={cerrar}
                      className="w-full mt-4 px-4 py-2 bg-[#262626] hover:bg-[#333333] text-white rounded-lg transition-colors"
                    >
                      Cancelar
                    </button>
                  </>
                ) : (
                  <>
                    <div className="bg-[#0a0a0a] border border-primary-500/50 rounded-lg p-4 mb-4 flex items-start justify-between gap-3">
                      <div>
                        <p className="text-white font-semibold">{socio.nombre} {socio.apellidos}</p>
                        <p className="text-gray-500 text-sm">{socio.email}</p>
                      </div>
                      {!socioFijo && (
                        <button
                          onClick={() => setSocioBuscado(null)}
                          className="text-gray-400 hover:text-white text-sm whitespace-nowrap"
                        >
                          Cambiar
                        </button>
                      )}
                    </div>

                    {esDescuento ? (
                      <>
                        <label className="text-gray-400 text-sm mb-2 block">Precio para el socio (€)</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={precio}
                          onChange={(e) => setPrecio(e.target.value)}
                          placeholder="Ej. 10,00"
                          className="input w-full mb-2"
                        />
                        <p className="text-gray-500 text-xs mb-6">
                          Mínimo 0,50 € y menor que el precio actual del evento.
                        </p>
                      </>
                    ) : (
                      <>
                        <label className="text-gray-400 text-sm mb-2 block">Número de entradas</label>
                        <input
                          type="number"
                          min={1}
                          max={10}
                          value={numeroEntradas}
                          onChange={(e) => setNumeroEntradas(Math.max(1, Math.min(10, parseInt(e.target.value) || 1)))}
                          className="input w-full mb-6"
                        />
                      </>
                    )}

                    <div className="flex gap-3">
                      <button
                        onClick={cerrar}
                        className="flex-1 px-4 py-2 bg-[#262626] hover:bg-[#333333] text-white rounded-lg transition-colors"
                      >
                        Cancelar
                      </button>
                      <button
                        onClick={enviar}
                        disabled={esDescuento && !precioDescuentoValido}
                        className="flex-1 px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg transition-colors"
                      >
                        {esDescuento ? 'Enviar descuento' : 'Enviar invitación'}
                      </button>
                    </div>
                  </>
                )}
              </>
            )}
          </>
        )}

        {status === 'sending' && (
          <div className="py-6 text-center">
            <Loader size="md" />
            <p className="text-gray-400 text-sm mt-4">
              {esDescuento ? 'Guardando el descuento y enviando email...' : 'Creando invitación y enviando email...'}
            </p>
          </div>
        )}

        {status === 'success' && (
          <div className="text-center">
            <p className="text-green-400 text-lg font-semibold mb-2">{esDescuento ? 'Descuento enviado' : 'Invitación enviada'}</p>
            <p className="text-gray-400 text-sm mb-6">{message}</p>
            <button
              onClick={cerrar}
              className="w-full px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white rounded-lg transition-colors"
            >
              Cerrar
            </button>
          </div>
        )}

        {status === 'error' && (
          <div className="text-center">
            <p className="text-red-400 text-lg font-semibold mb-2">No se pudo enviar</p>
            <p className="text-gray-400 text-sm mb-6">{message}</p>
            <div className="flex gap-3">
              <button
                onClick={cerrar}
                className="flex-1 px-4 py-2 bg-[#262626] hover:bg-[#333333] text-white rounded-lg transition-colors"
              >
                Cerrar
              </button>
              <button
                onClick={() => setStatus('idle')}
                className="flex-1 px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white rounded-lg transition-colors"
              >
                Volver a intentar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default InvitarSocioModal;
