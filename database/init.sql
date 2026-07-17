-- ============================================================
--  Gestion de Usuarios - Practicas 11 y 12
--  Esquema de base de datos PostgreSQL
-- ============================================================

-- Tabla: roles
CREATE TABLE IF NOT EXISTS roles (
    id          SERIAL PRIMARY KEY,
    nombre      VARCHAR(50) UNIQUE NOT NULL,
    descripcion VARCHAR(200)
);

-- Tabla: permisos
CREATE TABLE IF NOT EXISTS permisos (
    id          SERIAL PRIMARY KEY,
    nombre      VARCHAR(50) UNIQUE NOT NULL,
    descripcion VARCHAR(200)
);

-- Tabla: roles_permisos (relacion muchos a muchos)
CREATE TABLE IF NOT EXISTS roles_permisos (
    rol_id      INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    permiso_id  INTEGER NOT NULL REFERENCES permisos(id) ON DELETE CASCADE,
    PRIMARY KEY (rol_id, permiso_id)
);

-- Tabla: usuarios
CREATE TABLE IF NOT EXISTS usuarios (
    id                SERIAL PRIMARY KEY,
    username          VARCHAR(50) UNIQUE NOT NULL,
    password_hash     TEXT NOT NULL,
    nombre            VARCHAR(100) NOT NULL,
    email             VARCHAR(100) UNIQUE NOT NULL,
    rol_id            INTEGER NOT NULL REFERENCES roles(id),
    activo            BOOLEAN DEFAULT TRUE,
    intentos_fallidos INTEGER DEFAULT 0,
    bloqueado_hasta   TIMESTAMP DEFAULT NULL,
    creado_en         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    actualizado_en    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Tabla: bitacora (auditoria)
CREATE TABLE IF NOT EXISTS bitacora (
    id          SERIAL PRIMARY KEY,
    usuario_id  INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    username    VARCHAR(50),
    accion      VARCHAR(100) NOT NULL,
    ip          VARCHAR(45),
    fecha       DATE DEFAULT CURRENT_DATE,
    hora        TIME DEFAULT CURRENT_TIME,
    detalle     TEXT
);

-- Tabla: actividades (lista de actividades de usuarios)
CREATE TABLE IF NOT EXISTS actividades (
    id          SERIAL PRIMARY KEY,
    usuario_id  INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    titulo      VARCHAR(200) NOT NULL,
    descripcion TEXT,
    creada_en   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
--  Datos iniciales
-- ============================================================

-- Roles
INSERT INTO roles (nombre, descripcion) VALUES
    ('administrador', 'Acceso total al sistema'),
    ('usuario', 'Acceso basico: perfil y contraseña')
ON CONFLICT (nombre) DO NOTHING;

-- Permisos
INSERT INTO permisos (nombre, descripcion) VALUES
    ('gestionar_usuarios', 'Crear, editar, activar y desactivar usuarios'),
    ('gestionar_roles', 'Asignar roles y modificar permisos'),
    ('ver_bitacora', 'Consultar historial de auditoria'),
    ('editar_perfil', 'Editar propio perfil y cambiar contraseña')
ON CONFLICT (nombre) DO NOTHING;

-- Permisos del rol administrador (todos)
INSERT INTO roles_permisos (rol_id, permiso_id)
SELECT r.id, p.id
FROM roles r CROSS JOIN permisos p
WHERE r.nombre = 'administrador'
ON CONFLICT DO NOTHING;

-- Permisos del rol usuario (solo editar_perfil)
INSERT INTO roles_permisos (rol_id, permiso_id)
SELECT r.id, p.id
FROM roles r, permisos p
WHERE r.nombre = 'usuario' AND p.nombre = 'editar_perfil'
ON CONFLICT DO NOTHING;

-- Usuario administrador inicial (contraseña: Admin123!)
-- El hash se genera con bcrypt en el script init-db.js
-- Si se ejecuta este SQL manualmente, usar el hash precalculado abajo:
INSERT INTO usuarios (username, password_hash, nombre, email, rol_id)
SELECT 'admin', '$2b$10$N9qo8uLOickgx2ZMRZoMy.MrqJ3a9.BzQqDfG6a0fJfTqM0fKQe5a',
       'Administrador del Sistema', 'admin@empresa.com', r.id
FROM roles r
WHERE r.nombre = 'administrador'
ON CONFLICT (username) DO NOTHING;
