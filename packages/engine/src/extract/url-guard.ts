/**
 * A visible check of where an address goes, in every language that is read, as the code
 * of a function shows it: the host compared or looked up in a list, a list
 * of hosts named as one, a test for private addresses, a function or a
 * client named for refusing them. Bounded in what stands between two words:
 * it is run over the code of whole functions.
 */

const ASKS = '(assert|check|ensure|is|validate|verify|require|refuse|reject|restrict|forbid|guard|prevent)';
const PLACE = '(urls?|hosts?|hostnames?|origins?|domains?|address(es)?|ips?)';
const KIND = '(public|safe|allowed|trusted|internal|private|restricted|webhook|callback|remote|external|ssrf|permitted)';
/** One word more, written with a line under it or without. */
const WORD = '([a-z0-9]{1,30}_)?';

const URL_GUARD = new RegExp([
  // validate_webhook_url, assertPublicHost, refuse_restricted_addresses
  `${ASKS}_?${WORD}${KIND}_?${WORD}(${PLACE}|connect(ions?)?)`, `(validate|verify|assert|refuse|restrict)_?${PLACE}\\b`,
  // is_url_allowed, hostAllowed, url_has_allowed_host
  `${PLACE}_?(is_?|has_?)?(allowed|permitted|trusted)`,
  // allowed_hosts, ALLOWLIST, blocked_ips
  `allow(ed)?_?(hosts?|origins?|domains?|urls?|list)`, 'white_?list', 'block(ed)?_?(hosts?|ips?|domains?|networks?)',
  // make_safe_connect, SafeSession, advocate (a package that refuses private addresses)
  'safe_?(connect|connector|transport|request|fetch|session|client|url)', 'advocate', 'ssrf\\w{0,40}\\s{0,4}\\(',
  'private_?(ip|addr|net|host)', '\\bis_?(private|loopback|link_?local|reserved|global|multicast|unspecified)(_?(unicast|multicast))?\\b',
  // url.hostname === HOST, parsed.netloc in HOSTS, HOSTS.has(url.host)
  '\\.(hostname|netloc|host|origin)(\\(\\))?\\s*(===|!==|==|!=|(not\\s+)?in\\b)',
  // HOSTS[u.Host], slices.Contains(HOSTS, u.Hostname())
  '\\w\\[\\w{1,40}\\.(hostname\\(\\)|host)\\]', '\\.contains(func)?\\([\\w.]{1,80},\\s*\\w{1,40}\\.(hostname\\(\\)|host)\\)', '\\.(includes|has)\\(\\s*[\\w.]{0,80}\\.(hostname|host|origin)\\b',
].join('|'), 'gi');

/** Where a file's code shows such checks: read once, and asked of each of its functions. */
export class UrlGuards {
  private places: number[] | undefined;

  /**
   * @param content - The file as it is: most say nothing of the kind, and their code is not made out.
   * @param code - Its code, with what is not code left blank, and where that starts in the file.
   */
  constructor(private readonly content: string, private readonly code: () => { text: string; from: number }) {}

  /** Whether the code between two places of the file shows one. */
  within(from: number, to: number): boolean {
    const places = this.places ??= this.read();
    let low = 0;
    let high = places.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (places[middle]! < from) low = middle + 1;
      else high = middle;
    }
    return low < places.length && places[low]! < to;
  }

  private read(): number[] {
    if (this.content.search(URL_GUARD) < 0) return [];
    const { text, from } = this.code();
    return [...text.matchAll(URL_GUARD)].map((match) => from + match.index);
  }
}
