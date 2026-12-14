import { Link } from 'react-router-dom';
export default function Unauthorized() {
  return <section style={{ maxWidth: 480, margin: '80px auto' }}>
    <h1>No access</h1><p>Your account does not have permission to open that page, or it is inactive.</p>
    <Link to="/">Go to your home page</Link></section>;
}
