/**
 * Whether a Go configuration that turns the library's check of a certificate
 * off is a choice or a check of its own: a setting asks for it, the function
 * it is written in is the setting, or the configuration says how the
 * certificate is checked instead (a pin, a chain without its host's name).
 */

import type { GoScopes } from './go-scopes.js';
import { functionAround, lastName, listedIn, operandOf } from './go-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';
import { asksForUnchecked, MOST_BEFORE, offersUnchecked } from './tls-choice.js';

/** The field of `tls.Config` that turns the check of a certificate off. */
export const VERIFIES_NOTHING = 'InsecureSkipVerify';
/** The fields that take a check of the code's own. */
const CHECKS_ITSELF = /^(VerifyConnection|VerifyPeerCertificate)$/;
/** What a `switch` that goes by how certificates are to be checked is on (`switch cfg.SSLMode`): each of its cases is a choice. */
const CHOOSES_CHECK = /tls|ssl|verif|mode|security/i;

export class GoCertificates {
  /** The functions that give a configuration a check of its own, each asked once. */
  private readonly checking = new Map<SyntaxNode, boolean>();

  constructor(private readonly scopes: GoScopes) {}

  isChoice(n: SyntaxNode): boolean {
    return isAskedFor(n) || this.checksItself(n) || this.isOwnSetting(n);
  }

  /** Whether the function a configuration is written in gives it a check of its own. */
  private checksItself(n: SyntaxNode): boolean {
    let around = functionAround(n);
    for (let outer = around; outer; outer = functionAround(outer)) around = outer;
    const where = around ?? n.parent?.parent ?? n;
    let checks = this.checking.get(where);
    if (checks === undefined) {
      const look = (x: SyntaxNode): boolean => {
        const name = x.type === 'keyed_element' ? x.childForFieldName('key')?.text : x.type === 'assignment_statement' ? lastName(listedIn(x.childForFieldName('left'))[0] ?? x) : undefined;
        return (name !== undefined && CHECKS_ITSELF.test(name)) || x.namedChildren.some(look);
      };
      this.checking.set(where, checks = look(where));
    }
    return checks;
  }

  /** Whether what is written is a setting of a type of the file's own, which says what the project offers, not how it connects. */
  private isOwnSetting(n: SyntaxNode): boolean {
    const target = n.type === 'assignment_statement' ? operandOf(listedIn(n.childForFieldName('left'))[0]!) : n.parent?.parent ?? undefined;
    const type = target && this.scopes.typeOf(target);
    return type !== undefined && this.scopes.top.get(type)?.type === 'type_spec';
  }
}

/** Whether a setting asks for certificates not to be checked where this is written: under `if skipVerify`, past `if !skipVerify { return … }`, or in a function that is the setting (`WithInsecureSkipVerify`). */
function isAskedFor(n: SyntaxNode): boolean {
  for (let at = n; at.parent; at = at.parent) {
    const above = at.parent;
    if (offersUnchecked(at.childForFieldName('name')?.text ?? '')) return true;
    const condition = above.type === 'if_statement' ? above.childForFieldName('condition') : null;
    const holds = above.childForFieldName('consequence') === at;
    if (condition && (holds || above.childForFieldName('alternative') === at) && asksForUnchecked(condition.text, holds)) return true;
    if (at.type === 'expression_case' && (CHOOSES_CHECK.test(above.childForFieldName('value')?.text ?? '') || listedIn(at.childForFieldName('value')).some((value) => asksForUnchecked(value.text)))) return true;
    if ((above.type === 'block' || /_case$/.test(above.type)) && isPast(at, above)) return true;
  }
  return false;
}

/** Whether a statement stands past one that returns where the check is asked for. */
function isPast(st: SyntaxNode, block: SyntaxNode): boolean {
  const at = block.namedChildren.indexOf(st);
  return block.namedChildren.slice(Math.max(0, at - MOST_BEFORE), Math.max(0, at)).some((before) => {
    const asked = before.type === 'if_statement' ? before.childForFieldName('condition') : null;
    return asked && before.childForFieldName('consequence')?.namedChildren.at(-1)?.type === 'return_statement' && asksForUnchecked(asked.text, false);
  });
}
