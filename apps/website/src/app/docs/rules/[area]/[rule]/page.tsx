import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { RulePage } from '@/components/RulePage';
import { pageMetadata, rulePageOf } from '@/lib/pages';
import { RULES } from '@/lib/results';

/** Every rule has its page, made when the site is built; there is no other. */
export const dynamicParams = false;

interface At { params: Promise<{ area: string; rule: string }> }

export function generateStaticParams(): Array<{ area: string; rule: string }> {
  return RULES.map((r) => {
    const [area = '', rule = ''] = r.page.split('/').slice(-2);
    return { area, rule };
  });
}

async function pageOf({ params }: At) {
  const { area, rule } = await params;
  return rulePageOf(`/docs/rules/${area}/${rule}`) ?? notFound();
}

export const generateMetadata = async (at: At): Promise<Metadata> => pageMetadata(await pageOf(at));

export default async function Page(at: At) {
  return <RulePage page={await pageOf(at)} />;
}
