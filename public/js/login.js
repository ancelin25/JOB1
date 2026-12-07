const loginForm = document.getElementById('login-form');
const loginAlert = document.getElementById('login-alert');
const passwordToggle = document.querySelector('.password-toggle');

passwordToggle.addEventListener('click', () => {
  const password = document.getElementById('password');
  const showing = password.type === 'text';
  password.type = showing ? 'password' : 'text';
  passwordToggle.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
  passwordToggle.innerHTML = `<i class="bi ${showing ? 'bi-eye' : 'bi-eye-slash'}"></i>`;
});

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = loginForm.querySelector('button[type="submit"]');
  const label = button.querySelector('.button-label');
  button.disabled = true;
  label.textContent = 'Signing in...';
  loginAlert.className = 'alert d-none';
  try {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(new FormData(loginForm)))
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Unable to sign in.');
    window.location.assign(result.redirect);
  } catch (error) {
    loginAlert.className = 'alert alert-danger';
    loginAlert.textContent = error.message;
  } finally {
    button.disabled = false;
    label.textContent = 'Sign in securely';
  }
});
