import { useState } from 'react';
import { X, Lock, Check } from 'lucide-react';
import api from '../../api/axios';

const FORM_VACIO = {
  currentPassword: '',
  newPassword: '',
  confirmPassword: ''
};

const ChangePasswordModal = ({ isOpen, onClose }) => {
  const [formData, setFormData] = useState(FORM_VACIO);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // El modal sigue montado al cerrarse: se limpia para la próxima vez
  const handleClose = () => {
    setFormData(FORM_VACIO);
    setError('');
    setSuccess('');
    setLoading(false);
    onClose();
  };

  const handleChange = (e) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setLoading(true);

    try {
      if (!formData.currentPassword || !formData.newPassword || !formData.confirmPassword) {
        setError('Todos los campos son obligatorios');
        setLoading(false);
        return;
      }

      // Mismas reglas que el registro
      if (
        formData.newPassword.length < 8 ||
        !/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(formData.newPassword)
      ) {
        setError('La nueva contraseña debe tener al menos 8 caracteres, con mayúscula, minúscula y número');
        setLoading(false);
        return;
      }

      if (formData.newPassword === formData.currentPassword) {
        setError('La nueva contraseña debe ser diferente a la actual');
        setLoading(false);
        return;
      }

      if (formData.newPassword !== formData.confirmPassword) {
        setError('Las contraseñas no coinciden');
        setLoading(false);
        return;
      }

      const response = await api.put('/users/change-password', {
        currentPassword: formData.currentPassword,
        newPassword: formData.newPassword
      });

      if (response.data.success) {
        // Las otras sesiones se cierran; esta sigue con el token nuevo
        if (response.data.data?.accessToken) {
          localStorage.setItem('token', response.data.data.accessToken);
        }
        setSuccess('Contraseña actualizada correctamente');
        setFormData(FORM_VACIO);
        setTimeout(handleClose, 2000);
      } else {
        setError(response.data.message || 'Error al cambiar contraseña');
      }
    } catch (err) {
      const data = err.response?.data;
      setError(data?.errors?.[0]?.message || data?.message || 'Error al cambiar contraseña');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div 
        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
        onClick={handleClose}
      />

      <div className="relative bg-[#0a0a0a]/95 backdrop-blur-md rounded-2xl border border-primary-500/20 w-full max-w-md max-h-[90vh] overflow-y-auto shadow-2xl">
        
        <div className="sticky top-0 bg-[#0a0a0a]/95 backdrop-blur-md border-b border-primary-500/20 p-4 sm:p-6 flex items-center justify-between z-10">
          <h2 className="text-2xl font-bold text-white">Cambiar Contraseña</h2>
          <button
            onClick={handleClose}
            className="w-10 h-10 rounded-lg hover:bg-[#1a1a1a]/50 flex items-center justify-center transition-colors"
            type="button"
          >
            <X className="w-5 h-5 text-gray-400" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-6">
          
          <div className="flex flex-col items-center gap-4 pb-6 border-b border-gray-800">
            <div className="w-20 h-20 rounded-full bg-gradient-to-br from-primary-500 to-primary-700 flex items-center justify-center shadow-xl">
              <Lock className="w-10 h-10 text-white" />
            </div>
            <p className="text-sm text-gray-400 text-center">
              Cambia tu contraseña de forma segura
            </p>
          </div>

          {error && (
            <div className="bg-red-500/20 border border-red-500/50 text-red-200 px-4 py-3 rounded-lg text-sm">
              {error}
            </div>
          )}

          {success && (
            <div className="bg-green-500/20 border border-green-500/50 text-green-200 px-4 py-3 rounded-lg text-sm flex items-center gap-2 animate-pulse">
              <Check className="w-4 h-4" />
              {success}
            </div>
          )}

          <div className="space-y-4">
            
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-2">
                Contraseña Actual *
              </label>
              <input
                type="password"
                name="currentPassword"
                value={formData.currentPassword}
                onChange={handleChange}
                className="w-full px-4 py-3 bg-[#1a1a1a] border border-[#262626] rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-primary-500 focus:ring-1 focus:ring-primary-500 transition-colors"
                placeholder="Tu contraseña actual"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-300 mb-2">
                Nueva Contraseña *
              </label>
              <input
                type="password"
                name="newPassword"
                value={formData.newPassword}
                onChange={handleChange}
                className="w-full px-4 py-3 bg-[#1a1a1a] border border-[#262626] rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-primary-500 focus:ring-1 focus:ring-primary-500 transition-colors"
                placeholder="Mínimo 8 caracteres"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-300 mb-2">
                Confirmar Nueva Contraseña *
              </label>
              <input
                type="password"
                name="confirmPassword"
                value={formData.confirmPassword}
                onChange={handleChange}
                className="w-full px-4 py-3 bg-[#1a1a1a] border border-[#262626] rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-primary-500 focus:ring-1 focus:ring-primary-500 transition-colors"
                placeholder="Repite la nueva contraseña"
                required
              />
            </div>
          </div>

          <p className="text-xs text-gray-500 text-center">
            La contraseña debe tener al menos 8 caracteres, con una mayúscula, una minúscula y un número
          </p>

          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={handleClose}
              className="w-full sm:flex-1 px-6 py-3 bg-[#1a1a1a] hover:bg-[#262626] text-white rounded-lg font-medium transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="w-full sm:flex-1 px-6 py-3 bg-gradient-to-r from-primary-600 to-primary-700 hover:from-primary-500 hover:to-primary-600 text-white rounded-lg font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-primary-500/20"
            >
              {loading ? 'Cambiando...' : 'Cambiar Contraseña'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ChangePasswordModal;
