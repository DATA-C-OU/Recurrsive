/**
 * Go, read: what a file declares and calls, how the files of a package and
 * the packages of a module are joined, the routes of every router read, and
 * what the rules that name Go conclude from. Each case is a way real Go
 * projects write it.
 */

import { describe, expect, it } from 'vitest';
import { FactIndex } from '@recurrsive/analyzers';
import { analyzeProject } from '../index.js';
import { extractGo } from '../extract/go.js';
import { extractPython } from '../extract/python.js';
import { extractTypeScript } from '../extract/typescript.js';
import { facts, file, go, project, routes } from './go-project.js';

describe('what a Go file declares', () => {
  const read = extractGo('store/store.go', go(
    'package store', '',
    'type Store struct {', '\tdb *sql.DB', '\tcache Cache', '\t*Base', '}', '',
    'type Cache interface { Get(key string) string }', 'type Rows []string', '',
    'func Open(path string) (*Store, error) { return &Store{}, nil }',
    'func (s *Store) Find(ctx context.Context, id, name string) error { return nil }',
    'func helper() {}',
  ));

  it('is its types, functions and methods, known by the type they are of', () => {
    expect(read.symbols.map((s) => [s.kind, s.qualifiedName, s.exported, s.parameterCount])).toEqual([
      ['class', 'store/store.go#Store', true, 0], ['interface', 'store/store.go#Cache', true, 0], ['type', 'store/store.go#Rows', true, 0],
      ['function', 'store/store.go#Open', true, 1], ['method', 'store/store.go#Store.Find', true, 3], ['function', 'store/store.go#helper', false, 0],
    ]);
  });

  it('says what a type is made of, and what a function gives', () => {
    expect(read.symbols[0]).toMatchObject({ fields: [{ name: 'db', type: 'sql.DB' }, { name: 'cache', type: 'Cache' }, { name: 'Base', type: 'Base' }], extends: ['Base'] });
    expect(read.symbols[3]!.returns).toBe('Store');
  });
});

describe('the complexity of a Go function', () => {
  const of = (...body: string[]): number => extractGo('a.go', go('package a', 'func f(a, b int, xs []int) error {', ...body, '\treturn nil', '}')).symbols[0]!.complexity;

  it('counts breaks in the flow by how deep they stand, a run of one operator once', () => {
    expect(of('\tfor _, x := range xs {', '\t\tif x > a && x > b {', '\t\t\ta++', '\t\t} else if x == 1 {', '\t\t\tb++', '\t\t} else {', '\t\t\tb--', '\t\t}', '\t}')).toBe(1 + 2 + 1 + 1 + 1);
    expect(of('\tswitch a {', '\tcase 1:', '\t\tif b > 0 {', '\t\t\ta++', '\t\t}', '\tdefault:', '\t}')).toBe(1 + 2);
    expect(of('outer:', '\tfor a > 0 {', '\t\tfor b > 0 {', '\t\t\tbreak outer', '\t\t}', '\t}')).toBe(1 + 2 + 1);
  });

  it('does not count a check that only hands an error on: an exception does that by itself', () => {
    expect(of('\tif err := g(); err != nil {', '\t\treturn fmt.Errorf("g: %w", err)', '\t}', '\tx, err := h()', '\tif err != nil {', '\t\treturn err', '\t}')).toBe(0);
    // One that does something about it is a branch like any other
    expect(of('\tif err != nil {', '\t\tlog.Println(err)', '\t\treturn err', '\t}')).toBe(1);
    expect(of('\tif a != 0 {', '\t\treturn nil', '\t}')).toBe(1);
  });

  it('counts a function written inside another for itself, and names it when it is complex', () => {
    const nested = Array.from({ length: 12 }, (_, i) => `\t\tif a > ${i} { for b > ${i} { if a > b { a++ } } }`);
    const read = extractGo('a.go', go('package a', 'func outer() {', '\trun(func(a, b int) {', ...nested, '\t})', '\tshort := func() {}', '\tshort()', '}'));
    expect(read.symbols.map((s) => [s.name, s.qualifiedName, s.complexity])).toEqual([
      ['outer', 'a.go#outer', 0], ['function at line 3', 'a.go#outer.<anonymous@3>', 12 * (1 + 2 + 3)], ['short', 'a.go#outer.short', 0],
    ]);
  });
});

describe('the files of a Go project', () => {
  const PROJECT = {
    'cmd/shop/main.go': go('package main', '', 'import (', '\t"os"', '\tdb "example.com/shop/internal/store"', '\t"example.com/shop/internal/orders"', '\t"github.com/go-chi/chi/v5/middleware"', ')', '',
      'func main() {', '\ts, _ := db.Open(os.Args[1])', '\torders.New(s).Create("a")', '\t_ = middleware.Logger', '}'),
    'internal/store/open.go': go('package store', '', 'func Open(path string) (*Store, error) { return newStore(path), nil }'),
    'internal/store/store.go': go('package store', '', 'type Store struct{ path string }', 'func newStore(path string) *Store { return &Store{path: path} }', 'func (s *Store) Save(id string) error { return write(s.path, id) }'),
    'internal/store/write.go': go('package store', '', 'const Mode = 0o600', 'func write(path, id string) error { return nil }'),
    'internal/store/store_test.go': go('package store', '', 'import "testing"', '', 'func write(path, id string) error { return nil }', 'func TestSave(t *testing.T) { newStore("x").Save("a") }'),
    'internal/orders/orders.go': go('package orders', '', 'import "example.com/shop/internal/store"', '', 'type Saver interface{ Save(id string) error }',
      'type Orders struct{ saver Saver; store *store.Store }', 'func New(s *store.Store) *Orders { return &Orders{saver: s, store: s} }',
      'func (o *Orders) Create(id string) error {', '\tif err := o.saver.Save(id); err != nil {', '\t\treturn err', '\t}', '\treturn o.store.Save(id)', '}'),
  };

  it('are joined: an import leads to the files that declare what is taken, and a package\'s files to each other', async () => {
    const { imports } = await facts(PROJECT);
    const of = (from: string): unknown[] => imports.filter((i) => i.file === from).map((i) => [i.specifier, i.kind, i.resolved ?? i.packageName, i.names]);
    expect(of('cmd/shop/main.go')).toEqual([
      ['os', 'builtin', undefined, ['Args']],
      ['example.com/shop/internal/store', 'relative', 'internal/store/open.go', ['Open']],
      ['example.com/shop/internal/orders', 'relative', 'internal/orders/orders.go', ['New']],
      ['github.com/go-chi/chi/v5/middleware', 'package', 'github.com/go-chi/chi/v5', ['Logger']],
    ]);
    expect(of('internal/store/open.go')).toEqual([['.', 'relative', 'internal/store/store.go', ['Store', 'newStore']]]);
    // What a test declares is the tests' own: the product's `write` is the product's
    expect(of('internal/store/store.go')).toEqual([['.', 'relative', 'internal/store/write.go', ['write']]]);
    expect(imports.filter((i) => i.samePackage).map((i) => i.file).sort()).toEqual(['internal/store/open.go', 'internal/store/store.go', 'internal/store/store_test.go']);
  });

  it('call one another by what a value is, through packages, fields, interfaces and what a function gives', async () => {
    const f = await facts(PROJECT);
    const graph = new FactIndex(f).callGraph;
    const reaches = (from: string): string[] => graph.callsOf(from).map((edge) => edge.to).sort();
    expect(reaches('cmd/shop/main.go#main')).toEqual(['internal/orders/orders.go#New', 'internal/orders/orders.go#Orders.Create', 'internal/store/open.go#Open']);
    expect(reaches('internal/orders/orders.go#Orders.Create')).toEqual(['internal/store/store.go#Store.Save', 'internal/store/store.go#Store.Save']);
    expect(reaches('internal/store/store.go#Store.Save')).toEqual(['internal/store/write.go#write']);
  });

  it('follow a method of an interface to every type that has all it asks for, unless they are a crowd', async () => {
    const type = (name: string, ...methods: string[]): string[] => [`type ${name} struct{}`, ...methods.map((m) => `func (${name}) ${m}() {}`)];
    const reaches = async (...more: string[]): Promise<string[]> => {
      const f = await facts({ 'a.go': go('package app', 'type Sender interface {', '\tDeliver()', '\tClose()', '}', 'func run(s Sender) { s.Deliver() }', ...type('Mail', 'Deliver', 'Close'), ...type('Log', 'Deliver'), ...more) });
      return new FactIndex(f).callGraph.callsOf('a.go#run').map((e) => `${e.to}${e.guessed ? ' (one of those that may be)' : ''}`);
    };
    // `Log` cannot be closed: it is no Sender
    expect(await reaches()).toEqual(['a.go#Mail.Deliver (one of those that may be)']);
    // a type that has all of it is no guess, however many there are of them: one screenful
    const more = (count: number): string[] => Array.from({ length: count }, (_, i) => type(`Kind${i}`, 'Deliver', 'Close')).flat();
    expect(await reaches(...more(19))).toHaveLength(20);
    // one that so many types answer (an error's text) says nothing of which is meant
    expect(await reaches(...more(20))).toEqual([]);
  });

  it('lead to a function in every build it is declared for, and to the package\'s where a type has a method of the name', async () => {
    const f = await facts({
      'go.mod': go('module example.com/app'),
      'main.go': go('package main', 'import "example.com/app/fetch"', 'func main() { fetch.Run(); fetch.Default().Close() }'),
      'fetch/run_linux.go': go('package fetch', 'type Kept struct{}', 'func (Kept) Close() {}', 'func Run() { report() }'),
      'fetch/run_windows.go': go('package fetch', 'type Kept struct{}', 'func (Kept) Close() {}', 'func Run() { report() }'),
      'fetch/run.go': go('package fetch', 'func Default() Kept { Run(); return Kept{} }'),
      'fetch/log.go': go('package fetch', 'type Log struct{}', 'func (Log) Run() {}', 'func again() { Run() }', 'func report() {}'),
    });
    const graph = new FactIndex(f).callGraph;
    const reaches = (from: string): string[] => graph.callsOf(from).map((e) => `${e.to}${e.guessed ? ' (one of those that may be)' : ''}`);
    const both = ['fetch/run_linux.go#Run', 'fetch/run_windows.go#Run'];
    expect(reaches('main.go#main')).toEqual([...both, 'fetch/run_linux.go#Kept.Close', 'fetch/run_windows.go#Kept.Close', 'fetch/run.go#Default']);
    expect(reaches('fetch/run.go#Default')).toEqual(both);
    expect(reaches('fetch/log.go#again')).toEqual(both);
    expect(reaches('fetch/run_linux.go#Run')).toEqual(['fetch/log.go#report']);
  });

  it('are read as the project\'s, a test\'s or an example\'s by Go\'s own conventions', async () => {
    const f = await facts({
      'a.go': go('package app'), 'a_test.go': go('package app'), 'testdata/b.go': go('package b'), '_examples/hello/main.go': go('package main'),
      'internal/dbtest/db.go': go('package dbtest', 'import "testing"', 'func New(t testing.TB) {}'), 'api.pb.go': go('package app'),
      'wire_gen.go': go('// Code generated by Wire. DO NOT EDIT.', '', 'package app'),
      // `testing.Testing()` asks whether a test runs: the product's own code may
      'load.go': go('package app', 'import "testing"', 'var quiet = testing.Testing()'),
    });
    expect(Object.fromEntries(f.files.filter((x) => x.language === 'go').map((x) => [x.path, x.role]))).toEqual({
      'a.go': 'source', 'a_test.go': 'test', 'testdata/b.go': 'fixture', '_examples/hello/main.go': 'example', 'internal/dbtest/db.go': 'test', 'api.pb.go': 'generated', 'wire_gen.go': 'generated', 'load.go': 'source',
    });
  });
});

describe('the routes of a Go server', () => {
  it('are read of the standard library, with the method its patterns name', async () => {
    const f = await facts({ 'app.go': file(['net/http'],
      'func Serve(s *Server) {', '\tmux := http.NewServeMux()', '\tmux.HandleFunc("GET /items/{id}", s.item)', '\tmux.Handle("POST /items", limit(http.HandlerFunc(s.create)))', '\tmux.HandleFunc("/health", health)',
      '\tmux.Handle("/static/", http.StripPrefix("/static/", http.FileServer(http.Dir("web"))))', '\thttp.HandleFunc("/{$}", func(w http.ResponseWriter, r *http.Request) {})', '}',
      'type Server struct{}', 'func (s *Server) item(w http.ResponseWriter, r *http.Request) {}', 'func (s *Server) create(w http.ResponseWriter, r *http.Request) {}',
      'func health(w http.ResponseWriter, r *http.Request) {}', 'func limit(h http.Handler) http.Handler { return h }') });
    expect(routes(f)).toEqual(['GET /items/{id} Server.item', 'POST /items Server.create', 'ALL /health health', 'ALL / Serve.<anonymous@13>']);
    expect(new Set(f.endpoints.map((e) => e.framework))).toEqual(new Set(['net-http']));
    expect(f.frameworks).toContain('net-http');
  });

  it('are at their whole address, whichever file and package makes the router', async () => {
    const f = await facts({
      'main.go': go('package main', '', 'import (', '\t"github.com/gin-gonic/gin"', '\t"example.com/shop/users"', ')', '',
        'func main() {', '\tr := gin.Default()', '\tv1 := r.Group("/api/v1")', '\tusers.Register(v1.Group("/users"))', '\tv1.GET("ping", ping)', '\tr.Handle("DELETE", "/all", ping)', '}', 'func ping(c *gin.Context) {}'),
      'users/users.go': go('package users', '', 'import "github.com/gin-gonic/gin"', '',
        'func Register(g *gin.RouterGroup) {', '\tg.GET("", list)', '\tg.POST("/", auth(), create)', '\tadmin := g.Group("/admin", auth())', '\t{', '\t\tadmin.DELETE("/:id", remove)', '\t}', '}',
        'func list(c *gin.Context) {}', 'func create(c *gin.Context) {}', 'func remove(c *gin.Context) {}', 'func auth() gin.HandlerFunc { return nil }'),
    });
    // gin tells `/users` from `/users/`: they are two addresses
    expect(routes(f).sort()).toEqual(['DELETE /all ping', 'DELETE /api/v1/users/admin/:id remove', 'GET /api/v1/ping ping', 'GET /api/v1/users list', 'POST /api/v1/users/ create']);
  });

  it('are read of chi through its nested routers, its mounts and what a function gives back', async () => {
    const f = await facts({ 'app.go': file(['net/http', 'github.com/go-chi/chi/v5'],
      'type API struct{ router chi.Router }',
      'func New() http.Handler {', '\ta := &API{}', '\ta.router = chi.NewRouter()', '\ta.router.Use(log)', '\ta.router.Route("/orders", func(r chi.Router) {', '\t\tr.Get("/", a.list)', '\t\tr.With(admin).Post("/{id:[0-9]+}/refund", a.refund)', '\t})',
      '\ta.router.Mount("/admin", a.admin())', '\treturn a.router', '}',
      'func (a *API) admin() http.Handler {', '\tr := chi.NewRouter()', '\tr.Get("/stats", a.stats)', '\treturn r', '}',
      'func (a *API) list(w http.ResponseWriter, r *http.Request) {}', 'func (a *API) refund(w http.ResponseWriter, r *http.Request) {}', 'func (a *API) stats(w http.ResponseWriter, r *http.Request) {}') });
    expect(routes(f).sort()).toEqual(['GET /admin/stats API.stats', 'GET /orders API.list', 'POST /orders/{id}/refund API.refund']);
    expect(f.endpoints.find((e) => e.method === 'POST')!.pattern).toBe('/{id:[0-9]+}/refund');
  });

  it('are read of Echo, Fiber, gorilla/mux and HttpRouter as each writes them', async () => {
    const f = await facts({
      'echo.go': file(['github.com/labstack/echo/v4'], 'func e() {', '\te := echo.New()', '\tg := e.Group("/api")', '\tg.PUT("/users/:id", h.Save, auth)', '\tg.Add("PATCH", "/users/:id", h.Patch)', '}', 'type handlers struct{}', 'var h handlers', 'func (handlers) Save(c echo.Context) error { return nil }', 'func (handlers) Patch(c echo.Context) error { return nil }'),
      'fiber.go': file(['github.com/gofiber/fiber/v2'], 'func f() {', '\tapp := fiber.New()', '\tapp.Get("/things", cache, things)', '\tapp.Group("/v2").Delete("/things/:id", things)', '}', 'func things(c *fiber.Ctx) error { return nil }'),
      'mux.go': file(['net/http', 'github.com/gorilla/mux'], 'func m() {', '\tr := mux.NewRouter()', '\tr.HandleFunc("/books/{title}", book).Methods("GET", http.MethodPost)', '\tsub := r.PathPrefix("/lib").Subrouter()', '\tsub.Methods("DELETE").Path("/books").HandlerFunc(book)', '}', 'func book(w http.ResponseWriter, r *http.Request) {}'),
      'httprouter.go': file(['github.com/julienschmidt/httprouter'], 'func hr() {', '\trouter := httprouter.New()', '\trouter.GET("/hello/:name", hello)', '}', 'func hello() {}'),
    });
    const of = (framework: string): string[] => routes({ endpoints: f.endpoints.filter((e) => e.framework === framework) }).sort();
    expect(of('echo')).toEqual(['PATCH /api/users/:id handlers.Patch', 'PUT /api/users/:id handlers.Save']);
    expect(of('fiber')).toEqual(['DELETE /v2/things/:id things', 'GET /things things']);
    expect(of('gorilla-mux')).toEqual(['DELETE /lib/books book', 'GET /books/{title} book', 'POST /books/{title} book']);
    expect(of('httprouter')).toEqual(['GET /hello/:name hello']);
  });

  it('know their handler in the hands of what wraps it, written in another package or made by a function', async () => {
    const f = await facts({
      'app.go': go('package app', '', 'import (', '\t"net/http"', '\t"example.com/shop/orders"', ')', '',
        'func Serve(h *orders.Handler, metrics http.Handler) {', '\thttp.Handle("/a", auth(limit(h.List, 5)))', '\thttp.HandleFunc("/b", h.Create(true))', '\thttp.Handle("/c", h)', '\thttp.Handle("/d", metrics)', '}',
        'func auth(h http.HandlerFunc) http.Handler { return h }', 'func limit(h http.HandlerFunc, n int) http.HandlerFunc { return h }'),
      'orders/handler.go': go('package orders', '', 'import "net/http"', '', 'type Handler struct{}', 'func (h *Handler) List(w http.ResponseWriter, r *http.Request) {}',
        'func (h *Handler) Create(strict bool) http.HandlerFunc { return nil }', 'func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {}'),
    });
    expect(f.endpoints.map((e) => [e.path, e.handler, e.handlerLoc?.file])).toEqual([
      ['/a', 'orders/handler.go#Handler.List', 'orders/handler.go'], ['/b', 'orders/handler.go#Handler.Create', 'orders/handler.go'],
      ['/c', 'orders/handler.go#Handler.ServeHTTP', 'orders/handler.go'],
      // which of an interface's answers is not in the code
      ['/d', undefined, undefined],
    ]);
  });

  it('keep what is known of their address where the code makes the rest, and are no router\'s where nothing says so', async () => {
    const f = await facts({ 'app.go': file(['net/http', 'github.com/go-chi/chi/v5'],
      'func Serve(r chi.Router, base string, c *cache, client *http.Client) {', '\tr.Get(base+"/a", one)', '\tr.Route(base, func(r chi.Router) {', '\t\tr.Get("/b", one)', '\t})', '\tr.Get(path(), one)',
      '\tc.Get("/not/a/route", nil)', '\tclient.Get("/x")', '}', 'type cache struct{}', 'func (c *cache) Get(k string, v any) {}', 'func one(w http.ResponseWriter, r *http.Request) {}') });
    expect(routes(f)).toEqual(['GET /a one', 'GET /b one']);
    // Under different addresses nobody can say, the two are not on one router
    expect(new Set(f.endpoints.map((e) => e.router)).size).toBe(2);
  });

  it('that a tool wrote answer an API and are not the project\'s to maintain', async () => {
    const f = await facts({ 'api/api.gen.go': go('// Code generated by oapi-codegen. DO NOT EDIT.', 'package api', 'import "github.com/go-chi/chi/v5"', 'type Options struct{ BaseURL string }',
      'func Handler(r chi.Router, options Options, w wrapper) {', '\tr.Get(options.BaseURL+"/orders", w.ListOrders)', '}') });
    expect(f.endpoints).toEqual([]);
    expect(f.generatedEndpoints!.map((e) => `${e.method} ${e.path}`)).toEqual(['GET /orders']);
  });
});

describe('a request a Go program sends', () => {
  const timeouts = (...body: string[]): string[] => extractGo('a.go', file(['context', 'net/http', 'time'], ...body)).outbound.map((o) => o.timeout);

  it('waits without end with the package\'s own functions and a client that sets nothing', () => {
    expect(timeouts('func f() { http.Get("https://x.example"); http.DefaultClient.Do(r) }')).toEqual(['absent', 'unknown']);
    expect(timeouts('func f() {', '\tclient := &http.Client{}', '\tclient.Post(url, "text/plain", nil)', '}')).toEqual(['absent']);
    expect(timeouts('var client = http.Client{Transport: &http.Transport{MaxIdleConns: 3}}', 'func f() { req, _ := http.NewRequest("GET", u, nil); client.Do(req) }')).toEqual(['absent']);
    expect(timeouts('type S struct{ c *http.Client }', 'func New() *S { return &S{c: new(http.Client)} }', 'func (s *S) f() { s.c.Get(u) }')).toEqual(['absent']);
    expect(timeouts('func f() { req, _ := http.NewRequestWithContext(context.Background(), "GET", u, nil); http.DefaultClient.Do(req) }')).toEqual(['absent']);
  });

  it('ends by the client\'s timeout or a context\'s deadline, and is left where the code does not say', () => {
    expect(timeouts('var client = &http.Client{Timeout: time.Second}', 'func f() { client.Get(u) }')).toEqual(['present']);
    expect(timeouts('func f(parent context.Context) {', '\tctx, cancel := context.WithTimeout(parent, time.Second)', '\tdefer cancel()', '\treq, _ := http.NewRequestWithContext(ctx, "GET", u, nil)', '\thttp.DefaultClient.Do(req)', '}')).toEqual(['present']);
    // A context, a client or a transport from elsewhere may end it; so may a timeout set later
    expect(timeouts('func f(ctx context.Context, c *http.Client) {', '\treq, _ := http.NewRequestWithContext(ctx, "GET", u, nil)', '\thttp.DefaultClient.Do(req)', '\tc.Get(u)', '}')).toEqual(['unknown', 'unknown']);
    expect(timeouts('func f(ctx context.Context) {', '\treq, _ := http.NewRequest("GET", u, nil)', '\treq = req.WithContext(ctx)', '\thttp.DefaultClient.Do(req)', '}')).toEqual(['unknown']);
    expect(timeouts('func f(t time.Duration) {', '\tc := &http.Client{}', '\tc.Timeout = t', '\tc.Get(u)', '\td := &http.Client{Transport: custom}', '\td.Get(u)', '}')).toEqual(['unknown', 'unknown']);
  });
});

describe('an error a Go program drops', () => {
  const dropped = (...body: string[]): string[] => extractGo('a.go', go('package a', ...body)).errorHandling.map((e) => `${e.kind} ${e.loc.line} ${e.enclosingSymbol}`);

  it('is an empty branch under it, or a panic stopped in silence', () => {
    expect(dropped('func f() {', '\tif err := g(); err != nil {', '\t}', '\tif err != nil && strict {', '\t}', '}')).toEqual(['empty_catch 3 f', 'empty_catch 5 f']);
    expect(dropped('func f() {', '\tdefer func() { recover() }()', '\tdefer func() {', '\t\t_ = recover()', '\t}()', '\tdefer func() {', '\t\tif r := recover(); r != nil {', '\t\t}', '\t}()', '}'))
      .toEqual(['empty_catch 3 f.<anonymous@3>', 'empty_catch 5 f.<anonymous@4>', 'empty_catch 8 f.<anonymous@7>']);
  });

  it('is not one that is explained, handed on, or was never asked about', () => {
    expect(dropped('func f() error {', '\tif err != nil {', '\t\t// the file may be gone already', '\t}', '\tif err != nil {', '\t\treturn err', '\t}', '\tif x != nil {', '\t}', '\t_ = os.Remove(p)', '\treturn nil', '}')).toEqual([]);
    expect(dropped('func f() {', '\tdefer func() { recover() }() // a closed channel: the reader is gone', '\tdefer func() {', '\t\t_ = recover()', '\t\tlog.Println("stopped")', '\t}()', '}')).toEqual([]);
  });
});

describe('a certificate a Go program does not check', () => {
  const unchecked = (...body: string[]): number => extractGo('a.go', go('package a', ...body)).dangerous.filter((d) => d.kind === 'tls_verification_disabled').length;

  it('is reported where it always is, and not where a setting asks for it', () => {
    expect(unchecked('var c = &tls.Config{InsecureSkipVerify: true}')).toBe(1);
    expect(unchecked('func f(c *tls.Config) { c.InsecureSkipVerify = true }')).toBe(1);
    expect(unchecked('func f(skipVerify bool) {', '\tif skipVerify {', '\t\tt.TLSClientConfig = &tls.Config{InsecureSkipVerify: true}', '\t}', '}')).toBe(0);
    expect(unchecked('func (c *client) f(ctx Context) Context {', '\tif !c.SkipVerify {', '\t\treturn ctx', '\t}', '\treturn with(&tls.Config{InsecureSkipVerify: true})', '}')).toBe(0);
    expect(unchecked('var c = &tls.Config{InsecureSkipVerify: options.Insecure}')).toBe(0);
    // Asked not to skip is not asked to
    expect(unchecked('func f() {', '\tif !insecure {', '\t\tuse(&tls.Config{InsecureSkipVerify: true})', '\t}', '}')).toBe(1);
  });
});

describe('the variables of the environment a Go program reads', () => {
  const read = async (files: Record<string, string>): Promise<string[]> => (await facts(files)).envVars.map((e) => `${e.name}${e.hasDefault ? ' (default)' : ''}${e.inHelp ? ' (in its help)' : ''}`).sort();

  it('are those of the standard library, and of the project\'s own function around it, wherever it is', async () => {
    expect(await read({
      'main.go': go('package main', '', 'import (', '\t"os"', '\t"example.com/shop/env"', ')', '', 'var addr = os.Getenv("SHOP_ADDR")', 'var key, ok = os.LookupEnv("SHOP_KEY")', 'var region = env.Get("SHOP_REGION", "eu")', 'var other = find("SHOP_NOT_READ")', 'func find(s string) string { return s }'),
      'env/env.go': go('package env', '', 'import "os"', '', 'func Get(name, fallback string) string {', '\tif v := os.Getenv(name); v != "" {', '\t\treturn v', '\t}', '\treturn fallback', '}'),
    })).toEqual(['SHOP_ADDR', 'SHOP_KEY (default)', 'SHOP_REGION (default)']);
  });

  it('are those a configuration\'s fields are filled from, with what goes before their names', async () => {
    expect(await read({ 'config.go': go('package app', '', 'type Config struct {', '\tPort string `env:"SHOP_PORT" envDefault:"80"`', '\tDB Database `envPrefix:"SHOP_DB_"`',
      '\tAuth struct {', '\t\tSecret string `long:"secret" env:"SECRET" description:"signs the tokens"`', '\t} `group:"auth" env-namespace:"AUTH"`', '}', 'type Database struct {', '\tURL string `env:"URL,required"`', '}') }))
      .toEqual(['AUTH_SECRET (in its help)', 'SHOP_DB_URL', 'SHOP_PORT (default)']);
  });

  it('are those a flag of its command line may be set by', async () => {
    expect(await read({ 'flags.go': file(['github.com/urfave/cli/v2'], 'var flags = []cli.Flag{&cli.StringFlag{Name: "addr", EnvVars: []string{"SHOP_ADDR"}, Value: ":80"}}') })).toEqual(['SHOP_ADDR (default) (in its help)']);
    expect(await read({ 'flags.go': file(['github.com/urfave/cli/v3'], 'var flags = []cli.Flag{&cli.StringFlag{Name: "addr", Sources: cli.EnvVars("SHOP_ADDR")}}') })).toEqual(['SHOP_ADDR (default) (in its help)']);
  });
});

describe('what a rule takes from one language holds in every one', () => {
  it('a certificate not checked where a setting asks for it is a choice, in TypeScript and Python too', () => {
    const ts = (code: string): number => extractTypeScript('a.ts', code).dangerous.filter((d) => d.kind === 'tls_verification_disabled').length;
    expect(ts('const agent = new https.Agent({ rejectUnauthorized: false });')).toBe(1);
    expect(ts('if (options.allowSelfSigned) { tls.rejectUnauthorized = true; connect({ rejectUnauthorized: false }); }')).toBe(0);
    expect(ts('connect({ host, ...(insecure ? { rejectUnauthorized: false } : {}) });')).toBe(0);
    expect(ts('connect({ host, ...(insecure ? {} : { rejectUnauthorized: false }) });')).toBe(1);
    const python = (...code: string[]): number => extractPython('a.py', go('import requests', ...code)).dangerous.filter((d) => d.kind === 'tls_verification_disabled').length;
    expect(python('requests.get(url, verify=False)')).toBe(1);
    expect(python('if settings.skip_tls_verify:', '    requests.get(url, verify=False)')).toBe(0);
    expect(python('if not insecure:', '    requests.get(url, verify=False)')).toBe(1);
  });
});

describe('an API\'s description beside the Go code that answers it', () => {
  const SPEC = go('openapi: 3.0.0', 'info: { title: t, version: "1" }', 'paths:', ...['orders', 'orders/{id}', 'health'].map((p) => `  /${p}:\n    get: { responses: { "200": { description: ok } } }`));
  const serving = (pkg: string, ...routed: string[]): string => go(`package ${pkg}`, '', 'import "net/http"', '', 'func Serve(mux *http.ServeMux) {', ...routed.map((r) => `\tmux.HandleFunc("${r}", one)`), '}', 'func one(w http.ResponseWriter, r *http.Request) {}');
  const drift = async (files: Record<string, string>): Promise<string[]> => (await analyzeProject(await project({ 'openapi.yaml': SPEC, ...files }), { gitHistory: false })).findings
    .filter((f) => f.metadata?.['rule_id'] === 'api.spec-drift').flatMap((f) => (f.metadata!['data'] as { undocumented: string[] }).undocumented);

  it('is of the package that answers it, not of another that passes some of its routes on', async () => {
    expect(await drift({ 'api/api.go': serving('api', 'GET /orders', 'GET /orders/{id}', 'GET /health', 'GET /refunds'), 'ui/ui.go': serving('ui', 'GET /health', 'GET /theme', 'GET /window') })).toEqual(['GET /refunds']);
  });

  it('asks no line for a HEAD beside a GET it has', async () => {
    expect(await drift({ 'api/api.go': serving('api', 'GET /orders', 'GET /orders/{id}', 'GET /health', 'HEAD /health', 'HEAD /refunds') })).toEqual(['HEAD /refunds']);
  });

  it('is answered by the server a tool wrote from it, and not held against the project\'s other routes', async () => {
    const written = go('// Code generated by oapi-codegen. DO NOT EDIT.', serving('api', 'GET /orders', 'GET /orders/{id}', 'GET /health'));
    expect(await drift({ 'api/server.gen.go': written, 'ui/ui.go': serving('ui', 'GET /health', 'GET /theme') })).toEqual([]);
  });
});
