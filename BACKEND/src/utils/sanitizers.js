// Saneamiento y tipado estricto de los datos de entrada (req.body y req.params).
// Los services pasan por aqui CADA valor externo antes de meterlo en una clase de
// dominio: cada funcion devuelve un valor primitivo limpio o lanza un error 400.
// Asi ninguna entidad (ni, por tanto, ninguna consulta SQL) recibe objetos, arreglos,
// numeros fuera de rango o textos mas largos que la columna de la base de datos.
const { crearError } = require('./helpers');

const MAX_VARCHAR = 45; // longitud de las columnas VARCHAR(45) del esquema
const MAX_INT = 2147483647; // maximo de una columna INT de MySQL

function limitarLongitud(texto, campo, max) {
  if (texto.length > max) {
    throw crearError(`El campo ${campo} no puede superar ${max} caracteres`, 400);
  }
  return texto;
}

// Texto obligatorio: solo acepta strings no vacios. Devuelve el texto sin espacios en los extremos.
function textoRequerido(valor, campo, max = MAX_VARCHAR) {
  if (typeof valor !== 'string' || valor.trim() === '') {
    throw crearError(`El campo ${campo} es obligatorio y debe ser texto`, 400);
  }
  return limitarLongitud(valor.trim(), campo, max);
}

// Texto opcional: undefined, null o vacio se guardan como null; cualquier otro tipo que no sea string se rechaza.
function textoOpcional(valor, campo, max = MAX_VARCHAR) {
  if (valor === undefined || valor === null) {
    return null;
  }
  if (typeof valor !== 'string') {
    throw crearError(`El campo ${campo} debe ser texto`, 400);
  }
  const limpio = valor.trim();
  return limpio === '' ? null : limitarLongitud(limpio, campo, max);
}

// Entero positivo (ids). Acepta un numero entero o un string compuesto solo por digitos
// (los ids de la URL llegan como string); rechaza "5abc", "1 OR 1=1", arreglos, objetos, etc.
function enteroPositivo(valor, campo) {
  const numero = typeof valor === 'string' && /^\d+$/.test(valor.trim()) ? Number(valor.trim()) : valor;
  if (!Number.isSafeInteger(numero) || numero < 1 || numero > MAX_INT) {
    throw crearError(`El campo ${campo} debe ser un entero positivo`, 400);
  }
  return numero;
}

// Indicador 0/1 (activo, estado). Acepta 0, 1, true o false; si no viene usa el valor por defecto.
function indicador(valor, campo, porDefecto) {
  if (valor === undefined || valor === null) {
    return porDefecto;
  }
  if (valor === 1 || valor === true) {
    return 1;
  }
  if (valor === 0 || valor === false) {
    return 0;
  }
  throw crearError(`El campo ${campo} debe ser 0 o 1`, 400);
}

// Fecha recibida como texto: debe ser un string que Date.parse reconozca como fecha valida.
function fechaTexto(valor, campo) {
  if (typeof valor !== 'string' || Number.isNaN(Date.parse(valor))) {
    throw crearError(`El campo ${campo} es obligatorio y debe ser una fecha valida`, 400);
  }
  return valor.trim();
}

module.exports = { textoRequerido, textoOpcional, enteroPositivo, indicador, fechaTexto };
