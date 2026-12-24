/**
 * How Go is written every day, where a reading of one line alone says what
 * is not so: a name given another value on the way, a handler made by a
 * function that is given what it needs, a check of a certificate done by the
 * code itself. Each case is one an independent review of the reader found
 * read wrongly before it was released.
 */

import { describe, expect, it } from 'vitest';
import { analyzeProject } from '../index.js';
import { extractGo } from '../extract/go.js';
import { facts, file, go, project, routes } from './go-project.js';

const HANDLER = 'func one(w http.ResponseWriter, r *http.Request) {}';
const reported = async (rule: string, files: Record<string, string>): Promise<string[]> =>
  (await analyzeProject(await project(files), { gitHistory: false })).findings.filter((f) => f.metadata?.['rule_id'] === rule).map((f) => f.description.split('\n')[0]!);

describe('a request whose limit is set on the way', () => {
  const waits = (...body: string[]): string[] => extractGo('a.go', file(['context', 'net/http', 'time'], ...body)).outbound.map((o) => `${o.target ?? '-'} ${o.timeout}`);
  const send = '\treq, _ := http.NewRequestWithContext(ctx, "GET", "https://x", nil)\n\thttp.DefaultClient.Do(req)\n}';

  it('has one where every way there sets it, none where no way does, and is not judged where only some do', () => {
    expect(waits('func f(d time.Duration) {', '\tctx := context.Background()', '\tif d > 0 {', '\t\tvar cancel context.CancelFunc', '\t\tctx, cancel = context.WithTimeout(ctx, d)', '\t\tdefer cancel()', '\t}', send)).toEqual(['https://x unknown']);
    expect(waits('func f(d time.Duration) {', '\tctx := context.Background()', '\tctx, cancel := context.WithTimeout(ctx, d)', '\tdefer cancel()', send)).toEqual(['https://x present']);
    expect(waits('func f() {', '\tctx := context.Background()', '\tctx = context.WithValue(ctx, "k", 1)', send)).toEqual(['https://x absent']);
    // What an arm that returns sets is not what follows it
    expect(waits('func f(d time.Duration) {', '\tctx := context.Background()', '\tif d > 0 {', '\t\tctx, _ = context.WithTimeout(ctx, d)', '\t\tuse(ctx)', '\t\treturn', '\t}', send)).toEqual(['https://x absent']);
  });

  it('is read through a client replaced, handed over to be set up, or given a transport that waits so long', () => {
    expect(waits('func f(own *http.Client) {', '\tclient := &http.Client{}', '\tif own != nil {', '\t\tclient = own', '\t}', '\tclient.Get("https://a")', '}')).toEqual(['https://a unknown']);
    expect(waits('func f() {', '\tclient := &http.Client{}', '\tconfigure(client)', '\tclient.Get("https://a")', '}')).toEqual(['https://a unknown']);
    expect(waits('func f() {', '\ttr := &http.Transport{}', '\tc := &http.Client{Transport: tr}', '\ttr.ResponseHeaderTimeout = time.Second', '\tc.Get("https://a")', '}')).toEqual(['https://a unknown']);
    // Zero is no limit; another function's client of the same name is another client
    expect(waits('func f() {', '\tclient := &http.Client{Timeout: 0}', '\tclient.Get("https://a")', '}', 'func g() {', '\tclient := &http.Client{}', '\tclient.Timeout = time.Second', '}')).toEqual(['https://a absent']);
    expect(waits('func f(ctx context.Context) {', '\treq, _ := http.NewRequest("GET", "https://a", nil)', '\treq = req.WithContext(ctx)', '\thttp.DefaultClient.Do(req)', '}')).toEqual(['https://a unknown']);
  });

  it('has the one the program gives the client all its packages share', async () => {
    const files = { 'store/get.go': go('package store', 'import "net/http"', 'func Get() { http.Get("https://a") }') };
    const main = (...set: string[]): string => go('package main', 'import (\n\t"net/http"\n\t"time"\n)', 'func main() {', ...set, '\ttime.Sleep(1)\n}');
    expect((await facts({ ...files, 'main.go': main() })).outbound.map((o) => o.timeout)).toEqual(['absent']);
    expect((await facts({ ...files, 'main.go': main('\thttp.DefaultClient.Timeout = 10 * time.Second') })).outbound.map((o) => o.timeout)).toEqual(['unknown']);
    expect((await facts({ ...files, 'main.go': main('\thttp.DefaultTransport.(*http.Transport).ResponseHeaderTimeout = time.Second') })).outbound.map((o) => o.timeout)).toEqual(['unknown']);
  });
});

describe('a certificate that is checked, or whose check is a choice', () => {
  const unchecked = (...body: string[]): number => extractGo('a.go', file(['crypto/tls'], ...body)).dangerous.length;

  it('is not one the code leaves unchecked: it checks it itself, or a setting says so, however the setting is asked', () => {
    expect(unchecked('func f() *tls.Config {', '\treturn &tls.Config{InsecureSkipVerify: true, VerifyConnection: pinned}', '}')).toBe(0);
    expect(unchecked('func f() *tls.Config {', '\tc := &tls.Config{InsecureSkipVerify: true}', '\tc.VerifyPeerCertificate = pinned', '\treturn c', '}')).toBe(0);
    const set = (condition: string): number => unchecked('func f(c Cfg, t *tls.Config) {', `\tif ${condition} {`, '\t\tt.InsecureSkipVerify = true', '\t}', '}');
    for (const asked of ['!c.VerifyTLS', '!c.Verify', 'c.StrictTLS == false', 'c.SkipVerify', 'c.Dev && c.AllowSelfSigned', 'mode == "skip-verify"']) expect(set(asked), asked).toBe(0);
    for (const asked of ['c.VerifyTLS', '!c.SkipVerify', 'c.Host != ""', 'c.Verify != false']) expect(set(asked), asked).toBe(1);
    expect(unchecked('func f(c Cfg, t *tls.Config) {', '\tswitch {', '\tcase c.SkipVerify:', '\t\tt.InsecureSkipVerify = true', '\t}', '\tswitch c.SSLMode {', '\tcase "require":', '\t\tt.InsecureSkipVerify = true', '\t}', '}')).toBe(0);
    expect(unchecked('func WithInsecureSkipVerify() Option {', '\treturn func(c *tls.Config) { c.InsecureSkipVerify = true }', '}')).toBe(0);
  });

  it('is one where nothing asks', () => {
    expect(unchecked('func f() *tls.Config { return &tls.Config{InsecureSkipVerify: true} }', 'func newInsecure() *tls.Config { return &tls.Config{InsecureSkipVerify: true} }')).toBe(2);
    // A setting of the project's own type says what it offers
    expect(unchecked('type Config struct{ InsecureSkipVerify bool }', 'func f() Config { return Config{InsecureSkipVerify: true} }')).toBe(0);
  });
});

describe('a router of Go on its way', () => {
  it('answers where each value it is given does', async () => {
    const f = await facts({ 'a.go': file(['net/http', 'github.com/gorilla/mux'], 'func f(sub bool) {', '\tr := mux.NewRouter()', '\tr.HandleFunc("/health", one).Methods("GET")',
      '\tr = r.PathPrefix("/api/v1").Subrouter()', '\tr.HandleFunc("/health", one).Methods("GET")', '\tif sub {', '\t\tr = r.PathPrefix("/sub").Subrouter()', '\t}', '\tpath := "/one"', '\tr.HandleFunc(path, one)', '\tpath = "/two"', '\tr.HandleFunc(path, one)', '}', HANDLER) });
    expect(f.endpoints.map((e) => [e.path, ...e.otherAddresses ?? []])).toEqual([['/health'], ['/api/v1/health'], ['/api/v1/one', '/api/v1/sub/one'], ['/api/v1/two', '/api/v1/sub/two']]);
    expect(new Set(f.endpoints.slice(0, 2).map((e) => e.router)).size).toBe(2);
  });

  it('is made in place, for one verb, or within a type of the project\'s', async () => {
    const f = await facts({ 'a.go': file(['net/http', 'github.com/gorilla/mux', 'github.com/go-chi/chi/v5'], 'type API struct{ chi.Router }',
      'func f() {', '\tr := mux.NewRouter().PathPrefix("/api").Subrouter()', '\tr.HandleFunc("/login", one).Methods("POST")', '\tgets := r.Methods("GET").Subrouter()', '\tgets.HandleFunc("/products", one)', '\thttp.Handle("/", r)', '}',
      'func (a *API) routes() {', '\ta.Get("/a", one)', '\ta.Route("/b", func(r chi.Router) { r.Get("/c", one) })', '}', HANDLER) });
    expect(routes(f)).toEqual(['POST /api/login one', 'GET /api/products one', 'GET /a one', 'GET /b/c one']);
    expect(f.endpoints.every((e) => e.otherAddresses === undefined)).toBe(true);
  });

  it('is told from another the same function is handed', async () => {
    const f = await facts({ 'a.go': file(['github.com/gin-gonic/gin'], 'func Serve(r *gin.Engine) { register(r.Group("/public"), r.Group("/private")) }',
      'func register(public, private *gin.RouterGroup) {', '\tpublic.POST("/login", login)', '\tprivate.GET("/me", me)', '}', 'func login(c *gin.Context) {}', 'func me(c *gin.Context) {}') });
    expect(routes(f)).toEqual(['POST /public/login login', 'GET /private/me me']);
  });

  it('is mounted where what a function makes answers, whatever wraps it, in this package or another', async () => {
    const f = await facts({
      'main.go': file(['net/http', 'example.com/shop/users'], 'func main() {', '\tmux := http.NewServeMux()', '\tmux.Handle("/users/", http.StripPrefix("/users", users.Routes()))', '\tmux.Handle("/orders/", logged(orders()))', '\tmux.Handle("/health", health(mux))', '}',
        'func orders() (m *http.ServeMux) {', '\tm = http.NewServeMux()', '\tm.HandleFunc("GET /orders/{id}", one)', '\treturn', '}', 'func logged(h http.Handler) http.Handler { return h }', 'func health(m *http.ServeMux) http.Handler { return nil }', HANDLER),
      'users/routes.go': go('package users', 'import "net/http"', 'func Routes() http.Handler {', '\tm := http.NewServeMux()', '\tm.HandleFunc("GET /search", search)', '\treturn secure(m)', '}', 'func secure(h http.Handler) http.Handler { return h }', 'func search(w http.ResponseWriter, r *http.Request) {}'),
    });
    expect(routes(f)).toEqual(['GET /orders/{id} one', 'GET /users/search search']);
  });
});

describe('what answers a route of Go', () => {
  it('is told by its signature from what it needs and what wraps it', async () => {
    const f = await facts({ 'a.go': file(['net/http'], 'type S struct{}', 'type Orders struct{}', 'func f(s *S) {', '\tstore := NewStore("dsn")', '\tmux := http.NewServeMux()',
      '\tmux.Handle("GET /a", handleUsers(store, NewStore("b")))', '\tmux.Handle("GET /b", requireAuth(s.verify, s.create))', '\tmux.Handle("GET /c", withStore(NewStore("c"), s.create))', '\tmux.Handle("GET /d", wrap(s.onError, s.create))',
      '\tmux.Handle("GET /e", wrap(nil, handleUsers(store)))', '\tmux.Handle("GET /f", NewOrders(store))', '}',
      'func NewStore(dsn string) *Store { return nil }', 'func handleUsers(s ...*Store) http.Handler { return nil }', 'func requireAuth(v func(string) bool, h http.HandlerFunc) http.Handler { return h }', 'func withStore(s *Store, h http.HandlerFunc) http.Handler { return h }',
      'func wrap(e func(http.ResponseWriter, *http.Request, error), h http.Handler) http.Handler { return h }', 'func NewOrders(s *Store) *Orders { return nil }', 'func (o *Orders) ServeHTTP(w http.ResponseWriter, r *http.Request) {}',
      'func (s *S) verify(token string) bool { return true }', 'func (s *S) create(w http.ResponseWriter, r *http.Request) {}', 'func (s *S) onError(w http.ResponseWriter, r *http.Request, err error) {}') });
    expect(routes(f)).toEqual(['GET /a handleUsers', 'GET /b S.create', 'GET /c S.create', 'GET /d S.create', 'GET /e handleUsers', 'GET /f Orders.ServeHTTP']);
    // What it does with a body is not read of Go yet, so nothing is said of it
    expect(new Set(f.endpoints.map((e) => e.readsBody))).toEqual(new Set(['unknown']));
  });

  it('is no client of the project\'s, no bot and no value handed to one', async () => {
    const f = await facts({ 'a.go': file(['net/http', 'gopkg.in/telebot.v3'], 'type Client struct{}', 'func (c *Client) POST(path string, body, out any) error { return nil }',
      'func f(c *Client, b *telebot.Bot, u User) {', '\tc.POST("/partner/invitations", u, nil)', '\tb.Handle("/start", func(c telebot.Context) error { return nil })', '}') });
    expect(f.endpoints).toEqual([]);
  });

  it('is written with its verb, its host and what the code begins its path with', async () => {
    const f = await facts({ 'a.go': file(['net/http'], 'const base = "/api/v1"', 'type S struct{ prefix string }', 'func (s *S) f(mux *http.ServeMux) {', '\tmux.HandleFunc("GET "+s.prefix+"/orders", one)', '\tmux.HandleFunc(http.MethodPost+" "+base+"/items", one)',
      '\tmux.HandleFunc("GET api.example.com/x", one)', '\tmux.HandleFunc("admin.example.com/x", one)', '\tmux.HandleFunc("PROPFIND /files/", one)', '}', HANDLER) });
    expect(routes(f)).toEqual(['GET /orders one', 'POST /api/v1/items one', 'GET /x one', 'ALL /x one', 'PROPFIND /files/ one']);
    expect(f.endpoints.map((e) => e.asksMore)).toEqual([undefined, undefined, 'api.example.com', 'admin.example.com', undefined]);
  });
});

describe('the same route twice in Go', () => {
  const twice = async (...body: string[]): Promise<string[]> => reported('api.duplicate-route', { 'a.go': file(['net/http', 'github.com/gorilla/mux'], ...body, HANDLER) });

  it('is one a second registration of the same router makes', async () => {
    expect(await twice('func f() {', '\thttp.HandleFunc("/x", one)', '\thttp.HandleFunc("/x", one)', '}')).toEqual(['/x (any method) is registered 2 times in a.go.']);
  });

  it('is not two that ask for something else of a request, or that need not both run', async () => {
    expect(await twice('func f() {', '\tr := mux.NewRouter()', '\tr.HandleFunc("/x", one).Methods("GET").Queries("q", "{q}")', '\tr.HandleFunc("/x", one).Methods("GET").Host("a.example.com")', '\tr.HandleFunc("/x", one).Methods("GET")', '}')).toEqual([]);
    expect(await twice('func api() { http.HandleFunc("/healthz", one) }', 'func worker() { http.HandleFunc("/healthz", one) }')).toEqual([]);
    expect(await twice('type S struct{ mux *http.ServeMux }', 'func f(a, b *S) {', '\ta.mux.HandleFunc("/x", one)', '\tb.mux.HandleFunc("/x", one)', '}')).toEqual([]);
  });
});

describe('the variables a Go program reads by another name', () => {
  const env = async (files: Record<string, string>): Promise<string[]> => (await facts(files)).envVars.map((e) => `${e.sets ? 'sets ' : ''}${e.name}`).sort();

  it('are those a constant holds, here or in another package, and those a helper hands to a helper', async () => {
    expect(await env({
      'main.go': file(['os', 'example.com/shop/config'], 'const tokenName = "SHOP_TOKEN"', 'func f() {', '\tos.Getenv(tokenName)', '\tos.Getenv(config.Region)', '\tconfig.Int("SHOP_MAX", 5)', '\tlabel("NOT_ONE")', '}', 'func label(name string) {}'),
      'config/env.go': go('package config', 'import "os"', 'const Region = "SHOP_REGION"', 'func Int(name string, d int) int { return parse(get(name, ""), d) }', 'func get(key, d string) string { return os.Getenv(key) }', 'func parse(v string, d int) int { return d }'),
    })).toEqual(['SHOP_MAX', 'SHOP_REGION', 'SHOP_TOKEN']);
  });

  it('are named with what the configuration is filled under, and are written down under a longer name', async () => {
    const config = (fill: string): string => file(['github.com/kelseyhightower/envconfig'], 'type Config struct {', '\tHost string `envconfig:"DB_HOST"`', '}', `func f(c *Config) { ${fill} }`);
    expect(await env({ 'a.go': config('envconfig.Process("shop", c)') })).toEqual(['SHOP_DB_HOST']);
    const other = { 'go.mod': 'module example.com/shop\n', 'main.go': go('package app', 'import "os"', 'func g() { os.Getenv("OTHER") }'), 'a.go': config('fill(c)') };
    expect(await reported('docs.undocumented-env-vars', { ...other, '.env.example': 'SHOP_DB_HOST=\n' })).toEqual(['1 variable read in code is in no document and not in .env.example: OTHER.']);
    expect(await reported('docs.undocumented-env-vars', { ...other, '.env.example': 'DB_HOSTS=\n' })).toEqual(['2 variables read in code are in no document and not in .env.example: DB_HOST, OTHER.']);
    expect(await env({ 'a.go': go('package app', 'type Config struct {', '\tDB Database `env:", prefix=DB_"`', '}', 'type Database struct {', '\tHost string `env:"HOST"`', '}') })).toEqual(['DB_HOST']);
  });

  it('are not those it sets itself, for itself or for a process it starts', async () => {
    expect(await env({ 'a.go': file(['fmt', 'os', 'os/exec'], 'const marker = "SHOP_CHILD"', 'func f(c *exec.Cmd, cfg Cfg, p string) {', '\tos.Setenv("SHOP_MODE", "web")', '\tc.Env = append(os.Environ(), marker+"=1", "SHOP_PATH="+p, fmt.Sprintf("SHOP_ID=%d", 3), "TOKEN="+os.Getenv("TOKEN"))', '\tcfg.Env["SHOP_UMASK"] = p', '}') }))
      .toEqual(['TOKEN', 'sets SHOP_CHILD', 'sets SHOP_ID', 'sets SHOP_MODE', 'sets SHOP_PATH', 'sets SHOP_UMASK']);
  });
});

describe('a Go project as it is kept', () => {
  it('has files that are run by themselves, an explanation above a dropped error, and modules of its own', async () => {
    const f = await facts({ 'gen.go': go('//go:build ignore', '', 'package main', 'func main() {}'), 'app.go': go('package app', 'func f() {', '\t// best effort: the cache is rebuilt anyway', '\tif err := g(); err != nil {', '\t}', '}'),
      'go.mod': 'module example.com/shop\n\nrequire (\n\texample.com/tools v0.0.0\n)\n\nreplace example.com/tools => ./tools\n' });
    expect(f.files.find((x) => x.path === 'gen.go')?.role).toBe('script');
    expect(f.errorHandling).toEqual([]);
    expect(f.packages[0]!.dependencies).toEqual({});
  });

  it('serves the description of its API, which is no operation of it', async () => {
    const spec = go('openapi: 3.0.0', 'info: { title: t, version: "1" }', 'paths:', '  /orders:', '    get: { responses: { "200": { description: ok } } }');
    const server = (...more: string[]): string => file(['github.com/gin-gonic/gin'], 'func f(r *gin.Engine) {', '\tr.GET("/orders", h)', '\tr.GET("/swagger/*any", h)', '\tr.GET("/openapi.json", h)', '\tr.GET("/docs", h)', ...more, '}', 'func h(c *gin.Context) {}');
    expect(await reported('api.spec-drift', { 'openapi.yaml': spec, 'a.go': server() })).toEqual([]);
    expect(await reported('api.spec-drift', { 'openapi.yaml': spec, 'a.go': server('\tr.GET("/refunds", h)') })).toHaveLength(1);
    // What writes to an address of that name is an operation, and one the description lists is answered
    expect(await reported('api.spec-drift', { 'openapi.yaml': spec, 'a.go': server('\tr.POST("/docs", h)') })).toHaveLength(1);
    expect(await reported('api.spec-drift', { 'openapi.yaml': `${spec}  /docs:\n    get: { responses: { "200": { description: ok } } }\n`, 'a.go': server() })).toEqual([]);
  });
});
