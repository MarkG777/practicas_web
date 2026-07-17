require('dotenv').config();

const express = require('express');
const session = require('express-session');
const pgSession = require('connect-pg-simple')(session);
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const path = require('path');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 3000;

// ============================================================
//  Pool de conexion PostgreSQL
// ============================================================
const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432'),
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres123',
  database: process.env.DB_NAME || 'gestion_usuarios',
});

// ============================================================
//  Configuracion de sesiones (expiracion + store en PostgreSQL)
// ============================================================
const SESSION_MAX_AGE = parseInt(process.env.SESSION_MAX_AGE_MINUTES || '30') * 60 * 1000;

app.use(session({
  store: new pgSession({
    pool,
    tableName: 'session',
    createTableIfMissing: true,
  }),
  secret: process.env.SESSION_SECRET || 'clave-secreta-cambiar',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    maxAge: SESSION_MAX_AGE,
    sameSite: 'strict',
  },
  name: 'sid',
}));

// ============================================================
//  Middlewares globales
// ============================================================
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Middleware: obtener IP del cliente
function getClientIP(req) {
  return req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
}

// Middleware: registrar en bitacora
async function logAction(req, accion, detalle = '') {
  const userId = req.session.user ? req.session.user.id : null;
  const username = req.session.user ? req.session.user.username : 'anonimo';
  try {
    await pool.query(
      `INSERT INTO bitacora (usuario_id, username, accion, ip, detalle)
       VALUES ($1, $2, $3, $4, $5)`,
      [userId, username, accion, getClientIP(req), detalle]
    );
  } catch (e) {
    console.error('Error al registrar en bitacora:', e.message);
  }
}

// Middleware: requiere autenticacion
function requireAuth(req, res, next) {
  if (!req.session.user) {
    return res.redirect('/login');
  }
  next();
}

// Middleware: requiere permiso especifico
function requirePermission(permiso) {
  return async (req, res, next) => {
    if (!req.session.user) return res.redirect('/login');
    try {
      const result = await pool.query(`
        SELECT 1 FROM roles_permisos rp
        JOIN permisos p ON p.id = rp.permiso_id
        WHERE rp.rol_id = $1 AND p.nombre = $2
      `, [req.session.user.rol_id, permiso]);

      if (result.rowCount === 0) {
        return res.status(403).send('Acceso denegado. No tiene el permiso necesario.');
      }
      next();
    } catch (e) {
      console.error(e);
      res.status(500).send('Error de autorizacion');
    }
  };
}

// Middleware: generar token CSRF
function generateCSRFToken() {
  return crypto.randomBytes(32).toString('hex');
}

app.use((req, res, next) => {
  if (req.session && !req.session.csrfToken) {
    req.session.csrfToken = generateCSRFToken();
  }
  res.locals.csrfToken = req.session.csrfToken;
  next();
});

// Middleware: validar CSRF en POST/PUT/DELETE
function validateCSRF(req, res, next) {
  if (['POST', 'PUT', 'DELETE'].includes(req.method)) {
    const token = req.body._csrf || req.headers['x-csrf-token'];
    if (!token || token !== req.session.csrfToken) {
      return res.status(403).send('Token CSRF invalido. Posible ataque detectado.');
    }
  }
  next();
}

// ============================================================
//  Politica de contrasena segura
// ============================================================
function validatePassword(password) {
  const errors = [];
  if (password.length < 8) errors.push('minimo 8 caracteres');
  if (!/[A-Z]/.test(password)) errors.push('al menos una mayuscula');
  if (!/[a-z]/.test(password)) errors.push('al menos una minuscula');
  if (!/[0-9]/.test(password)) errors.push('al menos un numero');
  if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password))
    errors.push('al menos un caracter especial (!@#$...)');
  return errors;
}

// ============================================================
//  RUTAS PUBLICAS
// ============================================================

// --- Login (GET) ---
app.get('/login', (req, res) => {
  if (req.session.user) return res.redirect('/dashboard');
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

// --- Login (POST) ---
app.post('/login', validateCSRF, async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ error: 'Usuario y contraseña son obligatorios' });
  }

  try {
    const result = await pool.query('SELECT * FROM usuarios WHERE username = $1', [username]);

    if (result.rowCount === 0) {
      await logAction(req, 'login_fallido', `Usuario inexistente: ${username}`);
      return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
    }

    const user = result.rows[0];

    // Verificar bloqueo temporal
    if (user.bloqueado_hasta && new Date(user.bloqueado_hasta) > new Date()) {
      const minutos = Math.ceil((new Date(user.bloqueado_hasta) - new Date()) / 60000);
      await logAction(req, 'login_bloqueado', `Usuario bloqueado por ${minutos} min mas`);
      return res.status(423).json({ error: `Cuenta bloqueada. Intente en ${minutos} minutos.` });
    }

    // Verificar contraseña
    const match = await bcrypt.compare(password, user.password_hash);

    if (!match) {
      const intentos = user.intentos_fallidos + 1;
      const maxIntentos = parseInt(process.env.MAX_LOGIN_ATTEMPTS || '5');
      const lockoutMin = parseInt(process.env.LOCKOUT_MINUTES || '15');

      if (intentos >= maxIntentos) {
        await pool.query(
          'UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = CURRENT_TIMESTAMP + INTERVAL \'$1 minutes\' WHERE id = $2',
          [lockoutMin, user.id]
        );
        await logAction(req, 'login_bloqueado', `Bloqueado tras ${intentos} intentos fallidos`);
        return res.status(423).json({ error: `Cuenta bloqueada por ${lockoutMin} minutos tras ${maxIntentos} intentos fallidos.` });
      } else {
        await pool.query('UPDATE usuarios SET intentos_fallidos = $1 WHERE id = $2', [intentos, user.id]);
        await logAction(req, 'login_fallido', `Intento ${intentos}/${maxIntentos}`);
        return res.status(401).json({ error: `Usuario o contraseña incorrectos. Intentos restantes: ${maxIntentos - intentos}` });
      }
    }

    // Verificar cuenta activa
    if (!user.activo) {
      await logAction(req, 'login_fallido', 'Cuenta desactivada');
      return res.status(403).json({ error: 'Su cuenta esta desactivada. Contacte al administrador.' });
    }

    // Login exitoso: resetear intentos, guardar en sesion
    await pool.query('UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = $1', [user.id]);

    req.session.user = {
      id: user.id,
      username: user.username,
      nombre: user.nombre,
      email: user.email,
      rol_id: user.rol_id,
    };

    // Cargar nombre del rol
    const rolRes = await pool.query('SELECT nombre FROM roles WHERE id = $1', [user.rol_id]);
    req.session.user.rol = rolRes.rows[0].nombre;

    // Cargar permisos
    const permRes = await pool.query(`
      SELECT p.nombre FROM roles_permisos rp
      JOIN permisos p ON p.id = rp.permiso_id
      WHERE rp.rol_id = $1
    `, [user.rol_id]);
    req.session.user.permisos = permRes.rows.map(r => r.nombre);

    await logAction(req, 'login_exitoso', `Inicio de sesion correcto`);

    res.json({ success: true, redirect: '/dashboard' });
  } catch (e) {
    console.error('Error en login:', e);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// --- Logout ---
app.post('/logout', validateCSRF, async (req, res) => {
  await logAction(req, 'logout', 'Cierre de sesion');
  req.session.destroy(() => {
    res.clearCookie('sid');
    res.json({ success: true, redirect: '/login' });
  });
});

// --- Obtener token CSRF para formularios ---
app.get('/api/csrf-token', (req, res) => {
  res.json({ token: req.session.csrfToken || '' });
});

// --- Obtener usuario actual (para frontend) ---
app.get('/api/me', (req, res) => {
  if (!req.session.user) return res.status(401).json({ error: 'No autenticado' });
  res.json(req.session.user);
});

// ============================================================
//  RUTAS PROTEGIDAS - DASHBOARD
// ============================================================
app.get('/dashboard', requireAuth, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});

app.get('/', requireAuth, (req, res) => {
  res.redirect('/dashboard');
});

// ============================================================
//  PARTE 1: ADMINISTRACION DE USUARIOS
// ============================================================

// Listar usuarios
app.get('/api/usuarios', requireAuth, requirePermission('gestionar_usuarios'), async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT u.id, u.username, u.nombre, u.email, u.activo,
             u.intentos_fallidos, u.bloqueado_hasta, u.creado_en,
             r.nombre AS rol
      FROM usuarios u
      JOIN roles r ON r.id = u.rol_id
      ORDER BY u.id
    `);
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: 'Error al obtener usuarios' });
  }
});

// Crear usuario (alta)
app.post('/api/usuarios', requireAuth, requirePermission('gestionar_usuarios'), validateCSRF, async (req, res) => {
  const { username, password, nombre, email, rol_id } = req.body;

  // Validacion de formulario
  if (!username || !password || !nombre || !email || !rol_id) {
    return res.status(400).json({ error: 'Todos los campos son obligatorios' });
  }
  if (username.length < 3) {
    return res.status(400).json({ error: 'El usuario debe tener al menos 3 caracteres' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Email no valido' });
  }

  // Politica de contrasena
  const pwdErrors = validatePassword(password);
  if (pwdErrors.length > 0) {
    return res.status(400).json({ error: 'La contraseña debe tener: ' + pwdErrors.join(', ') });
  }

  try {
    // Verificar username unico
    const exists = await pool.query('SELECT 1 FROM usuarios WHERE username = $1', [username]);
    if (exists.rowCount > 0) {
      return res.status(409).json({ error: 'El nombre de usuario ya existe' });
    }

    const hash = await bcrypt.hash(password, 10);
    const result = await pool.query(`
      INSERT INTO usuarios (username, password_hash, nombre, email, rol_id)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id, username, nombre, email, activo
    `, [username, hash, nombre, email, rol_id]);

    await logAction(req, 'alta_usuario', `Usuario creado: ${username}`);
    res.json({ success: true, usuario: result.rows[0] });
  } catch (e) {
    if (e.code === '23505') {
      return res.status(409).json({ error: 'El usuario o email ya existe' });
    }
    res.status(500).json({ error: 'Error al crear usuario' });
  }
});

// Editar usuario
app.put('/api/usuarios/:id', requireAuth, requirePermission('gestionar_usuarios'), validateCSRF, async (req, res) => {
  const { id } = req.params;
  const { nombre, email, rol_id } = req.body;

  if (!nombre || !email || !rol_id) {
    return res.status(400).json({ error: 'Nombre, email y rol son obligatorios' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Email no valido' });
  }

  try {
    const result = await pool.query(`
      UPDATE usuarios SET nombre = $1, email = $2, rol_id = $3, actualizado_en = CURRENT_TIMESTAMP
      WHERE id = $4 RETURNING username
    `, [nombre, email, rol_id, id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    await logAction(req, 'edicion_usuario', `Usuario editado: ${result.rows[0].username}`);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: 'Error al editar usuario' });
  }
});

// Cambiar contrasena de un usuario (admin)
app.put('/api/usuarios/:id/password', requireAuth, requirePermission('gestionar_usuarios'), validateCSRF, async (req, res) => {
  const { id } = req.params;
  const { password } = req.body;

  const pwdErrors = validatePassword(password);
  if (pwdErrors.length > 0) {
    return res.status(400).json({ error: 'La contraseña debe tener: ' + pwdErrors.join(', ') });
  }

  try {
    const hash = await bcrypt.hash(password, 10);
    const result = await pool.query('UPDATE usuarios SET password_hash = $1 WHERE id = $2 RETURNING username', [hash, id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    await logAction(req, 'cambio_password', `Admin cambio contraseña de: ${result.rows[0].username}`);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: 'Error al cambiar contraseña' });
  }
});

// Activar/desactivar usuario (eliminacion logica)
app.put('/api/usuarios/:id/estado', requireAuth, requirePermission('gestionar_usuarios'), validateCSRF, async (req, res) => {
  const { id } = req.params;
  const activo = req.body.activo === true || req.body.activo === 'true';

  try {
    const result = await pool.query('UPDATE usuarios SET activo = $1 WHERE id = $2 RETURNING username, activo', [activo, id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    const accion = activo ? 'activacion_usuario' : 'desactivacion_usuario';
    await logAction(req, accion, `Usuario ${activo ? 'activado' : 'desactivado'}: ${result.rows[0].username}`);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: 'Error al cambiar estado' });
  }
});

// Eliminacion logica (desactivar)
app.delete('/api/usuarios/:id', requireAuth, requirePermission('gestionar_usuarios'), validateCSRF, async (req, res) => {
  const { id } = req.params;

  // No permitir eliminar el propio admin
  if (parseInt(id) === req.session.user.id) {
    return res.status(400).json({ error: 'No puede eliminar su propia cuenta' });
  }

  try {
    const result = await pool.query('UPDATE usuarios SET activo = FALSE WHERE id = $1 RETURNING username', [id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    await logAction(req, 'eliminacion_usuario', `Eliminacion logica: ${result.rows[0].username}`);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: 'Error al eliminar usuario' });
  }
});

// ============================================================
//  PARTE 2: GESTION DE ROLES Y PERMISOS
// ============================================================

// Listar roles
app.get('/api/roles', requireAuth, requirePermission('gestionar_roles'), async (req, res) => {
  try {
    const roles = await pool.query('SELECT * FROM roles ORDER BY id');
    const permisos = await pool.query(`
      SELECT rp.rol_id, p.id AS permiso_id, p.nombre, p.descripcion
      FROM roles_permisos rp
      JOIN permisos p ON p.id = rp.permiso_id
      ORDER BY p.id
    `);

    const todosPermisos = await pool.query('SELECT * FROM permisos ORDER BY id');

    const rolesConPermisos = roles.rows.map(rol => ({
      ...rol,
      permisos: permisos.rows.filter(p => p.rol_id === rol.id).map(p => ({
        id: p.permiso_id, nombre: p.nombre, descripcion: p.descripcion
      }))
    }));

    res.json({ roles: rolesConPermisos, todosPermisos: todosPermisos.rows });
  } catch (e) {
    res.status(500).json({ error: 'Error al obtener roles' });
  }
});

// Asignar rol a usuario
app.put('/api/usuarios/:id/rol', requireAuth, requirePermission('gestionar_roles'), validateCSRF, async (req, res) => {
  const { id } = req.params;
  const { rol_id } = req.body;

  try {
    const oldUser = await pool.query('SELECT username, rol_id FROM usuarios WHERE id = $1', [id]);
    if (oldUser.rowCount === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    const oldRol = await pool.query('SELECT nombre FROM roles WHERE id = $1', [oldUser.rows[0].rol_id]);
    const newRol = await pool.query('SELECT nombre FROM roles WHERE id = $1', [rol_id]);

    await pool.query('UPDATE usuarios SET rol_id = $1, actualizado_en = CURRENT_TIMESTAMP WHERE id = $2', [rol_id, id]);

    await logAction(req, 'cambio_rol',
      `Usuario ${oldUser.rows[0].username}: rol cambiado de ${oldRol.rows[0].nombre} a ${newRol.rows[0].nombre}`);

    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: 'Error al asignar rol' });
  }
});

// Modificar permisos de un rol
app.put('/api/roles/:id/permisos', requireAuth, requirePermission('gestionar_roles'), validateCSRF, async (req, res) => {
  const { id } = req.params;
  let { permisos } = req.body;

  // Parsear si llega como string JSON (desde URL-encoded)
  if (typeof permisos === 'string') {
    try { permisos = JSON.parse(permisos); } catch { permisos = []; }
  }

  try {
    await pool.query('DELETE FROM roles_permisos WHERE rol_id = $1', [id]);

    if (Array.isArray(permisos) && permisos.length > 0) {
      const values = permisos.map((pid, i) => `($1, $${i + 2})`).join(', ');
      await pool.query(`INSERT INTO roles_permisos (rol_id, permiso_id) VALUES ${values}`, [id, ...permisos]);
    }

    const rolRes = await pool.query('SELECT nombre FROM roles WHERE id = $1', [id]);
    await logAction(req, 'cambio_permisos', `Permisos modificados para rol: ${rolRes.rows[0].nombre}`);

    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: 'Error al modificar permisos' });
  }
});

// ============================================================
//  PARTE 3: AUDITORIA - BITACORA
// ============================================================

app.get('/api/bitacora', requireAuth, requirePermission('ver_bitacora'), async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, username, accion, ip, fecha, hora, detalle
      FROM bitacora
      ORDER BY id DESC
      LIMIT 200
    `);
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: 'Error al obtener bitacora' });
  }
});

// ============================================================
//  PERFIL DE USUARIO (usuarios normales)
// ============================================================

// Obtener perfil
app.get('/api/perfil', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT u.id, u.username, u.nombre, u.email, r.nombre AS rol
      FROM usuarios u JOIN roles r ON r.id = u.rol_id
      WHERE u.id = $1
    `, [req.session.user.id]);
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: 'Error al obtener perfil' });
  }
});

// Editar perfil
app.put('/api/perfil', requireAuth, validateCSRF, async (req, res) => {
  const { nombre, email } = req.body;

  if (!nombre || !email) {
    return res.status(400).json({ error: 'Nombre y email son obligatorios' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Email no valido' });
  }

  try {
    await pool.query('UPDATE usuarios SET nombre = $1, email = $2, actualizado_en = CURRENT_TIMESTAMP WHERE id = $3',
      [nombre, email, req.session.user.id]);

    req.session.user.nombre = nombre;
    req.session.user.email = email;

    await logAction(req, 'edicion_perfil', 'Usuario edito su perfil');
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: 'Error al editar perfil' });
  }
});

// Cambiar propia contrasena
app.put('/api/perfil/password', requireAuth, validateCSRF, async (req, res) => {
  const { actual, nueva } = req.body;

  if (!actual || !nueva) {
    return res.status(400).json({ error: 'Contraseña actual y nueva son obligatorias' });
  }

  const pwdErrors = validatePassword(nueva);
  if (pwdErrors.length > 0) {
    return res.status(400).json({ error: 'La contraseña debe tener: ' + pwdErrors.join(', ') });
  }

  try {
    const result = await pool.query('SELECT password_hash FROM usuarios WHERE id = $1', [req.session.user.id]);
    const match = await bcrypt.compare(actual, result.rows[0].password_hash);

    if (!match) {
      return res.status(401).json({ error: 'La contraseña actual es incorrecta' });
    }

    const hash = await bcrypt.hash(nueva, 10);
    await pool.query('UPDATE usuarios SET password_hash = $1 WHERE id = $2', [hash, req.session.user.id]);

    await logAction(req, 'cambio_password', 'Usuario cambio su propia contraseña');
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: 'Error al cambiar contraseña' });
  }
});

// ============================================================
//  ACTIVIDADES (todos los usuarios)
// ============================================================

// Listar todas las actividades (admin ve todas, usuario ve todas tambien)
app.get('/api/actividades', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT a.id, a.titulo, a.descripcion, a.creada_en,
             u.username, u.nombre, a.usuario_id
      FROM actividades a
      JOIN usuarios u ON u.id = a.usuario_id
      ORDER BY a.id DESC
    `);
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: 'Error al obtener actividades' });
  }
});

// Crear actividad (cualquier usuario autenticado)
app.post('/api/actividades', requireAuth, validateCSRF, async (req, res) => {
  const { titulo, descripcion } = req.body;

  if (!titulo || titulo.trim().length < 3) {
    return res.status(400).json({ error: 'El titulo es obligatorio (minimo 3 caracteres)' });
  }

  try {
    const result = await pool.query(`
      INSERT INTO actividades (usuario_id, titulo, descripcion)
      VALUES ($1, $2, $3)
      RETURNING id, titulo, descripcion, creada_en
    `, [req.session.user.id, titulo.trim(), (descripcion || '').trim()]);

    res.json({ success: true, actividad: result.rows[0] });
  } catch (e) {
    res.status(500).json({ error: 'Error al crear actividad' });
  }
});

// Eliminar actividad (solo el dueno puede borrar la suya)
app.delete('/api/actividades/:id', requireAuth, validateCSRF, async (req, res) => {
  const { id } = req.params;

  try {
    const result = await pool.query(
      'DELETE FROM actividades WHERE id = $1 AND usuario_id = $2 RETURNING id',
      [id, req.session.user.id]
    );

    if (result.rowCount === 0) {
      return res.status(403).json({ error: 'No puede eliminar una actividad que no le pertenece' });
    }

    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: 'Error al eliminar actividad' });
  }
});

// ============================================================
//  INICIO DEL SERVIDOR
// ============================================================
app.listen(PORT, () => {
  console.log(`\n========================================`);
  console.log(`  Gestion de Usuarios - Practicas 11-12`);
  console.log(`  Servidor: http://localhost:${PORT}`);
  console.log(`  Login:    http://localhost:${PORT}/login`);
  console.log(`  Admin:    admin / Admin123!`);
  console.log(`  Usuario:  empleado1 / Usuario123!`);
  console.log(`========================================\n`);
});
