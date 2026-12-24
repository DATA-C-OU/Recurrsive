import Link from 'next/link';
import { FileQuestion, ArrowLeft } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { TabTitle } from '@/components/tab-title';

export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 p-6">
      <TabTitle title="There is no page here" />
      <div className="card w-full max-w-md p-8 text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-info/10">
          <FileQuestion className="h-8 w-8 text-brand" aria-hidden="true" />
        </div>
        <h1 className="mb-2 text-xl font-semibold text-ink">There is no page here</h1>
        <p className="mb-6 text-sm text-muted">The address may be mistyped, or what it pointed to was removed.</p>
        <Link href="/" className={buttonClass('primary')}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to projects
        </Link>
      </div>
    </div>
  );
}
