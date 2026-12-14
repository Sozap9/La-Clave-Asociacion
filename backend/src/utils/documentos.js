import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { query } from '../config/database.js';
import logger from '../config/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.join(__dirname, '../..');
const uploadsDir = path.join(backendRoot, 'uploads');

// Carpetas con documentos de identidad: fuera de /uploads público (app.js)
export const CARPETAS_PRIVADAS = ['dni', 'solicitudes'];

const noEncontrado = (res) =>
  res.status(404).json({ success: false, message: 'Documento no encontrado' });

// Envía la imagen de un DNI guardada en la base (ruta de uploads/ o base64 antiguo)
export const enviarDocumento = (res, ruta) => {
  if (!ruta) return noEncontrado(res);

  res.set('Cache-Control', 'private, no-store');

  if (ruta.startsWith('data:')) {
    const match = ruta.match(/^data:(image\/[a-z+.-]+);base64,(.+)$/i);
    if (!match) return noEncontrado(res);
    return res.type(match[1]).send(Buffer.from(match[2], 'base64'));
  }

  // Solo dentro de las carpetas privadas, sin salir de uploads/
  const absoluta = path.resolve(backendRoot, ruta);
  const permitida = CARPETAS_PRIVADAS.some((carpeta) =>
    absoluta.startsWith(path.join(uploadsDir, carpeta) + path.sep),
  );
  if (!permitida || !fs.existsSync(absoluta)) return noEncontrado(res);

  return res.sendFile(absoluta);
};
// Borra del disco la imagen de un DNI (solo dentro de las carpetas privadas).
// Las guardadas en base64 desaparecen al vaciar su columna.
export const borrarDocumento = (ruta) => {
  if (!ruta || ruta.startsWith('data:')) return;

  const absoluta = path.resolve(backendRoot, ruta);
  const permitida = CARPETAS_PRIVADAS.some((carpeta) =>
    absoluta.startsWith(path.join(uploadsDir, carpeta) + path.sep),
  );
  if (!permitida) return;

  try {
    if (fs.existsSync(absoluta)) fs.unlinkSync(absoluta);
  } catch {
    // Si no se puede borrar, la ruta ya no queda guardada en la base
  }
};

// Si la petición no sale bien (datos repetidos, validación, error), se borran
// las fotos que se subieron en ella: no se guardan en ningún sitio
export const borrarSubidasSiFalla = (req, res, next) => {
  res.on('finish', () => {
    if (res.statusCode < 300 || !req.files) return;
    Object.values(req.files)
      .flat()
      .forEach((archivo) => borrarDocumento(path.relative(backendRoot, archivo.path)));
  });
  next();
};

const UN_DIA_MS = 24 * 60 * 60 * 1000;

// Borra las fotos de DNI que ya no están en ningún usuario ni solicitud. Solo
// las de más de un día, para no tocar una subida que aún se está guardando.
export const limpiarDocumentosHuerfanos = async () => {
  const filas = await query(
    `SELECT dni_front_url AS ruta FROM users WHERE dni_front_url IS NOT NULL
     UNION SELECT dni_back_url FROM users WHERE dni_back_url IS NOT NULL
     UNION SELECT dni_front_url FROM solicitudes_socios WHERE dni_front_url IS NOT NULL
     UNION SELECT dni_back_url FROM solicitudes_socios WHERE dni_back_url IS NOT NULL`,
  );
  const enUso = new Set(
    filas
      .filter((fila) => !fila.ruta.startsWith('data:'))
      .map((fila) => path.basename(fila.ruta)),
  );

  let borrados = 0;
  for (const carpeta of CARPETAS_PRIVADAS) {
    const dir = path.join(uploadsDir, carpeta);
    if (!fs.existsSync(dir)) continue;

    for (const nombre of fs.readdirSync(dir)) {
      if (nombre.startsWith('.') || enUso.has(nombre)) continue;
      const absoluta = path.join(dir, nombre);
      try {
        const info = fs.statSync(absoluta);
        if (!info.isFile() || Date.now() - info.mtimeMs < UN_DIA_MS) continue;
        fs.unlinkSync(absoluta);
        borrados++;
      } catch (error) {
        logger.warn('No se pudo borrar un documento huérfano', { nombre, error: error.message });
      }
    }
  }

  if (borrados > 0) logger.info('Documentos de DNI huérfanos borrados', { borrados });
  return borrados;
};