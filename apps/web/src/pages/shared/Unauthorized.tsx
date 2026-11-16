import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';

export default function Unauthorized() {
  const { signOut, user } = useAuth();
  return (
    <div className="card" style={{ maxWidth: 460, margin: '90px auto', textAlign: 'center' }}>
      <h1>No access</h1>
      <p className="sub">Your account is inactive, has no profile yet, or does not have the role this page needs.</p>
      <div className="row" style={{ justifyContent: 'center' }}>
        <Link to="/">Go to my home page</Link>
        {user && <button className="btn" onClick={signOut}>Sign out</button>}
      </div>
    </div>
  );
}
