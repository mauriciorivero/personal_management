// Capa de servicios: logica de negocio de Telefono.
//
// Encapsulamiento: los datos externos (req.body / req.params) nunca llegan a la base de datos
// directamente. El flujo siempre es:
//   1. sanitizar y tipar cada valor externo (utils/sanitizers.js)
//   2. crear el Telefono con su constructor, o modificar uno existente con sus setters
//   3. leer sus atributos con los getters para armar los parametros de la consulta
//
// Prevencion de inyeccion SQL: todo el texto SQL esta en el objeto SQL (fijo, sin valores
// externos concatenados) y se ejecuta con pool.execute, que envia los valores como parametros
// enlazados (prepared statements), separados del texto de la consulta.
const { pool } = require('../config/database');
const Telefono = require('../models/Telefono');
const { crearError, idDeReferencia } = require('../utils/helpers');
const { textoRequerido, enteroPositivo, indicador } = require('../utils/sanitizers');

const SQL = Object.freeze({
  listar: 'SELECT * FROM TELEFONO ORDER BY id DESC',
  listarPorUsuario: 'SELECT * FROM TELEFONO WHERE USUARIO_id = ? ORDER BY id DESC',
  buscarPorId: 'SELECT * FROM TELEFONO WHERE id = ?',
  insertar: 'INSERT INTO TELEFONO (numero_telefono, tipo_telefono, USUARIO_id, activo) VALUES (?, ?, ?, ?)',
  // El usuario dueno del telefono no se modifica
  actualizar: 'UPDATE TELEFONO SET numero_telefono = ?, tipo_telefono = ?, activo = ? WHERE id = ?',
  // Borrado fisico: ninguna tabla hija referencia a TELEFONO
  eliminar: 'DELETE FROM TELEFONO WHERE id = ?'
});

// --- Sanitizacion de la entrada ---

// Valida y limpia los datos del body; devuelve solo valores primitivos seguros
function limpiarDatosTelefono(datos) {
  const entrada = datos ?? {};
  return {
    numeroTelefono: textoRequerido(entrada.numeroTelefono, 'numeroTelefono'),
    tipoTelefono: textoRequerido(entrada.tipoTelefono, 'tipoTelefono'),
    usuarioId: enteroPositivo(entrada.usuarioId, 'usuarioId'),
    activo: indicador(entrada.activo, 'activo', 1)
  };
}

// --- Persistencia: cada funcion recibe la entidad y lee sus atributos con getters ---

// Convierte una fila de la tabla TELEFONO en una instancia de Telefono
function mapearFilaATelefono(fila) {
  return new Telefono(fila.id, fila.numero_telefono, fila.tipo_telefono, fila.USUARIO_id, fila.activo);
}

// Inserta el telefono y devuelve el id autogenerado
async function insertar(telefono) {
  const [resultado] = await pool.execute(SQL.insertar, [
    telefono.numeroTelefono,
    telefono.tipoTelefono,
    idDeReferencia(telefono.usuario),
    telefono.activo
  ]);
  return resultado.insertId;
}

// Guarda en la base de datos el estado actual de un Telefono existente
async function guardarCambios(telefono) {
  await pool.execute(SQL.actualizar, [
    telefono.numeroTelefono,
    telefono.tipoTelefono,
    telefono.activo,
    telefono.id
  ]);
}

// Elimina el telefono
async function borrar(telefono) {
  await pool.execute(SQL.eliminar, [telefono.id]);
}

// Busca un telefono por id y lo devuelve como instancia de Telefono.
// Lanza 400 si el id no es valido y 404 si no existe.
async function buscarPorId(id) {
  const [filas] = await pool.execute(SQL.buscarPorId, [enteroPositivo(id, 'id')]);
  if (filas.length === 0) {
    throw crearError('Telefono no encontrado', 404);
  }
  return mapearFilaATelefono(filas[0]);
}

// --- Operaciones de negocio ---

// Lista todos los telefonos registrados
async function listar() {
  const [filas] = await pool.execute(SQL.listar);
  return filas.map(mapearFilaATelefono);
}

// Lista los telefonos de un usuario especifico
async function listarPorUsuario(usuarioId) {
  const [filas] = await pool.execute(SQL.listarPorUsuario, [enteroPositivo(usuarioId, 'usuarioId')]);
  return filas.map(mapearFilaATelefono);
}

// Crea un nuevo telefono asociado a un usuario.
// Si el usuarioId no existe, MySQL rechaza el INSERT por la llave foranea
// y el errorHandler traduce ese error a un HTTP 400.
async function crear(datos) {
  const limpios = limpiarDatosTelefono(datos);
  const telefono = new Telefono(
    null,
    limpios.numeroTelefono,
    limpios.tipoTelefono,
    limpios.usuarioId,
    limpios.activo
  );

  telefono.id = await insertar(telefono);
  return buscarPorId(telefono.id);
}

// Actualiza un telefono existente
async function actualizar(id, datos) {
  const limpios = limpiarDatosTelefono(datos);
  const telefono = await buscarPorId(id);

  telefono.numeroTelefono = limpios.numeroTelefono;
  telefono.tipoTelefono = limpios.tipoTelefono;
  telefono.activo = limpios.activo;

  await guardarCambios(telefono);
  return buscarPorId(telefono.id);
}

// Elimina fisicamente un telefono
async function eliminar(id) {
  const telefono = await buscarPorId(id);
  await borrar(telefono);
}

module.exports = { listar, listarPorUsuario, crear, actualizar, eliminar };
