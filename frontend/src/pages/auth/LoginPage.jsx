import { Link, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Button, InputField } from '../../components/ui.jsx';
import Icon from '../../components/Icon.jsx';
import { roleHome, getErrorMessage } from '../../utils/format.js';

const demoAccounts = [
  { role: 'Rider', email: 'rider1@govia.demo' },
  { role: 'Driver', email: 'driver1@govia.demo' },
  { role: 'Admin', email: 'admin@govia.demo' },
];

export default function LoginPage() {
  const { login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const user = await login(email.trim(), password);
      toast.success(`Welcome back, ${user.name.split(' ')[0]}`);
      navigate(roleHome(user.role), { replace: true });
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to sign in.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-shell">
      <section className="auth-brand">
        <div>
          <div className="brand">
            <img src="/favicon.svg" alt="" />
            <span>
              <span className="brand-name">GoVia</span>
              <span className="brand-tag">Your Journey. Your Way.</span>
            </span>
          </div>
          <h1 className="auth-headline">Move through the city with <em>clarity</em>.</h1>
          <p className="auth-sub">
            A full-stack ride-sharing platform built for the Chitkara University System Design
            assessment. Real matching, real transactions, real-time tracking.
          </p>
          <div className="auth-features">
            <div className="auth-feature">
              <span className="auth-feature-icon"><Icon name="bolt" size={13} /></span>
              <span>Distance-ranked matching with timed driver offers</span>
            </div>
            <div className="auth-feature">
              <span className="auth-feature-icon"><Icon name="shield" size={13} /></span>
              <span>PostgreSQL transactions, row locks and database constraints</span>
            </div>
            <div className="auth-feature">
              <span className="auth-feature-icon"><Icon name="activity" size={13} /></span>
              <span>Redis cache-aside, TTL locations and Socket.IO updates</span>
            </div>
          </div>
        </div>
        <div className="auth-foot">
          System Design · 24CSE0318 · FA-1<br />
          Chandigarh–Mohali–Rajpura demonstration region
        </div>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <div className="eyebrow">Welcome back</div>
          <h2 className="auth-title" style={{ marginTop: 8 }}>Sign in to GoVia</h2>
          <p className="auth-subtitle">Use your rider, driver or administrator account.</p>

          <form className="auth-form" onSubmit={submit}>
            {error && <div className="error-box">{error}</div>}
            <InputField
              label="Email address"
              type="email"
              name="email"
              autoComplete="email"
              placeholder="you@govia.demo"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
            <InputField
              label="Password"
              type="password"
              name="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            <Button type="submit" loading={loading} size="lg" className="btn-block">
              Sign in <Icon name="arrow" size={16} />
            </Button>
          </form>

          <div className="demo-accounts">
            <div className="row-between" style={{ marginBottom: 4 }}>
              <span className="eyebrow">Local demo accounts</span>
              <span className="tiny muted">password: Govia@123</span>
            </div>
            {demoAccounts.map((account) => (
              <button
                key={account.email}
                type="button"
                className="demo-account-row"
                style={{ width: '100%', border: 0, background: 'none', textAlign: 'left', cursor: 'pointer' }}
                onClick={() => { setEmail(account.email); setPassword('Govia@123'); }}
              >
                <span>{account.role}</span>
                <code>{account.email}</code>
              </button>
            ))}
          </div>

          <div className="auth-switch">
            New to GoVia? <Link to="/register">Create an account</Link>
          </div>
        </div>
      </section>
    </div>
  );
}
