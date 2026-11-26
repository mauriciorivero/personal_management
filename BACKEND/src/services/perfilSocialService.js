// Capa de servicios: logica de negocio de PerfilSocial (relacion N:M Usuario <-> RedSocial).
// PERFIL_SOCIAL es una tabla intermedia con llave primaria compuesta (RED_SOCIAL_id, USUARIO_id).
//
// Encapsulamiento: los datos externos (req.body / req.params) nunca llegan a la base de datos
// directamente. El flujo siempre es:
//   1. sanitizar y tipar cada valor externo (utils/sanitizers.js)
//   2. crear el PerfilSocial con su constructor, o modificar uno existente con sus setters
//   3. leer sus atributos con los getters para armar los parametros de la consulta
//
// Prevencion de inyeccion SQL: todo el texto SQL esta en el objeto SQL (fijo, sin valores
// externos concatenados) y se ejecuta con pool.execute, que envia los valores como parametros
// enlazados (prepared statements), separados del texto de la consulta.
const { pool } = require('../config/database');
const PerfilSocial = require('../models/PerfilSocial');
const RedSocial = require('../models/RedSocial');
const Usuario = require('../models/Usuario');
const { crearError, idDeReferencia } = require('../utils/helpers');
const { textoOpcional, enteroPositivo } = require('../utils/sanitizers');

// Consulta base con JOIN para traer, junto al perfil, el nombre de la red social
// y el nombre del usuario. Esto evita que el frontend tenga que pedir esos datos aparte.
// Es un texto fijo: solo se le concatenan los fragmentos WHERE/ORDER BY constantes de abajo.
const SELECT_CON_JOIN =
  'SELECT ps.RED_SOCIAL_id AS redSocialId, ps.USUARIO_id AS usuarioId, ps.url_perfil AS urlPerfil, ' +
  'rs.nombre AS redSocialNombre, rs.url AS redSocialUrl, ' +
  'u.primer_nombre AS usuarioPrimerNombre, u.primer_apellido AS usuarioPrimerApellido ' +
  'FROM PERFIL_SOCIAL ps ' +
  'INNER JOIN RED_SOCIAL rs ON rs.id = ps.RED_SOCIAL_id ' +
  'INNER JOIN USUARIO u ON u.id = ps.USUARIO_id';

const SQL = Object.freeze({
  listar: SELECT_CON_JOIN + ' ORDER BY ps.USUARIO_id DESC',
  listarPorUsuario: SELECT_CON_JOIN + ' WHERE ps.USUARIO_id = ?',
  buscarPorIds: SELECT_CON_JOIN + ' WHERE ps.RED_SOCIAL_id = ? AND ps.USUARIO_id = ?',
  insertar: 'INSERT INTO PERFIL_SOCIAL (RED_SOCIAL_id, USUARIO_id, url_perfil) VALUES (?, ?, ?)',
  // La llave compuesta no cambia: solo se actualiza la url
  actualizar: 'UPDATE PERFIL_SOCIAL SET url_perfil = ? WHERE RED_SOCIAL_id = ? AND USUARIO_id = ?',
  eliminar: 'DELETE FROM PERFIL_SOCIAL WHERE RED_SOCIAL_id = ? AND USUARIO_id = ?'
});

// --- Sanitizacion de la entrada ---

// Valida y limpia los datos del body; devuelve solo valores primitivos seguros
function limpiarDatosPerfilSocial(datos) {
  const entrada = datos ?? {};
  return {
    redSocialId: enteroPositivo(entrada.redSocialId, 'redSocialId'),
    usuarioId: enteroPositivo(entrada.usuarioId, 'usuarioId'),
    urlPerfil: textoOpcional(entrada.urlPerfil, 'urlPerfil')
  };
}

// --- Persistencia: cada funcion recibe la entidad y lee sus atributos con getters ---

// Convierte una fila (resultado del JOIN) en una instancia de PerfilSocial,
// con la RedSocial y un Usuario "resumido" embebidos para mostrar en el frontend
// sin necesidad de peticiones adicionales.
function mapearFilaAPerfilSocial(fila) {
  const redSocial = new RedSocial(fila.redSocialId, fila.redSocialNombre, fila.redSocialUrl);
  const usuario = new Usuario(
    fila.usuarioId,
    fila.usuarioPrimerNombre,
    null,
    fila.usuarioPrimerApellido,
    null,
    null,
    null,
    null
  );

  return new PerfilSocial(redSocial, usuario, fila.urlPerfil);
}

// Inserta el perfil social (relacion usuario <-> red social)
async function insertar(perfil) {
  await pool.execute(SQL.insertar, [
    idDeReferencia(perfil.redSocial),
    idDeReferencia(perfil.usuario),
    perfil.urlPerfil
  ]);
}

// Guarda en la base de datos la url actual de un PerfilSocial existente
async function guardarCambios(perfil) {
  await pool.execute(SQL.actualizar, [
    perfil.urlPerfil,
    idDeReferencia(perfil.redSocial),
    idDeReferencia(perfil.usuario)
  ]);
}

// Elimina el perfil social por su llave primaria compuesta
async function borrar(perfil) {
  await pool.execute(SQL.eliminar, [idDeReferencia(perfil.redSocial), idDeReferencia(perfil.usuario)]);
}

// Busca un perfil social por su llave compuesta y lo devuelve como instancia de PerfilSocial.
// Lanza 400 si algun id no es valido y 404 si no existe.
async function buscarPorIds(redSocialId, usuarioId) {
  const [filas] = await pool.execute(SQL.buscarPorIds, [
    enteroPositivo(redSocialId, 'redSocialId'),
    enteroPositivo(usuarioId, 'usuarioId')
  ]);
  if (filas.length === 0) {
    throw crearError('Perfil social no encontrado', 404);
  }
  return mapearFilaAPerfilSocial(filas[0]);
}

// --- Operaciones de negocio ---

// Lista todos los perfiles sociales
async function listar() {
  const [filas] = await pool.execute(SQL.listar);
  return filas.map(mapearFilaAPerfilSocial);
}

// Lista los perfiles sociales de un usuario especifico
async function listarPorUsuario(usuarioId) {
  const [filas] = await pool.execute(SQL.listarPorUsuario, [enteroPositivo(usuarioId, 'usuarioId')]);
  return filas.map(mapearFilaAPerfilSocial);
}

// Crea un nuevo perfil social. Si redSocialId o usuarioId no existen, o si ya
// existe ese mismo par (llave compuesta duplicada), el errorHandler traduce
// el error de MySQL al codigo HTTP correspondiente (400 o 409).
async function crear(datos) {
  const limpios = limpiarDatosPerfilSocial(datos);
  const perfil = new PerfilSocial(limpios.redSocialId, limpios.usuarioId, limpios.urlPerfil);

  await insertar(perfil);
  return buscarPorIds(idDeReferencia(perfil.redSocial), idDeReferencia(perfil.usuario));
}

// Actualiza la url de un perfil social existente
async function actualizar(redSocialId, usuarioId, urlPerfil) {
  const urlLimpia = textoOpcional(urlPerfil, 'urlPerfil');
  const perfil = await buscarPorIds(redSocialId, usuarioId);

  perfil.urlPerfil = urlLimpia;

  await guardarCambios(perfil);
  return buscarPorIds(idDeReferencia(perfil.redSocial), idDeReferencia(perfil.usuario));
}

// Elimina un perfil social
async function eliminar(redSocialId, usuarioId) {
  const perfil = await buscarPorIds(redSocialId, usuarioId);
  await borrar(perfil);
}

module.exports = { listar, listarPorUsuario, crear, actualizar, eliminar };
