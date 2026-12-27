import Link from 'next/link';
import { Art } from '@/components/Picture';

export default function NotFound() {
  return (
    <section className="section">
      <div className="container site-message">
        <Art name="missing" isFirst />
        <h1>There is no page here</h1>
        <p>The address may be old or mistyped. The documentation lists every page it has.</p>
        <div className="site-message-actions">
          <Link href="/docs" className="btn btn-primary">Read the docs</Link>
          <Link href="/" className="btn btn-secondary">Go to the home page</Link>
        </div>
      </div>
    </section>
  );
}
