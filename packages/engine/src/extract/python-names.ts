/** What the functions and the methods Python's code calls do with a value, by their names: the language's, its library's, and those of the frameworks that read a request. */

/** Functions that give a number, a flag or a fingerprint: nothing of what they are handed. */
export const ANSWERS: ReadonlySet<string> = new Set([
  'int', 'float', 'bool', 'len', 'abs', 'round', 'ord', 'hash', 'id', 'isinstance', 'issubclass', 'hasattr', 'callable', 'any', 'all', 'sum', 'range', 'type', 'complex', 'divmod', 'pow',
  'UUID', 'Decimal', 'ip_address', 'ip_network', 'strptime', 'fromisoformat', 'fromtimestamp', 'md5', 'sha1', 'sha256', 'sha512', 'blake2b', 'generate_password_hash', 'check_password_hash', 'make_password', 'hashpw', 'checkpw',
]);
/** Methods that ask something of what they are called on. */
export const ASKS: ReadonlySet<string> = new Set([
  'startswith', 'endswith', 'isdigit', 'isalnum', 'isalpha', 'isnumeric', 'isdecimal', 'isidentifier', 'isspace', 'islower', 'isupper', 'istitle', 'isprintable', 'isascii',
  'hexdigest', 'digest', 'timestamp', 'total_seconds', 'is_file', 'is_dir', 'is_valid', 'issubset', 'issuperset', 'isdisjoint', '__len__',
]);
/** Of a text or a list, where something is in it, or how often; of anything else (`self.repo.find(name)`), what its own class makes of the name. */
export const ASKS_OF_TEXT: ReadonlySet<string> = new Set(['count', 'index', 'rindex', 'find', 'rfind', 'exists']);
/** A function that writes a value so that it cannot end where it stands, by its name: `shlex.quote`, `escape_string`, `sql.Identifier`. */
export const ESCAPES = /^(escape|quote)([A-Z_]|$)|_(escape|quote|quoted|escaped)$|^(Identifier|Literal|Placeholder|mogrify|sqlescape\w*|list2cmdline)$/;
/** Functions that give what they are handed, whole. */
export const GIVES_BACK: ReadonlySet<string> = new Set(['dict', 'list', 'tuple', 'set', 'frozenset', 'sorted', 'reversed', 'iter', 'copy', 'deepcopy', 'cast', 'jsonable_encoder', 'loads', 'safe_load', 'ensure_future', 'shield', 'parse_qs', 'parse_qsl', 'MultiDict', 'OrderedDict', 'defaultdict']);
/** Functions that give the text they are handed, written another way, or a text of those they are handed. */
export const REWRITES: ReadonlySet<string> = new Set([
  'str', 'bytes', 'bytearray', 'repr', 'ascii', 'format', 'unquote', 'unquote_plus', 'fsencode', 'fsdecode', 'b64decode', 'urlsafe_b64decode', 'join', 'normpath', 'abspath', 'realpath', 'expanduser', 'basename', 'dirname',
  'urljoin', 'urlparse', 'urlsplit', 'urlunparse', 'urlunsplit', 'urldefrag', 'Path', 'PurePath', 'PosixPath', 'URL', 'dedent', 'indent', 'text', 'SQL', 'RawSQL', 'literal_column', 'mark_safe', 'force_str', 'compile', 'smart_str', 'min', 'max', 'next',
]);
/** Functions that write a name so that it is one plain name: letters, digits, `_`, `-` and `.`. */
export const MAKES_PLAIN: ReadonlySet<string> = new Set(['secure_filename', 'slugify', 'get_valid_filename']);
/** Methods that give what they are handed once it has been checked against a schema. */
export const CHECKS_SHAPE: ReadonlySet<string> = new Set(['model_validate', 'model_validate_json', 'parse_obj', 'parse_raw', 'validate_python', 'validate_json', 'load', 'from_dict', 'from_orm']);
/** Methods that read one value of what they are called on, by its name. */
export const GIVES_NAMED: ReadonlySet<string> = new Set(['get', 'pop', 'setdefault', 'getlist', 'getall', 'getone', 'get_all', 'getfirst']);
/** Methods that give the same object, or a plain one of what it holds. */
export const GIVES_SAME: ReadonlySet<string> = new Set(['copy', 'dict', 'model_dump', 'model_dump_json', 'to_dict', 'as_dict', '_asdict', 'model_copy', 'get_json', 'dump', 'lists']);
/** Methods that take a text apart: a list of its pieces. */
export const TAKES_APART: ReadonlySet<string> = new Set(['split', 'rsplit', 'splitlines', 'partition', 'rpartition', 'findall', 'groups']);
/** Methods that bind values to a query beside its text. */
export const BINDS: ReadonlySet<string> = new Set(['bindparams', 'params', 'bind_params', 'execution_options', 'columns', 'bind']);
/** Methods that give the text, the bytes or the path they are called on, written another way; any other method is asked what it gives. */
export const GIVES_TEXT: ReadonlySet<string> = new Set([
  'strip', 'lstrip', 'rstrip', 'lower', 'upper', 'casefold', 'title', 'capitalize', 'swapcase', 'decode', 'encode', 'zfill', 'ljust', 'rjust', 'center', 'expandtabs', 'removeprefix', 'removesuffix', 'translate',
  'read', 'readline', 'readlines', 'getvalue', 'tobytes', 'hex', 'as_posix', 'resolve', 'absolute', 'expanduser', 'joinpath', 'with_suffix', 'with_name', 'relative_to', 'geturl', '_replace', 'group', 'result', 'unwrap',
  'get_secret_value', 'unicode_string', 'human_repr', 'with_query', 'with_path', 'update_query', 'to_url', 'as_string', 'as_uri',
]);
/** Methods that put what they are handed into the list or the object they are called on. */
export const PUTS_IN: ReadonlySet<string> = new Set(['append', 'extend', 'insert', 'add', 'update']);

/** A number written into a text by a format: `{total:.2f}`, `%d`. */
export const NUMBER_FORMAT = /^:?[^{}]*[bcdoxXeEfFgGn%]$/;
/** The conversions of a `%` format: a name in brackets, flags and widths, and the letter. */
export const CONVERSION = /%(?:\((\w+)\))?[-+ #0]*(?:\*|[1-9]\d*)?(?:\.\d+)?[hlL]?([a-zA-Z%])/g;
/** The replacements of a `str.format` text: doubled braces, or a field with its conversion and format. */
export const REPLACEMENT = /\{\{|\}\}|\{([^{}:!]*)(?:![rsa])?(:[^{}]*)?\}/g;

/** How Python names a class: `Order`, `_Page`; not a constant (`SORTS`). */
export const IS_CLASS = /^_*[A-Z](?=\w*[a-z])/;
