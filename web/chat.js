/* ══════════════════════════════════════════════════════════════════
   Cliente de mensajería · Junior Salud
   ══════════════════════════════════════════════════════════════════ */
'use strict';

const $ = s => document.querySelector(s);
const TOKEN = localStorage.getItem('msj_token');
if (!TOKEN) location.href = '/login';

let yo = null;                    // perfil propio
let usuarios = new Map();         // usuario -> {nombre, rol, color, ...}
let chats = new Map();            // id -> chat resumido
let chatActual = null;            // id del chat abierto
let mensajesActuales = [];        // mensajes del chat abierto
let enLineaSet = new Set();       // usuarios conectados
let leidoOtros = new Map();       // chatId -> {usuario: fecha} (lo que sabemos)
let flujoSSE = null;

/* ══════════════ Utilidades ══════════════ */
async function api(ruta, opciones = {}) {
  const r = await fetch('/api' + ruta, {
    ...opciones,
    headers: { 'Content-Type': 'application/json', 'x-token': TOKEN, ...(opciones.headers || {}) }
  });
  if (r.status === 401) { localStorage.clear(); location.href = '/login'; throw new Error('sesión expirada'); }
  const datos = await r.json();
  if (!r.ok) throw new Error(datos.error || 'Error');
  return datos;
}

function inicial(nombre) {
  return (nombre || '?').trim().charAt(0).toUpperCase();
}

function colorDe(usuario) {
  const COLORES = ['#2e7d6f', '#b0563a', '#5b6bbf', '#8a5bb0', '#3a7db0', '#a05a3a', '#4a8a3a', '#a03a6b'];
  const u = usuarios.get(usuario);
  return COLORES[(u ? u.color : 0) % COLORES.length];
}

function horaCorta(iso) {
  const d = new Date(iso);
  const hoy = new Date();
  const esHoy = d.toDateString() === hoy.toDateString();
  const hora = d.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
  if (esHoy) return hora;
  const ayer = new Date(hoy); ayer.setDate(ayer.getDate() - 1);
  if (d.toDateString() === ayer.toDateString()) return 'ayer ' + hora;
  return d.toLocaleDateString('es-CO', { day: '2-digit', month: 'short' }) + ' ' + hora;
}

function inicialesDeChat(chat) {
  if (chat.tipo === 'grupo') return '👥';
  const otro = chat.miembros.find(m => m !== yo.usuario);
  return inicial(usuarios.get(otro)?.nombre);
}

/* ══════════════ Sonido y notificaciones ══════════════ */
let contextoAudio = null;
function tono(frecuencia, inicio, duracion, volumen) {
  const osc = contextoAudio.createOscillator();
  const vol = contextoAudio.createGain();
  osc.type = 'sine';
  osc.frequency.value = frecuencia;
  vol.gain.setValueAtTime(0, inicio);
  vol.gain.linearRampToValueAtTime(volumen, inicio + 0.02);
  vol.gain.exponentialRampToValueAtTime(0.001, inicio + duracion);
  osc.connect(vol).connect(contextoAudio.destination);
  osc.start(inicio);
  osc.stop(inicio + duracion);
}

function sonar() {
  try {
    contextoAudio = contextoAudio || new (window.AudioContext || window.webkitAudioContext)();
    if (contextoAudio.state === 'suspended') contextoAudio.resume();
    const t = contextoAudio.currentTime;
    tono(659, t, 0.16, 0.14);        // Mi
    tono(988, t + 0.12, 0.28, 0.14); // Si (tono de aviso de dos notas)
  } catch { /* sin sonido */ }
}

/* Notificación del navegador (opcional: solo si el usuario la autoriza) */
function pedirPermisosNotificacion() {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }
}
function notificar(mensaje) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (!document.hidden) return;                     // solo si no está mirando la app
  const remitente = usuarios.get(mensaje.de)?.nombre || mensaje.de;
  const cuerpo = mensaje.archivo
    ? (mensaje.archivo.tipo.startsWith('image/') ? '📷 Imagen' : '📎 ' + mensaje.archivo.nombre)
    : mensaje.texto;
  try { new Notification(remitente, { body: cuerpo, icon: '/logo.png' }); } catch { /* sin aviso */ }
}

/* ══════════════ Conexión en tiempo real (SSE) ══════════════ */
function conectar() {
  flujoSSE = new EventSource('/api/stream?token=' + encodeURIComponent(TOKEN));

  flujoSSE.addEventListener('presencias', ev => {
    const d = JSON.parse(ev.data);
    enLineaSet = new Set(d.enLinea);
    actualizarPresencia();
  });

  flujoSSE.addEventListener('presencia', ev => {
    const d = JSON.parse(ev.data);
    if (d.enLinea) enLineaSet.add(d.usuario); else enLineaSet.delete(d.usuario);
    actualizarPresencia();
    renderizarLista();
  });

  flujoSSE.addEventListener('mensaje', ev => {
    const d = JSON.parse(ev.data);
    const chat = chats.get(d.chatId);
    if (chat) {
      chat.ultimo = { de: d.mensaje.de, texto: d.mensaje.texto, fecha: d.mensaje.fecha, archivo: d.mensaje.archivo || null };
      if (d.mensaje.de !== yo.usuario) chat.noLeidos = (chat.noLeidos || 0) + 1;
    } else {
      refrescarChats();     // chat nuevo para mí
    }
    if (d.chatId === chatActual) {
      // evita duplicar el mensaje cuando llega por SSE y por la respuesta del POST
      if (!mensajesActuales.some(m => m.id === d.mensaje.id)) {
        mensajesActuales.push(d.mensaje);
        agregarBurbuja(d.mensaje);
        desplazarAbajo();
      }
      if (d.mensaje.de !== yo.usuario) marcarLeidos(d.chatId);
    }
    renderizarLista();
    if (d.mensaje.de !== yo.usuario && (d.chatId !== chatActual || document.hidden)) {
      sonar();
      actualizarTitulo();
      notificar(d.mensaje);
    }
  });

  flujoSSE.addEventListener('lectura', ev => {
    const d = JSON.parse(ev.data);
    const l = leidoOtros.get(d.chatId) || {};
    l[d.usuario] = d.fecha;
    leidoOtros.set(d.chatId, l);
    if (d.chatId === chatActual) actualizarVistos();
  });

  flujoSSE.addEventListener('chat', ev => {
    const d = JSON.parse(ev.data);
    chats.set(d.chat.id, d.chat);
    renderizarLista();
  });

  flujoSSE.addEventListener('perfil', ev => {
    const d = JSON.parse(ev.data);
    usuarios.set(d.perfil.usuario, d.perfil);
  });

  flujoSSE.onopen = () => $('#estado-conexion').textContent = '● Conectado';
  flujoSSE.onerror = () => {
    $('#estado-conexion').textContent = '○ Reintentando…';
    // EventSource reconecta solo; si la sesión murió, la API lo redirige
  };
}

/* ══════════════ Carga inicial ══════════════ */
async function iniciar() {
  try {
    const [p, u] = await Promise.all([api('/perfil'), api('/usuarios')]);
    yo = p.perfil;
    usuarios = new Map(u.usuarios.map(x => [x.usuario, x]));
    if (u.soyAdmin) $('#enlace-admin').style.display = '';
    $('#mi-nombre').textContent = yo.nombre;

    const c = await api('/chats');
    chats = new Map(c.chats.map(x => [x.id, x]));

    conectar();
    renderizarLista();
  } catch (e) {
    if (e.message !== 'sesión expirada') {
      $('#sin-chat').innerHTML = '<div class="icono">⚠️</div><h2>No se pudo conectar</h2><p>' + e.message + '</p>';
    }
  }
}

async function refrescarChats() {
  const c = await api('/chats');
  chats = new Map(c.chats.map(x => [x.id, x]));
  renderizarLista();
  actualizarTitulo();
}

/* ══════════════ Render de la lista ══════════════ */
function renderizarLista() {
  const filtro = $('#buscador').value.toLowerCase().trim();
  const lista = $('#lista-chats');
  lista.innerHTML = '';

  const ordenados = [...chats.values()].sort((a, b) =>
    (b.ultimo?.fecha || b.creado).localeCompare(a.ultimo?.fecha || a.creado));

  for (const chat of ordenados) {
    if (filtro && !chat.nombre.toLowerCase().includes(filtro)) continue;
    const otro = chat.tipo === 'directo' ? chat.miembros.find(m => m !== yo.usuario) : null;
    const item = document.createElement('div');
    item.className = 'item-chat' + (chat.id === chatActual ? ' activo' : '');

    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.style.background = chat.tipo === 'grupo' ? '#5b6bbf' : colorDe(otro);
    avatar.textContent = inicialesDeChat(chat);
    if (chat.tipo === 'directo') {
      const punto = document.createElement('span');
      punto.className = 'punto' + (enLineaSet.has(otro) ? ' en-linea' : '');
      avatar.appendChild(punto);
    }

    const info = document.createElement('div');
    info.className = 'info';
    const fila1 = document.createElement('div');
    fila1.className = 'fila1';
    const nombre = document.createElement('span');
    nombre.className = 'nombre';
    nombre.textContent = chat.nombre;
    if (chat.tipo === 'grupo') {
      const et = document.createElement('span');
      et.className = 'etiqueta-grupo';
      et.textContent = 'grupo';
      nombre.appendChild(et);
    }
    const hora = document.createElement('span');
    hora.className = 'hora';
    hora.textContent = chat.ultimo ? horaCorta(chat.ultimo.fecha) : '';
    fila1.append(nombre, hora);

    const fila2 = document.createElement('div');
    fila2.className = 'fila2';
    const previa = document.createElement('span');
    previa.className = 'vista-previa';
    if (chat.ultimo) {
      const quien = chat.ultimo.de === yo.usuario ? 'Usted: ' :
        (chat.tipo === 'grupo' ? (usuarios.get(chat.ultimo.de)?.nombre.split(' ')[0] || '') + ': ' : '');
      const adj = chat.ultimo.archivo;
      const contenido = adj
        ? (adj.tipo && adj.tipo.startsWith('image/') ? '📷 Imagen' : '📎 ' + adj.nombre)
        : chat.ultimo.texto;
      previa.textContent = quien + contenido;
    } else {
      previa.textContent = 'Sin mensajes aún';
    }
    fila2.appendChild(previa);
    if (chat.noLeidos > 0) {
      const ins = document.createElement('span');
      ins.className = 'insignia';
      ins.textContent = chat.noLeidos > 99 ? '99+' : chat.noLeidos;
      fila2.appendChild(ins);
    }
    info.append(fila1, fila2);
    item.append(avatar, info);

    item.addEventListener('click', () => abrirChat(chat.id));
    lista.appendChild(item);
  }

  if (ordenados.length === 0) {
    lista.innerHTML = '<div style="padding:30px 20px;text-align:center;color:var(--texto-suave);font-size:14px">' +
      'Aún no hay conversaciones.<br>Toque <strong>＋</strong> para escribir a un compañero.</div>';
  }
}

function actualizarPresencia() {
  if (!chatActual) return;
  const chat = chats.get(chatActual);
  if (chat && chat.tipo === 'directo') {
    const otro = chat.miembros.find(m => m !== yo.usuario);
    const estado = $('#cab-estado');
    if (enLineaSet.has(otro)) { estado.textContent = 'En línea'; estado.className = 'estado en-linea'; }
    else { estado.textContent = 'Desconectado'; estado.className = 'estado'; }
  }
  // puntos de la lista
  document.querySelectorAll('.item-chat').forEach(el => { /* se repinta en renderizarLista */ });
  renderizarLista();
}

function actualizarTitulo() {
  const total = [...chats.values()].reduce((s, c) => s + (c.noLeidos || 0), 0);
  document.title = total > 0 ? `(${total}) Mensajería interna` : 'Mensajería interna · Junior Salud';
}

/* ══════════════ Conversación ══════════════ */
async function abrirChat(id) {
  chatActual = id;
  const chat = chats.get(id);
  if (!chat) return;

  $('#sin-chat').style.display = 'none';
  $('#vista-chat').style.display = 'flex';
  $('#app').classList.add('chat-abierto');

  $('#cab-avatar').style.background = chat.tipo === 'grupo' ? '#5b6bbf' :
    colorDe(chat.miembros.find(m => m !== yo.usuario));
  $('#cab-avatar').textContent = inicialesDeChat(chat);
  $('#cab-nombre').textContent = chat.nombre;
  if (chat.tipo === 'grupo') {
    $('#cab-estado').textContent = chat.miembros.length + ' integrantes';
    $('#cab-estado').className = 'estado';
  } else {
    actualizarPresencia();
  }

  chat.noLeidos = 0;
  renderizarLista();
  actualizarTitulo();
  marcarLeidos(id);

  try {
    const d = await api('/chats/' + encodeURIComponent(id) + '/mensajes');
    mensajesActuales = d.mensajes;
    pintarMensajes();
  } catch { /* silencioso */ }

  $('#entrada').focus();
}

function pintarMensajes() {
  const cont = $('#mensajes');
  cont.innerHTML = '';
  let ultimoDia = '';
  for (const m of mensajesActuales) {
    const dia = new Date(m.fecha).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
    if (dia !== ultimoDia) {
      const sep = document.createElement('div');
      sep.className = 'sistema';
      sep.textContent = dia;
      cont.appendChild(sep);
      ultimoDia = dia;
    }
    cont.appendChild(crearBurbuja(m));
  }
  desplazarAbajo();
}

function crearBurbuja(m) {
  const div = document.createElement('div');
  div.className = 'burbuja' + (m.de === yo.usuario ? ' mia' : '');
  div.dataset.id = m.id;

  const chat = chats.get(m.chatId);
  if (chat && chat.tipo === 'grupo' && m.de !== yo.usuario) {
    const autor = document.createElement('div');
    autor.className = 'autor';
    autor.textContent = usuarios.get(m.de)?.nombre || m.de;
    div.appendChild(autor);
  }

  if (m.archivo) div.appendChild(crearAdjunto(m));

  if (m.texto) {
    const texto = document.createElement('span');
    texto.textContent = m.texto;
    div.appendChild(texto);
  }

  const pie = document.createElement('div');
  pie.className = 'pie';
  pie.innerHTML = '<span class="hora-msj"></span><span class="palomitas"></span>';
  pie.querySelector('.hora-msj').textContent =
    new Date(m.fecha).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
  div.appendChild(pie);
  actualizarPalomitas(div, m);
  return div;
}

/* Tarjeta del adjunto: imagen en línea o tarjeta de descarga */
function crearAdjunto(m) {
  const a = m.archivo;
  const url = '/api/archivos/' + a.id + '?token=' + encodeURIComponent(TOKEN);

  if (a.tipo && a.tipo.startsWith('image/')) {
    const img = document.createElement('img');
    img.className = 'adjunto-imagen';
    img.src = url;
    img.alt = a.nombre;
    img.loading = 'lazy';
    img.addEventListener('click', () => window.open(url, '_blank'));
    return img;
  }

  const tarjeta = document.createElement('a');
  tarjeta.className = 'adjunto-archivo';
  tarjeta.href = url + '&descargar=1';
  tarjeta.textContent = '';                    // se llena con textContent (seguro)
  const icono = document.createElement('span');
  icono.className = 'adjunto-icono';
  icono.textContent = iconoDeArchivo(a);
  const datos = document.createElement('span');
  datos.className = 'adjunto-datos';
  const nombre = document.createElement('strong');
  nombre.textContent = a.nombre;
  const peso = document.createElement('small');
  peso.textContent = 'Descargar · ' + tamanoLegible(a.tamano);
  datos.append(nombre, peso);
  tarjeta.append(icono, datos);
  return tarjeta;
}

function iconoDeArchivo(a) {
  const t = (a.tipo || '') + ' ' + (a.nombre || '').toLowerCase();
  if (t.includes('pdf')) return '📕';
  if (/xls|csv|sheet/.test(t)) return '📊';
  if (/doc|word/.test(t)) return '📄';
  if (/zip|rar|7z/.test(t)) return '🗜️';
  if (/mp4|video|webm/.test(t)) return '🎬';
  if (/mp3|audio|ogg|wav/.test(t)) return '🎵';
  return '📎';
}

function tamanoLegible(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(0) + ' KB';
  return (bytes / 1048576).toFixed(1) + ' MB';
}

function actualizarPalomitas(div, m) {
  const palomitas = div.querySelector('.palomitas');
  if (!palomitas || m.de !== yo.usuario) return;
  const chat = chats.get(m.chatId);
  const leidos = leidoOtros.get(m.chatId) || {};
  const leidoPor = chat.miembros.some(u => u !== yo.usuario && leidos[u] && leidos[u] >= m.fecha);
  palomitas.textContent = leidoPor ? '✓✓' : '✓';
  palomitas.className = 'palomitas' + (leidoPor ? ' vistos' : '');
}

function actualizarVistos() {
  document.querySelectorAll('#mensajes .burbuja.mia').forEach(div => {
    const m = mensajesActuales.find(x => x.id === div.dataset.id);
    if (m) actualizarPalomitas(div, m);
  });
}

function agregarBurbuja(m) {
  // separador de día si cambió
  const cont = $('#mensajes');
  const dia = new Date(m.fecha).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
  const ultimoSep = cont.querySelector('.sistema:last-of-type');
  if (!ultimoSep || ultimoSep.textContent !== dia) {
    const sep = document.createElement('div');
    sep.className = 'sistema';
    sep.textContent = dia;
    cont.appendChild(sep);
  }
  cont.appendChild(crearBurbuja(m));
}

function desplazarAbajo() {
  const cont = $('#mensajes');
  cont.scrollTop = cont.scrollHeight;
}

async function marcarLeidos(chatId) {
  try { await api('/leidos', { method: 'POST', body: JSON.stringify({ chatId }) }); } catch { /* silencioso */ }
}

/* ══════════════ Enviar ══════════════ */
async function enviar() {
  const entrada = $('#entrada');
  const texto = entrada.value.trim();
  if (!texto || !chatActual) return;
  entrada.value = '';
  entrada.style.height = 'auto';
  try {
    const d = await api('/chats/' + encodeURIComponent(chatActual) + '/mensajes', {
      method: 'POST', body: JSON.stringify({ texto })
    });
    mensajesActuales.push(d.mensaje);
    agregarBurbuja(d.mensaje);
    desplazarAbajo();
    const chat = chats.get(chatActual);
    if (chat) chat.ultimo = { de: yo.usuario, texto, fecha: d.mensaje.fecha };
    renderizarLista();
  } catch (e) {
    entrada.value = texto;   // devuelve el texto para reintentar
    alert('No se pudo enviar: ' + e.message);
  }
}

$('#btn-enviar').addEventListener('click', enviar);
$('#entrada').addEventListener('keydown', ev => {
  if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); enviar(); }
});
$('#entrada').addEventListener('input', ev => {
  ev.target.style.height = 'auto';
  ev.target.style.height = Math.min(ev.target.scrollHeight, 140) + 'px';
});

/* ══════════════ Adjuntar imágenes y archivos ══════════════ */
$('#btn-adjuntar').addEventListener('click', () => $('#selector-archivo').click());

$('#selector-archivo').addEventListener('change', async ev => {
  const archivo = ev.target.files[0];
  ev.target.value = '';                    // permite volver a elegir el mismo archivo
  if (!archivo || !chatActual) return;
  await enviarArchivo(archivo);
});

async function enviarArchivo(archivo) {
  if (archivo.size > 10 * 1048576) {
    alert('El archivo supera el límite de 10 MB');
    return;
  }
  const texto = $('#entrada').value.trim();
  const formulario = new FormData();
  formulario.append('archivo', archivo);
  if (texto) formulario.append('texto', texto);

  // burbuja de espera mientras sube
  const aviso = document.createElement('div');
  aviso.className = 'burbuja mia subiendo';
  aviso.textContent = '⏳ Enviando ' + archivo.name + '…';
  $('#mensajes').appendChild(aviso);
  desplazarAbajo();

  try {
    const r = await fetch('/api/chats/' + encodeURIComponent(chatActual) + '/archivos', {
      method: 'POST',
      headers: { 'x-token': TOKEN },
      body: formulario
    });
    const d = await r.json();
    if (r.status === 401) { localStorage.clear(); location.href = '/login'; return; }
    if (!r.ok) throw new Error(d.error || 'No se pudo enviar');
    aviso.remove();
    $('#entrada').value = '';
    mensajesActuales.push(d.mensaje);
    agregarBurbuja(d.mensaje);
    desplazarAbajo();
    const chat = chats.get(chatActual);
    if (chat) chat.ultimo = { de: yo.usuario, texto: d.mensaje.texto, fecha: d.mensaje.fecha, archivo: d.mensaje.archivo };
    renderizarLista();
  } catch (e) {
    aviso.remove();
    alert('No se pudo enviar el archivo: ' + e.message);
  }
}

// pide permiso de notificaciones en el primer clic del usuario
document.addEventListener('pointerdown', pedirPermisosNotificacion, { once: true });

/* ══════════════ Modal nuevo chat / grupo ══════════════ */
let modoGrupo = false;
const seleccionados = new Set();

$('#btn-nuevo-chat').addEventListener('click', abrirModal);
$('#modal-cancelar').addEventListener('click', cerrarModal);
$('#modal-accion').addEventListener('click', crearGrupo);

function abrirModal() {
  modoGrupo = false;
  seleccionados.clear();
  pintarModal();
  $('#modal-nuevo').classList.add('visible');
}

function cerrarModal() {
  $('#modal-nuevo').classList.remove('visible');
}

function pintarModal() {
  const cuerpo = $('#modal-cuerpo');
  cuerpo.innerHTML = '';
  if (modoGrupo) {
    const campo = document.createElement('div');
    campo.className = 'campo';
    campo.innerHTML = '<label>Nombre del grupo</label>';
    const input = document.createElement('input');
    input.id = 'nombre-grupo';
    input.placeholder = 'Ej: Enfermería piso 2';
    campo.appendChild(input);
    cuerpo.appendChild(campo);
    $('#modal-accion').style.display = '';
  } else {
    $('#modal-accion').style.display = 'none';
  }

  const lista = document.createElement('div');
  lista.className = 'lista-contactos';
  for (const u of usuarios.values()) {
    if (u.usuario === yo.usuario) continue;
    const fila = document.createElement('div');
    fila.className = 'fila';
    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.style.background = colorDe(u.usuario);
    avatar.textContent = inicial(u.nombre);
    const datos = document.createElement('div');
    datos.style.flex = '1';
    datos.textContent = u.nombre;
    const small = document.createElement('small');
    small.textContent = '@' + u.usuario + (enLineaSet.has(u.usuario) ? ' · en línea' : '');
    datos.appendChild(small);

    if (modoGrupo) {
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = seleccionados.has(u.usuario);
      check.addEventListener('change', () => {
        if (check.checked) seleccionados.add(u.usuario); else seleccionados.delete(u.usuario);
      });
      fila.append(avatar, datos, check);
    } else {
      fila.append(avatar, datos);
      fila.addEventListener('click', async () => {
        cerrarModal();
        try {
          const d = await api('/chats', { method: 'POST', body: JSON.stringify({ tipo: 'directo', con: u.usuario }) });
          chats.set(d.chat.id, d.chat);
          renderizarLista();
          abrirChat(d.chat.id);
        } catch (e) { alert(e.message); }
      });
    }
    lista.appendChild(fila);
  }
  cuerpo.appendChild(lista);

  if (!modoGrupo) {
    const pie = document.createElement('div');
    pie.style.cssText = 'margin-top:14px;text-align:center';
    const btn = document.createElement('button');
    btn.className = 'boton secundario';
    btn.textContent = '👥 Crear un grupo';
    btn.addEventListener('click', () => { modoGrupo = true; pintarModal(); });
    pie.appendChild(btn);
    cuerpo.appendChild(pie);
  }
}

async function crearGrupo() {
  const nombre = $('#nombre-grupo').value.trim();
  if (!nombre) { alert('Escriba un nombre para el grupo'); return; }
  if (seleccionados.size < 2) { alert('Seleccione al menos 2 integrantes'); return; }
  try {
    const d = await api('/chats', {
      method: 'POST',
      body: JSON.stringify({ tipo: 'grupo', nombre, miembros: [...seleccionados] })
    });
    chats.set(d.chat.id, d.chat);
    cerrarModal();
    renderizarLista();
    abrirChat(d.chat.id);
  } catch (e) { alert(e.message); }
}

/* ══════════════ Varios ══════════════ */
$('#buscador').addEventListener('input', renderizarLista);

$('#btn-volver').addEventListener('click', () => {
  $('#app').classList.remove('chat-abierto');
  chatActual = null;
});

$('#salir').addEventListener('click', async ev => {
  ev.preventDefault();
  try { await api('/logout', { method: 'POST' }); } catch { /* igual */ }
  localStorage.clear();
  location.href = '/login';
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { actualizarTitulo(); if (chatActual) marcarLeidos(chatActual); }
});

// reconexión periódica de la lista por si se pierde un evento
setInterval(() => { if (document.visibilityState === 'visible') refrescarChats().catch(() => {}); }, 30000);

iniciar();
