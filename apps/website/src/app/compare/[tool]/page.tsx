import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AlternativePage } from '@/components/AlternativePage';
import { ALTERNATIVES } from '@/lib/alternatives';
import { alternativePageOf, pageMetadata } from '@/lib/pages';

/** Every alternative has its page, made when the site is built; there is no other. */
export const dynamicParams = false;

interface At { params: Promise<{ tool: string }> }

export const generateStaticParams = (): Array<{ tool: string }> => ALTERNATIVES.map(({ id }) => ({ tool: id }));

const pageOf = async ({ params }: At) => alternativePageOf((await params).tool) ?? notFound();

export const generateMetadata = async (at: At): Promise<Metadata> => pageMetadata(await pageOf(at));

export default async function Page(at: At) {
  return <AlternativePage page={await pageOf(at)} />;
}
