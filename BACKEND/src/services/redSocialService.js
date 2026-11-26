// Capa de servicios: logica de negocio de RedSocial.
//
// Encapsulamiento: los datos externos (req.body / req.params) nunca llegan a la base de datos
// directamente. El flujo siempre es:
//   1. sanitizar y tipar cada valor externo (utils/sanitizers.js)
//   2. crear la RedSocial con su constructor, o modificar una existente con sus setters
//   3. leer sus atributos con los getters para armar los parametros de la consulta
//
// Prevencion de inyeccion SQL: todo el texto SQL esta en el objeto SQL (fijo, sin valores
// externos concatenados) y se ejecuta con pool.execute, que envia los valores como parametros
// enlazados (prepared statements), separados del texto de la consulta.
const { pool } = require('../config/database');
const RedSocial = require('../models/RedSocial');
const { crearError } = require('../utils/helpers');
const { textoRequerido, enteroPositivo } = require('../utils/sanitizers');

const SQL = Object.freeze({
  listar: 'SELECT * FROM RED_SOCIAL ORDER BY nombre ASC',
  buscarPorId: 'SELECT * FROM RED_SOCIAL WHERE id = ?',
  insertar: 'INSERT INTO RED_SOCIAL (nombre, url) VALUES (?, ?)',
  actualizar: 'UPDATE RED_SOCIAL SET nombre = ?, url = ? WHERE id = ?',
  // Si tiene perfiles sociales asociados, MySQL rechaza el DELETE por la llave foranea
  // (ON DELETE NO ACTION) y el errorHandler traduce ese error a un HTTP 409.
  eliminar: 'DELETE FROM RED_SOCIAL WHERE id = ?'
});

// --- Sanitizacion de la entrada ---

// Valida y limpia los datos del body; devuelve solo valores primitivos seguros
function limpiarDatosRedSocial(datos) {
  const entrada = datos ?? {};
  return {
    nombre: textoRequerido(entrada.nombre, 'nombre'),
    url: textoRequerido(entrada.url, 'url')
  };
}

// --- Persistencia: cada funcion recibe la entidad y lee sus atributos con getters ---

// Convierte una fila de la tabla RED_SOCIAL en una instancia de RedSocial
function mapearFilaARedSocial(fila) {
  return new RedSocial(fila.id, fila.nombre, fila.url);
}

// Inserta la red social y devuelve el id autogenerado
async function insertar(redSocial) {
  const [resultado] = await pool.execute(SQL.insertar, [redSocial.nombre, redSocial.url]);
  return resultado.insertId;
}

// Guarda en la base de datos el estado actual de una RedSocial existente
async function guardarCambios(redSocial) {
  await pool.execute(SQL.actualizar, [redSocial.nombre, redSocial.url, redSocial.id]);
}

// Elimina la red social
async function borrar(redSocial) {
  await pool.execute(SQL.eliminar, [redSocial.id]);
}

// Busca una red social por id y la devuelve como instancia de RedSocial.
// Lanza 400 si el id no es valido y 404 si no existe.
async function buscarPorId(id) {
  const [filas] = await pool.execute(SQL.buscarPorId, [enteroPositivo(id, 'id')]);
  if (filas.length === 0) {
    throw crearError('Red social no encontrada', 404);
  }
  return mapearFilaARedSocial(filas[0]);
}

// --- Operaciones de negocio ---

// Lista todas las redes sociales del catalogo
async function listar() {
  const [filas] = await pool.execute(SQL.listar);
  return filas.map(mapearFilaARedSocial);
}

// Crea una nueva red social
async function crear(datos) {
  const limpios = limpiarDatosRedSocial(datos);
  const redSocial = new RedSocial(null, limpios.nombre, limpios.url);

  redSocial.id = await insertar(redSocial);
  return buscarPorId(redSocial.id);
}

// Actualiza una red social existente
async function actualizar(id, datos) {
  const limpios = limpiarDatosRedSocial(datos);
  const redSocial = await buscarPorId(id);

  redSocial.nombre = limpios.nombre;
  redSocial.url = limpios.url;

  await guardarCambios(redSocial);
  return buscarPorId(redSocial.id);
}

// Elimina una red social
async function eliminar(id) {
  const redSocial = await buscarPorId(id);
  await borrar(redSocial);
}

module.exports = { listar, crear, actualizar, eliminar };
