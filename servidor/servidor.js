/* ══════════════════════════════════════════════════════════════════
   SERVIDOR DE MENSAJERÍA INTERNA · Junior Salud

   Mensajería tipo WhatsApp para la red local de la clínica.
   Un solo equipo ejecuta este servidor; el personal se conecta desde
   el navegador (PC, tablet o celular) usando la IP de ese equipo.

   · Sin dependencias: solo necesita Node.js instalado en este equipo.
   · Tiempo real por SSE (Server-Sent Events), igual que el sistema de
     turnos.
   · Los mensajes se guardan en  servidor/datos.json  (historial).

   Arranque normal:  doble clic en  servidor\iniciar-servidor.bat
   Arranque manual:  node servidor/servidor.js
   Cambiar el puerto: definir la variable de entorno PUERTO
   ══════════════════════════════════════════════════════════════════ */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PUERTO = Number(process.env.PUERTO || 8890);
const RAIZ_WEB = path.resolve(__dirname, '..', 'web');
const ARCHIVO_DATOS = path.join(__dirname, 'datos.json');
const CARPETA_ARCHIVOS = path.join(__dirname, 'archivos');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

/* ══════════════ Datos persistentes ══════════════ */
/* usuarios: [{usuario, nombre, pin, rol, color}]
   chats:    [{id, tipo:'directo'|'grupo', nombre?, miembros:[usuario], leidos:{usuario:fecha}, creado}]
   mensajes: [{id, chatId, de, texto, fecha}]                          */

const COLORES = ['#2e7d6f', '#b0563a', '#5b6bbf', '#8a5bb0', '#3a7db0', '#a05a3a', '#4a8a3a', '#a03a6b'];

function datosIniciales() {
  return {
    usuarios: [
      { usuario: 'admin',      nombre: 'Administrador',  pin: '1234', rol: 'admin',   color: 0 },
      { usuario: 'recepcion',  nombre: 'Recepción',      pin: '1111', rol: 'staff',   color: 1 },
      { usuario: 'enfermeria', nombre: 'Enfermería',     pin: '2222', rol: 'staff',   color: 2 },
      { usuario: 'medicina',   nombre: 'Medicina General', pin: '3333', rol: 'staff', color: 3 }
    ],
    chats: [],
    mensajes: [],
    archivos: {}
  };
}

let datos = datosIniciales();
let guardadoPendiente = null;

function cargarDatos() {
  try {
    const leidos = JSON.parse(fs.readFileSync(ARCHIVO_DATOS, 'utf8'));
    datos = { ...datosIniciales(), ...leidos };        // completa campos que falten (migración)
    console.log('  Datos cargados: ' + datos.usuarios.length + ' usuarios, ' +
                datos.chats.length + ' chats, ' + datos.mensajes.length + ' mensajes.');
  } catch {
    guardarDatos();
    console.log('  Se creó datos.json nuevo con usuarios de ejemplo.');
  }
}

function guardarDatos() {
  clearTimeout(guardadoPendiente);
  guardadoPendiente = setTimeout(() => {
    const tmp = ARCHIVO_DATOS + '.tmp';
    try {
      fs.writeFileSync(tmp, JSON.stringify(datos, null, 2));
      fs.renameSync(tmp, ARCHIVO_DATOS);
    } catch (e) {
      console.error('  [!] No se pudo guardar datos.json:', e.message);
    }
  }, 300);
}

/* ══════════════ Sesiones ══════════════ */
const sesiones = new Map();          // token -> usuario
const conexiones = new Map();        // usuario -> Set(res SSE)

function nuevoToken() { return crypto.randomBytes(18).toString('hex'); }

function usuarioDe(req, url) {
  const token = req.headers['x-token'] || url.searchParams.get('token') || '';
  const usuario = sesiones.get(token);
  return usuario ? { token, usuario } : null;
}

/* ══════════════ Chats ══════════════ */
function idDirecto(a, b) { return [a, b].sort().join('|'); }

function buscarChatDirecto(a, b) {
  const id = idDirecto(a, b);
  return datos.chats.find(c => c.id === id);
}

function chatDe(id) { return datos.chats.find(c => c.id === id); }

function esMiembro(chat, usuario) { return chat.miembros.includes(usuario); }

function nombreChat(chat, yo) {
  if (chat.tipo === 'grupo') return chat.nombre;
  const otro = chat.miembros.find(m => m !== yo);
  const u = datos.usuarios.find(x => x.usuario === otro);
  return u ? u.nombre : (otro || '?');
}

function mensajesDe(chatId) {
  return datos.mensajes.filter(m => m.chatId === chatId);
}

function noLeidos(chat, yo) {
  const desde = (chat.leidos && chat.leidos[yo]) || '';
  return mensajesDe(chat.id).filter(m => m.de !== yo && m.fecha > desde).length;
}

function resumenChat(chat, yo) {
  const msjs = mensajesDe(chat.id);
  const ultimo = msjs[msjs.length - 1] || null;
  return {
    id: chat.id,
    tipo: chat.tipo,
    nombre: nombreChat(chat, yo),
    miembros: chat.miembros,
    creado: chat.creado,
    ultimo: ultimo ? { de: ultimo.de, texto: ultimo.texto, fecha: ultimo.fecha, archivo: ultimo.archivo || null } : null,
    noLeidos: noLeidos(chat, yo)
  };
}

function crearChatDirecto(a, b) {
  let chat = buscarChatDirecto(a, b);
  if (!chat) {
    chat = { id: idDirecto(a, b), tipo: 'directo', miembros: [a, b], leidos: {}, creado: new Date().toISOString() };
    datos.chats.push(chat);
    guardarDatos();
  }
  return chat;
}

function crearGrupo(nombre, miembros, creador) {
  const chat = {
    id: 'g' + crypto.randomBytes(6).toString('hex'),
    tipo: 'grupo',
    nombre: String(nombre).slice(0, 60).trim(),
    miembros: [...new Set(miembros)],
    leidos: {},
    creador,
    creado: new Date().toISOString()
  };
  datos.chats.push(chat);
  guardarDatos();
  return chat;
}

/* ══════════════ Tiempo real (SSE) ══════════════ */
function emitirA(usuario, tipo, datosEvento) {
  const set = conexiones.get(usuario);
  if (!set) return;
  const carga = `event: ${tipo}\ndata: ${JSON.stringify(datosEvento)}\n\n`;
  for (const res of set) {
    try { res.write(carga); } catch { set.delete(res); }
  }
}

function emitirAMiembros(chat, excepto, tipo, datosEvento) {
  for (const m of chat.miembros) {
    if (m !== excepto) emitirA(m, tipo, datosEvento);
  }
}

function enLinea() { return [...conexiones.keys()]; }

function conectarSSE(req, res, usuario) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive'
  });
  res.write(': conectado\n\n');

  if (!conexiones.has(usuario)) conexiones.set(usuario, new Set());
  const antes = conexiones.get(usuario).size;
  conexiones.get(usuario).add(res);

  if (antes === 0) {                       // se conectó por primera vez
    for (const u of datos.usuarios) {
      if (u.usuario !== usuario) emitirA(u.usuario, 'presencia', { usuario, enLinea: true });
    }
  }

  res.write(`event: presencias\ndata: ${JSON.stringify({ enLinea: enLinea() })}\n\n`);

  const latido = setInterval(() => {
    try { res.write(': latido\n\n'); } catch { /* se limpia al cerrar */ }
  }, 25000);

  req.on('close', () => {
    clearInterval(latido);
    const set = conexiones.get(usuario);
    if (!set) return;
    set.delete(res);
    if (set.size === 0) {
      conexiones.delete(usuario);
      for (const u of datos.usuarios) {
        if (u.usuario !== usuario) emitirA(u.usuario, 'presencia', { usuario, enLinea: false });
      }
    }
  });
}

/* ══════════════ Utilidades HTTP ══════════════ */
function json(res, codigo, obj) {
  const cuerpo = JSON.stringify(obj);
  res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(cuerpo);
}

function error(res, codigo, mensaje) { json(res, codigo, { error: mensaje }); }

function leerCuerpoBinario(req, limite) {
  return new Promise((ok, fallo) => {
    const partes = [];
    let total = 0;
    req.on('data', t => {
      total += t.length;
      if (total > limite) { req.destroy(); fallo(new Error('El archivo supera el límite de ' + Math.round(limite / 1048576) + ' MB')); return; }
      partes.push(t);
    });
    req.on('end', () => ok(Buffer.concat(partes)));
    req.on('error', fallo);
  });
}

/* Parser multipart mínimo: extrae los campos de un formulario con archivos. */
function parseMultipart(buffer, tipo) {
  // "tipo" es el encabezado Content-Type completo, que trae el boundary
  const limiteMarcado = (tipo.match(/boundary=(?:"([^"]+)"|([^;]+))/i) || [])[1] ||
                        (tipo.match(/boundary=(?:"([^"]+)"|([^;]+))/i) || [])[2];
  if (!limiteMarcado) return null;
  const marca = Buffer.from('--' + limiteMarcado);
  const campos = {};
  let pos = buffer.indexOf(marca);
  while (pos !== -1) {
    const siguiente = buffer.indexOf(marca, pos + marca.length);
    if (siguiente === -1) break;
    const parte = buffer.slice(pos + marca.length, siguiente);
    const finCab = parte.indexOf('\r\n\r\n');
    if (finCab !== -1) {
      const cabeceras = parte.slice(0, finCab).toString('utf8');
      const cuerpo = parte.slice(finCab + 4, parte.length - 2);   // quita el \r\n final
      const disp = (cabeceras.match(/content-disposition:\s*form-data;([^\r\n]*)/i) || [])[1] || '';
      const nombre = (disp.match(/name="([^"]*)"/i) || [])[1];
      const archivo = (disp.match(/filename="([^"]*)"/i) || [])[1];
      const tipoParte = (cabeceras.match(/content-type:\s*([^\r\n]+)/i) || [])[1];
      if (nombre) campos[nombre] = { archivo, tipo: tipoParte ? tipoParte.trim() : 'application/octet-stream', cuerpo };
    }
    pos = siguiente;
  }
  return campos;
}

/* Extensiones que no se permiten enviar */
const PROHIBIDAS = /\.(exe|bat|cmd|com|scr|msi|ps1|vbs|jar|sh)$/i;

function extensionSegura(nombre) {
  const ext = path.extname(nombre || '').toLowerCase().replace(/[^a-z0-9.]/g, '');
  return ext && ext.length <= 10 ? ext : '';
}

function leerCuerpo(req) {
  return new Promise((ok, fallo) => {
    let cuerpo = '';
    req.on('data', t => {
      cuerpo += t;
      if (cuerpo.length > 200000) { req.destroy(); fallo(new Error('cuerpo muy grande')); }
    });
    req.on('end', () => {
      try { ok(cuerpo ? JSON.parse(cuerpo) : {}); } catch { fallo(new Error('JSON inválido')); }
    });
    req.on('error', fallo);
  });
}

function perfilPublico(u) {
  return { usuario: u.usuario, nombre: u.nombre, rol: u.rol, color: u.color };
}

function usuarioPor(nombre) { return datos.usuarios.find(u => u.usuario === nombre); }

/* ══════════════ Rutas de la API ══════════════ */
async function api(req, res, url) {
  const ruta = url.pathname.replace(/^\/api/, '');
  const metodo = req.method;

  /* ---- login (sin token) ---- */
  if (ruta === '/login' && metodo === 'POST') {
    const c = await leerCuerpo(req);
    const u = usuarioPor(String(c.usuario || '').toLowerCase().trim());
    if (!u || u.pin !== String(c.pin || '')) return error(res, 401, 'Usuario o PIN incorrecto');
    const token = nuevoToken();
    sesiones.set(token, u.usuario);
    return json(res, 200, { token, perfil: perfilPublico(u) });
  }

  /* ---- desde aquí se requiere sesión ---- */
  const ses = usuarioDe(req, url);
  if (!ses) return error(res, 401, 'Sesión expirada, ingrese de nuevo');
  const yo = ses.usuario;
  const yoU = usuarioPor(yo);

  if (ruta === '/logout' && metodo === 'POST') {
    sesiones.delete(ses.token);
    return json(res, 200, { ok: true });
  }

  if (ruta === '/perfil' && metodo === 'GET') {
    return json(res, 200, { perfil: perfilPublico(yoU), enLinea: enLinea() });
  }

  if (ruta === '/usuarios' && metodo === 'GET') {
    return json(res, 200, {
      usuarios: datos.usuarios.map(perfilPublico),
      enLinea: enLinea(),
      soyAdmin: yoU.rol === 'admin'
    });
  }

  /* ---- chats ---- */
  if (ruta === '/chats' && metodo === 'GET') {
    const lista = datos.chats
      .filter(c => esMiembro(c, yo))
      .map(c => resumenChat(c, yo))
      .sort((a, b) => (b.ultimo?.fecha || b.creado).localeCompare(a.ultimo?.fecha || a.creado));
    return json(res, 200, { chats: lista });
  }

  if (ruta === '/chats' && metodo === 'POST') {
    const c = await leerCuerpo(req);
    if (c.tipo === 'grupo') {
      const miembros = (Array.isArray(c.miembros) ? c.miembros : []).filter(m => usuarioPor(m));
      if (!miembros.includes(yo)) miembros.push(yo);
      if (!String(c.nombre || '').trim()) return error(res, 400, 'El grupo necesita un nombre');
      if (miembros.length < 3) return error(res, 400, 'Un grupo necesita al menos 3 integrantes');
      const chat = crearGrupo(c.nombre, miembros, yo);
      emitirAMiembros(chat, null, 'chat', { chat: resumenChat(chat, yo) });
      return json(res, 200, { chat: resumenChat(chat, yo) });
    }
    // directo
    const otro = String(c.con || '').toLowerCase().trim();
    if (!usuarioPor(otro) || otro === yo) return error(res, 400, 'Usuario inválido');
    const chat = crearChatDirecto(yo, otro);
    emitirAMiembros(chat, yo, 'chat', { chat: resumenChat(chat, otro) });
    return json(res, 200, { chat: resumenChat(chat, yo) });
  }

  /* ---- mensajes ---- */
  const mChatsMensajes = ruta.match(/^\/chats\/(.+)\/mensajes$/);
  if (mChatsMensajes && metodo === 'GET') {
    const chat = chatDe(decodeURIComponent(mChatsMensajes[1]));
    if (!chat || !esMiembro(chat, yo)) return error(res, 404, 'Chat no encontrado');
    const msjs = mensajesDe(chat.id).slice(-300);
    return json(res, 200, { mensajes: msjs });
  }

  if (mChatsMensajes && metodo === 'POST') {
    const chat = chatDe(decodeURIComponent(mChatsMensajes[1]));
    if (!chat || !esMiembro(chat, yo)) return error(res, 404, 'Chat no encontrado');
    const c = await leerCuerpo(req);
    const texto = String(c.texto || '').trim().slice(0, 2000);
    if (!texto) return error(res, 400, 'Mensaje vacío');
    const mensaje = {
      id: crypto.randomBytes(8).toString('hex'),
      chatId: chat.id,
      de: yo,
      texto,
      fecha: new Date().toISOString()
    };
    datos.mensajes.push(mensaje);
    if (datos.mensajes.length > 5000) datos.mensajes = datos.mensajes.slice(-5000);
    guardarDatos();
    emitirAMiembros(chat, null, 'mensaje', { chatId: chat.id, mensaje });
    return json(res, 200, { mensaje });
  }

  /* ---- marcar leídos ---- */
  if (ruta === '/leidos' && metodo === 'POST') {
    const c = await leerCuerpo(req);
    const chat = chatDe(String(c.chatId || ''));
    if (!chat || !esMiembro(chat, yo)) return error(res, 404, 'Chat no encontrado');
    const fecha = new Date().toISOString();
    chat.leidos = chat.leidos || {};
    chat.leidos[yo] = fecha;
    guardarDatos();
    emitirAMiembros(chat, yo, 'lectura', { chatId: chat.id, usuario: yo, fecha });
    return json(res, 200, { ok: true });
  }

  /* ---- archivos adjuntos ---- */
  const mArchivos = ruta.match(/^\/chats\/(.+)\/archivos$/);
  if (mArchivos && metodo === 'POST') {
    const chat = chatDe(decodeURIComponent(mArchivos[1]));
    if (!chat || !esMiembro(chat, yo)) return error(res, 404, 'Chat no encontrado');
    const buffer = await leerCuerpoBinario(req, 10 * 1048576);   // límite: 10 MB
    const campos = parseMultipart(buffer, req.headers['content-type'] || '');
    const parte = campos && campos.archivo;
    if (!parte || !parte.archivo) return error(res, 400, 'No se recibió ningún archivo');
    if (PROHIBIDAS.test(parte.archivo)) return error(res, 400, 'Ese tipo de archivo no está permitido');

    const id = crypto.randomBytes(8).toString('hex');
    const ext = extensionSegura(parte.archivo);
    try { fs.mkdirSync(CARPETA_ARCHIVOS, { recursive: true }); } catch { /* ya existe */ }
    fs.writeFileSync(path.join(CARPETA_ARCHIVOS, id + ext), parte.cuerpo);

    const adjunto = {
      id,
      nombre: String(parte.archivo).slice(0, 120),
      tipo: parte.tipo,
      tamano: parte.cuerpo.length
    };
    datos.archivos[id] = { ...adjunto, ext, de: yo, fecha: new Date().toISOString() };

    const texto = String((campos.texto && campos.texto.cuerpo) || '').toString('utf8').trim().slice(0, 2000);
    const mensaje = {
      id: crypto.randomBytes(8).toString('hex'),
      chatId: chat.id,
      de: yo,
      texto,
      archivo: adjunto,
      fecha: new Date().toISOString()
    };
    datos.mensajes.push(mensaje);
    if (datos.mensajes.length > 5000) datos.mensajes = datos.mensajes.slice(-5000);
    guardarDatos();
    emitirAMiembros(chat, null, 'mensaje', { chatId: chat.id, mensaje });
    return json(res, 200, { mensaje });
  }

  const mArchivo = ruta.match(/^\/archivos\/([a-f0-9]+)$/);
  if (mArchivo && metodo === 'GET') {
    const meta = datos.archivos[mArchivo[1]];
    if (!meta) return error(res, 404, 'Archivo no encontrado');
    const rutaArchivo = path.join(CARPETA_ARCHIVOS, meta.id + (meta.ext || ''));
    let contenido;
    try { contenido = fs.readFileSync(rutaArchivo); } catch { return error(res, 404, 'Archivo no encontrado'); }
    const descargar = url.searchParams.get('descargar') === '1';
    res.writeHead(200, {
      'Content-Type': meta.tipo || 'application/octet-stream',
      'Content-Length': contenido.length,
      'Content-Disposition': (descargar ? 'attachment' : 'inline') +
        '; filename="' + meta.nombre.replace(/["\\\r\n]/g, '_') + '"',
      'X-Content-Type-Options': 'nosniff'
    });
    return res.end(contenido);
  }

  /* ---- administración (solo rol admin) ---- */
  if (yoU.rol !== 'admin') return error(res, 403, 'Solo el administrador');

  if (ruta === '/admin/usuarios' && metodo === 'POST') {
    const c = await leerCuerpo(req);
    const nombre = String(c.usuario || '').toLowerCase().trim();
    if (!/^[a-z0-9._-]{3,20}$/.test(nombre)) {
      return error(res, 400, 'El usuario debe tener 3-20 caracteres (letras, números, . _ -)');
    }
    if (usuarioPor(nombre)) return error(res, 400, 'Ese usuario ya existe');
    const pin = String(c.pin || '').trim();
    if (!/^\d{4,8}$/.test(pin)) return error(res, 400, 'El PIN debe tener 4 a 8 dígitos');
    const rol = c.rol === 'admin' ? 'admin' : 'staff';
    const u = {
      usuario: nombre,
      nombre: String(c.nombre || nombre).trim().slice(0, 40),
      pin,
      rol,
      color: datos.usuarios.length % COLORES.length
    };
    datos.usuarios.push(u);
    guardarDatos();
    return json(res, 200, { usuario: perfilPublico(u) });
  }

  const mAdminUsuario = ruta.match(/^\/admin\/usuarios\/([^/]+)$/);
  if (mAdminUsuario && metodo === 'POST') {
    const c = await leerCuerpo(req);
    const u = usuarioPor(decodeURIComponent(mAdminUsuario[1]));
    if (!u) return error(res, 404, 'Usuario no encontrado');
    if (c.pin !== undefined) {
      const pin = String(c.pin).trim();
      if (!/^\d{4,8}$/.test(pin)) return error(res, 400, 'El PIN debe tener 4 a 8 dígitos');
      u.pin = pin;
    }
    if (c.nombre !== undefined) u.nombre = String(c.nombre).trim().slice(0, 40) || u.nombre;
    if (c.rol !== undefined) u.rol = c.rol === 'admin' ? 'admin' : 'staff';
    guardarDatos();
    emitirA(u.usuario, 'perfil', { perfil: perfilPublico(u) });
    return json(res, 200, { usuario: perfilPublico(u) });
  }

  if (mAdminUsuario && metodo === 'DELETE') {
    const nombre = decodeURIComponent(mAdminUsuario[1]);
    if (nombre === yo) return error(res, 400, 'No puede eliminar su propio usuario');
    datos.usuarios = datos.usuarios.filter(u => u.usuario !== nombre);
    datos.chats = datos.chats.filter(ch => !ch.miembros.includes(nombre));
    datos.mensajes = datos.mensajes.filter(m => m.de !== nombre);
    guardarDatos();
    return json(res, 200, { ok: true });
  }

  return error(res, 404, 'Ruta no encontrada');
}

/* ══════════════ Archivos estáticos ══════════════ */
const ESTATICOS = new Set(['login.html', 'chat.html', 'admin.html', 'estilo.css', 'chat.js', 'admin.js', 'logo.png']);

function servirArchivo(res, nombre) {
  const ruta = path.join(RAIZ_WEB, nombre);
  fs.readFile(ruta, (e, contenido) => {
    if (e) { res.writeHead(404); return res.end('No encontrado'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(nombre)] || 'application/octet-stream' });
    res.end(contenido);
  });
}

/* ══════════════ Servidor ══════════════ */
const servidor = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (url.pathname === '/api/stream' && req.method === 'GET') {
    const ses = usuarioDe(req, url);
    if (!ses) { res.writeHead(401); return res.end(); }
    return conectarSSE(req, res, ses.usuario);
  }

  if (url.pathname.startsWith('/api/')) {
    api(req, res, url).catch(e => {
      console.error('  [!] Error en API:', e.message);
      try { error(res, 400, e.message || 'Error'); } catch { /* ya respondido */ }
    });
    return;
  }

  if (req.method !== 'GET') { res.writeHead(405); return res.end(); }

  let p = url.pathname;
  if (p === '/' || p === '/login' || p === '/login/') return servirArchivo(res, 'login.html');
  if (p === '/chat' || p === '/chat/') return servirArchivo(res, 'chat.html');
  if (p === '/admin' || p === '/admin/') return servirArchivo(res, 'admin.html');
  p = p.replace(/^\//, '');
  if (ESTATICOS.has(p)) return servirArchivo(res, p);
  res.writeHead(404); res.end('No encontrado');
});

cargarDatos();
servidor.listen(PUERTO, () => {
  console.log('');
  console.log('  ════════════════════════════════════════════');
  console.log('   MENSAJERÍA INTERNA · Junior Salud');
  console.log('  ════════════════════════════════════════════');
  console.log(`   Servidor escuchando en el puerto ${PUERTO}`);
  console.log('   En este equipo:   http://localhost:' + PUERTO);
  console.log('   En otros equipos: http://IP-DE-ESTE-EQUIPO:' + PUERTO);
  console.log('   (Ejecute mostrar-direcciones.bat para ver la IP)');
  console.log('  ════════════════════════════════════════════');
  console.log('');
});
