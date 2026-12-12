/* ══════════════════════════════════════════════════════════════════
   Panel de administración · Mensajería interna Junior Salud
   ══════════════════════════════════════════════════════════════════ */
'use strict';

const $ = s => document.querySelector(s);
const TOKEN = localStorage.getItem('msj_token');
if (!TOKEN) location.href = '/login';

const COLORES = ['#2e7d6f', '#b0563a', '#5b6bbf', '#8a5bb0', '#3a7db0', '#a05a3a', '#4a8a3a', '#a03a6b'];
let perfil = null;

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

function aviso(mensaje, esError) {
  const el = $(esError ? '#error' : '#ok');
  const otro = $(esError ? '#ok' : '#error');
  otro.classList.remove('visible');
  el.textContent = mensaje;
  el.classList.add('visible');
  setTimeout(() => el.classList.remove('visible'), 4000);
}

/* ══════════════ Usuarios ══════════════ */
async function cargarUsuarios() {
  const d = await api('/usuarios');
  if (!d.soyAdmin) {
    document.getElementById('admin-contenido').innerHTML =
      '<div class="seccion-admin"><h2>⛔ Acceso restringido</h2>' +
      '<p>Su usuario no tiene permisos de administrador.</p></div>';
    return;
  }
  const tbody = $('#tabla-usuarios');
  tbody.innerHTML = '';
  for (const u of d.usuarios) {
    const tr = document.createElement('tr');

    const tdU = document.createElement('td');
    const av = document.createElement('span');
    av.className = 'avatar';
    av.style.background = COLORES[u.color % COLORES.length];
    av.textContent = (u.nombre || '?').charAt(0).toUpperCase();
    tdU.appendChild(av);
    tdU.appendChild(document.createTextNode('@' + u.usuario));

    const tdN = document.createElement('td');
    tdN.textContent = u.nombre;

    const tdR = document.createElement('td');
    tdR.textContent = u.rol === 'admin' ? 'Administrador' : 'Personal';

    const tdPin = document.createElement('td');
    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'numeric';
    input.placeholder = 'nuevo PIN';
    input.style.cssText = 'width:110px;padding:6px 8px;border:1.5px solid var(--borde);border-radius:6px';
    const btnPin = document.createElement('button');
    btnPin.className = 'boton chico secundario';
    btnPin.textContent = 'Guardar';
    btnPin.style.marginLeft = '6px';
    btnPin.addEventListener('click', async () => {
      try {
        await api('/admin/usuarios/' + encodeURIComponent(u.usuario), {
          method: 'POST', body: JSON.stringify({ pin: input.value })
        });
        input.value = '';
        aviso('PIN de @' + u.usuario + ' actualizado');
      } catch (e) { aviso(e.message, true); }
    });
    tdPin.append(input, btnPin);

    const tdDel = document.createElement('td');
    if (u.usuario !== perfil.usuario) {
      const btnDel = document.createElement('button');
      btnDel.className = 'boton chico peligro';
      btnDel.textContent = 'Eliminar';
      btnDel.addEventListener('click', async () => {
        if (!confirm('¿Eliminar a @' + u.usuario + ' y sus conversaciones?')) return;
        try {
          await api('/admin/usuarios/' + encodeURIComponent(u.usuario), { method: 'DELETE' });
          aviso('Usuario eliminado');
          cargarUsuarios();
          cargarGrupos();
        } catch (e) { aviso(e.message, true); }
      });
      tdDel.appendChild(btnDel);
    }

    tr.append(tdU, tdN, tdR, tdPin, tdDel);
    tbody.appendChild(tr);
  }
}

$('#btn-crear-usuario').addEventListener('click', async () => {
  try {
    await api('/admin/usuarios', {
      method: 'POST',
      body: JSON.stringify({
        usuario: $('#n-usuario').value,
        nombre: $('#n-nombre').value,
        pin: $('#n-pin').value,
        rol: $('#n-rol').value
      })
    });
    aviso('Usuario creado. Ya puede ingresar con su PIN.');
    ['n-usuario', 'n-nombre', 'n-pin'].forEach(id => $('#' + id).value = '');
    cargarUsuarios();
  } catch (e) { aviso(e.message, true); }
});

/* ══════════════ Grupos ══════════════ */
async function cargarGrupos() {
  const [u, c] = await Promise.all([api('/usuarios'), api('/chats')]);
  const nombres = new Map(u.usuarios.map(x => [x.usuario, x.nombre]));
  const cont = $('#lista-grupos');
  cont.innerHTML = '';
  const grupos = c.chats.filter(ch => ch.tipo === 'grupo');
  if (grupos.length === 0) {
    cont.innerHTML = '<p style="color:var(--texto-suave);font-size:14px">Todavía no hay grupos.</p>';
    return;
  }
  for (const g of grupos) {
    const div = document.createElement('div');
    div.style.cssText = 'display:flex;align-items:center;gap:10px;font-size:14.5px';
    const punto = document.createElement('span');
    punto.style.cssText = 'width:10px;height:10px;border-radius:50%;background:#5b6bbf;flex:none';
    const txt = document.createElement('span');
    txt.style.flex = '1';
    txt.textContent = g.nombre + '  ·  ' + g.miembros.map(m => nombres.get(m) || m).join(', ');
    div.append(punto, txt);
    cont.appendChild(div);
  }
}

/* ══════════════ Inicio ══════════════ */
(async function iniciar() {
  try {
    const p = await api('/perfil');
    perfil = p.perfil;
    $('#barra-perfil').textContent = '@' + perfil.usuario + ' · ' + perfil.nombre;
    await cargarUsuarios();
    await cargarGrupos();
  } catch { /* la api ya redirige si la sesión murió */ }
})();
