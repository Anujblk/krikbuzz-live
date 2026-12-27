import { useState } from 'react';
import { loginUser, registerUser } from '../services/matchApi.js';
import PasswordInput from './PasswordInput.jsx';

export default function AccountCard({ user, onAuth, onLogout }) {
  const [authMode, setAuthMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authSuccess, setAuthSuccess] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  async function handleLogin(event) {
    event.preventDefault();

    setAuthError('');
    setAuthSuccess('');
    setAuthLoading(true);

    try {
      const data = await loginUser(email.trim(), password);

      onAuth(data.token, data.user);

      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setShowConfirmPassword(false);

      setAuthSuccess('Login successful!');
    } catch (err) {
      setAuthError(err.message || 'Login failed');
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleRegister(event) {
    event.preventDefault();

    setAuthError('');
    setAuthSuccess('');

    if (password !== confirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }

    if (password.length < 8) {
      setAuthError('Password must contain at least 8 characters.');
      return;
    }

    setAuthLoading(true);

    try {
      const data = await registerUser(
        name.trim(),
        email.trim(),
        password
      );

      onAuth(data.token, data.user);

      setName('');
      setEmail('');
      setPassword('');
      setConfirmPassword('');

      setShowPassword(false);
      setShowConfirmPassword(false);

      setAuthSuccess('Account created successfully. You are now logged in!');
      setAuthMode('login');
    } catch (err) {
      setAuthError(err.message || 'Registration failed');
    } finally {
      setAuthLoading(false);
    }
  }

  function changeAuthMode(mode) {
    setAuthMode(mode);
    setAuthError('');
    setAuthSuccess('');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
  }

  function handleLogout() {
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    setAuthSuccess('');
    onLogout();
  }

  return (
    <section className="feed-card account-card">
      <div className="card-header">
        <h2 className="card-title">Account</h2>

        {user && (
          <span className="status-pill">
            <span className="status-dot" />
            Signed in
          </span>
        )}
      </div>

      {user ? (
        <div className="account-body">
          <div className="account-user">
            <div className="avatar" aria-hidden="true">
              {(user.name || user.email || 'U').charAt(0).toUpperCase()}
            </div>

            <div className="account-meta">
              <span className="account-name">{user.name || user.email}</span>
              <span className="account-role">
                {user.role === 'admin' ? 'Administrator' : 'Member'}
              </span>
            </div>
          </div>

          <button type="button" className="btn-slate" onClick={handleLogout}>
            Logout
          </button>
        </div>
      ) : (
        <>
          <div className="auth-tabs">
            <button
              type="button"
              className={authMode === 'login' ? 'active' : ''}
              onClick={() => changeAuthMode('login')}
            >
              Login
            </button>

            <button
              type="button"
              className={authMode === 'register' ? 'active' : ''}
              onClick={() => changeAuthMode('register')}
            >
              Register
            </button>
          </div>

          {authMode === 'login' ? (
            <form onSubmit={handleLogin}>
              <h3>Welcome back</h3>

              <label className="visually-hidden" htmlFor="login-email">
                Email address
              </label>
              <input
                id="login-email"
                type="email"
                placeholder="Email address"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                required
              />

              <label className="visually-hidden" htmlFor="login-password">
                Password
              </label>
              <PasswordInput
                id="login-password"
                placeholder="Password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
                showPassword={showPassword}
                onToggle={() => setShowPassword((previous) => !previous)}
              />

              <button type="submit" disabled={authLoading}>
                {authLoading ? 'Logging in...' : 'Login'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegister}>
              <h3>Create your account</h3>

              <label className="visually-hidden" htmlFor="register-name">
                Full name
              </label>
              <input
                id="register-name"
                type="text"
                placeholder="Full name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="name"
                maxLength={100}
                required
              />

              <label className="visually-hidden" htmlFor="register-email">
                Email address
              </label>
              <input
                id="register-email"
                type="email"
                placeholder="Email address"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                required
              />

              <label className="visually-hidden" htmlFor="register-password">
                Create password
              </label>
              <PasswordInput
                id="register-password"
                placeholder="Create password (minimum 8 characters)"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
                showPassword={showPassword}
                onToggle={() => setShowPassword((previous) => !previous)}
              />

              <label className="visually-hidden" htmlFor="confirm-password">
                Confirm password
              </label>
              <PasswordInput
                id="confirm-password"
                placeholder="Confirm password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                autoComplete="new-password"
                required
                showPassword={showConfirmPassword}
                onToggle={() =>
                  setShowConfirmPassword((previous) => !previous)
                }
              />

              <p className="auth-note">
                New accounts are automatically assigned the Fan role.
              </p>

              <button type="submit" disabled={authLoading}>
                {authLoading ? 'Creating account...' : 'Create Account'}
              </button>
            </form>
          )}

          {authError && <p className="error" role="alert">{authError}</p>}
          {authSuccess && <p className="success" role="status">{authSuccess}</p>}
        </>
      )}
    </section>
  );
}
