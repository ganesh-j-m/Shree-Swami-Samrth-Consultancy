import { Link } from "react-router-dom";
export default function NotFound() {
  return <div className="mx-auto max-w-md px-4 py-24 text-center"><p className="font-display text-6xl font-extrabold text-brand">404</p><p className="mt-3 text-slate-600">We couldn't find that page.</p><Link to="/" className="btn-primary mt-6">Back to home</Link></div>;
}
