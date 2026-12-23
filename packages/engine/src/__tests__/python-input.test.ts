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
    ['declared as any object, with nothing more said', 'await db.insert(payload)', '(payload: dict)'],
    ['declared as any object by its typing name', 'await db.insert(payload)', '(payload: Dict[str, Any])'],
    ['declared as any object or none', 'await db.insert(payload)', '(payload: dict | None = None)'],
    ['an object of anything, by another name for it', 'calls.append(body)', '(body: dict[str, object])'],
    ['a list of any objects', 'await db.insert_many(rows)', '(rows: List[Dict[str, Any]])'],
    ['a model that another parameter is filled with is not the body\'s', 'data = await request.json()\nawait db.insert(data)', '(request: Request, user: UserModel = Depends(current_user))'],
    ['an uploaded file kept under the name it came with', 'f = request.files[""]\nf.save(folder + f.filename)', ''],
    ['every value of a form or a query string, as they came', 'db.insert(request.values.to_dict())', ''],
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
    ['by a model in the signature, beside a parameter filled elsewhere', 'await db.insert(item)', '(item: ItemIn, user: UserModel = Depends(current_user))'],
    ['by the type of an object\'s values', 'await save(discounts)', '(discounts: dict[str, float], user: UserAPIKeyAuth = Depends(user_api_key_auth))'],
    ['by the type of a list\'s items', 'await remove(ids)', '(ids: list[int])'],
    ['by the model a list is made of', 'await add(items)', '(items: List[ItemIn] = Body(...))'],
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
    ['only values of the address are declared', 'await db.insert(q)', '(q: str = Query(None), limit: int = 10)'],
    ['a list the address is asked for', 'await find(tags)', '(tags: list[str] = Query(default=[]))'],
    ['a list the address is asked for, described in words that hold brackets and commas', 'await find(tags)', '(\n    tag: str | None = Query(default=None, description="One tag (optional)"),\n    tags: list[str] | None = Query(\n        default=None,\n        description="Several (optional, takes precedence over tag)",\n    ),\n    user: UserAPIKeyAuth = Depends(user_api_key_auth),\n)'],
    ['a list declared with where it is from', 'await find(tags)', '(tags: Annotated[list[str], Query()] = None)'],
  ])('%s', (_what, code, params) => {
    expect(bodyUse(code, params)).toEqual({ reads: false, checks: false });
  });
});

// Django's and the REST framework's request: `request.POST`, `request.FILES`, `request.body` (bytes it holds), `request.data`.
// A view's parameters say nothing of the body, so none are given.
describe('a Django view that reads the body and does not check it', () => {
  it.each([
    ['a field of a form taken as it came', 'title = request.POST[""]\nArticle.objects.create(title=title)'],
    ['the bytes parsed by hand', 'order = json.loads(request.body)\nsave(order)'],
    ['a field of the parsed body used in place', 'note = get_object_or_404(Notes, id=request.data[""])\nnote.delete()'],
    ['an uploaded file stored', 'upload = request.FILES[""]\nstore(upload)'],
    ['a list of fields under another name for the form', 'post = request.POST\nids = post.getlist("")\nThing.objects.filter(id__in=ids).delete()'],
    ['a form made of the body and never asked whether it is valid', 'form = DeleteForm(request.POST, instance=thing)\nthing.delete()'],
  ])('%s', (_what, code) => {
    expect(bodyUse(code, '')).toEqual({ reads: true, checks: false });
  });
});

describe('a Django view that checks the body', () => {
  it.each([
    ['a form asked whether it is valid', 'form = ArticleForm(request.POST)\nif form.is_valid():\n    form.save()'],
    ['a form given the body over several lines', 'form = RefundForm(\n    request.POST,\n    order=order,\n)\nif not form.is_valid():\n    return bad()'],
    ['a serializer', 'serializer = NoteSerializer(data=request.data)\nserializer.is_valid(raise_exception=True)'],
    ['a form asked in the expression that makes it', 'if ArticleForm(request.POST).is_valid():\n    done()'],
    ['forms asked one by one', 'forms = [make(request.POST, prefix=p) for p in parts]\nfor form in forms:\n    if form.is_valid():\n        form.save()'],
    ['a value held against the ones allowed', 'theme = request.POST.get("", "")\nif theme in ("", "", ""):\n    profile.theme = theme'],
    ['a value held against a constant', 'kind = request.POST[""]\nif kind not in KINDS:\n    return bad()'],
    ['a function that says whether it is valid', 'code = request.POST.get("", "")\nif not is_valid_uuid_string(code):\n    return bad()'],
    ['a pattern it has to match', 'token = request.POST.get("", "").strip()\nif token and re.fullmatch(r"", token):\n    save(token)'],
    ['a number made of it', 'count = int(request.POST[""])\nsave(count)'],
  ])('%s', (_what, code) => {
    expect(bodyUse(code, '')).toEqual({ reads: true, checks: true });
  });
});

describe('a Django view that only asks about the body', () => {
  it.each([
    ['whether a field is there', 'if request.method == "" and "" in request.POST:\n    profile.totp = None\n    profile.save()'],
    ['whether a field is the value expected', 'if request.POST.get("") == request.user.email:\n    user.delete()'],
    ['whether a switch is on', 'if request.POST.get("") == "":\n    channel.checks.add(check)\nelse:\n    channel.checks.remove(check)'],
    ['whether a field is set', 'if request.POST.get("") and ids:\n    purge(ids)'],
    ['whether a field is one of a few values', 'if request.POST.get("") in ("", ""):\n    mark_failed()'],
  ])('%s', (_what, code) => {
    expect(bodyUse(code, '')).toEqual({ reads: false, checks: false });
  });
});

