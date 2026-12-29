'use client';

/**
 * Asking on a page of its own: a person's conversations, and the one that is
 * open, which its address names. On a phone it is where asking happens;
 * `from` is the page it was asked for on.
 */

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import clsx from 'clsx';
import { SquarePen, Trash2 } from 'lucide-react';
import { Conversation } from '@/components/ask/conversation';
import { askedFrom } from '@/components/ask/panel';
import { buttonClass } from '@/components/button-class';
import { ConfirmButton } from '@/components/confirm-button';
import { More } from '@/components/opens';
import { Page } from '@/components/page';
import { ErrorState } from '@/components/data-state';
import { useApi } from '@/hooks/useApi';
import { deleteConversation, getConversations, type AskConversationInShort } from '@/lib/api';
import { openConversation, startAnew, useAsked } from '@/lib/ask';
import { formatDateTime, timeAgo } from '@/lib/format';
import { projectRefOf } from '@/lib/project-selection';

function Conversations({ list, open }: { list: readonly AskConversationInShort[]; open: string | null }) {
  return (
    <ul className="space-y-px" aria-label="Your conversations">
      {list.map((c) => (
        <li key={c.id}>
          <Link href={`/ask?conversation=${encodeURIComponent(c.id)}`} aria-current={c.id === open ? 'page' : undefined} className={clsx('block rounded-lg px-3 py-2 text-sm hover:bg-fill', c.id === open ? 'bg-fill-strong text-ink' : 'text-muted')}>
            <span className="line-clamp-2 text-ink wrap-anywhere">{c.title}</span>
            <span className="text-xs text-faint" title={formatDateTime(c.updatedAt)}>{c.project ? `${c.project.name} · ` : ''}{timeAgo(c.updatedAt)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function AskPage() {
  const router = useRouter();
  const params = useSearchParams();
  const wanted = params?.get('conversation') ?? null;
  const from = params?.get('from') ?? null;
  const { id, title, project, answering } = useAsked();
  // Read again when one is begun and when an answer is there: the list says when each was last gone on with
  const list = useApi(() => getConversations({ limit: 100 }), [id, answering === null]);
  const about = from ? askedFrom(from, null) : { page: undefined, about: 'your projects' };

  // The address says which is open; where it says none, the one that is open gives it its name
  useEffect(() => {
    if (wanted) void openConversation(wanted);
  }, [wanted]);
  useEffect(() => {
    if (id && !wanted) router.replace(`/ask?conversation=${encodeURIComponent(id)}`, { scroll: false });
  }, [id, wanted, router]);

  function begin() {
    startAnew();
    router.replace('/ask', { scroll: false });
  }

  async function remove(which: string) {
    await deleteConversation(which);
    begin();
    list.reload();
  }

  const conversations = list.data?.data ?? [];
  return (
    <Page
      title="Ask"
      tab={title ?? undefined}
      subtitle={project ? `About ${project.name}` : undefined}
      actions={id ? (
        <>
          <button type="button" onClick={begin} className={buttonClass('secondary', 'sm')}><SquarePen className="h-3.5 w-3.5" aria-hidden="true" />New conversation</button>
          <ConfirmButton label="Delete this conversation" consequence="It cannot be brought back." confirm="Delete it" onConfirm={() => remove(id)}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></ConfirmButton>
        </>
      ) : undefined}
    >
      <div className="grid gap-6 @3xl/page:grid-cols-[14rem_minmax(0,1fr)]">
        {list.error && <div className="@3xl/page:col-span-2"><ErrorState error={list.error} onRetry={list.reload} title="Could not load your conversations" /></div>}
        {conversations.length > 0 && (
          <>
            <div className="@max-3xl/page:hidden"><h2 className="px-3 pb-1 text-xs font-medium text-faint">Your conversations</h2><Conversations list={conversations} open={id} /></div>
            <More summary="Your conversations" className="text-sm @3xl/page:hidden"><Conversations list={conversations} open={id} /></More>
          </>
        )}
        <div className="mx-auto w-full max-w-3xl @3xl/page:col-start-2">
          <Conversation about={about.about} project={from ? projectRefOf(from) ?? undefined : undefined} page={about.page} takesFocus onPage />
        </div>
      </div>
    </Page>
  );
}
