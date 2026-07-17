# Practicas 11 y 12 - Modulo Administrativo de Gestion de Usuarios

Sistema de gestion de usuarios con principios de seguridad informatica y administracion de privilegios, desarrollado con Node.js, Express, PostgreSQL y bcrypt.

---

## Requisitos

- **Node.js** v18+ (probado con v24)
- **PostgreSQL** 17 (o superior)
- **npm** v9+

---

## Instalacion y ejecucion

### 1. Configurar credenciales de PostgreSQL

Copiar el archivo `.env.example` a `.env` y editar con las credenciales de tu PostgreSQL:

```bash
cp .env.example .env
```

Editar el archivo `.env` con las credenciales de tu PostgreSQL:

```
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=tu_contraseña
DB_NAME=gestion_usuarios
PORT=3000
SESSION_SECRET=clave-secreta-cambiar-en-produccion-2026
SESSION_MAX_AGE_MINUTES=30
MAX_LOGIN_ATTEMPTS=5
LOCKOUT_MINUTES=15
```

### 2. Instalar dependencias

```bash
npm install
```

### 3. Inicializar la base de datos

```bash
npm run db:init
```

Esto crea la base de datos `gestion_usuarios`, las tablas y dos usuarios de prueba:

| Usuario    | Contrasena    | Rol            |
|------------|---------------|----------------|
| `admin`    | `Admin123!`   | administrador  |
| `empleado1`| `Usuario123!` | usuario        |

### 4. Iniciar el servidor

```bash
npm start
```

Abrir en el navegador: **http://localhost:3000/login**

---

## Estructura del proyecto

```
practica 11 y 12/
├── package.json          # Dependencias y scripts
├── .env.example          # Plantilla de configuracion (copiar a .env)
├── .gitignore
├── server.js             # Servidor Express con todas las rutas y seguridad
├── database/
│   └── init.sql          # Esquema de base de datos (tablas y datos iniciales)
├── scripts/
│   └── init-db.js        # Script de inicializacion de BD (crea BD, tablas y usuarios)
├── public/
│   ├── login.html        # Pagina de inicio de sesion
│   ├── dashboard.html    # Panel principal (SPA con vistas)
│   ├── css/
│   │   └── styles.css    # Estilos de la aplicacion
│   └── js/
│       ├── login.js      # Logica del login
│       └── app.js        # Logica del dashboard (usuarios, roles, bitacora, perfil, actividades)
└── README.md             # Este archivo
```

---

## Base de datos

### Tablas

| Tabla              | Descripcion                                          |
|--------------------|------------------------------------------------------|
| `roles`            | Roles del sistema (administrador, usuario)           |
| `permisos`         | Permisos disponibles (gestionar_usuarios, etc.)      |
| `roles_permisos`   | Relacion muchos a muchos entre roles y permisos      |
| `usuarios`         | Cuentas de usuarios con contraseña cifrada (bcrypt)  |
| `bitacora`         | Registro de auditoria (login, logout, cambios, etc.) |
| `actividades`      | Lista de actividades de usuarios (modulo extra)      |
| `session`          | Almacen de sesiones (creada automaticamente)         |

### Esquema SQL

Ver archivo `database/init.sql`.

---

## Manual de Usuario

### Acceso al sistema

1. Abrir **http://localhost:3000/login** en el navegador
2. Ingresar usuario y contrasena
3. Presionar **Iniciar Sesion**

### Rol Administrador

Puede acceder a todas las secciones del menu lateral:

#### Usuarios
- **Crear usuario**: Boton "+ Nuevo Usuario" -> llenar formulario -> Guardar
- **Editar usuario**: Boton "Editar" en la fila del usuario
- **Cambiar contrasena**: Boton "Contrasena" en la fila del usuario
- **Activar/Desactivar**: Boton "Activar" o "Desactivar" (eliminacion logica)
- **Eliminar**: Boton "Eliminar" (desactiva la cuenta)

#### Roles y Permisos
- Visualizar los roles y sus permisos asociados (chips azules)
- Hacer clic en "Modificar permisos" para expandir la lista
- Marcar/desmarcar los checkboxes para asignar o quitar permisos
- Los cambios se guardan automaticamente al marcar/desmarcar

#### Bitacora
- Muestra los ultimos 200 registros de auditoria
- Cada registro incluye: usuario, accion, IP, fecha, hora y detalle
- Boton "Actualizar" para recargar la lista

### Rol Usuario (normal)

Solo puede acceder a:

#### Mi Perfil
- Editar nombre y email
- Cambiar su propia contrasena (debe ingresar la actual)

#### Inicio
- Ver estadisticas basicas del sistema

#### Actividades
- Ver todas las actividades del sistema (de todos los usuarios)
- Crear actividades propias (titulo + descripcion opcional)
- Eliminar unicamente las actividades propias (boton "Eliminar")
- Las actividades de otros usuarios muestran "Solo el autor" en lugar del boton eliminar

---

## Manual Tecnico

### Stack tecnologico

| Componente      | Tecnologia              |
|-----------------|-------------------------|
| Backend         | Node.js + Express 4     |
| Base de datos   | PostgreSQL 17           |
| Cifrado         | bcrypt (hash contrasenas)|
| Sesiones        | express-session + connect-pg-simple |
| Frontend        | HTML5, CSS3, JavaScript vanilla |
| Variables env   | dotenv                  |

### Controles de seguridad implementados

| # | Control                    | Implementacion                                                                 |
|---|----------------------------|--------------------------------------------------------------------------------|
| 1 | **Contrasenas cifradas**   | bcrypt con salt rounds=10. Nunca se almacena texto plano.                      |
| 2 | **Validacion de formularios** | Server-side: campos obligatorios, email valido, username min 3 caracteres.   |
| 3 | **Proteccion CSRF**        | Token CSRF por sesion (crypto.randomBytes). Validado en POST/PUT/DELETE.       |
| 4 | **Expiracion de sesion**   | Cookie maxAge=30 min (configurable). Sesiones almacenadas en PostgreSQL.       |
| 5 | **Bloqueo temporal**       | Tras 5 intentos fallidos, la cuenta se bloquea 15 min (configurable).          |
| 6 | **Politica de contrasena** | Min 8 chars, 1 mayuscula, 1 minuscula, 1 numero, 1 caracter especial.          |

### Endpoints de la API

| Metodo | Ruta                          | Descripcion                        | Permiso              |
|--------|-------------------------------|------------------------------------|----------------------|
| POST   | `/login`                      | Iniciar sesion                     | Publico              |
| POST   | `/logout`                     | Cerrar sesion                      | Autenticado          |
| GET    | `/api/csrf-token`             | Obtener token CSRF                 | Publico              |
| GET    | `/api/me`                     | Info del usuario actual            | Autenticado          |
| GET    | `/api/perfil`                 | Obtener perfil propio              | Autenticado          |
| PUT    | `/api/perfil`                 | Editar perfil propio               | Autenticado          |
| PUT    | `/api/perfil/password`        | Cambiar propia contrasena          | Autenticado          |
| GET    | `/api/usuarios`               | Listar usuarios                    | gestionar_usuarios   |
| POST   | `/api/usuarios`               | Crear usuario                      | gestionar_usuarios   |
| PUT    | `/api/usuarios/:id`           | Editar usuario                     | gestionar_usuarios   |
| PUT    | `/api/usuarios/:id/password`  | Cambiar contrasena de usuario      | gestionar_usuarios   |
| PUT    | `/api/usuarios/:id/estado`    | Activar/desactivar                 | gestionar_usuarios   |
| DELETE | `/api/usuarios/:id`           | Eliminacion logica                 | gestionar_usuarios   |
| PUT    | `/api/usuarios/:id/rol`       | Asignar rol                        | gestionar_roles      |
| GET    | `/api/roles`                  | Listar roles y permisos            | gestionar_roles      |
| PUT    | `/api/roles/:id/permisos`     | Modificar permisos de un rol       | gestionar_roles      |
| GET    | `/api/bitacora`               | Consultar bitacora                 | ver_bitacora         |
| GET    | `/api/actividades`            | Listar todas las actividades       | Autenticado          |
| POST   | `/api/actividades`            | Crear actividad propia             | Autenticado          |
| DELETE | `/api/actividades/:id`        | Eliminar actividad propia          | Autenticado          |

### Eventos registrados en bitacora

| Accion              | Cuando se registra                         |
|---------------------|--------------------------------------------|
| `login_exitoso`     | Inicio de sesion correcto                  |
| `login_fallido`     | Credenciales incorrectas                   |
| `login_bloqueado`   | Cuenta bloqueada por intentos              |
| `logout`            | Cierre de sesion                           |
| `alta_usuario`      | Creacion de nuevo usuario                  |
| `edicion_usuario`   | Edicion de datos de usuario                |
| `cambio_password`   | Cambio de contrasena (propio o por admin)  |
| `activacion_usuario`| Activacion de cuenta                       |
| `desactivacion_usuario` | Desactivacion de cuenta               |
| `eliminacion_usuario` | Eliminacion logica                       |
| `cambio_rol`        | Cambio de rol de un usuario                |
| `cambio_permisos`   | Modificacion de permisos de un rol         |
| `edicion_perfil`    | Usuario edita su propio perfil             |

### Scripts npm

| Comando          | Descripcion                              |
|------------------|------------------------------------------|
| `npm start`      | Inicia el servidor en produccion         |
| `npm run dev`    | Inicia con auto-reload (node --watch)    |
| `npm run db:init`| Crea la BD, tablas y usuarios de prueba  |
