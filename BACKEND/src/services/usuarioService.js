// Capa de servicios: contiene la logica de negocio de Usuario.
// Para el detalle completo coordina a telefonoService y perfilSocialService.
//
// Encapsulamiento: los datos externos (req.body / req.params) nunca llegan a la base de datos
// directamente. El flujo siempre es:
//   1. sanitizar y tipar cada valor externo (utils/sanitizers.js)
//   2. crear el Usuario con su constructor, o modificar uno existente con sus setters
//   3. aplicar las reglas de negocio sobre el objeto (ej: calcular la edad)
//   4. leer sus atributos con los getters para armar los parametros de la consulta
//
// Prevencion de inyeccion SQL: todo el texto SQL esta en el objeto SQL (fijo, sin valores
// externos concatenados) y se ejecuta con pool.execute, que envia los valores como parametros
// enlazados (prepared statements), separados del texto de la consulta.
const { pool } = require('../config/database');
const Usuario = require('../models/Usuario');
const telefonoService = require('./telefonoService');
const perfilSocialService = require('./perfilSocialService');
const { calcularEdad, crearError } = require('../utils/helpers');
const { textoRequerido, textoOpcional, enteroPositivo, fechaTexto } = require('../utils/sanitizers');

const SQL = Object.freeze({
  listarActivos: 'SELECT * FROM USUARIO WHERE estado = 1 ORDER BY id DESC',
  buscarPorId: 'SELECT * FROM USUARIO WHERE id = ?',
  insertar:
    'INSERT INTO USUARIO (primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, ' +
    'fecha_nacimiento, edad, ciudad_domicilio, estado) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  // El estado no se toca aqui: tiene su propia operacion (actualizarEstado)
  actualizarDatos:
    'UPDATE USUARIO SET primer_nombre = ?, segundo_nombre = ?, primer_apellido = ?, segundo_apellido = ?, ' +
    'fecha_nacimiento = ?, edad = ?, ciudad_domicilio = ? WHERE id = ?',
  // Borrado logico: TELEFONO y PERFIL_SOCIAL referencian a USUARIO con ON DELETE NO ACTION
  actualizarEstado: 'UPDATE USUARIO SET estado = ? WHERE id = ?'
});

// --- Sanitizacion de la entrada ---

// Valida y limpia los datos del body; devuelve solo valores primitivos seguros.
// La edad no se acepta del cliente: la calcula el service a partir de fechaNacimiento.
function limpiarDatosUsuario(datos) {
  const entrada = datos ?? {};
  return {
    primerNombre: textoRequerido(entrada.primerNombre, 'primerNombre'),
    segundoNombre: textoOpcional(entrada.segundoNombre, 'segundoNombre'),
    primerApellido: textoRequerido(entrada.primerApellido, 'primerApellido'),
    segundoApellido: textoOpcional(entrada.segundoApellido, 'segundoApellido'),
    fechaNacimiento: fechaTexto(entrada.fechaNacimiento, 'fechaNacimiento'),
    ciudadDomicilio: textoRequerido(entrada.ciudadDomicilio, 'ciudadDomicilio')
  };
}

// --- Persistencia: cada funcion recibe la entidad y lee sus atributos con getters ---

// Convierte una fila de la tabla USUARIO (snake_case) en una instancia de Usuario
function mapearFilaAUsuario(fila) {
  return new Usuario(
    fila.id,
    fila.primer_nombre,
    fila.segundo_nombre,
    fila.primer_apellido,
    fila.segundo_apellido,
    fila.fecha_nacimiento,
    fila.edad,
    fila.ciudad_domicilio,
    fila.estado
  );
}

// Inserta el usuario y devuelve el id autogenerado
async function insertar(usuario) {
  const [resultado] = await pool.execute(SQL.insertar, [
    usuario.primerNombre,
    usuario.segundoNombre,
    usuario.primerApellido,
    usuario.segundoApellido,
    usuario.fechaNacimiento,
    usuario.edad,
    usuario.ciudadDomicilio,
    usuario.estado
  ]);
  return resultado.insertId;
}

// Guarda en la base de datos los datos personales actuales de un Usuario existente
async function guardarCambios(usuario) {
  await pool.execute(SQL.actualizarDatos, [
    usuario.primerNombre,
    usuario.segundoNombre,
    usuario.primerApellido,
    usuario.segundoApellido,
    usuario.fechaNacimiento,
    usuario.edad,
    usuario.ciudadDomicilio,
    usuario.id
  ]);
}

// Guarda en la base de datos el estado actual (1 = activo, 0 = inactivo) de un Usuario
async function guardarEstado(usuario) {
  await pool.execute(SQL.actualizarEstado, [usuario.estado, usuario.id]);
}

// Busca un usuario por id (sin sus relaciones) y lo devuelve como instancia de Usuario.
// Lanza 400 si el id no es valido y 404 si no existe.
async function buscarPorId(id) {
  const [filas] = await pool.execute(SQL.buscarPorId, [enteroPositivo(id, 'id')]);
  if (filas.length === 0) {
    throw crearError('Usuario no encontrado', 404);
  }
  return mapearFilaAUsuario(filas[0]);
}

// --- Operaciones de negocio ---

// Lista todos los usuarios activos, sin cargar sus relaciones (vista resumen)
async function listar() {
  const [filas] = await pool.execute(SQL.listarActivos);
  return filas.map(mapearFilaAUsuario);
}

// Obtiene el detalle completo de un usuario, incluyendo sus telefonos y perfiles sociales
async function obtenerDetalle(id) {
  const usuario = await buscarPorId(id);

  const telefonos = await telefonoService.listarPorUsuario(usuario.id);
  telefonos.forEach(telefono => {
    telefono.usuario = usuario;
    usuario.agregarTelefono(telefono);
  });

  const perfiles = await perfilSocialService.listarPorUsuario(usuario.id);
  perfiles.forEach(perfil => {
    perfil.usuario = usuario;
    usuario.agregarPerfilSocial(perfil);
  });

  return usuario;
}

// Crea un nuevo usuario. La edad siempre se recalcula a partir de fechaNacimiento
// para que quede consistente, sin depender de lo que envie el cliente.
async function crear(datos) {
  const limpios = limpiarDatosUsuario(datos);
  const usuario = new Usuario(
    null,
    limpios.primerNombre,
    limpios.segundoNombre,
    limpios.primerApellido,
    limpios.segundoApellido,
    limpios.fechaNacimiento,
    null,
    limpios.ciudadDomicilio,
    1
  );
  usuario.edad = calcularEdad(usuario.fechaNacimiento);

  usuario.id = await insertar(usuario);
  return obtenerDetalle(usuario.id);
}

// Actualiza un usuario existente
async function actualizar(id, datos) {
  const limpios = limpiarDatosUsuario(datos);
  const usuario = await buscarPorId(id);

  usuario.primerNombre = limpios.primerNombre;
  usuario.segundoNombre = limpios.segundoNombre;
  usuario.primerApellido = limpios.primerApellido;
  usuario.segundoApellido = limpios.segundoApellido;
  usuario.fechaNacimiento = limpios.fechaNacimiento;
  usuario.ciudadDomicilio = limpios.ciudadDomicilio;
  usuario.edad = calcularEdad(usuario.fechaNacimiento);

  await guardarCambios(usuario);
  return obtenerDetalle(usuario.id);
}

// "Elimina" un usuario mediante borrado logico (estado = 0)
async function eliminar(id) {
  const usuario = await buscarPorId(id);
  usuario.estado = 0;
  await guardarEstado(usuario);
}

module.exports = { listar, obtenerDetalle, crear, actualizar, eliminar };
