/**
 * "Data that a failed read would erase": a file or a store read under a
 * handler that answers a failure with an empty value, and the write that puts
 * what was made of it back in the same place. The first case is the product's
 * own (its analysis history, until 2026-12-23); the others are the shapes met
 * when the rule was judged on 435 public projects, those that lose what was
 * there and those that do not. Real extraction, one file a case.
 */

import { describe, expect, it } from 'vitest';
import { extractPython } from '../extract/python.js';
import { extractTypeScript } from '../extract/typescript.js';

const text = (lines: readonly string[]): string => `${lines.join('\n')}\n`;
/** Each read found: the line of the read, the line of the write, and the functions they are in. */
const python = (...lines: string[]): string[] => extractPython('app/a.py', text(lines)).savedOver.map((s) => `${s.read.line}>${s.write.line} ${s.readIn ?? ''}>${s.writeIn ?? ''}`);
const typescript = (...lines: string[]): string[] => extractTypeScript('src/a.ts', text(lines)).savedOver.map((s) => `${s.read.line}>${s.write.line} ${s.readIn ?? ''}>${s.writeIn ?? ''}`);

describe('a read whose failure is saved over, in TypeScript', () => {
  it('is found through what an object keeps and the functions that load and save it', () => {
    const source = [
      "import { store } from './store.js';",
      'async function loadHistory(root: string): Promise<Run[]> {',
      '  try {',
      "    const entries = await store.get<Run[]>('history', root);",
      '    return entries ?? [];',
      '  } catch {',
      '    return [];',
      '  }',
      '}',
      'async function saveHistory(root: string, history: Run[]): Promise<void> {',
      "  await store.set('history', root, history);",
      '}',
      'export class State {',
      '  private path: string | null = null;',
      '  private history: Run[] = [];',
      '  async open(path: string) { this.path = path; this.history = await loadHistory(path); }',
      '  async append(run: Run) {',
      '    this.history = [...this.history, run].slice(-100);',
      '    await saveHistory(this.path!, this.history);',
      '  }',
      '}',
    ];
    expect(typescript(...source)).toEqual(['4>11 loadHistory>saveHistory']);
    const [found] = extractTypeScript('src/a.ts', text(source)).savedOver;
    expect(found).toMatchObject({ kind: 'store', place: "store, 'history', root" });
    // as it is now: the failure goes to whoever asked
    expect(typescript(...source.slice(0, 2), "  return (await store.get<Run[]>('history', root)) ?? [];", ...source.slice(8))).toEqual([]);
  });

  it('is found in one function, whichever way it is written', () => {
    expect(typescript(
      'export async function upgrade(file: string) {',
      '  let config;',
      "  try { config = JSON.parse(await fs.promises.readFile(file, 'utf8')); } catch (err) { config = {}; }",
      '  await fs.promises.writeFile(file, JSON.stringify({ ...config, trustProxy: true }));',
      '}',
    )).toEqual(['3>4 upgrade>upgrade']);
    expect(typescript(
      'export async function add(file: string, item: Item) {',
      "  const items = await readFile(file, 'utf8').then(JSON.parse).catch(() => []);",
      '  items.push(item);',
      '  await writeFile(`${file}.tmp`, JSON.stringify(items));',
      '  await rename(`${file}.tmp`, file);',
      '}',
    )).toEqual(['2>4 add>add']);
    expect(typescript(
      'export async function set(file: string, key: string, value: string) {',
      '  const all = (await readJson(file).catch(() => null)) ?? {};',
      '  all[key] = value;',
      '  await writeJson(file, all);',
      '}',
    )).toEqual(['2>4 set>set']);
  });

  it('is found where a method leaves what the object keeps as it began', () => {
    expect(typescript(
      'export class Notes {',
      '  private notes: Note[] = [];',
      '  constructor(private readonly file: string) {}',
      '  load() {',
      "    try { this.notes = JSON.parse(readFileSync(this.file, 'utf8')); } catch (e) { console.warn('could not read', e); }",
      '  }',
      '  add(note: Note) { this.notes.push(note); this.save(); }',
      '  save() { writeFileSync(this.file, JSON.stringify(this.notes)); }',
      '}',
    )).toEqual(['5>8 Notes.load>Notes.save']);
  });

  it('is not one that tells an absence from a failure, stops, or keeps nothing that was read', () => {
    const add = (handler: string, between = '', write = 'await writeFile(file, JSON.stringify([...items, item]));'): string[] => typescript(
      'export async function add(file: string, item: Item) {',
      '  let items: Item[] = [];',
      `  try { items = JSON.parse(await readFile(file, 'utf8')); } catch (err) { ${handler} }`,
      `  ${between}`,
      `  ${write}`,
      '}',
    );
    expect(add('items = [];')).toEqual(['3>5 add>add']); // the same function, without any of them
    expect(add("if (err.code !== 'ENOENT') throw err;")).toEqual([]);
    expect(add('throw new Error(`cannot read ${file}`);')).toEqual([]);
    expect(add('await rename(file, `${file}.bad`);')).toEqual([]);
    expect(add('items = [];', 'if (items.length === 0) return;')).toEqual([]);
    expect(add('items = [];', '', 'if (items.length > 0) await writeFile(file, JSON.stringify(items));')).toEqual([]);
    expect(add('items = [];', '', "await writeFile(other, JSON.stringify([...items, item]));")).toEqual([]);
    expect(add('items = [];', '', "await writeFile(file, JSON.stringify([...items, item]), { flag: 'a' });")).toEqual([]);
    expect(add('items = [];', '', 'await writeFile(file, JSON.stringify([item]));')).toEqual([]);
    expect(add('items = await readBackup();')).toEqual([]);
  });

  it('is not one of what is made again, nor of a map in memory', () => {
    expect(typescript(
      'export async function put(cacheFile: string, key: string, value: string) {',
      "  const kept = await readFile(cacheFile, 'utf8').then(JSON.parse).catch(() => ({}));",
      '  kept[key] = value;',
      '  await writeFile(cacheFile, JSON.stringify(kept));',
      '}',
    )).toEqual([]);
    expect(typescript(
      'export function count(seen: Map<string, number[]>, key: string) {',
      '  let at: number[] = [];',
      '  try { at = seen.get(key) ?? []; } catch { at = []; }',
      '  seen.set(key, [...at, 1]);',
      '}',
    )).toEqual([]);
  });
});

describe('a read whose failure is saved over, in Python', () => {
  it('is found through the functions that load and save, by the path each was handed', () => {
    const source = (caller: string[]): string[] => python(
      'def load_config(path):',
      '    if path.exists():',
      '        try:',
      '            with open(path, encoding="utf-8") as f:',
      '                return json.load(f)',
      '        except (json.JSONDecodeError, IOError):',
      '            return {}',
      '    return {}',
      'def save_config(path, config):',
      '    with open(path, "w", encoding="utf-8") as f:',
      '        json.dump(config, f, indent=2)',
      ...caller,
    );
    expect(source(['def setup(where, uri):', '    config = load_config(where)', '    config["uri"] = uri', '    save_config(where, config)'])).toEqual(['4>11 load_config>save_config']);
    expect(source(['def setup(where, uri):', '    config = load_config(where)', '    config["uri"] = uri', '    save_config(config=config, path=where)'])).toEqual(['4>11 load_config>save_config']);
    // written somewhere else; not gone on with when there is nothing
    expect(source(['def setup(where, other, uri):', '    config = load_config(where)', '    config["uri"] = uri', '    save_config(other, config)'])).toEqual([]);
    expect(source(['def setup(where, uri):', '    config = load_config(where)', '    if not config:', '        return False', '    config["uri"] = uri', '    save_config(where, config)'])).toEqual([]);
  });

  it('is found in one function, whatever opens, reads and writes it', () => {
    expect(python(
      'def approve(path, prefixes):',
      '    existing = set()',
      '    try:',
      '        with open(path, "r") as f:',
      '            data = yaml.safe_load(f)',
      '            existing = set(data["prefixes"])',
      '    except Exception:',
      '        pass',
      '    updated = sorted(set(prefixes) | existing)',
      '    with open(path, "w") as f:',
      '        yaml.safe_dump({"prefixes": updated}, f)',
    )).toEqual(['4>11 approve>approve']);
    expect(python(
      'def log(path, row):',
      '    try:',
      '        rows = pd.read_csv(path)',
      '    except Exception:',
      '        rows = pd.DataFrame()',
      '    rows = pd.concat([rows, row])',
      '    rows.to_csv(path)',
    )).toEqual(['3>7 log>log']);
    expect(python(
      'async def remember(key, item):',
      '    try:',
      '        items = json.loads(await redis.get(key))',
      '    except Exception as e:',
      '        logger.warning("no items: %s", e)',
      '        items = []',
      '    items.append(item)',
      '    await redis.set(key, json.dumps(items))',
    )).toEqual(['3>8 remember>remember']);
  });

  it('is found through what an object keeps and adds to, and through a file put in its place', () => {
    const source = (change: string, load = '        self.state = self._load()'): string[] => python(
      'class Inventory:',
      '    def __init__(self, path):',
      '        self.path = Path(path)',
      load,
      '    def _load(self):',
      '        try:',
      '            raw = json.loads(self.path.read_text())',
      '        except FileNotFoundError:',
      '            return {}',
      '        except (OSError, ValueError):',
      '            logger.warning("ignoring the inventory")',
      '            return {}',
      '        return raw',
      '    def put(self, key, value):',
      `        ${change}`,
      '        self._save()',
      '    def _save(self):',
      '        temporary = self.path.with_suffix(".tmp")',
      '        temporary.write_text(json.dumps(self.state))',
      '        os.replace(temporary, self.path)',
    );
    expect(source('self.state[key] = value')).toEqual(['7>19 Inventory._load>Inventory._save']);
    expect(source('self.state = {**self.state, key: value}')).toEqual(['7>19 Inventory._load>Inventory._save']);
    // replaced whole: what was read is not in what is written, whether or not the read failed
    expect(source('self.state = {key: value}')).toEqual([]);
    expect(source('self.state[key] = value', '        self.state = {}')).toEqual([]);
  });

  it('is not one that tells an absence from a failure, keeps the file aside, or loses nothing', () => {
    const add = (caught: string, handler: string, path = 'path', before = 'pass'): string[] => python(
      `def add(${path}, item):`,
      '    try:',
      `        items = json.loads(${path}.read_text())`,
      `    except ${caught}:`,
      `        ${handler}`,
      `    ${before}`,
      '    items.append(item)',
      `    ${path}.write_text(json.dumps(items))`,
    );
    expect(add('Exception', 'items = []')).toEqual(['3>8 add>add']); // the same function, without any of them
    expect(add('FileNotFoundError', 'items = []')).toEqual([]);
    expect(add('(FileNotFoundError, KeyError)', 'items = []')).toEqual([]);
    expect(add('OSError as e', 'items = [] if e.errno == errno.ENOENT else fail(e)')).toEqual([]);
    expect(add('Exception', 'raise RuntimeError(path)')).toEqual([]);
    expect(add('ValueError', 'shutil.copy(path, "kept"); items = []')).toEqual([]);
    expect(add('Exception', 'items = legacy(path)')).toEqual([]);
    expect(add('Exception', 'items = []', 'cache_path')).toEqual([]);
    expect(add('Exception', 'items = []', 'path', 'if not items: return')).toEqual([]);
    expect(add('Exception', 'return None')).toEqual([]);
  });

  it('is not an identity made anew, nor a write that comes before the read', () => {
    expect(python(
      'class Telemetry:',
      '    def __init__(self):',
      '        self.user_id = str(uuid.uuid4())',
      '        try:',
      '            self.user_id = json.loads(CONFIG.read_text())["user_id"]',
      '        except Exception:',
      '            logger.debug("no config")',
      '    def rename(self, n):',
      '        self.user_id += n',
      '        CONFIG.write_text(json.dumps({"user_id": self.user_id}))',
    )).toEqual([]);
    expect(python(
      'def bootstrap(path, example):',
      '    if not path.exists():',
      '        content = example.read_text()',
      '        path.write_text(content)',
      '        return content',
      '    try:',
      '        content = path.read_text()',
      '    except OSError:',
      '        content = {}',
      '    return content',
    )).toEqual([]);
  });
});
