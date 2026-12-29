/**
 * @module How current a project is
 *
 * What a project shows is what its latest analysis found. Whether that still
 * holds is one question with one answer, for the control beside each page's
 * title, the notice on its Overview and its row in the list: it is being
 * analyzed, the analysis failed, its repository does not answer, another
 * version of the product made it, or it is as it was analyzed. The answer says
 * whether a person has something to do: what the server settles by itself is
 * for whoever asks, and interrupts nobody.
 */

import type { AnalysisStatus, Look, Project } from '@/lib/api';
import { plural, timeAgo } from '@/lib/format';
import { PRODUCT } from '@/lib/product';

export interface HowCurrent {
  /** In a few words. */
  short: string;
  /** What that means for what is shown; empty when there is nothing to add. */
  says: string;
  tone: 'neutral' | 'info' | 'warning' | 'danger';
  /** Nobody does anything about it unless a person does. */
  asks: boolean;
  /** Its analysis runs or waits: how far it is, in percent, when it runs. */
  busy: boolean;
  progress: number | null;
}

/** "2 analyses run before it", "It is next". */
export function placeInLine(ahead: number): string {
  return ahead === 0 ? 'It is next' : `${plural(ahead, 'analysis runs', 'analyses run')} before it`;
}

/** This project is being analyzed, or waits to be: asking for it again would change nothing. */
export const isBusy = (s: AnalysisStatus | undefined): boolean =>
  !!s && ((s.phase !== 'idle' && s.phase !== 'complete' && s.phase !== 'error') || !!s.waiting);

const REST = { asks: false, busy: false, progress: null } as const;

/** While its analysis runs or waits. */
export function underWay(status: AnalysisStatus): HowCurrent {
  if (!status.waiting) return { ...REST, short: `Analyzing, ${status.progress}%`, says: `Analysis ${status.phase}: ${status.message}`, tone: 'info', busy: true, progress: status.progress };
  const behind = status.running && status.running.projectId !== status.project_id ? `, behind ${status.running.name}` : '';
  return { ...REST, short: 'Waits its turn', says: `Waiting for its turn to be analyzed${behind}. ${placeInLine(status.waiting.ahead)}; one analysis runs at a time.`, tone: 'info', busy: true };
}

/** What the server saw when it last looked, or that it does not look. */
function seen(look: Look | null | undefined, staysCurrent: boolean | undefined): string {
  if (look) return look.says;
  if (staysCurrent) return 'The server looks at its code by itself, and analyzes it again when this is out of date.';
  return staysCurrent === false ? 'The server does not look whether its code has moved since: a person, a schedule or a push asks for its analyses.' : '';
}

export function howCurrent(project: Pick<Project, 'lastAnalysis' | 'lastFailure' | 'look' | 'staysCurrent' | 'engineChanged'>, status?: AnalysisStatus): HowCurrent {
  if (status && isBusy(status)) return underWay(status);
  const { lastAnalysis, lastFailure, look, staysCurrent } = project;
  if (lastFailure) {
    const why = look?.found === 'failed' ? look.says : `It failed ${timeAgo(lastFailure.at)}: ${lastFailure.error}`;
    return { ...REST, short: 'The last analysis failed', says: `${why} ${lastAnalysis ? 'What is shown is what the analysis before it found.' : 'No analysis of this project has succeeded yet.'}`, tone: 'danger', asks: true };
  }
  if (!lastAnalysis) return { ...REST, short: 'Not analyzed yet', says: 'An analysis reads the repository and changes nothing in it.', tone: 'neutral' };
  if (look?.found === 'unreachable') return { ...REST, short: 'May be out of date', says: look.says, tone: 'warning', asks: true };
  const analyzed = `Analyzed ${timeAgo(lastAnalysis)}`;
  if (!project.engineChanged) return { ...REST, short: analyzed, says: seen(look, staysCurrent), tone: 'neutral' };
  return staysCurrent
    ? { ...REST, short: analyzed, says: `A different version of ${PRODUCT.name} analyzed it, and what is shown is what that one found. The server analyzes it again by itself, when it has nothing else to do.`, tone: 'neutral' }
    : { ...REST, short: 'Out of date', says: `A different version of ${PRODUCT.name} analyzed it: what is shown is what that one found. Analyze it again to see what this one finds.`, tone: 'info', asks: true };
}
