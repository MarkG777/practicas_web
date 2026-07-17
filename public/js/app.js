// ============================================================
//  Dashboard - Gestion de Usuarios
//  Practicas 11 y 12
// ============================================================

let currentUser = null;
let csrfToken = '';
let rolesData = null;

// ---------- UTILIDADES ----------
async function api(url, options = {}) {
  const opts = { ...options, headers: { ...options.headers } };
  if (opts.body && typeof opts.body === 'object') {
    opts.body._csrf = csrfToken;
    opts.headers['Content-Type'] = 'application/x-www-form-urlencoded';
    opts.body = new URLSearchParams(opts.body).toString();
  }
  const res = await fetch(url, opts);
  return res;
}

async function apiJSON(url, options = {}) {
  const res = await api(url, options);
  return res.json();
}

function showToast(msg, type = 'success') {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.className = 'toast ' + type;
  toast.hidden = false;
  setTimeout(() => { toast.hidden = true; }, 3000);
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str ?? '';
  return div.innerHTML;
}

// ---------- INICIALIZACION ----------
async function init() {
  try {
    const [meRes, csrfRes] = await Promise.all([
      fetch('/api/me'),
      fetch('/api/csrf-token'),
    ]);

    if (meRes.status === 401) {
      window.location.href = '/login';
      return;
    }

    currentUser = await meRes.json();
    const csrfData = await csrfRes.json();
    csrfToken = csrfData.token;

    // Llenar CSRF en todos los formularios
    document.querySelectorAll('input[name="_csrf"]').forEach(el => el.value = csrfToken);

    // Mostrar info del usuario en navbar
    document.getElementById('navUserName').textContent = currentUser.nombre;
    document.getElementById('navUserRole').textContent = currentUser.rol;

    // Mostrar menus de admin si tiene permisos
    const isAdmin = currentUser.permisos.includes('gestionar_usuarios');
    document.querySelectorAll('.admin-only').forEach(el => {
      if (isAdmin) el.hidden = false;
    });

    // Cargar datos iniciales
    loadStats();
    loadProfile();
    loadActividades();

    if (isAdmin) {
      loadUsers();
      loadRoles();
      loadBitacora();
    }
  } catch (err) {
    console.error('Error de inicializacion:', err);
    window.location.href = '/login';
  }
}

// ---------- NAVEGACION ----------
document.querySelectorAll('.sidebar-item').forEach(item => {
  item.addEventListener('click', (e) => {
    e.preventDefault();
    const view = item.dataset.view;

    document.querySelectorAll('.sidebar-item').forEach(i => i.classList.remove('active'));
    item.classList.add('active');

    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    const target = document.getElementById('view-' + view);
    if (target) target.classList.add('active');
  });
});

// ---------- LOGOUT ----------
document.getElementById('logoutBtn').addEventListener('click', async () => {
  await apiJSON('/logout', { method: 'POST', body: {} });
  window.location.href = '/login';
});

// ---------- STATS ----------
async function loadStats() {
  const grid = document.getElementById('statsGrid');
  const stats = [];

  if (currentUser.permisos.includes('gestionar_usuarios')) {
    try {
      const users = await apiJSON('/api/usuarios');
      const active = users.filter(u => u.activo).length;
      stats.push({ icon: '👥', value: users.length, label: 'Usuarios totales' });
      stats.push({ icon: '✅', value: active, label: 'Usuarios activos' });
      stats.push({ icon: '❌', value: users.length - active, label: 'Usuarios inactivos' });
    } catch (e) {}
  }

  stats.push({ icon: '🎭', value: currentUser.rol, label: 'Tu rol' });
  stats.push({ icon: '🔑', value: currentUser.permisos.length, label: 'Tus permisos' });

  grid.innerHTML = stats.map(s => `
    <div class="stat-card">
      <div class="stat-icon">${s.icon}</div>
      <div class="stat-value">${escapeHtml(s.value)}</div>
      <div class="stat-label">${escapeHtml(s.label)}</div>
    </div>
  `).join('');
}

// ---------- PERFIL ----------
async function loadProfile() {
  try {
    const perfil = await apiJSON('/api/perfil');
    document.getElementById('perfilUsername').value = perfil.username;
    document.getElementById('perfilNombre').value = perfil.nombre;
    document.getElementById('perfilEmail').value = perfil.email;
    document.getElementById('perfilRol').value = perfil.rol;
  } catch (e) {
    console.error('Error al cargar perfil:', e);
  }
}

document.getElementById('perfilForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const res = await apiJSON('/api/perfil', {
      method: 'PUT',
      body: {
        nombre: document.getElementById('perfilNombre').value,
        email: document.getElementById('perfilEmail').value,
      },
    });
    if (res.success) {
      showToast('Perfil actualizado correctamente');
      document.getElementById('navUserName').textContent = document.getElementById('perfilNombre').value;
    } else {
      showToast(res.error || 'Error', 'error');
    }
  } catch (e) {
    showToast('Error de conexion', 'error');
  }
});

document.getElementById('passwordForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const nueva = document.getElementById('passNueva').value;
  const confirmar = document.getElementById('passConfirmar').value;

  if (nueva !== confirmar) {
    showToast('Las contraseñas no coinciden', 'error');
    return;
  }

  try {
    const res = await apiJSON('/api/perfil/password', {
      method: 'PUT',
      body: {
        actual: document.getElementById('passActual').value,
        nueva: nueva,
      },
    });
    if (res.success) {
      showToast('Contraseña cambiada correctamente');
      e.target.reset();
    } else {
      showToast(res.error || 'Error', 'error');
    }
  } catch (e) {
    showToast('Error de conexion', 'error');
  }
});

// ---------- USUARIOS (ADMIN) ----------
async function loadUsers() {
  try {
    const users = await apiJSON('/api/usuarios');
    const tbody = document.getElementById('usersTableBody');
    tbody.innerHTML = users.map(u => `
      <tr>
        <td>${u.id}</td>
        <td><strong>${escapeHtml(u.username)}</strong></td>
        <td>${escapeHtml(u.nombre)}</td>
        <td>${escapeHtml(u.email)}</td>
        <td>${escapeHtml(u.rol)}</td>
        <td><span class="status-badge ${u.activo ? 'status-active' : 'status-inactive'}">
          ${u.activo ? 'Activo' : 'Inactivo'}
        </span></td>
        <td class="actions-cell">
          <button class="btn btn-sm btn-secondary" onclick="openUserModal(${u.id})">Editar</button>
          <button class="btn btn-sm btn-warning" onclick="openPasswordModal(${u.id}, '${escapeHtml(u.username)}')">Contraseña</button>
          ${u.activo
            ? `<button class="btn btn-sm btn-secondary" onclick="toggleUser(${u.id}, false)">Desactivar</button>`
            : `<button class="btn btn-sm btn-success" onclick="toggleUser(${u.id}, true)">Activar</button>`
          }
          <button class="btn btn-sm btn-danger" onclick="deleteUser(${u.id}, '${escapeHtml(u.username)}')">Eliminar</button>
        </td>
      </tr>
    `).join('');
  } catch (e) {
    console.error('Error al cargar usuarios:', e);
  }
}

// Modal de usuario
async function openUserModal(userId = null) {
  const modal = document.getElementById('userModal');
  const title = document.getElementById('userModalTitle');
  const form = document.getElementById('userForm');
  const errDiv = document.getElementById('userModalError');
  errDiv.hidden = true;
  form.reset();
  document.getElementById('userId').value = '';

  // Cargar roles en el select
  if (!rolesData) {
    try {
      rolesData = await apiJSON('/api/roles');
    } catch (e) {}
  }
  const select = document.getElementById('userRol');
  select.innerHTML = rolesData.roles.map(r =>
    `<option value="${r.id}">${escapeHtml(r.nombre)}</option>`
  ).join('');

  if (userId) {
    title.textContent = 'Editar Usuario';
    document.getElementById('userId').value = userId;
    document.getElementById('passwordField').style.display = 'none';
    document.getElementById('userPassword').required = false;

    // Cargar datos del usuario
    const users = await apiJSON('/api/usuarios');
    const user = users.find(u => u.id === userId);
    if (user) {
      document.getElementById('userUsername').value = user.username;
      document.getElementById('userUsername').disabled = true;
      document.getElementById('userNombre').value = user.nombre;
      document.getElementById('userEmail').value = user.email;
      document.getElementById('userRol').value = rolesData.roles.find(r => r.nombre === user.rol)?.id || '';
    }
  } else {
    title.textContent = 'Nuevo Usuario';
    document.getElementById('passwordField').style.display = '';
    document.getElementById('userPassword').required = true;
    document.getElementById('userUsername').disabled = false;
  }

  modal.hidden = false;
}

function closeUserModal() {
  document.getElementById('userModal').hidden = true;
}

document.getElementById('userForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errDiv = document.getElementById('userModalError');
  errDiv.hidden = true;

  const userId = document.getElementById('userId').value;
  const body = {
    username: document.getElementById('userUsername').value,
    nombre: document.getElementById('userNombre').value,
    email: document.getElementById('userEmail').value,
    rol_id: document.getElementById('userRol').value,
  };

  if (!userId) {
    body.password = document.getElementById('userPassword').value;
  }

  try {
    const url = userId ? `/api/usuarios/${userId}` : '/api/usuarios';
    const method = userId ? 'PUT' : 'POST';
    const res = await apiJSON(url, { method, body });

    if (res.success) {
      showToast(userId ? 'Usuario actualizado' : 'Usuario creado');
      closeUserModal();
      loadUsers();
      loadStats();
    } else {
      errDiv.textContent = res.error || 'Error';
      errDiv.hidden = false;
    }
  } catch (e) {
    errDiv.textContent = 'Error de conexion';
    errDiv.hidden = false;
  }
});

// Activar/desactivar
async function toggleUser(id, activo) {
  if (!confirm(`${activo ? 'Activar' : 'Desactivar'} este usuario?`)) return;
  try {
    const res = await apiJSON(`/api/usuarios/${id}/estado`, {
      method: 'PUT',
      body: { activo },
    });
    if (res.success) {
      showToast(activo ? 'Usuario activado' : 'Usuario desactivado');
      loadUsers();
      loadStats();
    } else {
      showToast(res.error || 'Error', 'error');
    }
  } catch (e) {
    showToast('Error de conexion', 'error');
  }
}

// Eliminar (logico)
async function deleteUser(id, username) {
  if (!confirm(`Eliminar (desactivar) al usuario "${username}"?`)) return;
  try {
    const res = await apiJSON(`/api/usuarios/${id}`, { method: 'DELETE', body: {} });
    if (res.success) {
      showToast('Usuario eliminado (eliminacion logica)');
      loadUsers();
      loadStats();
    } else {
      showToast(res.error || 'Error', 'error');
    }
  } catch (e) {
    showToast('Error de conexion', 'error');
  }
}

// Modal cambiar password (admin)
function openPasswordModal(userId, username) {
  document.getElementById('passModalUserId').value = userId;
  document.getElementById('passModalUsername').textContent = username;
  document.getElementById('passModalNueva').value = '';
  document.getElementById('passModalError').hidden = true;
  document.getElementById('passwordModal').hidden = false;
}

function closePasswordModal() {
  document.getElementById('passwordModal').hidden = true;
}

document.getElementById('adminPasswordForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errDiv = document.getElementById('passModalError');
  errDiv.hidden = true;
  const userId = document.getElementById('passModalUserId').value;
  const nueva = document.getElementById('passModalNueva').value;

  try {
    const res = await apiJSON(`/api/usuarios/${userId}/password`, {
      method: 'PUT',
      body: { password: nueva },
    });
    if (res.success) {
      showToast('Contraseña actualizada');
      closePasswordModal();
    } else {
      errDiv.textContent = res.error || 'Error';
      errDiv.hidden = false;
    }
  } catch (e) {
    errDiv.textContent = 'Error de conexion';
    errDiv.hidden = false;
  }
});

// ---------- ROLES Y PERMISOS ----------
async function loadRoles() {
  try {
    rolesData = await apiJSON('/api/roles');
    const container = document.getElementById('rolesContainer');

    container.innerHTML = rolesData.roles.map(rol => `
      <div class="role-card">
        <div class="role-card-header">
          <h3>🎭 ${escapeHtml(rol.nombre)}</h3>
          <span style="color: var(--text-muted); font-size: 14px;">${escapeHtml(rol.descripcion || '')}</span>
        </div>
        <div class="role-permisos">
          ${rol.permisos.map(p => `<span class="permiso-chip">${escapeHtml(p.nombre)}</span>`).join('')}
        </div>
        <details>
          <summary style="cursor: pointer; font-size: 14px; color: var(--primary);">Modificar permisos</summary>
          <div style="margin-top: 12px;">
            ${rolesData.todosPermisos.map(p => `
              <div class="permiso-toggle">
                <input type="checkbox" id="perm-${rol.id}-${p.id}"
                  ${rol.permisos.some(rp => rp.id === p.id) ? 'checked' : ''}
                  onchange="updatePermisos(${rol.id})">
                <label for="perm-${rol.id}-${p.id}"><strong>${escapeHtml(p.nombre)}</strong> - ${escapeHtml(p.descripcion)}</label>
              </div>
            `).join('')}
          </div>
        </details>
      </div>
    `).join('');
  } catch (e) {
    console.error('Error al cargar roles:', e);
  }
}

async function updatePermisos(rolId) {
  const permisos = [];
  rolesData.todosPermisos.forEach(p => {
    const cb = document.getElementById(`perm-${rolId}-${p.id}`);
    if (cb && cb.checked) permisos.push(p.id);
  });

  try {
    const res = await apiJSON(`/api/roles/${rolId}/permisos`, {
      method: 'PUT',
      body: { permisos: JSON.stringify(permisos) },
    });
    if (res.success) {
      showToast('Permisos actualizados');
      loadRoles();
    } else {
      showToast(res.error || 'Error', 'error');
    }
  } catch (e) {
    showToast('Error de conexion', 'error');
  }
}

// ---------- ACTIVIDADES (todos los usuarios) ----------
async function loadActividades() {
  try {
    const acts = await apiJSON('/api/actividades');
    const tbody = document.getElementById('actividadesTableBody');
    tbody.innerHTML = acts.map(a => `
      <tr>
        <td>${a.id}</td>
        <td><strong>${escapeHtml(a.titulo)}</strong></td>
        <td>${escapeHtml(a.descripcion) || '<span style="color:var(--text-muted)">-</span>'}</td>
        <td>${escapeHtml(a.nombre)} <small>(${escapeHtml(a.username)})</small></td>
        <td>${new Date(a.creada_en).toLocaleString('es-MX')}</td>
        <td class="actions-cell">
          ${a.usuario_id === currentUser.id
            ? `<button class="btn btn-sm btn-danger" onclick="deleteActividad(${a.id})">Eliminar</button>`
            : '<span style="color:var(--text-muted);font-size:13px;">Solo el autor</span>'
          }
        </td>
      </tr>
    `).join('');
  } catch (e) {
    console.error('Error al cargar actividades:', e);
  }
}

document.getElementById('actividadForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const titulo = document.getElementById('actTitulo').value;
  const descripcion = document.getElementById('actDescripcion').value;

  try {
    const res = await apiJSON('/api/actividades', {
      method: 'POST',
      body: { titulo, descripcion },
    });
    if (res.success) {
      showToast('Actividad creada');
      e.target.reset();
      loadActividades();
    } else {
      showToast(res.error || 'Error', 'error');
    }
  } catch (e) {
    showToast('Error de conexion', 'error');
  }
});

async function deleteActividad(id) {
  if (!confirm('Eliminar esta actividad?')) return;
  try {
    const res = await apiJSON(`/api/actividades/${id}`, { method: 'DELETE', body: {} });
    if (res.success) {
      showToast('Actividad eliminada');
      loadActividades();
    } else {
      showToast(res.error || 'Error', 'error');
    }
  } catch (e) {
    showToast('Error de conexion', 'error');
  }
}

// ---------- BITACORA ----------
async function loadBitacora() {
  try {
    const logs = await apiJSON('/api/bitacora');
    const tbody = document.getElementById('bitacoraTableBody');
    tbody.innerHTML = logs.map(l => `
      <tr>
        <td>${l.id}</td>
        <td>${escapeHtml(l.username)}</td>
        <td><strong>${escapeHtml(l.accion)}</strong></td>
        <td>${escapeHtml(l.ip)}</td>
        <td>${escapeHtml(l.fecha)}</td>
        <td>${escapeHtml(l.hora)}</td>
        <td>${escapeHtml(l.detalle)}</td>
      </tr>
    `).join('');
  } catch (e) {
    console.error('Error al cargar bitacora:', e);
  }
}

// ---------- INICIAR ----------
init();
