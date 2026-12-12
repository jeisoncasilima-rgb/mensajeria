# Mensajería interna · Junior Salud

Chat tipo WhatsApp para el personal de la clínica, que funciona **únicamente en
la red local**, sin Internet. Misma tecnología del sistema de turnos:
Node.js puro, sin dependencias, tiempo real por SSE.

## Estructura

```
mensajeria/
├── servidor/
│   ├── servidor.js                 ← servidor (API + SSE + archivos)
│   ├── datos.json                  ← usuarios, chats e historial (se crea solo)
│   ├── iniciar-servidor.bat        ← arranca y se reinicia solo
│   ├── abrir-puerto-firewall.bat   ← abre el puerto 8890 (ejecutar como admin)
│   └── mostrar-direcciones.bat     ← muestra la IP para el personal
├── web/
│   ├── login.html                  ← ingreso con usuario y PIN
│   ├── chat.html / chat.js         ← la aplicación de mensajería
│   ├── admin.html / admin.js       ← panel de administración
│   ├── estilo.css                  ← estilos compartidos
│   └── logo.png
├── INSTALACION.md                  ← guía paso a paso para montarlo en la clínica
└── README.md
```

## Funciones

- Chats **1 a 1** y **grupos** entre el personal.
- Tiempo real por la red local (SSE), sin Internet.
- **Adjuntos**: imágenes y archivos de hasta 10 MB (se guardan en
  `servidor/archivos/`; se rechazan ejecutables).
- Presencia (en línea / desconectado), insignias de no leídos, palomitas de
  enviado/leído, tono de aviso, notificaciones del navegador y contador en el
  título de la pestaña.
- Historial persistente en `datos.json` (últimos 5.000 mensajes).
- Panel de administración (`/admin`): crear usuarios, cambiar PIN, eliminar
  usuarios y ver los grupos.
- Interfaz responsive: PC, tablet y celular.

## Desarrollo

```
node servidor/servidor.js        # http://localhost:8890
```

Variable de entorno `PUERTO` para cambiar el puerto. La API vive bajo `/api/*`
y exige token (header `x-token`, o `?token=` para imágenes y SSE) salvo
`/api/login`. El streaming de eventos está en `GET /api/stream?token=...` con
eventos `mensaje`, `lectura`, `presencia`, `presencias`, `chat` y `perfil`.
Los adjuntos se suben con `POST /api/chats/{id}/archivos` (multipart, campo
`archivo` + `texto` opcional) y se descargan con
`GET /api/archivos/{id}[?descargar=1]`.

> Vea [INSTALACION.md](INSTALACION.md) para el montaje en la clínica y las
> limitaciones (privacidad, respaldos, alcance de red).
