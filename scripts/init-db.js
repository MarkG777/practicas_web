require('dotenv').config();
const { Client } = require('pg');
const bcrypt = require('bcrypt');
const fs = require('fs');
const path = require('path');

const DB_CONFIG = {
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432'),
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD,
};

const DB_NAME = process.env.DB_NAME || 'gestion_usuarios';

async function initDB() {
  // 1. Conectar a la base de datos por defecto y crear la BD si no existe
  const adminClient = new Client({ ...DB_CONFIG, database: 'postgres' });
  await adminClient.connect();

  const res = await adminClient.query(
    `SELECT 1 FROM pg_database WHERE datname = $1`, [DB_NAME]
  );

  if (res.rowCount === 0) {
    await adminClient.query(`CREATE DATABASE ${DB_NAME}`);
    console.log(`Base de datos "${DB_NAME}" creada.`);
  } else {
    console.log(`Base de datos "${DB_NAME}" ya existe.`);
  }
  await adminClient.end();

  // 2. Conectar a la nueva base de datos y ejecutar el esquema
  const client = new Client({ ...DB_CONFIG, database: DB_NAME });
  await client.connect();

  const schemaPath = path.join(__dirname, '..', 'database', 'init.sql');
  const schema = fs.readFileSync(schemaPath, 'utf8');
  await client.query(schema);
  console.log('Esquema de tablas aplicado.');

  // 3. Crear/actualizar el usuario admin con hash bcrypt correcto
  const adminPassword = 'Admin123!';
  const hash = await bcrypt.hash(adminPassword, 10);

  await client.query(`
    INSERT INTO usuarios (username, password_hash, nombre, email, rol_id)
    VALUES ('admin', $1, 'Administrador del Sistema', 'admin@empresa.com',
            (SELECT id FROM roles WHERE nombre = 'administrador'))
    ON CONFLICT (username) DO UPDATE SET password_hash = $1, actualizado_en = CURRENT_TIMESTAMP
  `, [hash]);

  console.log('Usuario admin creado/actualizado (contraseña: Admin123!)');

  // 4. Crear un usuario de prueba
  const userHash = await bcrypt.hash('Usuario123!', 10);
  await client.query(`
    INSERT INTO usuarios (username, password_hash, nombre, email, rol_id)
    VALUES ('empleado1', $1, 'Juan Perez', 'juan@empresa.com',
            (SELECT id FROM roles WHERE nombre = 'usuario'))
    ON CONFLICT (username) DO UPDATE SET password_hash = $1, actualizado_en = CURRENT_TIMESTAMP
  `, [userHash]);

  console.log('Usuario empleado1 creado/actualizado (contraseña: Usuario123!)');

  await client.end();
  console.log('\nInicializacion completada.');
}

initDB().catch(err => {
  console.error('Error durante la inicializacion:', err.message);
  process.exit(1);
});
