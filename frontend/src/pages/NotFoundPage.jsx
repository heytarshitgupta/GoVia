import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { roleHome } from '../utils/format.js';
import Icon from '../components/Icon.jsx';

export default function NotFoundPage() {
  const { user } = useAuth();
  return (
    <div className="loading-screen" style={{ padding: 24 }}>
      <div style={{ textAlign: 'center', maxWidth: 420 }}>
        <div className="eyebrow">404 · Route not found</div>
        <h1 className="page-title" style={{ marginTop: 10 }}>This road does not exist.</h1>
        <p className="page-subtitle" style={{ margin: '10px auto 20px' }}>
          The page you followed is not part of the GoVia workspace. Head back to your dashboard to
          continue.
        </p>
        <Link className="btn" to={user ? roleHome(user.role) : '/login'}>
          <Icon name="back" size={15} /> {user ? 'Back to workspace' : 'Go to sign in'}
        </Link>
      </div>
    </div>
  );
}
