import { Link, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Button, InputField } from '../../components/ui.jsx';
import Icon from '../../components/Icon.jsx';
import { roleHome, getErrorMessage } from '../../utils/format.js';

const emptyForm = {
  name: '',
  email: '',
  password: '',
  confirmPassword: '',
  role: 'RIDER',
  vehicleModel: '',
  vehicleRegistration: '',
};

export default function RegisterPage() {
  const { register } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const update = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));

  const validate = () => {
    const next = {};
    if (form.name.trim().length < 2) next.name = 'Enter your full name';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) next.email = 'Enter a valid email address';
    if (form.password.length < 8) next.password = 'Use at least 8 characters';
    else if (!/[A-Za-z]/.test(form.password) || !/[0-9]/.test(form.password)) next.password = 'Include a letter and a number';
    if (form.confirmPassword !== form.password) next.confirmPassword = 'Passwords do not match';
    if (form.role === 'DRIVER') {
      if (form.vehicleModel.trim().length < 2) next.vehicleModel = 'Enter the vehicle model';
      if (form.vehicleRegistration.trim().length < 4) next.vehicleRegistration = 'Enter the registration number';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (!validate()) return;
    setLoading(true);
    try {
      const payload = {
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        confirmPassword: form.confirmPassword,
        role: form.role,
        ...(form.role === 'DRIVER'
          ? { vehicleModel: form.vehicleModel.trim(), vehicleRegistration: form.vehicleRegistration.trim() }
          : {}),
      };
      const user = await register(payload);
      toast.success(`Account created. Welcome, ${user.name.split(' ')[0]}`);
      navigate(roleHome(user.role), { replace: true });
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to create your account.'));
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
          <h1 className="auth-headline">One account.<br />Every <em>journey</em>.</h1>
          <p className="auth-sub">
            Register as a rider to book and track journeys, or as a driver to receive
            distance-ranked ride offers and manage simulated earnings.
          </p>
          <div className="auth-features">
            <div className="auth-feature">
              <span className="auth-feature-icon"><Icon name="pin" size={13} /></span>
              <span>Pickup and destination selection across the Chandigarh region</span>
            </div>
            <div className="auth-feature">
              <span className="auth-feature-icon"><Icon name="card" size={13} /></span>
              <span>Simulated UPI, card and cash settlement — no real payments</span>
            </div>
            <div className="auth-feature">
              <span className="auth-feature-icon"><Icon name="clock" size={13} /></span>
              <span>Authenticated sessions with role-based access control</span>
            </div>
          </div>
        </div>
        <div className="auth-foot">
          Public registration can create Rider and Driver accounts only.<br />
          Administrator accounts are provisioned by the controlled seed process.
        </div>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <div className="eyebrow">Get started</div>
          <h2 className="auth-title" style={{ marginTop: 8 }}>Create your account</h2>
          <p className="auth-subtitle">Choose how you want to use GoVia.</p>

          <form className="auth-form" onSubmit={submit}>
            {error && <div className="error-box">{error}</div>}

            <div className="role-toggle" role="group" aria-label="Account type">
              <button
                type="button"
                className={`role-option ${form.role === 'RIDER' ? 'selected' : ''}`}
                onClick={() => setForm((current) => ({ ...current, role: 'RIDER' }))}
              >
                <span className="role-option-title">Rider</span>
                <span className="role-option-sub">Book rides across the city</span>
              </button>
              <button
                type="button"
                className={`role-option ${form.role === 'DRIVER' ? 'selected' : ''}`}
                onClick={() => setForm((current) => ({ ...current, role: 'DRIVER' }))}
              >
                <span className="role-option-title">Driver</span>
                <span className="role-option-sub">Accept rides and earn</span>
              </button>
            </div>

            <InputField label="Full name" name="name" value={form.name} onChange={update('name')} error={errors.name} placeholder="e.g. Aarav Mehta" required />
            <InputField label="Email address" type="email" name="email" value={form.email} onChange={update('email')} error={errors.email} placeholder="you@example.com" autoComplete="email" required />

            <div className="form-row">
              <InputField label="Password" type="password" name="password" value={form.password} onChange={update('password')} error={errors.password} autoComplete="new-password" hint="8+ characters, letter and number" required />
              <InputField label="Confirm password" type="password" name="confirmPassword" value={form.confirmPassword} onChange={update('confirmPassword')} error={errors.confirmPassword} autoComplete="new-password" required />
            </div>

            {form.role === 'DRIVER' && (
              <div className="form-row">
                <InputField label="Vehicle model" name="vehicleModel" value={form.vehicleModel} onChange={update('vehicleModel')} error={errors.vehicleModel} placeholder="e.g. Maruti Dzire" required />
                <InputField label="Registration number" name="vehicleRegistration" value={form.vehicleRegistration} onChange={update('vehicleRegistration')} error={errors.vehicleRegistration} placeholder="e.g. CH01AB1234" required />
              </div>
            )}

            <div className="form-note">
              By creating an account you agree that this is an academic demonstration. All payment
              operations are simulated and no real financial data is collected.
            </div>

            <Button type="submit" loading={loading} size="lg" className="btn-block">
              Create account <Icon name="arrow" size={16} />
            </Button>
          </form>

          <div className="auth-switch">
            Already have an account? <Link to="/login">Sign in</Link>
          </div>
        </div>
      </section>
    </div>
  );
}
