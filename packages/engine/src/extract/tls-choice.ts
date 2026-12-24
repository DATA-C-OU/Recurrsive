/**
 * Whether code that does not check a certificate does so because a setting
 * of the project asks for it (`if (options.insecure) …`, `if !c.VerifyTLS`):
 * a choice of whoever runs it, for a server with a certificate of its own,
 * and not how the project speaks to everyone. One reading of the setting's
 * name for every language; where a condition holds, each language's reader
 * says.
 */

const ASKS_NOT_TO = /insecure|unsafe|self.?signed|(skip|ignore|disable|no|without).{0,16}(verif|tls|ssl|cert)|(allow|accept|trust).{0,16}(invalid|untrusted|any|all|unauthorized)/i;
/** A setting that asks for the check, which one that is off does not. */
const ASKS_TO = /verif|reject.?unauthori[sz]ed|(check|valid|strict|secure).{0,16}(tls|ssl|cert|peer|host)|(tls|ssl|cert|peer|host).{0,16}(check|valid|strict|secure)/i;
/** A function that offers a setting to whoever calls it (`WithInsecureSkipVerify`). */
const OFFERS = /^(with|allow)/i;
/** The statements before one that are asked whether they return: a setting is asked for near what it decides. */
export const MOST_BEFORE = 100;
/** A condition longer than this is about more than one setting. */
const LONGEST = 200;

/** One setting asked for, or asked not to be: `insecure`, `!c.Verify`, `verify === false`. */
function chosen(part: string, holds: boolean): boolean {
  let asked = part.trim();
  let on = holds;
  for (let step = 0; step < 4; step++) {
    const inner = /^\((.*)\)$/s.exec(asked)?.[1] ?? /^(?:!(?!=)|not\b)(.*)$/s.exec(asked)?.[1];
    if (inner === undefined) break;
    if (!asked.startsWith('(')) on = !on;
    asked = inner.trim();
  }
  const compared = /^(.*?)\s*(===?|!==?|\bis(?: not)?)\s*(true|false)$/is.exec(asked);
  if (compared) {
    if (/^(!|is not)/i.test(compared[2]!) !== /false/i.test(compared[3]!)) on = !on;
    asked = compared[1]!;
  }
  return on ? ASKS_NOT_TO.test(asked) : ASKS_TO.test(asked) && !ASKS_NOT_TO.test(asked);
}

/**
 * Whether a condition says that a setting asks for certificates not to be
 * checked, where it holds, or, for `holds` false, where it does not (its
 * other arm, or what follows `if (!insecure) return`).
 */
export const asksForUnchecked = (condition: string, holds = true): boolean =>
  condition.length <= LONGEST && condition.replace(/^\s*\((.*)\)\s*$/s, '$1').split(holds ? /&&|\band\b/ : /\|\||\bor\b/).some((part) => chosen(part, holds));

/** Whether a function is a setting itself, by its name: what it does is done for who calls it. */
export const offersUnchecked = (name: string): boolean => OFFERS.test(name) && ASKS_NOT_TO.test(name);
