/** What was opened in a system, from what it answered. */

import { ConnectionError } from './refusals.js';
import type { Opened, Place } from './system.js';

/** @throws {ConnectionError} where the system did not say what it opened: nothing could be kept of it. */
export function opened({ host }: Pick<Place, 'host'>, { id, url, label }: { id: string | null; url: string | null; label?: string | null }, sign = '#'): Opened {
  if (!id || !url) throw new ConnectionError(422, `${host} answered without saying ${id ? 'where' : 'what'} it opened.`, 'CONNECTION_REFUSED');
  return { id, label: label ?? `${sign}${id}`, url };
}
