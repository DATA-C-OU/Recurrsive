'use client';

/**
 * The parts the system is made of and what they import of each other: drawn,
 * what imports above what it imports, and the same as a list, which is all a
 * phone shows. Any part with folders in it opens into its own map, at an
 * address of its own (`?within=`).
 */

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import clsx from 'clsx';
import { buttonClass } from '@/components/button-class';
import { Callout } from '@/components/callout';
import { PlaceText } from '@/components/code-block';
import { DataView, EmptyState } from '@/components/data-state';
import { More, Opens, Rows } from '@/components/opens';
import { Page, Section } from '@/components/page';
import { useLiveApi } from '@/hooks/useApi';
import { getSystemMap, type PartUse, type SystemMap, type SystemPart } from '@/lib/api';
import { formatCount, plural } from '@/lib/format';
import { across, layoutOf, partName, PER_ROW } from '@/lib/map-layout';
import { useProjectHref } from '@/lib/projects-context';
import { PRODUCT } from '@/lib/product';

/** A drawn part's height, and what stands between two rows, in pixels. */
const BOX = 66;
const GAP = 52;

/** What a part is, in a few words: `87 files, TypeScript`. */
const sizeOf = (p: SystemPart): string => `${plural(p.files, 'file')}, ${p.languages.slice(0, 2).join(' and ')}`;

function Name({ path, within }: { path: string; within: string | null }) {
  const named = partName(path, within);
  return <><PlaceText name={named.in} /><span className="font-semibold text-ink">{named.name}</span></>;
}

/** The address of this page with another folder's map, or the whole project's. */
function useMapHref(): (within: string | null) => string {
  const pathname = usePathname();
  return (within) => (within === null ? pathname : `${pathname}?within=${encodeURIComponent(within)}`);
}

/** The files that import something, each with what it imports; and how many more there are. */
function Importing({ use }: { use: PartUse }) {
  return (
    <ul className="space-y-0.5 text-xs text-muted">
      {use.by.map((a) => <li key={a.file} className="break-words"><PlaceText name={a.file} /> imports <PlaceText name={a.imports} /></li>)}
      {use.files > use.by.length && <li>and {plural(use.files - use.by.length, 'more file')}</li>}
    </ul>
  );
}

/** What a part imports and what imports it, and where to go from there. */
function PartDetail({ map, part }: { map: SystemMap; part: SystemPart }) {
  const href = useProjectHref();
  const mapHref = useMapHref();
  const sides = [
    ['Imports', map.uses.filter((u) => u.from === part.path), 'to'],
    ['Imported by', map.uses.filter((u) => u.to === part.path), 'from'],
  ] as const;
  const whole = !part.path.endsWith('*');
  return (
    <div className="space-y-3 text-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        {sides.map(([title, uses, other]) => (
          <div key={title}>
            <h4 className="text-xs text-muted">{title}</h4>
            {uses.length === 0 ? <p className="text-muted">Nothing on this map</p> : (
              <ul className="mt-0.5 space-y-0.5">
                {[...uses].sort((a, b) => b.files - a.files).map((u) => (
                  <li key={u[other]}>
                    <More summary={<span className="min-w-0 break-words"><Name path={u[other]} within={map.within} /> <span className="text-xs text-muted">from {plural(u.files, 'file')}</span></span>}><Importing use={u} /></More>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
      {whole && (
        <div className="flex flex-wrap gap-2">
          {part.folders > 0 && <Link href={mapHref(part.path)} className={buttonClass('secondary', 'sm')}>Open this part</Link>}
          <Link href={href(`/findings?path=${encodeURIComponent(`${part.path}/`)}`)} className={buttonClass('secondary', 'sm')}>Its findings</Link>
        </div>
      )}
    </div>
  );
}

function Diagram({ map, chosen, onChoose }: { map: SystemMap; chosen: string | null; onChoose: (path: string | null) => void }) {
  const [over, setOver] = useState<string | null>(null);
  const layout = useMemo(() => layoutOf(map), [map]);
  const place = new Map(layout.rows.flatMap((row, r) => row.map((path, i) => [path, { x: across(i, row.length), y: r * (BOX + GAP) }] as const)));
  const parts = new Map(map.parts.map((p) => [p.path, p]));
  const about = over ?? chosen;
  const height = layout.rows.length * (BOX + GAP) - GAP;
  const beside = new Set(about === null ? [] : map.uses.flatMap((u) => (u.from === about ? [u.to] : u.to === about ? [u.from] : [])));
  return (
    <div className="relative" style={{ height }} data-testid="parts-diagram">
      {/* The lines say what the list below says in words */}
      <svg className="absolute inset-0 h-full w-full" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" aria-hidden="true">
        {map.uses.map((u) => {
          const [a, b] = [place.get(u.from), place.get(u.to)];
          const asked = about !== null && (u.from === about || u.to === about);
          if (!a || !b || (layout.implied.has(u) && !asked)) return null;
          const falls = a.y < b.y;
          const [y1, y2] = falls ? [a.y + BOX, b.y] : [a.y, b.y + BOX];
          const bend = falls ? GAP * 0.6 : -GAP * 0.6;
          return (
            <path
              key={`${u.from} ${u.to}`}
              d={`M ${a.x} ${y1} C ${a.x} ${y1 + bend}, ${b.x} ${y2 - bend}, ${b.x} ${y2}`}
              fill="none"
              vectorEffect="non-scaling-stroke"
              strokeWidth={asked ? 2.5 : 1.25}
              strokeDasharray={u.against ? '5 4' : undefined}
              className={clsx(u.against ? 'stroke-warning' : asked ? 'stroke-brand' : 'stroke-field', about !== null && !asked && 'opacity-25')}
            />
          );
        })}
      </svg>
      {layout.rows.flat().map((path) => {
        const part = parts.get(path)!;
        const at = place.get(path)!;
        const named = partName(path, map.within);
        return (
          <button
            key={path}
            type="button"
            aria-pressed={chosen === path}
            onClick={() => onChoose(chosen === path ? null : path)}
            onMouseEnter={() => setOver(path)}
            onMouseLeave={() => setOver(null)}
            onFocus={() => setOver(path)}
            onBlur={() => setOver(null)}
            style={{ left: `${at.x}%`, top: at.y, height: BOX, width: `${100 / PER_ROW - 1.6}%` }}
            className={clsx(
              'absolute flex -translate-x-1/2 flex-col justify-center rounded-lg border bg-surface px-2.5 text-left hover:bg-raised',
              about === path ? 'border-brand' : beside.has(path) ? 'border-brand/60' : 'border-edge',
              part.outside && 'border-dashed',
            )}
          >
            {named.in && <span className="wrap-anywhere text-xs leading-tight text-muted"><PlaceText name={named.in} /></span>}
            <span className="wrap-anywhere text-sm leading-tight font-semibold text-ink">{named.name}</span>
            <span className="mt-0.5 text-xs text-muted">{plural(part.files, 'file')}{part.open > 0 && <>, <span className="text-ink">{formatCount(part.open)} open</span></>}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The circles: which parts, and the files that close them. */
function Circles({ map }: { map: SystemMap }) {
  const against = map.uses.filter((u) => u.against);
  const files = against.reduce((n, u) => n + u.files, 0);
  if (map.circles.length === 0) return null;
  return (
    <Callout
      tone="warning"
      title={map.circles.length === 1 ? `${map.circles[0]!.length} parts import each other round in a circle` : `${map.circles.length} groups of parts import each other round in circles`}
      detail={{
        summary: `The ${plural(files, 'import')} that ${files === 1 ? 'closes' : 'close'} ${map.circles.length === 1 ? 'it' : 'them'}`,
        body: (
          <ul className="space-y-1.5" aria-label="Imports against the order">
            {against.map((u) => (
              <li key={`${u.from} ${u.to}`}>
                <Name path={u.from} within={map.within} /> imports <Name path={u.to} within={map.within} />
                <Importing use={u} />
              </li>
            ))}
          </ul>
        ),
      }}
    >
      <p className="text-muted">None of them can be understood, tested or replaced without the others. Without {files === 1 ? 'the import' : 'the imports'} below there would be no circle.</p>
    </Callout>
  );
}

function MapOf({ map }: { map: SystemMap }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const mapHref = useMapHref();
  const part = map.parts.find((p) => p.path === chosen);
  const steps = map.within?.split('/') ?? [];
  const inside = map.parts.filter((p) => !p.outside);
  const folders = map.within === null && inside.some((p) => p.package);
  return (
    <>
      {map.within !== null && (
        <nav aria-label="Where this map is" className="text-sm">
          <Link href={mapHref(null)} className="text-link">The whole project</Link>
          {steps.map((step, i) => (
            <span key={i} className="break-words">
              <span className="text-muted"> / </span>
              {i < steps.length - 1 ? <Link href={mapHref(steps.slice(0, i + 1).join('/'))} className="text-link">{step}</Link> : <span className="font-semibold text-ink">{step}</span>}
            </span>
          ))}
        </nav>
      )}
      <Circles map={map} />
      {map.uses.length > 0 && (
        <Section
          className="@max-3xl/page:hidden"
          title={map.within === null ? 'How the parts depend on each other' : 'How it is made, and what it is connected to'}
          description={<>A part stands above what it imports. Choose one to see all it imports and all that imports it{map.circles.length > 0 && '; a dashed line goes against the order and closes a circle'}{map.parts.some((p) => p.outside) && '; a dashed frame is a part outside this folder'}.</>}
        >
          <Diagram map={map} chosen={chosen} onChoose={setChosen} />
          {part && (
            <div className="mt-5 border-t border-line pt-4" role="status">
              <h3 className="mb-2 text-sm"><Name path={part.path} within={map.within} /> <span className="text-xs text-muted">{sizeOf(part)}, {plural(part.lines, 'line')}</span></h3>
              <PartDetail map={map} part={part} />
            </div>
          )}
        </Section>
      )}
      <Section
        title={folders ? 'The packages' : 'The parts'}
        description={folders ? 'What imports first, what it imports after it. Tests and scripts are not counted.' : 'The folders the product’s code is in, what imports first. Tests and scripts are not counted.'}
      >
        <Rows>
          {map.parts.map((p) => {
            const [imports, by] = [map.uses.filter((u) => u.from === p.path).length, map.uses.filter((u) => u.to === p.path).length];
            return (
              <Opens
                key={p.path}
                data-testid="part"
                summary={
                  <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                    <span><Name path={p.path} within={map.within} />{p.outside && <span className="text-xs text-muted"> outside this folder</span>}</span>
                    <span className="text-xs text-muted">
                      {sizeOf(p)} · {imports === 0 && by === 0 ? 'on its own' : `imports ${imports}, imported by ${by}`}{p.open > 0 && <> · <span className="text-ink">{plural(p.open, 'open opportunity', 'open opportunities')}</span></>}
                    </span>
                  </span>
                }
              >
                <PartDetail map={map} part={p} />
              </Opens>
            );
          })}
        </Rows>
        {map.unread > 0 && <p className="mt-3 text-xs text-muted">{plural(map.unread, 'source file')} in languages whose imports {PRODUCT.name} does not read {map.unread === 1 ? 'is' : 'are'} not on the map.</p>}
      </Section>
    </>
  );
}

export default function PartsMapView() {
  const params = useSearchParams();
  const within = params.get('within') || null;
  const map = useLiveApi(() => getSystemMap(within ?? undefined), [within]);
  return (
    <Page title="Map">
      <DataView
        state={map}
        loadingLabel="Loading the map…"
        isEmpty={(m) => m.parts.length === 0}
        empty={<EmptyState title={within === null ? 'No map of this project' : 'Nothing to map here'} description={within === null ? `Its source files are in languages whose imports ${PRODUCT.name} does not read, or it has none. Everything the analysis did read is under List.` : `The latest analysis found no source file in ${within}.`} />}
      >
        {/* A map of its own for each folder: what was chosen on one is not on the next */}
        {(m) => <MapOf key={m.within ?? ''} map={m} />}
      </DataView>
    </Page>
  );
}
