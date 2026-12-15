// Prototipo Smart Parking Merlo — frontend conectado a la API (FastAPI + SQLite).
var html = htm.bind(preact.h);
var A = '#3B32D4';           // color principal

// ---------- Íconos ----------
function Ico(p) {
  return html`<svg width=${p.s || 22} height=${p.s || 22} viewBox="0 0 24 24" fill="none" stroke=${p.c || 'currentColor'} stroke-width=${p.w || 2} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p.children}</svg>`;
}
var I = {
  auto: html`<path d="M5 17h14M6 17v2M18 17v2M3 13l2-5a2 2 0 0 1 2-1h10a2 2 0 0 1 2 1l2 5v4H3z"></path><circle cx="7.5" cy="14" r="1"></circle><circle cx="16.5" cy="14" r="1"></circle>`,
  mapa: html`<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"></path><path d="M9 4v14M15 6v14"></path>`,
  campana: html`<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"></path><path d="M10 20a2 2 0 0 0 4 0"></path>`,
  estrella: html`<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"></path>`,
  atras: html`<path d="M15 18l-6-6 6-6"></path>`,
  flecha: html`<path d="M12 2l7 19-7-4-7 4z"></path>`,
  tilde: html`<path d="M5 12l5 5 9-10"></path>`,
  pin: html`<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"></path><circle cx="12" cy="9.5" r="2.5"></circle>`,
  bandera: html`<path d="M5 21V4h11l-2 4 2 4H5"></path>`,
  persona: html`<circle cx="12" cy="8" r="4"></circle><path d="M4 21a8 8 0 0 1 16 0"></path>`,
  escudo: html`<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"></path><path d="M9 12l2 2 4-4"></path>`,
  basura: html`<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"></path>`,
  mas: html`<path d="M12 5v14M5 12h14"></path>`,
  mira: html`<circle cx="12" cy="12" r="7"></circle><circle cx="12" cy="12" r="2.5"></circle><path d="M12 2v3M12 19v3M2 12h3M19 12h3"></path>`,
  ojo: html`<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"></path><circle cx="12" cy="12" r="3"></circle>`,
  ojoNo: html`<path d="M3 3l18 18"></path><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.9 9.9 0 0 0 5.4-1.6"></path><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"></path>`,
  arriba: html`<path d="M6 15l6-6 6 6"></path>`,
  abajo: html`<path d="M6 9l6 6 6-6"></path>`,
  info: html`<circle cx="12" cy="12" r="9"></circle><path d="M12 11v5M12 8h.01"></path>`,
};

// ---------- Acceso a la API ----------
function leerToken() { try { return localStorage.getItem('sp_token') || ''; } catch (e) { return ''; } }
function guardarToken(t) { try { if (t) localStorage.setItem('sp_token', t); else localStorage.removeItem('sp_token'); } catch (e) {} }

function api(ruta, metodo, cuerpo, token) {
  return fetch(ruta, {
    method: metodo || 'GET',
    headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  }).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (data) {
      if (!r.ok) {
        var d = data.detail;
        throw { status: r.status, errores: d && d.errores ? d.errores : null, mensaje: typeof d === 'string' ? d : 'No se pudo completar la operación.' };
      }
      return data;
    });
  });
}

// ---------- Mapa real (Leaflet + OpenStreetMap) ----------
var CENTRO = { lat: -34.6677, lon: -58.7264 };   // Av. del Libertador y Riobamba: ubicación por defecto
// Alto del encabezado azul: en la computadora se deja lugar para la barra de estado del celular dibujado;
// en un celular de verdad la barra ya la pone el navegador.
function arriba() { return document.body.classList.contains('desk') ? 104 : 64; }

// Horario del estacionamiento medido (SEM), siempre en hora argentina aunque el dispositivo esté en otra zona.
var SEM = { semana: [8, 20], sabado: [8, 14] };   // lunes a viernes de 8 a 20; sábados de 8 a 14
function semVigente() {
  var p = {};
  new Intl.DateTimeFormat('en-US', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'short', hour: 'numeric', hourCycle: 'h23' })
    .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
  var h = +p.hour, r = p.weekday === 'Sat' ? SEM.sabado : (p.weekday === 'Sun' ? null : SEM.semana);
  return !!r && h >= r[0] && h < r[1];
}

var LEJOS_M = 3000;                                // a más de 3 km de Merlo centro se usa la ubicación simulada
var MOVERTE = L.Browser.mobile ? 'Mantené apretado el mapa para moverte' : 'Tocá el mapa para moverte';

function metros(a, b) {
  var r = 6371000, p1 = a.lat * Math.PI / 180, p2 = b.lat * Math.PI / 180;
  var dp = p2 - p1, dl = (b.lon - a.lon) * Math.PI / 180;
  var h = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
  return 2 * r * Math.asin(Math.sqrt(h));
}

// Leaflet maneja su propio DOM: Preact solo crea la caja y le avisa los cambios.
class MapaReal extends preact.Component {
  shouldComponentUpdate() { return false; }
  componentDidMount() {
    var self = this, p = this.props;
    var map = this.map = L.map(this.base, { zoomControl: false, preferCanvas: true, attributionControl: false });
    this.centrar(p, 17);
    L.control.attribution({ position: 'topright', prefix: false }).addTo(map);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
    this.capa = L.layerGroup().addTo(map);
    this.yo = L.marker([p.ubic.lat, p.ubic.lon], { zIndexOffset: 1000, interactive: false,
      icon: L.divIcon({ className: '', iconSize: [18, 18], html: '<div class="yo"><div class="yo-pulso"></div><div class="yo-punto"></div></div>' }) }).addTo(map);
    // Mover la ubicación simulada: en el celular hay que mantener apretado (un toque o un arrastre corto no la mueven);
    // en la computadora alcanza con un clic.
    map.on(L.Browser.mobile ? 'contextmenu' : 'click', function (e) { self.props.onTocar({ lat: e.latlng.lat, lon: e.latlng.lng }); });
    this.dibujar(p);
  }
  componentWillReceiveProps(n) {
    var p = this.props;
    if (n.lugares !== p.lugares || n.targetId !== p.targetId) this.dibujar(n);
    if (n.ubic !== p.ubic) this.yo.setLatLng([n.ubic.lat, n.ubic.lon]);
    if (n.centrar !== p.centrar) this.centrar(n, Math.max(this.map.getZoom(), 17));
    if (n.targetId && n.targetId !== p.targetId) {
      var t = n.lugares.filter(function (l) { return l.id === n.targetId; })[0];
      if (t) this.map.fitBounds([[n.ubic.lat, n.ubic.lon], [t.lat, t.lon]], { paddingTopLeft: [40, 80], paddingBottomRight: [40, n.abajo + 40], maxZoom: 18 });
    }
  }
  componentWillUnmount() { this.map.remove(); }
  // Centra la ubicación en la parte del mapa que no tapa la hoja de abajo
  centrar(p, zoom) {
    this.map.setView([p.ubic.lat, p.ubic.lon], zoom, { animate: false });
    this.map.panBy([0, p.abajo / 2], { animate: false });
  }
  dibujar(p) {
    var self = this;
    this.capa.clearLayers();
    p.lugares.forEach(function (l) {
      var t = l.id === p.targetId;
      var m = L.circleMarker([l.lat, l.lon], { radius: t ? 9 : (l.libre ? 6 : 4), color: '#FFFFFF', weight: t ? 3 : 1.5, fillOpacity: 1,
        fillColor: t ? A : (l.libre ? '#16A34A' : '#DC2626'), bubblingMouseEvents: false }).addTo(self.capa);
      if (t) m.bindTooltip('Tu lugar', { permanent: true, direction: 'top', offset: [0, -10], className: 'tip-lugar' });
      m.on('click', function () { self.props.onElegir(l); });
    });
  }
  render(p) { return html`<div style=${'position:absolute;left:0;top:' + arriba() + 'px;width:390px;z-index:0;height:' + p.alto + 'px'}></div>`; }
}

// ---------- Piezas de formulario ----------
// Campo de texto. Si es de contraseña, tiene un ojito para mostrar u ocultar lo que se escribió.
class Campo extends preact.Component {
  render(p, st) {
    var self = this, clave = p.type === 'password';
    var cls = 'input' + (p.error ? ' mal' : (p.bien ? ' bien' : ''));
    var tipo = clave && st.ver ? 'text' : (p.type || 'text');
    var input = html`<input class=${cls} type=${tipo} value=${p.value} placeholder=${p.ph || ''} maxlength=${p.max || 80} list=${p.list}
      onInput=${p.onInput} onBlur=${p.onBlur} autocomplete="off" style=${(clave ? 'padding-right:52px;' : '') + (p.estilo || '')} />`;
    return html`<label class="campo">${p.label}
    ${clave ? html`<div style="position:relative">${input}
      <button type="button" class="ojito" aria-label=${st.ver ? 'Ocultar contraseña' : 'Mostrar contraseña'} aria-pressed=${!!st.ver}
        onClick=${function (e) { e.preventDefault(); self.setState({ ver: !st.ver }); }}><${Ico} s="22">${st.ver ? I.ojoNo : I.ojo}</${Ico}></button></div>` : input}
    ${p.error ? html`<span class="error">${p.error}</span>` : (p.okMsg ? html`<span class="ok">${p.okMsg}</span>` : (p.ayuda ? html`<span class="ayuda">${p.ayuda}</span>` : null))}
  </label>`;
  }
}

function Encabezado(p) {
  return html`<div style="display:flex;align-items:center;gap:12px;padding:${arriba() === 104 ? 48 : 16}px 20px 8px">
    <button class="volver" onClick=${p.onBack} aria-label="Volver"><${Ico}>${I.atras}</${Ico}></button>
    <div style="flex:1;display:flex;flex-direction:column;gap:6px">
      <span style="font-size:13px;font-weight:600;color:#4B5563">${p.paso}</span>
      ${p.pct ? html`<div style="height:6px;border-radius:6px;background:#E5E7EB;overflow:hidden"><div style="height:6px;width:${p.pct}%;background:${A};border-radius:6px"></div></div>` : null}
    </div></div>`;
}

// ---------- Aplicación ----------
class App extends preact.Component {
  constructor() {
    super();
    this.state = {
      screen: 'bienvenida', token: leerToken(), usuario: null, cargando: false,
      reg: { nombre: '', apellido: '', email: '', celular: '', password: '', acepta: false }, regToc: {}, regIntento: false, regSrv: {},
      veh: { patente: '', tipo: 'Auto', marca: '', modelo: '', color: '', discapacidad: false, credencial: '' }, vehToc: {}, vehIntento: false, vehSrv: {},
      log: { email: '', password: '' }, logIntento: false, logSrv: {},
      rec: { paso: 'email', email: '', codigo: '', password: '', password2: '', simulado: '', mensaje: '' }, recIntento: false, recSrv: {}, vehModo: 'alta',
      ubic: { lat: CENTRO.lat, lon: CENTRO.lon, fuente: 'buscando' }, centrar: 0,
      lugares: [], mode: 'list', sel: null, targetId: null, soloLibres: true, pendientes: [], hojaMin: false,
      toast: null, ahora: Date.now(), errorGeneral: '',
    };
  }

  componentDidMount() {
    var self = this;
    if (this.state.token) {
      api('/api/me', 'GET', null, this.state.token).then(function (u) { self.entrar(self.state.token, u); })
        .catch(function () { guardarToken(''); self.setState({ token: '' }); });
    }
    fetch('/api/catalogo').then(function (r) { return r.json(); })
      .then(function (c) { V.cargarCatalogo(c); self.forceUpdate(); }).catch(function () {});
    this.usarGps();
    this.cargarLugares();
    this.iv = setInterval(function () {
      self.setState({ ahora: Date.now() });
      if (self.state.screen === 'mapa') {
        self.cargarLugares();
        self.refrescarUsuario();
        if (self.state.mode === 'validar') self.cargarPendientes();
      }
    }, 4000);
  }
  componentWillUnmount() { clearInterval(this.iv); this.pararGps(); }
  // Al cambiar el panel, el botón nuevo aparece donde estaba el anterior: se ignoran los toques del primer instante
  // para que un doble toque no apriete los dos (por ejemplo "Ya estacioné" y enseguida "Liberar lugar").
  componentDidUpdate(prevProps, prevState) { if (prevState.mode !== this.state.mode) this.cambioPanel = Date.now(); }
  tocable() { return !this.cambioPanel || Date.now() - this.cambioPanel > 800; }

  // ---------- Ubicación ----------
  // Usa el GPS del navegador. Si no hay permiso o la persona está lejos de Merlo, queda una ubicación simulada
  // en el centro, que se puede mover tocando el mapa.
  usarGps() {
    var self = this;
    this.pararGps();
    if (!navigator.geolocation) { this.ponerUbic({ lat: CENTRO.lat, lon: CENTRO.lon, fuente: 'sin-gps' }); return; }
    this.setState({ ubic: Object.assign({}, this.state.ubic, { fuente: 'buscando' }) });
    this.gps = navigator.geolocation.watchPosition(function (pos) {
      var real = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      var lejos = metros(real, CENTRO);
      if (lejos > LEJOS_M) {
        if (self.state.ubic.fuente !== 'lejos') self.ponerUbic({ lat: CENTRO.lat, lon: CENTRO.lon, fuente: 'lejos', km: Math.round(lejos / 1000) }, true);
      } else {
        self.ponerUbic({ lat: real.lat, lon: real.lon, fuente: 'gps', precision: Math.round(pos.coords.accuracy) }, self.state.ubic.fuente !== 'gps');
      }
    }, function (err) {
      // 1 = el usuario no dio permiso. Si es falta de señal, el GPS sigue intentando y cambia solo cuando la consigue.
      if (err.code === 1) { self.pararGps(); self.ponerUbic({ lat: CENTRO.lat, lon: CENTRO.lon, fuente: 'sin-permiso' }, true); }
      else if (self.state.ubic.fuente === 'buscando') self.ponerUbic({ lat: CENTRO.lat, lon: CENTRO.lon, fuente: 'sin-senal' }, true);
    }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
  }
  pararGps() { if (this.gps != null && navigator.geolocation) navigator.geolocation.clearWatch(this.gps); this.gps = null; }
  ponerUbic(u, centrar) {
    this.setState({ ubic: u, centrar: centrar ? this.state.centrar + 1 : this.state.centrar });
    this.cargarLugares(u);
  }
  moverA(pt) {   // tocar el mapa: ubicación elegida a mano (para probar desde cualquier lado)
    if (this.state.ubic.fuente === 'gps') return;   // con el GPS andando, tocar el mapa no mueve tu ubicación
    this.pararGps();
    this.ponerUbic({ lat: pt.lat, lon: pt.lon, fuente: 'manual' });
  }

  cargarLugares(u) { var self = this; u = u || this.state.ubic; api('/api/lugares?lat=' + u.lat + '&lon=' + u.lon).then(function (l) { self.setState({ lugares: l }); }).catch(function () {}); }
  // Trae los puntos y el estado del conductor; avisa si sumó o restó puntos (por ejemplo, al validarse un reporte)
  refrescarUsuario() {
    var self = this, s = this.state;
    if (!s.token || !s.usuario || s.usuario.rol !== 'conductor') return;
    var base = s.usuario;
    api('/api/me', 'GET', null, s.token).then(function (u) {
      var antes = self.state.usuario;
      if (antes !== base) return;   // mientras tanto cambió por otra acción: esta respuesta ya está vieja
      if (u.puntos !== antes.puntos && u.historial.length) {
        var h = u.historial[0];
        self.aviso(h.motivo, (h.cantidad > 0 ? 'Sumaste ' + h.cantidad : 'Se restaron ' + (-h.cantidad)) + ' puntos', h.cantidad > 0);
      }
      self.setState({ usuario: u });
    }).catch(function (err) { if (err.status === 401) self.sesionVencida(); });
  }
  // La sesión dejó de valer (por ejemplo, el servidor se reinició y se borraron las sesiones): volver a ingresar
  sesionVencida() {
    this.salir();
    this.setState({ screen: 'login', logSrv: { general: 'Tu sesión se cerró. Volvé a ingresar.' } });
  }
  cargarPendientes(tk) { var self = this; api('/api/inspector/reportes', 'GET', null, tk || this.state.token).then(function (p) { self.setState({ pendientes: p }); }).catch(function () {}); }
  aviso(titulo, sub, ok) { this.setState({ toast: { t: titulo, s: sub, ok: ok !== false, hasta: Date.now() + 3800 } }); }

  entrar(token, u) {
    guardarToken(token);
    var st = { token: token, usuario: u, cargando: false };
    if (u.rol === 'inspector') { st.screen = 'mapa'; st.mode = 'validar'; }
    else if (!u.vehiculo) { st.screen = 'vehiculo'; }
    else { st.screen = 'mapa'; st.mode = u.estacionado ? 'parked' : 'list'; st.targetId = u.estacionado ? u.estacionado.lugar_id : null; st.sel = u.estacionado ? u.estacionado.calle : null; }
    this.setState(st);
    if (u.rol === 'inspector') this.cargarPendientes(token);
  }

  // ---------- Registro ----------
  enviarRegistro() {
    var self = this, s = this.state, e = V.registro(s.reg);
    this.setState({ regIntento: true, regSrv: {} });
    if (Object.keys(e).length) return;
    this.setState({ cargando: true });
    api('/api/registro', 'POST', s.reg).then(function (r) {
      self.entrar(r.token, r.usuario);
      self.aviso('¡Cuenta creada!', 'Sumaste 20 puntos de bienvenida');
    }).catch(function (err) { self.setState({ cargando: false, regSrv: err.errores || { general: err.mensaje } }); });
  }

  // ---------- Vehículo ----------
  enviarVehiculo() {
    var self = this, s = this.state, e = V.vehiculo(s.veh);
    this.setState({ vehIntento: true, vehSrv: {} });
    if (Object.keys(e).length) return;
    this.setState({ cargando: true });
    api('/api/vehiculo', 'POST', s.veh, s.token).then(function (r) {
      var agregar = s.vehModo === 'agregar';
      self.setState({ usuario: r.usuario, screen: 'mapa', mode: agregar ? 'vehiculos' : 'list', cargando: false, vehModo: 'alta',
        veh: { patente: '', tipo: 'Auto', marca: '', modelo: '', color: '', discapacidad: false, credencial: '' }, vehToc: {}, vehIntento: false, vehSrv: {}, });
      self.aviso('¡Listo, ' + r.usuario.nombre.split(' ')[0] + '!', agregar ? 'Agregaste ' + V.mostrarPatente(r.usuario.vehiculos.slice(-1)[0].patente, r.usuario.vehiculos.slice(-1)[0].tipo) + ' a tus vehículos' : 'Tu vehículo quedó guardado');
    }).catch(function (err) { self.setState({ cargando: false, vehSrv: err.errores || { general: err.mensaje } }); });
  }

  // ---------- Login ----------
  enviarLogin() {
    var self = this, s = this.state, e = V.login(s.log);
    this.setState({ logIntento: true, logSrv: {} });
    if (Object.keys(e).length) return;
    this.setState({ cargando: true });
    api('/api/login', 'POST', s.log).then(function (r) { self.entrar(r.token, r.usuario); })
      .catch(function (err) { self.setState({ cargando: false, logSrv: err.errores || { general: err.mensaje } }); });
  }

  // ---------- Olvidé mi contraseña ----------
  pedirCodigo() {
    var self = this, s = this.state, r = s.rec;
    this.setState({ cargando: true, recSrv: {} });
    api('/api/recuperar', 'POST', { email: r.email }).then(function (res) {
      self.setState({ cargando: false, recIntento: false, rec: Object.assign({}, r, { paso: 'codigo', codigo: '', simulado: res.codigo_simulado, mensaje: res.mensaje }) });
    }).catch(function (err) { self.setState({ cargando: false, recSrv: err.errores || { general: err.mensaje } }); });
  }
  cambiarPassword() {
    var self = this, s = this.state, r = s.rec, e = V.passwordNueva(r);
    this.setState({ recIntento: true, recSrv: {} });
    if (Object.keys(e).length) return;
    this.setState({ cargando: true });
    api('/api/recuperar/confirmar', 'POST', { email: r.email, codigo: r.codigo, password: r.password, password2: r.password2 }).then(function (res) {
      self.entrar(res.token, res.usuario);
      self.aviso('Contraseña actualizada', 'Ya ingresaste con tu contraseña nueva');
    }).catch(function (err) { self.setState({ cargando: false, recSrv: err.errores || { general: err.mensaje } }); });
  }

  salir() {
    api('/api/logout', 'POST', null, this.state.token).catch(function () {});
    guardarToken('');
    this.setState({ screen: 'bienvenida', token: '', usuario: null, mode: 'list', sel: null, targetId: null,
      reg: { nombre: '', apellido: '', email: '', celular: '', password: '', acepta: false }, regToc: {}, regIntento: false, regSrv: {},
      veh: { patente: '', tipo: 'Auto', marca: '', modelo: '', color: '', discapacidad: false, credencial: '' }, vehToc: {}, vehIntento: false, vehSrv: {},
      log: { email: '', password: '' }, logIntento: false, logSrv: {}, rec: { paso: 'email', email: '', codigo: '', password: '', password2: '', simulado: '', mensaje: '' }, recIntento: false, recSrv: {}, vehModo: 'alta' });
  }

  // ---------- Acciones del mapa ----------
  accion(ruta, cuerpo, ok, metodo) {
    var self = this;
    return api(ruta, metodo || 'POST', cuerpo, this.state.token).then(ok).catch(function (err) { if (err.status === 401) self.sesionVencida(); else self.aviso('No se pudo', err.mensaje, false); });
  }

  calles() {
    var m = {};
    this.state.lugares.forEach(function (p) {
      var k = m[p.calle] || (m[p.calle] = { name: p.calle, total: 0, libres: 0, best: 1e9, bestId: null });
      k.total++;
      if (p.libre) { k.libres++; if (p.distancia_m < k.best) { k.best = p.distancia_m; k.bestId = p.id; } }
    });
    return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return a.best - b.best; });
  }

  // ---------- Pantallas ----------
  render() {
    var s = this.state;
    return html`<div class="app">
      ${s.screen === 'bienvenida' ? this.bienvenida() : null}
      ${s.screen === 'registro' ? this.registro() : null}
      ${s.screen === 'vehiculo' ? this.vehiculo() : null}
      ${s.screen === 'login' ? this.login() : null}
      ${s.screen === 'recuperar' ? this.recuperar() : null}
      ${s.screen === 'mapa' ? this.mapa() : null}
    </div>`;
  }

  bienvenida() {
    var self = this;
    var item = function (ic, txt) {
      return html`<div style="display:flex;gap:14px;align-items:center"><div style="width:44px;height:44px;border-radius:12px;background:rgba(255,255,255,.14);display:flex;align-items:center;justify-content:center;flex-shrink:0"><${Ico} c="#FFFFFF">${ic}</${Ico}></div><span style="font-size:15px;line-height:1.35">${txt}</span></div>`;
    };
    return html`<div class="pantalla" style="background:${A};color:#FFFFFF;padding:96px 28px 40px;box-sizing:border-box;gap:28px">
      <div style="width:72px;height:72px;border-radius:20px;background:rgba(255,255,255,.16);display:flex;align-items:center;justify-content:center"><${Ico} s="40" c="#FFFFFF" w="1.8">${I.auto}</${Ico}></div>
      <div style="display:flex;flex-direction:column;gap:12px">
        <h1 style="margin:0;font-size:34px;line-height:1.1;font-weight:800;letter-spacing:-.02em">Smart Parking Merlo</h1>
        <p style="margin:0;font-size:17px;line-height:1.45;color:#E4E2FF">Encontrá dónde estacionar en Merlo Centro, con lugares libres en tiempo real.</p>
      </div>
      <div style="display:flex;flex-direction:column;gap:16px;margin-top:8px">
        ${item(I.mapa, 'Mapa con lugares libres y ocupados')}
        ${item(I.campana, 'Avisos cuando se libera un lugar cerca')}
        ${item(I.estrella, 'Sumá puntos reportando lugares')}
      </div>
      <div style="flex:1"></div>
      <div style="display:flex;flex-direction:column;gap:12px">
        <button class="btn blanco" onClick=${function () { self.setState({ screen: 'registro' }); }}>Crear cuenta</button>
        <button class="btn borde" onClick=${function () { self.setState({ screen: 'login' }); }}>Ya tengo cuenta</button>
      </div>
    </div>`;
  }

  registro() {
    var self = this, s = this.state, r = s.reg, loc = V.registro(r);
    var err = function (k) { return s.regSrv[k] || ((s.regIntento || s.regToc[k]) ? loc[k] : null); };
    var bien = function (k) { return s.regToc[k] && !loc[k] && !s.regSrv[k]; };
    var set = function (k) { return function (e) {
      var o = Object.assign({}, r), nom = k === 'nombre' || k === 'apellido';
      // En nombre y apellido se corrige lo escrito en el momento (también en la caja, por si no cambia el estado)
      if (nom) e.target.value = V.formatearNombre(e.target.value);
      o[k] = k === 'acepta' ? e.target.checked : e.target.value; var srv = Object.assign({}, s.regSrv); delete srv[k]; self.setState({ reg: o, regSrv: srv }); }; };
    var toc = function (k) { return function () { var o = Object.assign({}, s.regToc); o[k] = true; self.setState({ regToc: o }); }; };
    var nErr = Object.keys(loc).length;
    return html`<div class="pantalla">
      <${Encabezado} paso="Paso 1 de 2" pct="50" onBack=${function () { self.setState({ screen: 'bienvenida' }); }} />
      <div style="padding:12px 20px 0;display:flex;flex-direction:column;gap:6px">
        <h2 style="margin:0;font-size:26px;font-weight:800;letter-spacing:-.01em">Creá tu cuenta</h2>
        <p style="margin:0;font-size:15px;color:#4B5563;line-height:1.4">Con tu cuenta guardás tu vehículo, tus reportes y tus puntos.</p>
      </div>
      <div style="padding:20px;display:flex;flex-direction:column;gap:14px">
        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">
          <${Campo} label="Nombre" value=${r.nombre} ph="Ej.: Juan" onInput=${set('nombre')} onBlur=${toc('nombre')} error=${err('nombre')} bien=${bien('nombre')} max="30" ayuda="Solo letras, mínimo 3." />
          <${Campo} label="Apellido" value=${r.apellido} ph="Ej.: Pérez" onInput=${set('apellido')} onBlur=${toc('apellido')} error=${err('apellido')} bien=${bien('apellido')} max="30" ayuda="Solo letras, mínimo 3." />
        </div>
        <${Campo} label="Email" type="email" value=${r.email} ph="tu@email.com" onInput=${set('email')} onBlur=${toc('email')} error=${err('email')} bien=${bien('email')} />
        <${Campo} label="Celular" type="tel" value=${r.celular} ph="11 1234-5678" onInput=${set('celular')} onBlur=${toc('celular')} error=${err('celular')} bien=${bien('celular')} ayuda="Con código de área, sin 0 ni 15." max="20" />
        <${Campo} label="Contraseña" type="password" value=${r.password} ph="Mínimo 8 caracteres" onInput=${set('password')} onBlur=${toc('password')} error=${err('password')} bien=${bien('password')} max="64" />
        <ul class="requisitos">${V.requisitosPassword(r.password).map(function (q) { return html`<li class=${q.ok ? 'ok' : 'ayuda'}>${q.ok ? '✓' : '○'} ${q.txt}</li>`; })}</ul>
        <div style="display:flex;flex-direction:column;gap:6px">
          <label class=${'check caja-check' + (err('acepta') ? ' mal' : '')}><input type="checkbox" checked=${r.acepta} onChange=${set('acepta')} />Acepto los términos de uso y la política de privacidad.</label>
          ${err('acepta') ? html`<span class="error">${err('acepta')}</span>` : null}
        </div>
        ${s.regSrv.general ? html`<div class="aviso mal">${s.regSrv.general}</div>` : null}
      </div>
      <div style="flex:1"></div>
      <div style="padding:0 20px 34px;display:flex;flex-direction:column;gap:8px">
        ${s.regIntento && nErr ? html`<p style="margin:0;font-size:13px;color:#B91C1C;text-align:center;font-weight:600">Revisá ${nErr === 1 ? 'el campo marcado' : 'los ' + nErr + ' campos marcados'} en rojo.</p>` : null}
        <button class="btn" disabled=${s.cargando} onClick=${function () { self.enviarRegistro(); }}>${s.cargando ? 'Creando cuenta…' : 'Continuar'}</button>
      </div>
    </div>`;
  }

  vehiculo() {
    var self = this, s = this.state, d = s.veh, loc = V.vehiculo(d);
    var err = function (k) { return s.vehSrv[k] || ((s.vehIntento || s.vehToc[k]) ? loc[k] : null); };
    var set = function (k, val) { var o = Object.assign({}, d); o[k] = val; var srv = Object.assign({}, s.vehSrv); delete srv[k]; self.setState({ veh: o, vehSrv: srv }); };
    var toc = function (k) { return function () { var o = Object.assign({}, s.vehToc); o[k] = true; self.setState({ vehToc: o }); }; };
    var moto = d.tipo === 'Moto', fmt = V.formatoPatente(d.patente, d.tipo), ver = V.mostrarPatente(d.patente, d.tipo);
    var vieja = moto ? /^[0-9]/.test(V.limpiarPatente(d.patente)) : /^[A-Z]{3}/.test(V.limpiarPatente(d.patente));
    var okPat = fmt ? (fmt === 'mercosur' ? 'Formato Mercosur (desde 2016) ✓' : 'Formato anterior (1995–2016) ✓') : null;
    var nErr = Object.keys(loc).length, agregar = s.vehModo === 'agregar';
    return html`<div class="pantalla">
      ${agregar ? html`<${Encabezado} paso="Nuevo vehículo" onBack=${function () { self.setState({ screen: 'mapa', mode: 'vehiculos', vehModo: 'alta', veh: { patente: '', tipo: 'Auto', marca: '', modelo: '', color: '', discapacidad: false, credencial: '' }, vehToc: {}, vehIntento: false, vehSrv: {}, }); }} />`
        : html`<${Encabezado} paso="Paso 2 de 2" pct="100" onBack=${function () { self.salir(); }} />`}
      <div style="padding:12px 20px 0;display:flex;flex-direction:column;gap:6px">
        <h2 style="margin:0;font-size:26px;font-weight:800;letter-spacing:-.01em">${agregar ? 'Agregá otro vehículo' : 'Agregá tu vehículo'}</h2>
        <p style="margin:0;font-size:15px;color:#4B5563;line-height:1.4">Lo usamos para tus avisos y para registrar dónde estacionaste.</p>
      </div>
      <div style="padding:16px 20px 0;display:flex;justify-content:center">
        ${vieja ? html`<div style="width:${moto ? 200 : 260}px;border-radius:8px;border:3px solid #D1D5DB;background:#111827;overflow:hidden">
            <div style="color:#D1D5DB;font-size:9px;font-weight:700;letter-spacing:.14em;text-align:center;padding:5px 0 0">REPÚBLICA ARGENTINA</div>
            <div style="font-size:${moto ? 30 : 38}px;font-weight:800;letter-spacing:.08em;text-align:center;padding:2px 0 8px;font-family:ui-monospace,Menlo,Consolas,monospace;color:#FFFFFF">${ver}</div></div>`
          : html`<div style="width:${moto ? 200 : 260}px;border-radius:10px;border:3px solid #111827;background:#FFFFFF;overflow:hidden">
            <div style="background:#1E40AF;color:#FFFFFF;font-size:10px;font-weight:700;letter-spacing:.12em;text-align:center;padding:4px 0">REPÚBLICA ARGENTINA</div>
            <div style="font-size:${moto ? 30 : 38}px;font-weight:800;letter-spacing:.06em;text-align:center;padding:6px 0 8px;font-family:ui-monospace,Menlo,Consolas,monospace;color:${ver ? '#111827' : '#9CA3AF'}">${ver || (moto ? 'A 123 BCD' : 'AA 123 BB')}</div></div>`}
      </div>
      <div style="padding:18px 20px 0;display:flex;flex-direction:column;gap:14px">
        <div class="campo">Tipo
          <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">
            ${V.TIPOS.map(function (t) { var on = d.tipo === t; return html`<button onClick=${function () { set('tipo', t); }} aria-pressed=${on} style="height:44px;border-radius:12px;border:1.5px solid ${on ? A : '#D1D5DB'};background:${on ? '#EEF0FF' : '#FFFFFF'};color:${on ? A : '#374151'};font-size:15px;font-weight:600;cursor:pointer">${t}</button>`; })}
          </div>${err('tipo') ? html`<span class="error">${err('tipo')}</span>` : null}</div>
        <${Campo} label="Patente" value=${ver} ph=${moto ? 'A 123 BCD' : 'AA 123 BB'} max="9" onInput=${function (e) { set('patente', e.target.value); }} onBlur=${toc('patente')}
          error=${err('patente')} okMsg=${okPat} ayuda=${'Formato: ' + (moto ? 'A 123 BCD (Mercosur) o 123 ABC (anterior)' : 'AA 123 BB (Mercosur) o ABC 123 (anterior)')}
          bien=${!!fmt} estilo="text-transform:uppercase;letter-spacing:.08em" />
        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">
          <${Campo} label="Marca" value=${d.marca} ph=${moto ? 'Ej.: Honda' : 'Ej.: Volkswagen'} max="20" list="lista-marcas" onInput=${function (e) { set('marca', e.target.value); }} onBlur=${toc('marca')} error=${err('marca')} bien=${s.vehToc.marca && !loc.marca} />
          <${Campo} label="Modelo" value=${d.modelo} ph=${moto ? 'Ej.: Wave' : 'Ej.: Gol'} max="25" list="lista-modelos" onInput=${function (e) { set('modelo', e.target.value); }} onBlur=${toc('modelo')} error=${err('modelo')} bien=${s.vehToc.modelo && !loc.modelo} />
        </div>
        <datalist id="lista-marcas">${V.marcas(d.tipo).map(function (m) { return html`<option value=${m} />`; })}</datalist>
        <datalist id="lista-modelos">${V.modelos(d.tipo, V.buscarMarca(d.tipo, d.marca)).map(function (m) { return html`<option value=${m} />`; })}</datalist>
        <${Campo} label="Color" value=${d.color} ph="Ej.: Gris plata" max="20" onInput=${function (e) { set('color', e.target.value); }} onBlur=${toc('color')} error=${err('color')} bien=${s.vehToc.color && !loc.color} />
        <label class="check caja-check" style="align-items:center"><input type="checkbox" checked=${d.discapacidad} onChange=${function (e) { set('discapacidad', e.target.checked); }} />Tengo credencial de estacionamiento para personas con discapacidad</label>
        ${d.discapacidad ? html`<${Campo} label="Número de credencial" value=${d.credencial} ph="Ej.: CUD-12345" max="15" onInput=${function (e) { set('credencial', e.target.value); }} onBlur=${toc('credencial')} error=${err('credencial')} ayuda="Obligatorio si marcaste la credencial." bien=${s.vehToc.credencial && !loc.credencial} />` : null}
        ${s.vehSrv.general ? html`<div class="aviso mal">${s.vehSrv.general}</div>` : null}
      </div>
      <div style="flex:1;min-height:16px"></div>
      <div style="padding:0 20px 34px;display:flex;flex-direction:column;gap:8px">
        ${s.vehIntento && nErr ? html`<p style="margin:0;font-size:13px;color:#B91C1C;text-align:center;font-weight:600">Revisá ${nErr === 1 ? 'el campo marcado' : 'los ' + nErr + ' campos marcados'} en rojo.</p>` : null}
        <button class="btn" disabled=${s.cargando} onClick=${function () { self.enviarVehiculo(); }}>${s.cargando ? 'Guardando…' : (agregar ? 'Agregar vehículo' : 'Guardar y ver el mapa')}</button>
      </div>
    </div>`;
  }

  login() {
    var self = this, s = this.state, d = s.log, loc = V.login(d);
    var err = function (k) { return s.logSrv[k] || (s.logIntento ? loc[k] : null); };
    var set = function (k) { return function (e) { var o = Object.assign({}, d); o[k] = e.target.value; self.setState({ log: o, logSrv: {} }); }; };
    return html`<div class="pantalla">
      <${Encabezado} paso="Iniciar sesión" onBack=${function () { self.setState({ screen: 'bienvenida' }); }} />
      <div style="padding:12px 20px 0;display:flex;flex-direction:column;gap:6px">
        <h2 style="margin:0;font-size:26px;font-weight:800">Hola de nuevo</h2>
        <p style="margin:0;font-size:15px;color:#4B5563">Ingresá con el email y la contraseña de tu cuenta.</p>
      </div>
      <div style="padding:20px;display:flex;flex-direction:column;gap:14px">
        <${Campo} label="Email" type="email" value=${d.email} ph="tu@email.com" onInput=${set('email')} error=${err('email')} />
        <${Campo} label="Contraseña" type="password" value=${d.password} ph="Tu contraseña" onInput=${set('password')} error=${err('password')} />
        <button class="link" onClick=${function () { self.setState({ screen: 'recuperar', rec: Object.assign({}, s.rec, { paso: 'email', email: d.email }), recSrv: {}, recIntento: false }); }}>¿Olvidaste tu contraseña?</button>
        ${s.logSrv.general ? html`<div class="aviso mal">${s.logSrv.general}</div>` : null}
      </div>
      <div style="flex:1"></div>
      <div style="padding:0 20px 34px"><button class="btn" disabled=${s.cargando} onClick=${function () { self.enviarLogin(); }}>${s.cargando ? 'Ingresando…' : 'Ingresar'}</button></div>
    </div>`;
  }

  recuperar() {
    var self = this, s = this.state, r = s.rec, loc = V.passwordNueva(r);
    var err = function (k) { return s.recSrv[k] || (s.recIntento ? loc[k] : null); };
    var set = function (k) { return function (e) { var o = Object.assign({}, r); o[k] = e.target.value; var srv = Object.assign({}, s.recSrv); delete srv[k]; self.setState({ rec: o, recSrv: srv }); }; };
    var volver = function () { self.setState({ screen: 'login', recSrv: {} }); };
    if (r.paso === 'email') {
      return html`<div class="pantalla">
        <${Encabezado} paso="Recuperar contraseña" onBack=${volver} />
        <div style="padding:12px 20px 0;display:flex;flex-direction:column;gap:6px">
          <h2 style="margin:0;font-size:26px;font-weight:800">¿Olvidaste tu contraseña?</h2>
          <p style="margin:0;font-size:15px;color:#4B5563;line-height:1.4">Escribí el email de tu cuenta y te mandamos un código para crear una nueva.</p>
        </div>
        <div style="padding:20px;display:flex;flex-direction:column;gap:14px">
          <${Campo} label="Email" type="email" value=${r.email} ph="tu@email.com" onInput=${set('email')} error=${s.recSrv.email} />
          ${s.recSrv.general ? html`<div class="aviso mal">${s.recSrv.general}</div>` : null}
        </div>
        <div style="flex:1"></div>
        <div style="padding:0 20px 34px"><button class="btn" disabled=${s.cargando} onClick=${function () { self.pedirCodigo(); }}>${s.cargando ? 'Enviando…' : 'Enviarme el código'}</button></div>
      </div>`;
    }
    return html`<div class="pantalla">
      <${Encabezado} paso="Recuperar contraseña" onBack=${function () { self.setState({ rec: Object.assign({}, r, { paso: 'email' }), recSrv: {} }); }} />
      <div style="padding:12px 20px 0;display:flex;flex-direction:column;gap:6px">
        <h2 style="margin:0;font-size:26px;font-weight:800">Creá una contraseña nueva</h2>
        <p style="margin:0;font-size:15px;color:#4B5563;line-height:1.4">${r.mensaje}</p>
      </div>
      <div style="padding:16px 20px 0">
        <div class="mail-simulado">
          <span style="font-size:11px;font-weight:700;letter-spacing:.08em;color:#6B7280">EMAIL SIMULADO · PROTOTIPO</span>
          <span style="font-size:13px;color:#374151">De: Smart Parking Merlo · Para: ${r.email}</span>
          <span style="font-size:14px;color:#111827">Tu código para recuperar la contraseña es:</span>
          <span style="font-size:30px;font-weight:800;letter-spacing:.3em;font-family:ui-monospace,Menlo,Consolas,monospace;color:${A}">${r.simulado}</span>
        </div>
      </div>
      <div style="padding:16px 20px;display:flex;flex-direction:column;gap:14px">
        <${Campo} label="Código" type="tel" value=${r.codigo} ph="6 números" max="6" onInput=${set('codigo')} error=${err('codigo')} estilo="letter-spacing:.3em;font-weight:700" />
        <${Campo} label="Contraseña nueva" type="password" value=${r.password} ph="Mínimo 8 caracteres" max="64" onInput=${set('password')} error=${err('password')} />
        <ul class="requisitos">${V.requisitosPassword(r.password).map(function (q) { return html`<li class=${q.ok ? 'ok' : 'ayuda'}>${q.ok ? '✓' : '○'} ${q.txt}</li>`; })}</ul>
        <${Campo} label="Repetí la contraseña" type="password" value=${r.password2} ph="La misma de arriba" max="64" onInput=${set('password2')} error=${err('password2')} />
        ${s.recSrv.general ? html`<div class="aviso mal">${s.recSrv.general}</div>` : null}
        <button class="link" onClick=${function () { self.pedirCodigo(); }}>No me llegó: enviar otro código</button>
      </div>
      <div style="flex:1"></div>
      <div style="padding:0 20px 34px"><button class="btn" disabled=${s.cargando} onClick=${function () { self.cambiarPassword(); }}>${s.cargando ? 'Guardando…' : 'Cambiar contraseña'}</button></div>
    </div>`;
  }

  mapa() {
    var self = this, s = this.state, u = s.usuario || { nombre: '', puntos: 0, historial: [], rol: 'conductor' };
    var inspector = u.rol === 'inspector';
    var calles = this.calles();
    var sel = calles.filter(function (c) { return c.name === s.sel; })[0] || null;
    // Alto del panel de abajo según lo que muestra, sin tapar más de lo necesario el mapa
    var H = window.__stageH || 844, TOP = arriba();
    var alturas = { list: H < 800 ? 300 : 340, lugar: 300, nav: 370, parked: 330, report: 340 };
    var hoja = s.hojaMin ? 64 : Math.min(alturas[s.mode] || 600, H - TOP - 64 - 120);
    var patente = u.vehiculo ? V.mostrarPatente(u.vehiculo.patente, u.vehiculo.tipo) : '';
    var sem = semVigente();
    var cercano = s.lugares.slice().sort(function (a, b) { return a.distancia_m - b.distancia_m; })[0];
    var toast = s.toast && s.toast.hasta > s.ahora ? s.toast : null;
    var elegido = s.lugares.filter(function (p) { return p.id === s.targetId; })[0];

    var hojaContenido;
    if (s.mode === 'list') {
      var lista = calles.filter(function (c) { return !s.soloLibres || c.libres > 0; });
      hojaContenido = html`<div style="display:flex;flex-direction:column;min-height:0;flex:1">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 18px 8px">
          <div style="display:flex;align-items:center;gap:8px;color:${A}"><${Ico} s="20">${I.flecha}</${Ico}><h3 style="margin:0;font-size:20px;font-weight:800;color:#111827">Calles cerca de vos</h3></div>
          <span style="font-size:12px;color:#4B5563">En tiempo real</span></div>
        <div style="padding:0 18px 8px;display:flex;gap:8px">
          <button class="chip" onClick=${function () { self.setState({ soloLibres: !s.soloLibres }); }} style="border:1.5px solid ${s.soloLibres ? '#16A34A' : '#D1D5DB'};background:${s.soloLibres ? '#F0FDF4' : '#FFFFFF'};color:${s.soloLibres ? '#15803D' : '#374151'}"><${Ico} s="14" w="3">${I.tilde}</${Ico}>Con espacios disponibles</button>
          <span style="height:34px;display:flex;align-items:center;font-size:13px;color:#4B5563">${s.lugares.filter(function (p) { return p.libre; }).length} libres en total</span></div>
        <div style="flex:1;min-height:0;overflow-y:auto;padding:0 12px 10px;display:flex;flex-direction:column;gap:8px">
          ${lista.map(function (c) { var ok = c.libres > 0; return html`<button class="tarjeta-calle" onClick=${function () { self.setState({ sel: c.name, mode: 'lugar', toast: null }); }} style="border:1px solid ${ok ? '#BBF7D0' : '#E5E7EB'};background:${ok ? '#F0FDF4' : '#F9FAFB'}">
            <div style="display:flex;justify-content:space-between;align-items:center;width:100%"><span style="font-size:16px;font-weight:700">${c.name === 'Av. del Libertador' ? c.name : 'Calle ' + c.name}</span>
            <span style="font-size:13px;font-weight:700;color:#FFFFFF;background:${ok ? '#16A34A' : '#6B7280'};border-radius:999px;padding:4px 10px">${ok ? c.libres + ' libres' : 'Sin lugares'}</span></div>
            <div style="display:flex;align-items:center;gap:6px;font-size:13px;color:#4B5563"><${Ico} s="14">${I.pin}</${Ico}>${ok ? '~' + c.best + ' m' : 'Todo ocupado'}</div>
            <div style="height:6px;border-radius:6px;background:#E5E7EB;overflow:hidden;width:100%"><div style="height:6px;border-radius:6px;width:${Math.round(c.libres / c.total * 100)}%;background:${ok ? '#16A34A' : '#6B7280'}"></div></div></button>`; })}
        </div></div>`;
    } else if (s.mode === 'lugar' && sel) {
      hojaContenido = html`<div style="display:flex;flex-direction:column;gap:12px;padding:6px 18px 16px;flex:1">
        <button onClick=${function () { self.setState({ mode: 'list' }); }} style="align-self:flex-start;height:36px;padding:0 10px 0 4px;border:none;background:transparent;color:${A};font-size:15px;font-weight:600;display:flex;align-items:center;gap:2px;cursor:pointer"><${Ico} s="20">${I.atras}</${Ico}>Calles cercanas</button>
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px"><div style="display:flex;flex-direction:column;gap:4px"><h3 style="margin:0;font-size:22px;font-weight:800">${sel.name}</h3><span style="font-size:14px;color:#4B5563">${sel.libres} libres de ${sel.total} lugares</span></div>
          <span style="font-size:13px;font-weight:700;color:#FFFFFF;background:${sel.libres ? '#16A34A' : '#6B7280'};border-radius:999px;padding:5px 11px">${sel.libres} libres</span></div>
        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">
          <div class="dato"><span>Lugar más cercano</span><span>${sel.libres ? '~' + sel.best + ' m' : '—'}</span></div>
          <div class="dato"><span>Tiempo en auto</span><span>${sel.libres ? '≈ ' + Math.max(1, Math.round(sel.best / 250)) + ' min' : '—'}</span></div></div>
        <div style="flex:1"></div>
        <button class="btn" disabled=${!sel.libres} onClick=${function () { self.setState({ mode: 'nav', targetId: sel.bestId }); }}>Llevarme ahí</button></div>`;
    } else if (s.mode === 'nav' && elegido) {
      var sigueLibre = elegido.libre;
      hojaContenido = html`<div style="display:flex;flex-direction:column;gap:12px;padding:8px 18px 16px;flex:1">
        <div style="display:flex;align-items:center;gap:12px"><div style="width:48px;height:48px;border-radius:14px;background:#EEF0FF;color:${A};display:flex;align-items:center;justify-content:center"><${Ico} s="24">${I.flecha}</${Ico}></div>
          <div style="display:flex;flex-direction:column;gap:2px"><span style="font-size:13px;color:#4B5563">Yendo a tu lugar elegido en</span><span style="font-size:19px;font-weight:800">${elegido.calle}</span></div></div>
        ${sigueLibre ? html`<div class="dato" style="font-size:14px;color:#374151;line-height:1.45">Estás a ~${elegido.distancia_m} m. El lugar no se reserva: si alguien lo ocupa antes, elegí otro de la lista.</div>`
          : html`<div class="aviso mal">Ese lugar se acaba de ocupar. Volvé a la lista para elegir otro.</div>`}
        <div style="flex:1"></div>
        ${sigueLibre ? html`<a class="btn borde-azul" target="_blank" rel="noopener" href=${'https://www.google.com/maps/dir/?api=1&origin=' + s.ubic.lat + ',' + s.ubic.lon + '&destination=' + elegido.lat + ',' + elegido.lon + '&travelmode=driving'}><${Ico} s="20">${I.flecha}</${Ico}>Cómo llegar (Google Maps)</a>` : null}
        <button class="btn verde" disabled=${!sigueLibre} onClick=${function () { if (!self.tocable()) return; self.accion('/api/estacionar', { lugar_id: elegido.id }, function (u2) { self.setState({ usuario: u2, mode: 'parked' }); self.cargarLugares(); }); }}>Ya estacioné</button>
        <button class="btn texto" onClick=${function () { self.setState({ mode: 'list', targetId: null }); }}>Cancelar</button></div>`;
    } else if (s.mode === 'parked' && u.estacionado) {
      var ini = new Date(u.estacionado.inicio.replace(' ', 'T')).getTime(), seg = Math.max(0, Math.floor((s.ahora - ini) / 1000));
      hojaContenido = html`<div style="display:flex;flex-direction:column;gap:12px;padding:8px 18px 16px;flex:1">
        <div style="display:flex;align-items:center;gap:12px"><div style="width:48px;height:48px;border-radius:14px;background:#DCFCE7;color:#15803D;display:flex;align-items:center;justify-content:center"><${Ico} s="26" w="2.6">${I.tilde}</${Ico}></div>
          <div style="display:flex;flex-direction:column;gap:2px"><span style="font-size:13px;color:#4B5563">Estacionaste en</span><span style="font-size:19px;font-weight:800">${u.estacionado.calle}</span></div></div>
        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">
          <div class="dato"><span>Vehículo</span><span style="font-family:ui-monospace,Menlo,Consolas,monospace">${patente}</span></div>
          <div class="dato"><span>Tiempo estacionado</span><span>${Math.floor(seg / 60)} min</span></div></div>
        <div style="display:flex;gap:8px;align-items:flex-start;font-size:13px;color:#374151;line-height:1.4"><${Ico} s="18">${I.info}</${Ico}><span>El estacionamiento medido rige de lunes a viernes de 8 a 20 h y los sábados de 8 a 14 h.</span></div>
        <div style="flex:1"></div>
        <button class="btn" onClick=${function () { if (!self.tocable()) return; var antes = u.puntos; self.accion('/api/liberar', null, function (u2) { self.setState({ usuario: u2, mode: 'list', targetId: null }); self.aviso('¡Gracias! Liberaste tu lugar', u2.puntos > antes ? 'Sumaste ' + (u2.puntos - antes) + ' puntos' : 'Sin puntos: estuviste estacionado menos de 1 minuto', u2.puntos > antes); self.cargarLugares(); }); }}>Me voy: liberar lugar (+10 pts)</button></div>`;
    } else if (s.mode === 'report') {
      var rep = function (tipo) { self.accion('/api/reportes', { lugar_id: cercano.id, tipo: tipo }, function (r) { self.setState({ mode: 'list' }); self.aviso('Reporte enviado', r.mensaje); }); };
      hojaContenido = html`<div style="display:flex;flex-direction:column;gap:12px;padding:8px 18px 16px;flex:1">
        <h3 style="margin:0;font-size:20px;font-weight:800">Reportar un lugar</h3>
        <p style="margin:0;font-size:14px;color:#4B5563;line-height:1.45">Reportás el lugar más cercano a vos${cercano ? ', en ' + cercano.calle : ''}. Un inspector valida el reporte: si es correcto sumás 5 puntos; si es falso, restás 2.</p>
        <button onClick=${function () { rep('libre'); }} style="height:56px;border-radius:14px;border:1.5px solid #16A34A;background:#F0FDF4;color:#15803D;font-size:16px;font-weight:700;cursor:pointer">Acá hay un lugar libre</button>
        <button onClick=${function () { rep('ocupado'); }} style="height:56px;border-radius:14px;border:1.5px solid #DC2626;background:#FEF2F2;color:#B91C1C;font-size:16px;font-weight:700;cursor:pointer">Este lugar está ocupado</button>
        <button class="btn texto" onClick=${function () { self.setState({ mode: 'list' }); }}>Cancelar</button></div>`;
    } else if (s.mode === 'puntos') {
      var pts = u.puntos, nivel = pts >= 500 ? 'Experto' : (pts >= 200 ? 'Colaborador' : 'Nuevo');
      var pct = pts >= 500 ? 100 : Math.round((pts >= 200 ? (pts - 200) / 300 : pts / 200) * 100);
      hojaContenido = html`<div style="display:flex;flex-direction:column;gap:12px;padding:4px 18px 14px;flex:1;min-height:0;overflow-y:auto">
        <div style="display:flex;align-items:center;gap:14px;background:${A};color:#FFFFFF;border-radius:16px;padding:14px 16px">
          <div style="display:flex;flex-direction:column;gap:2px;flex:1"><span style="font-size:13px;color:#E4E2FF">Tus puntos</span><span style="font-size:28px;font-weight:800;line-height:1">${pts}</span></div>
          <div style="display:flex;flex-direction:column;align-items:flex-end;gap:2px"><span style="font-size:12px;color:#E4E2FF">Nivel</span><span style="font-size:15px;font-weight:700">${nivel}</span></div></div>
        <div style="height:8px;border-radius:8px;background:#E5E7EB;overflow:hidden"><div style="height:8px;border-radius:8px;width:${pct}%;background:${A}"></div></div>
        <h4 style="margin:4px 0 0;font-size:15px;font-weight:800">Cómo sumar</h4>
        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">
          <div style="background:#F0FDF4;border:1px solid #BBF7D0;border-radius:12px;padding:10px 12px"><div style="font-size:18px;font-weight:800;color:#15803D">+5</div><div style="font-size:12px;color:#374151">Reporte validado por un inspector</div></div>
          <div style="background:#F0FDF4;border:1px solid #BBF7D0;border-radius:12px;padding:10px 12px"><div style="font-size:18px;font-weight:800;color:#15803D">+10</div><div style="font-size:12px;color:#374151">Avisar que liberaste tu lugar</div></div></div>
        <h4 style="margin:4px 0 0;font-size:15px;font-weight:800">Historial</h4>
        <div>${u.historial.map(function (h) { return html`<div style="display:flex;justify-content:space-between;align-items:center;padding:9px 0;border-bottom:1px solid #F1F2F4">
          <div style="display:flex;flex-direction:column;gap:2px"><span style="font-size:14px;font-weight:600">${h.motivo}</span><span style="font-size:12px;color:#4B5563">${h.creado}</span></div>
          <span style="font-size:14px;font-weight:800;color:${h.cantidad > 0 ? '#15803D' : '#B91C1C'}">${h.cantidad > 0 ? '+' : ''}${h.cantidad}</span></div>`; })}</div></div>`;
    } else if (s.mode === 'vehiculos') {
      var lista = u.vehiculos || [], unico = lista.length === 1;
      var usar = function (v) { self.accion('/api/vehiculos/' + v.id + '/activar', null, function (u2) { self.setState({ usuario: u2 }); self.aviso('Vehículo cambiado', 'Ahora usás ' + V.mostrarPatente(v.patente, v.tipo)); }); };
      var borrar = function (v) {
        if (!window.confirm('¿Eliminar ' + v.marca + ' ' + v.modelo + ' (' + V.mostrarPatente(v.patente, v.tipo) + ')? No se puede deshacer.')) return;
        self.accion('/api/vehiculos/' + v.id, null, function (u2) { self.setState({ usuario: u2 }); self.aviso('Vehículo eliminado', V.mostrarPatente(v.patente, v.tipo) + ' ya no está en tu lista'); }, 'DELETE');
      };
      hojaContenido = html`<div style="display:flex;flex-direction:column;gap:10px;padding:4px 18px 14px;flex:1;min-height:0;overflow-y:auto">
        <div style="display:flex;align-items:center;gap:8px;color:${A}"><${Ico} s="20">${I.auto}</${Ico}><h3 style="margin:0;font-size:20px;font-weight:800;color:#111827">Mis vehículos</h3></div>
        <p style="margin:0;font-size:13px;color:#4B5563">Elegí con cuál estás manejando hoy. Se usa al estacionar.</p>
        ${lista.map(function (v) { return html`<div class="tarjeta-vehiculo" style="border-color:${v.activo ? A : '#E5E7EB'};background:${v.activo ? '#F5F4FF' : '#FFFFFF'}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
            <span style="font-size:17px;font-weight:800;letter-spacing:.06em;font-family:ui-monospace,Menlo,Consolas,monospace">${V.mostrarPatente(v.patente, v.tipo)}</span>
            ${v.activo ? html`<span style="font-size:12px;font-weight:700;color:#FFFFFF;background:${A};border-radius:999px;padding:4px 10px">En uso</span>` : null}</div>
          <span style="font-size:14px;color:#374151">${v.tipo} · ${v.marca} ${v.modelo} · ${v.color}${v.discapacidad ? ' · ♿ ' + v.credencial : ''}</span>
          <div style="display:flex;gap:8px">
            ${v.activo ? null : html`<button onClick=${function () { usar(v); }} style="flex:1;height:38px;border-radius:10px;border:none;background:${A};color:#FFFFFF;font-weight:700;cursor:pointer">Usar este</button>`}
            <button onClick=${function () { borrar(v); }} disabled=${unico} title=${unico ? 'Tenés que tener al menos un vehículo' : 'Eliminar'} style="${v.activo ? 'flex:1;' : ''}height:38px;padding:0 12px;border-radius:10px;border:1.5px solid #FECACA;background:#FFFFFF;color:#B91C1C;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px;opacity:${unico ? .45 : 1}"><${Ico} s="16">${I.basura}</${Ico}>Eliminar</button>
          </div></div>`; })}
        ${unico ? html`<span class="ayuda">Para eliminar este vehículo, primero agregá otro.</span>` : null}
        <button class="btn" disabled=${lista.length >= 5} onClick=${function () { self.setState({ screen: 'vehiculo', vehModo: 'agregar', veh: { patente: '', tipo: 'Auto', marca: '', modelo: '', color: '', discapacidad: false, credencial: '' }, vehToc: {}, vehIntento: false, vehSrv: {}, }); }} style="display:flex;align-items:center;justify-content:center;gap:8px;flex-shrink:0"><${Ico} s="20" c="#FFFFFF">${I.mas}</${Ico}>${lista.length >= 5 ? 'Máximo 5 vehículos' : 'Agregar vehículo'}</button>
      </div>`;
    } else if (s.mode === 'validar') {
      var decidir = function (id, ok) { self.accion('/api/inspector/reportes/' + id, { aprobado: ok }, function () { self.aviso(ok ? 'Reporte aprobado' : 'Reporte rechazado', ok ? 'El mapa se actualizó' : 'Se le restaron 2 puntos al conductor', ok); self.cargarPendientes(); self.cargarLugares(); }); };
      hojaContenido = html`<div style="display:flex;flex-direction:column;gap:10px;padding:4px 18px 14px;flex:1;min-height:0;overflow-y:auto">
        <div style="display:flex;align-items:center;gap:8px;color:${A}"><${Ico} s="20">${I.escudo}</${Ico}><h3 style="margin:0;font-size:20px;font-weight:800;color:#111827">Reportes para validar</h3></div>
        ${s.pendientes.length ? null : html`<p style="margin:0;font-size:14px;color:#4B5563">No hay reportes pendientes.</p>`}
        ${s.pendientes.map(function (r) { return html`<div style="border:1px solid #E5E7EB;border-radius:14px;padding:12px 14px;display:flex;flex-direction:column;gap:8px;background:#FFFFFF">
          <div style="display:flex;justify-content:space-between;gap:8px"><span style="font-size:15px;font-weight:700">${r.calle} · lugar ${r.lugar_id}</span><span style="font-size:12px;font-weight:700;color:${r.tipo === 'libre' ? '#15803D' : '#B91C1C'}">${r.tipo === 'libre' ? 'Dice: libre' : 'Dice: ocupado'}</span></div>
          <span style="font-size:12px;color:#4B5563">${r.conductor} · ${r.creado}</span>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <button onClick=${function () { decidir(r.id, true); }} style="height:40px;border-radius:10px;border:none;background:#16A34A;color:#FFFFFF;font-weight:700;cursor:pointer">Aprobar</button>
            <button onClick=${function () { decidir(r.id, false); }} style="height:40px;border-radius:10px;border:1.5px solid #DC2626;background:#FFFFFF;color:#B91C1C;font-weight:700;cursor:pointer">Rechazar</button></div></div>`; })}
      </div>`;
    } else {
      hojaContenido = html`<div style="padding:18px"><button class="btn" onClick=${function () { self.setState({ mode: 'list' }); }}>Volver a la lista</button></div>`;
    }

    var resumen = s.mode === 'nav' && elegido ? 'Yendo a ' + elegido.calle
      : s.mode === 'parked' && u.estacionado ? 'Estacionaste en ' + u.estacionado.calle
      : s.mode === 'validar' ? 'Reportes para validar'
      : s.lugares.filter(function (p) { return p.libre; }).length + ' lugares libres cerca';
    var navBtn = function (ic, txt, activo, fn) { return html`<button onClick=${function () { self.setState({ hojaMin: false }); fn(); }} style="border:none;background:transparent;color:${activo ? A : '#4B5563'};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;font-size:11px;font-weight:600;cursor:pointer"><${Ico}>${ic}</${Ico}>${txt}</button>`; };

    return html`<div>
      <${MapaReal} lugares=${s.lugares} targetId=${s.targetId} ubic=${s.ubic} centrar=${s.centrar} alto=${H - TOP - 64} abajo=${hoja}
        onTocar=${function (pt) { self.moverA(pt); }}
        onElegir=${function (l) { if (inspector || u.estacionado) return; if (!l.libre) { self.aviso('Ese lugar está ocupado', 'Elegí uno verde', false); return; } self.setState({ sel: l.calle, mode: 'nav', targetId: l.id, toast: null, hojaMin: false }); }} />
      <button class="btn-ubic" title="Centrar en mi ubicación" onClick=${function () { if (s.ubic.fuente === 'manual') self.usarGps(); else self.setState({ centrar: s.centrar + 1 }); }} style=${'bottom:' + (hoja + 64 + 12) + 'px'}><${Ico} s="22">${I.mira}</${Ico}></button>
      <div style="position:absolute;left:0;top:0;width:390px;height:${TOP}px;background:${A};color:#FFFFFF;box-sizing:border-box;padding:${TOP - 58}px 16px 0;display:flex;align-items:center;gap:12px">
        <div style="width:42px;height:42px;border-radius:12px;background:rgba(255,255,255,.16);display:flex;align-items:center;justify-content:center;flex-shrink:0"><${Ico} s="24" c="#FFFFFF" w="1.8">${inspector ? I.escudo : I.auto}</${Ico}></div>
        <div style="flex:1;display:flex;flex-direction:column;gap:2px;min-width:0"><span style="font-size:18px;font-weight:800">Smart Parking Merlo</span>
          <span style="font-size:13px;color:#E4E2FF;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${inspector ? 'Panel del inspector municipal' : 'Hola, ' + u.nombre.split(' ')[0] + (patente ? ' · ' + patente : '')}</span></div>
        ${inspector ? null : html`<button onClick=${function () { self.setState({ mode: 'puntos', toast: null }); }} style="display:flex;align-items:center;gap:6px;background:rgba(255,255,255,.16);border:none;color:#FFFFFF;cursor:pointer;border-radius:999px;padding:7px 11px;font-size:14px;font-weight:700"><${Ico} s="16" c="#FDE68A">${I.estrella}</${Ico}>${u.puntos} pts</button>`}
      </div>
      <div style=${'position:absolute;left:12px;top:' + (TOP + 12) + 'px;display:flex;gap:6px'}>
        <div style="display:flex;align-items:center;gap:6px;background:#FFFFFF;border-radius:999px;padding:6px 10px;font-size:12px;font-weight:600;color:#374151"><span style="width:9px;height:9px;border-radius:50%;background:#16A34A"></span>Libre<span style="width:7px;height:7px;border-radius:50%;background:#DC2626;margin-left:6px"></span>Ocupado</div>
        <div style="background:${sem ? '#DCFCE7' : '#FFFFFF'};color:${sem ? '#166534' : '#374151'};border-radius:999px;padding:6px 10px;font-size:12px;font-weight:700">${sem ? 'SEM vigente' : 'Fuera de horario SEM'}</div>
      </div>
      <div class=${'chip-ubic' + (s.ubic.fuente === 'gps' ? ' real' : '')} style=${'top:' + (TOP + 48) + 'px'}>${{
        buscando: 'Buscando tu ubicación…',
        gps: 'Tu ubicación real (GPS' + (s.ubic.precision ? ' ±' + s.ubic.precision + ' m' : '') + ')',
        lejos: 'Estás a ' + (s.ubic.km || 'más de 3') + ' km de Merlo centro: ubicación simulada. ' + MOVERTE,
        'sin-senal': 'Esperando señal del GPS: ubicación simulada. ' + MOVERTE,
        'sin-permiso': 'Sin permiso de ubicación: simulada. ' + MOVERTE,
        'sin-gps': 'Ubicación simulada. ' + MOVERTE,
        manual: 'Ubicación elegida en el mapa',
      }[s.ubic.fuente]}${s.ubic.fuente === 'manual' || s.ubic.fuente === 'sin-permiso' || s.ubic.fuente === 'sin-senal' ? html` · <button class="link" style="padding:0;font-size:12px" onClick=${function () { self.usarGps(); }}>Usar GPS</button>` : null}</div>
      ${toast ? html`<div role="status" style="position:absolute;left:12px;right:12px;top:${TOP + 8}px;background:#FFFFFF;border-radius:16px;padding:14px 16px;display:flex;gap:12px;align-items:center;box-shadow:0 10px 28px rgba(17,24,39,.22);animation:sptoast .25s ease-out">
        <div style="width:32px;height:32px;border-radius:50%;background:${toast.ok ? '#16A34A' : '#DC2626'};display:flex;align-items:center;justify-content:center;flex-shrink:0;color:#FFFFFF;font-weight:800">${toast.ok ? html`<${Ico} s="18" c="#FFFFFF" w="3">${I.tilde}</${Ico}>` : '!'}</div>
        <div style="display:flex;flex-direction:column;gap:2px"><span style="font-size:15px;font-weight:700">${toast.t}</span><span style="font-size:13px;color:#4B5563">${toast.s}</span></div></div>` : null}
      <div style="position:absolute;left:0;right:0;bottom:64px;height:${hoja}px;background:#FFFFFF;border-radius:22px 22px 0 0;box-shadow:0 -8px 24px rgba(17,24,39,.12);display:flex;flex-direction:column">
        ${s.hojaMin ? html`<button onClick=${function () { self.setState({ hojaMin: false }); }} style="flex:1;border:none;background:transparent;display:flex;align-items:center;justify-content:space-between;padding:0 18px;cursor:pointer;color:#111827">
            <span style="font-size:16px;font-weight:700;text-align:left">${resumen}</span>
            <span style="display:flex;align-items:center;gap:4px;color:${A};font-size:14px;font-weight:700">Ver más<${Ico} s="18">${I.arriba}</${Ico}></span></button>`
          : html`<button onClick=${function () { self.setState({ hojaMin: true }); }} aria-label="Achicar el panel para ver el mapa" style="border:none;background:transparent;padding:8px 0 2px;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:0;color:#6B7280;flex-shrink:0">
            <span style="width:40px;height:5px;border-radius:5px;background:#D1D5DB"></span>
            <span style="display:flex;align-items:center;gap:2px;font-size:11px;font-weight:600">Ver mapa<${Ico} s="14">${I.abajo}</${Ico}></span></button>
          <div style="flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column">${hojaContenido}</div>`}
      </div>
      <nav style="position:absolute;left:0;right:0;bottom:0;height:64px;background:#FFFFFF;border-top:1px solid #E5E7EB;display:grid;grid-template-columns:repeat(${inspector ? 3 : 5},minmax(0,1fr))">
        ${navBtn(I.mapa, 'Mapa', ['list', 'lugar', 'nav', 'parked'].indexOf(s.mode) >= 0, function () { self.setState({ mode: u.estacionado ? 'parked' : 'list' }); })}
        ${inspector ? navBtn(I.escudo, 'Validar', s.mode === 'validar', function () { self.setState({ mode: 'validar' }); self.cargarPendientes(); })
          : navBtn(I.bandera, 'Reportar', s.mode === 'report', function () { self.setState({ mode: 'report', toast: null }); })}
        ${inspector ? null : navBtn(I.auto, 'Vehículos', s.mode === 'vehiculos', function () { self.setState({ mode: 'vehiculos', toast: null }); })}
        ${inspector ? null : navBtn(I.estrella, 'Puntos', s.mode === 'puntos', function () { self.setState({ mode: 'puntos', toast: null }); })}
        ${navBtn(I.persona, 'Salir', false, function () { self.salir(); })}
      </nav>
    </div>`;
  }
}

// ---------- Ajuste al tamaño de la pantalla ----------
(function () {
  var st = document.getElementById('stage'), lastW = 0;
  function fit(force) {
    var w = window.innerWidth, h = window.innerHeight;
    if (!force && w === lastW) return; lastW = w;
    var desk = w > 600; document.body.classList.toggle('desk', desk);
    var s, H = 844;
    if (desk) { s = Math.min(Math.min(w / 390, h / 844) * 0.94, 1); }
    else { s = w / 390; H = h / s; if (H < 700) { s = h / 700; H = 700; } if (H > 900) H = 900; }
    st.style.height = H + 'px'; window.__stageH = H; if (window.__app) window.__app.forceUpdate();
    st.style.transform = 'translate(-50%,-50%) scale(' + s + ')';
  }
  window.addEventListener('resize', function () { fit(false); });
  fit(true);
  preact.render(preact.h(App, { ref: function (r) { window.__app = r; } }), st);
})();
