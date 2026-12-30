// auth.html — script de la page (extrait du HTML)
  import { createClient } from '../vendor/supabase.js';
  import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';
  import { signIn, signUp } from '../auth.js';

  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  let mode = 'signin';

  const tabs       = document.querySelectorAll('.mode-tab');
  const submitBtn  = document.getElementById('submit-btn');
  const errorMsg   = document.getElementById('error-msg');
  const successMsg = document.getElementById('success-msg');
  const pwInput    = document.getElementById('password');
  const forgotWrap = document.getElementById('forgot-wrap');
  const forgotLink = document.getElementById('forgot-link');

  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      window.haptic && window.haptic('light');
      mode = tab.dataset.mode;
      tabs.forEach(t => t.classList.toggle('active', t === tab));
      submitBtn.textContent = mode === 'signin' ? 'Sign In' : 'Create Account';
      pwInput.autocomplete  = mode === 'signin' ? 'current-password' : 'new-password';
      forgotWrap.classList.toggle('hidden', mode !== 'signin');
      errorMsg.classList.remove('show');
      successMsg.classList.remove('show');
    });
  });

  forgotLink.addEventListener('click', async () => {
    const email = document.getElementById('email').value.trim();
    if (!email) {
      errorMsg.textContent = 'Enter your email address first.';
      errorMsg.classList.add('show');
      return;
    }
    forgotLink.textContent = 'Sending…';
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + '/auth.html'
    });
    forgotLink.textContent = 'Forgot password?';
    if (error) {
      errorMsg.textContent = error.message;
      errorMsg.classList.add('show');
    } else {
      successMsg.textContent = 'Reset link sent — check your email.';
      successMsg.classList.add('show');
    }
  });

  document.getElementById('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email    = document.getElementById('email').value.trim();
    const password = pwInput.value;

    errorMsg.classList.remove('show');
    successMsg.classList.remove('show');
    submitBtn.disabled = true;
    submitBtn.textContent = mode === 'signin' ? 'Signing in…' : 'Creating account…';

    try {
      if (mode === 'signin') {
        const { error } = await signIn(email, password);
        if (error) throw error;
        const returnUrl = sessionStorage.getItem('auth_return') || 'index.html';
        sessionStorage.removeItem('auth_return');
        location.replace(returnUrl);
      } else {
        const { error } = await signUp(email, password);
        if (error) throw error;
        successMsg.textContent = 'Account created! Sign in now (or check email if confirmation is enabled).';
        successMsg.classList.add('show');
        submitBtn.textContent = 'Create Account';
        submitBtn.disabled = false;
      }
    } catch (err) {
      errorMsg.textContent = err.message || 'Something went wrong.';
      errorMsg.classList.add('show');
      submitBtn.disabled = false;
      submitBtn.textContent = mode === 'signin' ? 'Sign In' : 'Create Account';
    }
  });
