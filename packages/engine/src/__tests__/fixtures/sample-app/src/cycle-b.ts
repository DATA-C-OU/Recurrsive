import { a } from './cycle-a.js';
import type { Never } from './types.js';
export const b = (): Never | void => void a;
