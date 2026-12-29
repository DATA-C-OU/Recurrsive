/**
 * How long each part of some work took. A part begins when the one before it
 * ends, so together they are the whole: what is slow has a name, and nothing
 * falls between two.
 */

import { durationSaid } from '../words.js';

export class Laps {
  private readonly parts = new Map<string, number>();
  private readonly began: number;
  private part: { name: string; since: number } | undefined;

  /** @param now - The clock, in milliseconds. */
  constructor(private readonly now: () => number = () => performance.now()) {
    this.began = now();
  }

  /** The part of this name begins, and the one before it ends. A name that comes again goes on with its time. */
  begin(name: string): void {
    this.end();
    this.part = { name, since: this.now() };
  }

  private end(): void {
    if (!this.part) return;
    this.parts.set(this.part.name, (this.parts.get(this.part.name) ?? 0) + this.now() - this.part.since);
    this.part = undefined;
  }

  /** "4 min 12 s: reading the code 3 min 50 s, the graph 8 s". What took less than a second is in the whole and not named. */
  said(): string {
    this.end();
    const named = [...this.parts].filter(([, ms]) => ms >= 1000).map(([name, ms]) => `${name} ${durationSaid(ms)}`);
    return `${durationSaid(this.now() - this.began)}${named.length > 0 ? `: ${named.join(', ')}` : ''}`;
  }
}
