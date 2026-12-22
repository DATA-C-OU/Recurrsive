/**
 * A Python handler that takes values from the request's body without checking
 * them is reported; one whose signature, schema or own checks refuse a body
 * that does not fit is not, and neither is one that only passes the bytes on.
 */

import { describe, expect, it } from 'vitest';
import { bodyUse } from '../extract/python-input.js';

const REQUEST = '(request: Request)';

describe('a body read and not checked', () => {
  it.each([
    ['stored as it came', 'data = await request.json()\nawait db.insert(data)', REQUEST],
    ['spread into a record: a field nobody meant to accept is accepted', 'user = User(**request.get_json())\ndb.session.add(user)', ''],
    ['fields taken one by one', 'form = await request.form()\nname = form.get("")\nawait rename(name)', REQUEST],
    ['bytes parsed by hand', 'raw = await request.body()\ndata = json.loads(raw)\nawait db.insert(data)', REQUEST],
    ['parsed in one expression', 'data = orjson.loads(await request.body())\nreturn await save(data)', REQUEST],
    ['a query string is a format, not a check', 'fields = parse_qs((await request.body()).decode())\nsave(fields)', REQUEST],
    ['declared as any object', 'await db.insert(data)', '(data: dict = Body(...))'],
    ['annotated as any object', 'await db.insert(data)', '(data: Annotated[dict[str, Any], Body()])'],
    ['something else is checked', 'data = await request.json()\nif not isinstance(limit, int):\n    raise E()\nvalidate_token(token)\nawait db.insert(data)', REQUEST],
  ])('%s', (_what, code, params) => {
    expect(bodyUse(code, params)).toEqual({ reads: true, checks: false });
  });
});

describe('a body that is checked', () => {
  it.each([
    ['by a model in the signature', 'await create(team)', '(team: TeamCreate)'],
    ['by a form declared in the signature', 'await save(file)', '(request: Request, purpose: str = Form(...), file: UploadFile = File(...))'],
    ['by a schema', 'data = Team.model_validate(await request.json())', REQUEST],
    ['by a schema, under another name', 'body = await request.json()\nparams = body.get("")\nchecked: Final = ADAPTER.validate_python(params)', REQUEST],
    ['by a function named for it', 'raw: Final = await request.json()\ndata = _parse_update(raw)', REQUEST],
    ['by hand, field by field', 'form = await request.form()\ntoken: Final = form.get("")\nif not isinstance(token, str) or not token:\n    raise E()', REQUEST],
    ['a code compared with the one that is expected', 'fields = parse_qs((await request.body()).decode())\ncode = (fields.get("") or [""])[0]\ndigest = _hash(code)\nif not secrets.compare_digest(\n    digest, expected\n):\n    raise E()', REQUEST],
    ['a body declared as any object, then by a schema', 'team = Team.model_validate(data)', '(data: dict = Body(...))'],
    ['a list with a type of its own', 'await add(ids)', '(ids: Ids = Body(...))'],
  ])('%s', (_what, code, params) => {
    expect(bodyUse(code, params)).toEqual({ reads: true, checks: true });
  });
});

describe('a body that is not read', () => {
  it.each([
    ['a proxy passes the bytes on', 'content = await request.body()\nreturn await client.request(method, url, content=content)', REQUEST],
    ['a signature is made of the bytes', 'raw = await request.body()\nif not hmac.compare_digest(sign(raw), given):\n    raise E()', REQUEST],
    ['another document is parsed', 'raw = await request.body()\nsettings = json.loads(path.read_text())\nreturn await forward(raw)', REQUEST],
    ['nothing of the request is used', 'return await run()', REQUEST],
  ])('%s', (_what, code, params) => {
    expect(bodyUse(code, params)).toEqual({ reads: false, checks: false });
  });
});
