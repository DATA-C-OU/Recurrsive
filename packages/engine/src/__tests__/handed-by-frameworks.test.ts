/**
 * What a framework hands to code is the caller's to write, wherever it does:
 * the parts of its address a page is given, the arguments of a server
 * action, a tRPC procedure's input, what a router's hook reads, the browser's
 * own address, a parameter a decorator fills. Found when a page that puts
 * `searchParams.q` into its HTML was as grave as one nobody could reach.
 */

import { describe, expect, it } from 'vitest';
import { extractTypeScript } from '../extract/typescript.js';

/** Which of the lines that put a value into HTML put the caller's there: the names they are marked with. */
const reached = (path: string, ...lines: string[]): string[] => {
  const source = lines.join('\n');
  const marked = source.split('\n').map((l) => /\/\/ (\w+)$/.exec(l)?.[1]);
  return extractTypeScript(path, source).dangerous.filter((d) => d.kind === 'inner_html' && d.inputDerived).map((d) => marked[d.loc.line - 1] ?? `line ${d.loc.line}`);
};
const puts = (value: string, name: string): string => `  el.innerHTML = ${value}; // ${name}`;
const EL = 'declare const el: HTMLElement;';

describe('what a page is handed of its address', () => {
  it('Next: a page\'s `params` and `searchParams`, however they are taken, and nothing else it is given', () => {
    const page = 'app/shop/[slug]/page.tsx';
    expect(reached(page, EL, 'export default async function Page({ params, searchParams, children }: { params: Promise<{ slug: string }>; searchParams: Promise<{ q: string; n: number }>; children: string }) {',
      '  const { slug } = await params;', '  const search = await searchParams;', '  const [again] = await Promise.all([params]);',
      puts('slug', 'taken'), puts('`<b>${search.q}</b>`', 'text'), puts('search.n', 'typed'), puts('again.slug', 'together'), puts('children', 'child'), puts('String(Number(search.q))', 'number'), '}')).toEqual(['taken', 'text', 'typed', 'together']);
    expect(reached(page, EL, "import { use } from 'react';", 'const Page = (props) => {', '  const { slug } = use(props.params);', puts('slug', 'used'), puts('props.title', 'title'), '};', 'export default withAuth(Page);',
      'export async function generateMetadata({ searchParams }) {', puts('(await searchParams).q', 'metadata'), '}')).toEqual(['used', 'metadata']);
    // The same function is nobody's page elsewhere, nor is another of the file
    expect(reached('src/shop.tsx', EL, 'export default function Shop({ params }) {', puts('params.slug', 'own'), '}')).toEqual([]);
    expect(reached(page, EL, 'export default function Page() { return null; }', 'function helper({ params }) {', puts('params.slug', 'own'), '}')).toEqual([]);
  });

  it('the handlers and loaders of Next, SvelteKit, Remix, React Router and Astro, wrapped or not', () => {
    const second = [EL, 'export const GET = withAuth(async (_, { params }) => {', puts('(await params).id', 'params'), '});'];
    expect(reached('app/api/items/[id]/route.ts', ...second)).toEqual(['params']);
    expect(reached('src/pages/index.tsx', EL, 'export const getServerSideProps = async ({ query, params, locale }) => {', puts('query.q + params.id', 'both'), puts('locale', 'locale'), '};')).toEqual(['both']);
    expect(reached('src/routes/blog/[slug]/+page.server.ts', EL, 'export async function load({ params, locals }) {', puts('params.slug', 'params'), puts('locals.user', 'locals'), '}')).toEqual(['params']);
    expect(reached('app/items/details.tsx', EL, 'export async function loader({ params, context }: Route.LoaderArgs) {', puts('params.id', 'params'), puts('context.title', 'context'), '}', 'async function action({ params }) {', puts('params.id', 'exported'), '}', 'export { action };')).toEqual(['params', 'exported']);
    expect(reached('src/pages/[id].ts', EL, 'export const ALL = ({ params }) => {', puts('params.id', 'params'), '};')).toEqual(['params']);
  });
});

describe('what a server is sent without a request in sight', () => {
  it('every argument of a server action, whatever its type; not of what the module keeps to itself', () => {
    expect(reached('src/actions.ts', "'use server';", EL, 'export async function rename(id: number, form: FormData) {', puts('id', 'id'), puts("form.get('name')", 'form'), '}', 'async function inside(id: string) {', puts('id', 'inside'), '}')).toEqual(['id', 'form']);
    expect(reached('src/form.tsx', EL, 'export function Form({ title }) {', '  async function save(name: string) {', "    'use server';", puts('name', 'action'), puts('title', 'bound'), '  }', '  const later = (name: string) => {', puts('name', 'callback'), '  };', '}')).toEqual(['action']);
  });

  it('what a tRPC procedure was sent, and not its context', () => {
    expect(reached('src/router.ts', EL, 'export const items = router({', '  rename: protectedProcedure.input(z.object({ name: z.string() })).mutation(async ({ input, ctx }) => {', puts('input.name', 'input'), puts('ctx.user.name', 'ctx'), '  }),', '  list: client.query(({ input }) => {', puts('input.name', 'other'), '  }),', '});')).toEqual(['input']);
  });

  it('a parameter a decorator of NestJS fills, held to its type and to its pipes', () => {
    expect(reached('src/cats.controller.ts', EL, "import { Body, Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';", "import { Mine } from './mine';", "@Controller('cats')", 'export class Cats {',
      "  @Get(':id') one(@Param('id') id: string, @Param('n', ParseIntPipe) n: number, @Query() query: ListDto, @Query('page') page: number, @Body() { name }: CatDto, @Mine() mine: string) {",
      puts('id', 'param'), puts('n', 'piped'), puts('query.q', 'query'), puts('page', 'typed'), puts('name', 'body'), puts('mine', 'mine'), '  }', '}')).toEqual(['param', 'query', 'body']);
  });
});

describe('the address the browser is at', () => {
  it('a router\'s hooks, by where they come from', () => {
    expect(reached('src/search.tsx', EL, "import { useParams, useSearchParams } from 'react-router-dom';", 'export function Search() {', '  const [search] = useSearchParams();', '  const { id } = useParams();', puts("search.get('q')", 'search'), puts('id', 'id'), '}')).toEqual(['search', 'id']);
    expect(reached('src/old.tsx', EL, "import { useRouter } from 'next/router';", 'export function Old() {', '  const router = useRouter();', puts('router.query.q', 'query'), puts('router.locale', 'locale'), '}')).toEqual(['query']);
    expect(reached('src/own.tsx', EL, "import { useParams } from './params';", 'export function Own() {', puts('useParams().id', 'own'), '}')).toEqual([]);
  });

  it('what a page of SvelteKit or Astro knows of its own', () => {
    expect(reached('src/lib/a.ts', EL, "import { page } from '$app/state';", 'export function show() {', puts('page.params.slug', 'params'), puts('page.data.title', 'data'), '}')).toEqual(['params']);
    expect(reached('src/lib/b.ts', EL, 'const { slug } = Astro.params;', puts('slug', 'astro'), puts('$page.url.hash', 'store'), puts('page.params.slug', 'other'))).toEqual(['astro', 'store']);
  });

  it('its own `location`, unless the file has another', () => {
    expect(reached('src/page.ts', EL, 'export function show() {', puts('decodeURIComponent(location.hash.slice(1))', 'hash'), puts("new URLSearchParams(window.location.search).get('q')", 'search'), puts('document.referrer', 'referrer'), puts('location.host', 'host'), '}')).toEqual(['hash', 'search', 'referrer']);
    expect(reached('src/map.ts', EL, 'export function show(location: Place) {', puts('location.hash', 'own'), '}')).toEqual([]);
  });
});
