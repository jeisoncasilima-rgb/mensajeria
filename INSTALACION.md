# Instalación de la mensajería interna · Junior Salud

Mensajería tipo WhatsApp para el personal de la clínica. Funciona **solo con la
red local** (WiFi o cable de la clínica), **sin Internet** y sin instalar nada
en los otros equipos: todo se usa desde el navegador.

---

## 1. El montaje

```
                    ┌──────────────────────────────┐
                    │  COMPUTADOR DEL SERVIDOR     │
                    │  (recepción o cualquier PC   │
                    │   que quede siempre encendida)│
                    │                              │
   ┌───────────┐    │  Servidor de mensajería :8890 │
   │ PCs,      │    │                              │
   │ tablets y │◄──►│  Guarda el historial en      │
   │ celulares │WiFi│  servidor\datos.json          │
   └───────────┘    └──────────────────────────────┘
```

- El personal abre el navegador y escribe `http://IP-DEL-SERVIDOR:8890`.
- No se instala nada en los celulares ni en los demás PCs.
- Todo queda guardado en el computador del servidor, nunca sale de la clínica.

---

## 2. Lo que necesita

| Elemento | Detalle |
|---|---|
| Computador servidor | Windows 10/11, encendido en horario de atención |
| Node.js | Se instala una vez, desde [nodejs.org](https://nodejs.org) (versión **LTS**) |
| El resto del personal | Navegador (Chrome, Edge, Firefox) en PC, tablet o celular |

> Si ya instaló Node.js para el sistema de turnos, **no hace falta instalarlo de
> nuevo**: es el mismo.

**Recomendado:** asigne una **IP fija** al computador del servidor (igual que en
el paso 2 de la guía del sistema de turnos), para que la dirección no cambie.

---

## 3. Instalación paso a paso

### Paso 1 — Copiar el sistema al computador

Copie la carpeta `mensajeria` a una ruta fija y **fuera de OneDrive**, por ejemplo:

```
C:\Sistemas\mensajeria
```

### Paso 2 — Abrir el puerto en el firewall

Clic derecho en `servidor\abrir-puerto-firewall.bat` →
**"Ejecutar como administrador"**. Esto abre el puerto **8890** solo para la
red local (no para Internet).

### Paso 3 — Iniciar el servidor

Doble clic en `servidor\iniciar-servidor.bat`. Debe quedar una ventana negra
abierta mientras la clínica esté en horario. Si el servidor se detiene, se
reinicia solo.

### Paso 4 — Ver la dirección para el personal

Doble clic en `servidor\mostrar-direcciones.bat`. Aparecerá algo como:

```
http://192.168.1.20:8890
```

Esa es la dirección que debe circular entre el personal.

### Paso 5 — Ingresar

El sistema crea unos usuarios de ejemplo la primera vez:

| Usuario | Nombre | PIN | Rol |
|---|---|---|---|
| `admin` | Administrador | `1234` | Administrador |
| `recepcion` | Recepción | `1111` | Personal |
| `enfermeria` | Enfermería | `2222` | Personal |
| `medicina` | Medicina General | `3333` | Personal |

**Lo primero que debe hacer el administrador:** entrar a
`http://IP-DEL-SERVIDOR:8890/admin` con `admin / 1234`, cambiar el PIN del
administrador y crear el usuario real de cada persona (con su nombre y un PIN).

> Para cambiar el PIN del administrador: en la tabla "Personal registrado",
> escriba el PIN nuevo en la columna "Cambiar PIN" y pulse **Guardar**.

---

## 4. Uso diario

- **Ingresar:** usuario + PIN en la pantalla inicial.
- **Conversar:** seleccione una conversación de la lista o toque **＋** para
  escribir a una persona o crear un grupo.
- **Grupos:** toque **＋ → "Crear un grupo"**, escriba el nombre (ej.
  "Enfermería piso 2") y marque los integrantes.
- **Notificaciones:** suena un tono de aviso y el título de la pestaña muestra
  el número de mensajes pendientes. Además, si autoriza las notificaciones del
  navegador (lo pide la primera vez), aparece un aviso emergente aunque esté en
  otra ventana o aplicación.
- **Adjuntos:** toque 📎 para enviar imágenes (se ven dentro del chat) o
  documentos (PDF, Word, Excel, etc.) de hasta **10 MB**. Escriba un texto
  antes de elegir el archivo si quiere que vaya con un comentario.
- **Palomitas:** ✓ enviado · ✓✓ azul = leído por la otra persona.
- **En línea:** el punto verde del avatar indica quién está conectado.
- En el celular se puede usar "Agregar a pantalla de inicio" en Chrome para que
  quede como una app.

---

## 5. Respaldos y mantenimiento

| Qué | Dónde |
|---|---|
| Historial, usuarios y registro de adjuntos | `servidor\datos.json` |
| Archivos adjuntos (imágenes y documentos) | `servidor\archivos\` |
| Respaldo | Copie `datos.json` **y** la carpeta `archivos` a una memoria USB semanalmente |
| Borrar todo y empezar de nuevo | Cierre el servidor, elimine `datos.json` y `archivos`, y vuelva a iniciarlo |

No se permiten enviar archivos ejecutables (.exe, .bat, .cmd, etc.) como
medida de seguridad. El límite de 10 MB por archivo se puede ajustar en
`servidor.js` (busque `10 * 1048576`).

Para cambiar el puerto (si 8890 estuviera ocupado), edite la primera línea de
`iniciar-servidor.bat` agregando antes de `node`:

```
set PUERTO=8891
```

y abra también ese puerto en el firewall.

---

## 6. Limitaciones (importante)

- Es un sistema de mensajería **interna y simple**: los mensajes no van
  cifrados extremo a extremo. No lo use para enviar datos clínicos sensibles de
  pacientes; está pensado para coordinación del personal ("ya desocupé la
  consulta 3", "aviso: llegó el proveedor").
- Si el computador del servidor se apaga, la mensajería no funciona hasta que
  se encienda de nuevo (el historial no se pierde).
- Solo alcanza dentro de la red de la clínica: por diseño, **no** funciona
  desde casa ni por Internet.
