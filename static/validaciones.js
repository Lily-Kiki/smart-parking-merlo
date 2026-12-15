// Validaciones en el navegador. Son las mismas reglas que app/validaciones.py,
// así el usuario ve el error al instante, y el servidor igual las vuelve a controlar.
var V = (function () {
  var TIPOS = ['Auto', 'Camioneta', 'Moto'];
  var CATALOGO = {};  // marcas y modelos por tipo; se carga desde /api/catalogo (sale de la base)
  var L = 'A-Za-zÁÉÍÓÚÜÑáéíóúüñ';
  var RE_EMAIL = /^[^@\s]+@[^@\s]+\.[a-zA-Z]{2,}$/;
  var RE_NOMBRE = new RegExp('^[' + L + ']+( [' + L + ']+)*$');
  var NO_LETRA = new RegExp('[^' + L + ' ]', 'g');
  var PARTICULAS = ['de', 'del', 'la', 'las', 'los', 'y', 'da', 'di', 'van', 'von'];
  var RE_COLOR = new RegExp('^[' + L + ']+( [' + L + ']+)*$');
  var RE_SIMBOLO = new RegExp('[^' + L + '0-9\\s]');

  function limpiarPatente(t) { return (t || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function limpiarCelular(t) { var d = (t || '').replace(/\D/g, ''); if (d.indexOf('549') === 0 && d.length === 13) d = d.slice(3); return d; }
  function limpiarTexto(t) { return (t || '').trim().split(/\s+/).join(' '); }
  // Sin tildes, sin mayúsculas, sin espacios ni guiones: 'Citroën C-Elysée' -> 'citroencelysee'
  function clave(t) { return (t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ''); }

  // Se aplica mientras se escribe: saca números y símbolos, y pone mayúscula al principio de cada palabra
  // (salvo partículas): 'maría JOSÉ de la fuente' -> 'María José de la Fuente'
  function formatearNombre(t) {
    t = (t || '').replace(NO_LETRA, '').replace(/^\s+/, '').replace(/\s{2,}/g, ' ').toLowerCase();
    return t.split(' ').map(function (p, i) {
      return i > 0 && PARTICULAS.indexOf(p) >= 0 ? p : p.charAt(0).toUpperCase() + p.slice(1);
    }).join(' ');
  }

  function cargarCatalogo(c) { CATALOGO = c || {}; }
  function hayCatalogo() { return Object.keys(CATALOGO).length > 0; }
  function marcas(tipo) { return Object.keys(CATALOGO[tipo] || {}).sort(); }
  function modelos(tipo, marca) { return ((CATALOGO[tipo] || {})[marca] || []).slice().sort(); }
  function buscarMarca(tipo, marca) { var k = clave(marca); return marcas(tipo).filter(function (m) { return clave(m) === k; })[0] || null; }
  function buscarModelo(tipo, marca, modelo) { var k = clave(modelo); return modelos(tipo, marca).filter(function (m) { return clave(m) === k; })[0] || null; }

  function formatoPatente(p, tipo) {
    p = limpiarPatente(p);
    if (tipo === 'Moto') {
      if (/^[A-Z][0-9]{3}[A-Z]{3}$/.test(p)) return 'mercosur';
      if (/^[0-9]{3}[A-Z]{3}$/.test(p)) return 'anterior';
    } else {
      if (/^[A-Z]{2}[0-9]{3}[A-Z]{2}$/.test(p)) return 'mercosur';
      if (/^[A-Z]{3}[0-9]{3}$/.test(p)) return 'anterior';
    }
    return null;
  }

  // Muestra la patente con espacios: AA 123 BB / ABC 123 / A 123 BCD / 123 ABC
  function mostrarPatente(raw, tipo) {
    var p = limpiarPatente(raw).slice(0, 7);
    if (tipo === 'Moto') {
      if (/^[0-9]/.test(p)) { p = p.slice(0, 6); return p.length > 3 ? p.slice(0, 3) + ' ' + p.slice(3) : p; }
      return p.length > 4 ? p.slice(0, 1) + ' ' + p.slice(1, 4) + ' ' + p.slice(4) : (p.length > 1 ? p.slice(0, 1) + ' ' + p.slice(1) : p);
    }
    if (/^[A-Z]{3}/.test(p)) { p = p.slice(0, 6); return p.length > 3 ? p.slice(0, 3) + ' ' + p.slice(3) : p; }
    return p.length > 5 ? p.slice(0, 2) + ' ' + p.slice(2, 5) + ' ' + p.slice(5) : (p.length > 2 ? p.slice(0, 2) + ' ' + p.slice(2) : p);
  }

  // Requisitos de la contraseña, para mostrarlos como lista y para validar
  function requisitosPassword(p) {
    p = p || '';
    return [
      { txt: 'al menos 8 caracteres', ok: p.length >= 8 },
      { txt: 'una minúscula', ok: /[a-záéíóúüñ]/.test(p) },
      { txt: 'una mayúscula', ok: /[A-ZÁÉÍÓÚÜÑ]/.test(p) },
      { txt: 'un número', ok: /[0-9]/.test(p) },
      { txt: 'un símbolo (por ej. ! @ # $ % & * ?)', ok: RE_SIMBOLO.test(p) },
    ];
  }

  function nombre(t, campo) {
    var n = limpiarTexto(t);
    if (!n) return 'Ingresá tu ' + campo + '.';
    if (n.length < 3 || n.length > 30) return 'El ' + campo + ' tiene que tener entre 3 y 30 letras.';
    if (!RE_NOMBRE.test(n)) return 'El ' + campo + ' solo puede tener letras (sin números ni símbolos).';
    return '';
  }

  function registro(d) {
    var e = {}, m = (d.email || '').trim(), c = limpiarCelular(d.celular), p = d.password || '';
    var en = nombre(d.nombre, 'nombre'), ea = nombre(d.apellido, 'apellido');
    if (en) e.nombre = en;
    if (ea) e.apellido = ea;
    if (!m) e.email = 'Ingresá tu email.';
    else if (m.length > 100 || !RE_EMAIL.test(m)) e.email = 'El email no es válido. Ej.: tu@email.com';
    if (!c) e.celular = 'Ingresá tu celular.';
    else if (c.length !== 10) e.celular = 'Debe tener 10 números con el código de área. Ej.: 11 1234-5678';
    else if (c.indexOf('0') === 0 || c.indexOf('15') === 0) e.celular = 'Escribilo sin el 0 ni el 15. Ej.: 11 1234-5678';
    var falta = requisitosPassword(p).filter(function (r) { return !r.ok; }).map(function (r) { return r.txt; });
    if (p.length > 64) e.password = 'Máximo 64 caracteres.';
    else if (falta.length) e.password = 'A la contraseña le falta: ' + falta.join(', ') + '.';
    if (d.acepta !== true) e.acepta = 'Tenés que aceptar los términos para crear la cuenta.';
    return e;
  }

  function vehiculo(d) {
    var e = {};
    if (TIPOS.indexOf(d.tipo) < 0) e.tipo = 'Elegí el tipo de vehículo.';
    if (!limpiarPatente(d.patente)) e.patente = 'Ingresá la patente.';
    else if (!formatoPatente(d.patente, d.tipo)) e.patente = 'Patente inválida. Formato: ' + (d.tipo === 'Moto' ? 'A 123 BCD o 123 ABC' : 'AA 123 BB o ABC 123');

    // Si el catálogo todavía no cargó, la marca y el modelo los controla solo el servidor
    var marcaOk = null;
    if (!clave(d.marca)) e.marca = 'Ingresá la marca.';
    else if (hayCatalogo() && TIPOS.indexOf(d.tipo) >= 0) {
      marcaOk = buscarMarca(d.tipo, d.marca);
      if (!marcaOk) {
        var otro = TIPOS.some(function (t) { return buscarMarca(t, d.marca); });
        e.marca = otro ? 'Esa marca no figura para ' + d.tipo.toLowerCase() + '. Revisá el tipo de vehículo.' : 'No encontramos esa marca. Elegila de la lista.';
      }
    }
    if (!clave(d.modelo)) e.modelo = 'Ingresá el modelo.';
    else if (marcaOk && !buscarModelo(d.tipo, marcaOk, d.modelo)) e.modelo = 'Ese modelo no corresponde a ' + marcaOk + '. Elegilo de la lista.';

    var co = limpiarTexto(d.color);
    if (!co) e.color = 'Ingresá el color.';
    else if (co.length < 3 || co.length > 20 || !RE_COLOR.test(co)) e.color = 'Escribí el color con letras (entre 3 y 20). Ej.: Gris plata';

    var cr = (d.credencial || '').trim();
    if (d.discapacidad === true && !(/^[A-Za-z0-9-]{5,15}$/.test(cr) && /[0-9]/.test(cr)))
      e.credencial = 'Si marcás la credencial de discapacidad, ingresá su número (5 a 15 letras o números).';
    return e;
  }

  // "Olvidé mi contraseña": código de 6 números y contraseña nueva con las reglas del registro
  function passwordNueva(d) {
    var e = {}, p = d.password || '';
    if (!/^[0-9]{6}$/.test((d.codigo || '').trim())) e.codigo = 'El código tiene 6 números.';
    var falta = requisitosPassword(p).filter(function (r) { return !r.ok; }).map(function (r) { return r.txt; });
    if (p.length > 64) e.password = 'Máximo 64 caracteres.';
    else if (falta.length) e.password = 'A la contraseña le falta: ' + falta.join(', ') + '.';
    if (!d.password2) e.password2 = 'Repetí la contraseña.';
    else if (d.password2 !== p) e.password2 = 'Las contraseñas no coinciden.';
    return e;
  }

  function login(d) {
    var e = {};
    if (!(d.email || '').trim()) e.email = 'Ingresá tu email.';
    if (!d.password) e.password = 'Ingresá tu contraseña.';
    return e;
  }

  return { registro: registro, vehiculo: vehiculo, login: login, passwordNueva: passwordNueva, formatoPatente: formatoPatente,
    mostrarPatente: mostrarPatente, limpiarPatente: limpiarPatente, formatearNombre: formatearNombre, requisitosPassword: requisitosPassword,
    cargarCatalogo: cargarCatalogo, marcas: marcas, modelos: modelos, buscarMarca: buscarMarca, TIPOS: TIPOS };
})();
