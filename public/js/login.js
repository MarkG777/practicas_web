// Login - Practicas 11 y 12

async function loadCSRF() {
  const res = await fetch('/api/csrf-token');
  const data = await res.json();
  document.getElementById('csrfToken').value = data.token;
}

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errDiv = document.getElementById('loginError');
  errDiv.hidden = true;

  const formData = new FormData(e.target);
  const body = new URLSearchParams(formData);

  try {
    const res = await fetch('/login', {
      method: 'POST',
      body,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    const data = await res.json();

    if (data.success) {
      window.location.href = data.redirect;
    } else {
      errDiv.textContent = data.error;
      errDiv.hidden = false;
    }
  } catch (err) {
    errDiv.textContent = 'Error de conexion con el servidor';
    errDiv.hidden = false;
  }
});

loadCSRF();
