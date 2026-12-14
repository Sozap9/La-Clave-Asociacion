// Entidades que deja el .escape() de los validadores al guardar algunos campos
const ENTIDADES = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#x27;': "'",
  '&#39;': "'",
  '&#x2F;': '/',
  '&#96;': '`',
};

// Texto escrito por la gente listo para meterlo en el HTML de un email. Lo que
// ya llega escapado de la base se deshace antes para no escaparlo dos veces.
export const escapar = (texto = '') =>
  String(texto ?? '')
    .replace(/&(amp|lt|gt|quot|#x27|#39|#x2F|#96);/g, (entidad) => ENTIDADES[entidad])
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export default { escapar };
