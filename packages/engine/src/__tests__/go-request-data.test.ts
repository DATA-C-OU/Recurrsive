/**
 * Request data in Go, followed to a query, a program and the address of a
 * request, as TypeScript's and Python's is: through names, texts and what
 * functions give, across files, and not past what says what it may be. Each
 * case is a small server as people write them; the ones that find nothing
 * are as much the test as the others.
 */

import { describe, expect, it } from 'vitest';
import { analyzeProject } from '../index.js';
import { file, go, project } from './go-project.js';

const SQL = 'security.sql-built-from-input';
const SHELL = 'security.shell-command-from-input';
const URL = 'security.request-chooses-server-url';

/** Where a rule finds something, by file and line, and how the finding says the data gets there. */
async function found(rule: string, files: Record<string, string>): Promise<string[]> {
  const { findings } = await analyzeProject(await project(files), { gitHistory: false });
  return findings.filter((f) => f.metadata?.['rule_id'] === rule).flatMap((f) => {
    const way = / Request data gets there from (.*?)\.(?:\n|$)/.exec(f.description)?.[1];
    return f.locations.map((l) => `${l.file}:${l.start_line}${way ? ` ${way}` : ''}`);
  }).sort();
}

/** A server whose one handler has this body, with `db` a database of the standard library's. */
const server = (imports: string[], body: string[], ...more: string[]): Record<string, string> => ({
  'main.go': file(['database/sql', 'net/http', ...imports.filter((i) => i !== 'net/http')], 'var db *sql.DB', 'func main() { http.HandleFunc("/items", items); http.ListenAndServe(":80", nil) }', 'func items(w http.ResponseWriter, r *http.Request) {', ...body.map((l) => `\t${l}`), '}', ...more),
});
/** Whether a query run in a handler's body is reported. */
const isReported = async (imports: string[], body: string[], ...more: string[]): Promise<boolean> => (await found(SQL, server(imports, body, ...more))).length > 0;

describe('SQL written with request data, in Go', () => {
  it.each<[string, string[], string[]]>([
    ['put together with +', [], ['name := r.URL.Query().Get("name")', 'db.Query("SELECT * FROM items WHERE name = \'" + name + "\'")']],
    ['formatted', ['fmt'], ['q := fmt.Sprintf("SELECT * FROM items ORDER BY %s", r.FormValue("sort"))', 'db.QueryContext(r.Context(), q)']],
    ['added to a query', [], ['q := "SELECT * FROM items WHERE 1 = 1"', 'if n := r.PostFormValue("name"); n != "" {', '\tq += " AND name = \'" + n + "\'"', '}', 'db.Query(q)']],
    ['written into a builder', ['strings', 'fmt'], ['var sb strings.Builder', 'sb.WriteString("SELECT * FROM items ")', 'fmt.Fprintf(&sb, "ORDER BY %s", r.FormValue("sort"))', 'db.Query(sb.String())']],
    ['kept in a list of conditions', ['strings'], ['conditions := []string{"1 = 1"}', 'conditions = append(conditions, "name = \'"+r.FormValue("name")+"\'")', 'db.Query("SELECT * FROM items WHERE " + strings.Join(conditions, " AND "))']],
    ['read from the body', ['encoding/json'], ['var in struct{ Sort string }', 'if err := json.NewDecoder(r.Body).Decode(&in); err != nil {', '\treturn', '}', 'db.Query("SELECT * FROM items ORDER BY " + in.Sort)']],
    ['read whole, then parsed', ['encoding/json', 'io'], ['body, err := io.ReadAll(r.Body)', 'if err != nil {', '\treturn', '}', 'in := map[string]string{}', 'json.Unmarshal(body, &in)', 'db.Exec("DELETE FROM items WHERE name = \'" + in["name"] + "\'")']],
    ['written another way', ['strings'], ['sort := strings.TrimSpace(strings.ToLower(r.FormValue("sort")))', 'db.Query("SELECT * FROM items ORDER BY " + sort)']],
    ['checked on one way only', [], ['sort := r.FormValue("sort")', 'if r.FormValue("strict") == "1" {', '\tif sort != "name" {', '\t\treturn', '\t}', '}', 'db.Query("SELECT * FROM items ORDER BY " + sort)']],
    ['checked after it is used', [], ['sort := r.FormValue("sort")', 'db.Query("SELECT * FROM items ORDER BY " + sort)', 'if sort != "name" {', '\treturn', '}']],
    ['found to be there, which says nothing of what it is', [], ['sort := r.FormValue("sort")', 'if sort == "" {', '\treturn', '}', 'db.Query("SELECT * FROM items ORDER BY " + sort)']],
    ['taken apart, and only one of its parts checked', ['strings'], ['columns := map[string]bool{"name": true}', 'parts := strings.Split(r.FormValue("order"), " ")', 'if !columns[parts[0]] {', '\treturn', '}', 'db.Query("SELECT * FROM items ORDER BY " + parts[0] + " " + parts[1])']],
    ['matched by a pattern that is not the whole of it', ['regexp'], ['sort := r.FormValue("sort")', 'if !regexp.MustCompile(`\\w+`).MatchString(sort) {', '\treturn', '}', 'db.Query("SELECT * FROM items ORDER BY " + sort)']],
  ])('is reported: %s', async (_, imports, body) => {
    expect(await isReported(imports, body)).toBe(true);
  });

  it.each<[string, string[], string[]]>([
    ['bound beside the query', [], ['db.Query("SELECT * FROM items WHERE name = $1", r.FormValue("name"))']],
    ['made a number of', ['strconv', 'fmt'], ['page, err := strconv.Atoi(r.FormValue("page"))', 'if err != nil {', '\treturn', '}', 'db.Query(fmt.Sprintf("SELECT * FROM items LIMIT 10 OFFSET %d", page*10))']],
    ['a text that could be read as a number', ['strconv'], ['page := r.FormValue("page")', 'if _, err := strconv.Atoi(page); err != nil {', '\treturn', '}', 'db.Query("SELECT * FROM items LIMIT 10 OFFSET " + page)']],
    ['compared with what it may be', [], ['sort := r.FormValue("sort")', 'if sort != "name" && sort != "date" {', '\tsort = "name"', '}', 'db.Query("SELECT * FROM items ORDER BY " + sort)']],
    ['chosen by a switch', [], ['sort := r.FormValue("sort")', 'switch sort {', 'case "name", "date":', 'default:', '\tsort = "name"', '}', 'db.Query("SELECT * FROM items ORDER BY " + sort)']],
    ['a switch that leaves for anything else', [], ['sort := r.FormValue("sort")', 'switch sort {', 'case "name", "date":', 'default:', '\thttp.Error(w, "no", 400)', '\treturn', '}', 'db.Query("SELECT * FROM items ORDER BY " + sort)']],
    ['looked up in a table', [], ['columns := map[string]string{"name": "name", "date": "created_at"}', 'column, ok := columns[r.FormValue("sort")]', 'if !ok {', '\treturn', '}', 'db.Query("SELECT * FROM items ORDER BY " + column)']],
    ['found in a set', [], ['allowed := map[string]bool{"name": true}', 'sort := r.FormValue("sort")', 'if !allowed[sort] {', '\treturn', '}', 'db.Query("SELECT * FROM items ORDER BY " + sort)']],
    ['found in a list', ['slices'], ['sort := r.FormValue("sort")', 'if !slices.Contains([]string{"name", "date"}, sort) {', '\treturn', '}', 'db.Query("SELECT * FROM items ORDER BY " + sort)']],
    ['a check kept under a name', ['slices'], ['sort := r.FormValue("sort")', 'known := slices.Contains([]string{"name", "date"}, sort)', 'if !known {', '\tsort = "name"', '}', 'db.Query("SELECT * FROM items ORDER BY " + sort)']],
    ['matched whole by a pattern', ['regexp'], ['plain := regexp.MustCompile(`^\\w+$`)', 'sort := r.FormValue("sort")', 'if !plain.MatchString(sort) {', '\treturn', '}', 'db.Query("SELECT * FROM items ORDER BY " + sort)']],
    ['all but plain characters taken out', ['regexp'], ['sort := regexp.MustCompile(`[^a-z_]+`).ReplaceAllString(r.FormValue("sort"), "")', 'db.Query("SELECT * FROM items ORDER BY " + sort)']],
    ['each item of a list checked', ['strings'], ['allowed := map[string]bool{"name": true}', 'fields := strings.Split(r.FormValue("fields"), ",")', 'for _, f := range fields {', '\tif !allowed[f] {', '\t\treturn', '\t}', '}', 'db.Query("SELECT " + strings.Join(fields, ", ") + " FROM items")']],
    ['taken apart, and each part checked where it stands', ['strings'], ['columns := map[string]bool{"name": true}', 'order := "name"', 'if parts := strings.Split(r.FormValue("order"), " "); len(parts) == 2 {', '\tif !columns[parts[0]] {', '\t\treturn', '\t}', '\tif parts[1] != "asc" && parts[1] != "desc" {', '\t\treturn', '\t}', '\torder = parts[0] + " " + parts[1]', '}', 'db.Query("SELECT * FROM items ORDER BY " + order)']],
    ['one placeholder for each value', ['strings'], ['ids := strings.Split(r.FormValue("ids"), ",")', 'marks := make([]string, len(ids))', 'for i := range ids {', '\tmarks[i] = "?"', '}', 'db.Query("SELECT * FROM items WHERE id IN (" + strings.Join(marks, ",") + ")")']],
    ['only the direction chosen', [], ['direction := "ASC"', 'if r.FormValue("direction") == "desc" {', '\tdirection = "DESC"', '}', 'db.Query("SELECT * FROM items ORDER BY name " + direction)']],
    ['given another value before it is used', [], ['sort := r.FormValue("sort")', 'sort = "name"', 'db.Query("SELECT * FROM items ORDER BY " + sort)']],
    ['a part of the request checked where it is read', [], ['allowed := map[string]bool{"name": true}', 'if !allowed[r.FormValue("sort")] {', '\treturn', '}', 'db.Query("SELECT * FROM items ORDER BY " + r.FormValue("sort"))']],
    ['quoted by the driver', ['github.com/lib/pq'], ['db.Query("SELECT * FROM items ORDER BY " + pq.QuoteIdentifier(r.FormValue("sort")))']],
  ])('is not: %s', async (_, imports, body) => {
    expect(await isReported(imports, body)).toBe(false);
  });

  it('is what a query builder takes raw, and not what it binds', async () => {
    const gorm = (...body: string[]): Record<string, string> => ({ 'go.mod': 'module example.com/shop\n\ngo 1.23\n\nrequire (\n\tgithub.com/gin-gonic/gin v1.10.0\n\tgorm.io/gorm v1.25.0\n)\n',
      'main.go': file(['github.com/gin-gonic/gin', 'gorm.io/gorm'], 'type Item struct{ Name string }', 'var DB *gorm.DB', 'func main() { r := gin.Default(); r.GET("/items", items); r.Run() }', 'func items(c *gin.Context) {', '\tvar all []Item', ...body.map((l) => `\t${l}`), '}') });
    expect(await found(SQL, gorm('DB.Where("name = \'" + c.Query("name") + "\'").Find(&all)'))).toEqual(['main.go:13']);
    expect(await found(SQL, gorm('DB.Model(&Item{}).Order(c.DefaultQuery("sort", "name")).Find(&all)'))).toEqual(['main.go:13']);
    expect(await found(SQL, gorm('DB.Where("name = ?", c.Query("name")).Order("name").Find(&all)'))).toEqual([]);
    expect(await found(SQL, gorm('DB.Where(&Item{Name: c.Query("name")}).Find(&all)'))).toEqual([]);
    expect(await found(SQL, gorm('cond := "name = \'" + c.Query("name") + "\'"', 'query := DB.Model(&Item{})', 'query.Where(cond).Find(&all)'))).toEqual(['main.go:15']);
    // A value alone is compared with the key, and what is asked of something else is no query
    expect(await found(SQL, gorm('DB.Where(c.Query("id")).Find(&all)', 'sessions.Get(c, c.Query("a"), c.Query("b"))'))).toEqual([]);
    expect(await found(SQL, gorm('cond := builder.Like{"name", c.Query("name")}', 'DB.Where(cond).Or(builder.Eq{"name": c.Query("other")}).Find(&all)'))).toEqual([]);
  });

  it('is not what its type holds to a number, whichever file declares the type', async () => {
    const files = (field: string, ...body: string[]): Record<string, string> => ({ 'go.mod': 'module example.com/shop\n\ngo 1.23\n\nrequire (\n\tgithub.com/gin-gonic/gin v1.10.0\n\tgorm.io/gorm v1.25.0\n)\n',
      'dto/dto.go': go('package dto', 'import "time"', 'type Page struct {', '\tId int', '\tSort string', '\tSince time.Time', '\tInner Inner', '}', 'type Inner struct { Count int64; Name string }'),
      'main.go': file(['github.com/gin-gonic/gin', 'gorm.io/gorm', 'example.com/shop/dto'], 'var DB *gorm.DB', 'func main() { r := gin.Default(); r.GET("/items", items); r.Run() }', 'func items(c *gin.Context) {', '\tvar p dto.Page', '\tif c.ShouldBindQuery(&p) != nil {', '\t\treturn', '\t}', ...body.map((l) => `\t${l.replace('FIELD', field)}`), '}', 'func list(p *dto.Page) {', `\tDB.Order(p.${field})`, '}') });
    for (const body of ['DB.Order(p.FIELD)', 'list(&p)']) {
      expect(await found(SQL, files('Sort', body)), body).toHaveLength(1);
      expect(await found(SQL, files('Inner.Name', body)), body).toHaveLength(1);
      for (const field of ['Id', 'Since', 'Inner.Count']) expect(await found(SQL, files(field, body)), `${body} ${field}`).toEqual([]);
    }
  });

  it('is the text a query is, and not what a list hands it beside that', async () => {
    expect(await isReported([], ['args := []any{"SELECT * FROM items WHERE name = $1", r.FormValue("name")}', 'db.Query(args[0].(string), args[1:]...)'])).toBe(false);
    expect(await isReported([], ['stmt, _ := db.Prepare("SELECT * FROM items WHERE name = $1")', 'stmt.QueryRow(r.FormValue("name"))'])).toBe(false);
  });

  it('is what Echo and Fiber read of a request, and a struct either fills', async () => {
    const mod = 'module example.com/shop\n\ngo 1.23\n\nrequire (\n\tgithub.com/labstack/echo/v4 v4.12.0\n\tgithub.com/gofiber/fiber/v2 v2.52.0\n)\n';
    expect(await found(SQL, { 'go.mod': mod, 'main.go': file(['database/sql', 'github.com/labstack/echo/v4'], 'var db *sql.DB', 'type Filter struct {', '\tSort string `query:"sort"`', '\tPage int `query:"page"`', '}', 'func main() { e := echo.New(); e.GET("/items", items); e.Start(":80") }',
      'func items(c echo.Context) error {', '\tvar f Filter', '\tif err := c.Bind(&f); err != nil {', '\t\treturn err', '\t}', '\t_, err := db.Query("SELECT * FROM items ORDER BY " + f.Sort)', '\treturn err', '}') })).toEqual(['main.go:19']);
    expect(await found(SQL, { 'go.mod': mod, 'main.go': file(['database/sql', 'github.com/gofiber/fiber/v2'], 'var db *sql.DB', 'func main() { app := fiber.New(); app.Get("/items/:name", item); app.Listen(":80") }',
      'func item(c *fiber.Ctx) error {', '\t_, err := db.Query("SELECT * FROM items WHERE name = \'" + c.Params("name") + "\'")', '\treturn err', '}') })).toEqual(['main.go:11']);
  });
});

describe('across functions and files, in Go', () => {
  const store = (...body: string[]): string => go('package store', '', 'import (', '\t"context"', '\t"database/sql"', '\t"fmt"', ')', '', 'type Store struct{ db *sql.DB }', 'func New(db *sql.DB) *Store { return &Store{db: db} }', ...body);
  const handler = (...body: string[]): string => file(['database/sql', 'net/http', 'example.com/shop/store'], 'type Server struct{ store *store.Store }', 'func main() {', '\tvar db *sql.DB', '\ts := &Server{store: store.New(db)}', '\thttp.HandleFunc("/items", s.items)', '\thttp.ListenAndServe(":80", nil)', '}', 'func (s *Server) items(w http.ResponseWriter, r *http.Request) {', ...body.map((l) => `\t${l}`), '}');

  it('is followed into the method that runs the query, and the way is said', async () => {
    const run = store('func (s *Store) List(ctx context.Context, sort string) error {', '\t_, err := s.db.QueryContext(ctx, fmt.Sprintf("SELECT * FROM items ORDER BY %s", sort))', '\treturn err', '}');
    expect(await found(SQL, { 'store/store.go': run, 'main.go': handler('s.store.List(r.Context(), r.URL.Query().Get("sort"))') })).toEqual(['store/store.go:12 /items (any method): store.Store.List()']);
    expect(await found(SQL, { 'store/store.go': run, 'main.go': handler('s.store.List(r.Context(), "name")') })).toEqual([]);
  });

  it('is what a function of the project was seen to read of the request it is handed', async () => {
    const files = (helper: string): Record<string, string> => ({ ...server([], ['db.Query("SELECT * FROM items ORDER BY " + sortOf(r))']), 'helper.go': file(['net/http', 'context'], helper) });
    expect(await found(SQL, files('func sortOf(r *http.Request) string { return r.FormValue("sort") }'))).toEqual(['main.go:11']);
    expect(await found(SQL, files('func sortOf(r *http.Request) string {\n\tif r.FormValue("sort") == "date" {\n\t\treturn "created_at"\n\t}\n\treturn "name"\n}'))).toEqual([]);
    expect(await found(SQL, files('type key struct{}\nfunc sortOf(r *http.Request) string { s, _ := r.Context().Value(key{}).(string); return s }'))).toEqual([]);
  });

  it('is what a function of the project puts into what it is handed the address of', async () => {
    const files = (helper: string): Record<string, string> => ({ ...server([], ['var in struct{ Sort string }', 'if err := readJSON(r, &in); err != nil {', '\treturn', '}', 'db.Query("SELECT * FROM items ORDER BY " + in.Sort)']), 'helper.go': file(['net/http', 'encoding/json'], helper) });
    expect(await found(SQL, files('func readJSON(r *http.Request, out any) error {\n\tdec := json.NewDecoder(r.Body)\n\tdec.DisallowUnknownFields()\n\treturn dec.Decode(out)\n}'))).toEqual(['main.go:15']);
    expect(await found(SQL, files('func readJSON(r *http.Request, out any) error { return nil }'))).toEqual([]);
  });

  it('is what a remote call sends, which runs a method that no route names', async () => {
    const items = (...body: string[]): string => file(['context', 'database/sql', 'example.com/shop/pb'], 'type items struct {', '\tpb.UnimplementedItemsServer', '\tdb *sql.DB', '}', 'func (s *items) Find(ctx context.Context, in *pb.Query) (*pb.Items, error) {', ...body.map((l) => `\t${l}`), '\treturn nil, nil', '}');
    expect(await found(SQL, { 'items.go': items('s.db.QueryContext(ctx, "SELECT * FROM items WHERE name = \'" + in.GetName() + "\'")') })).toEqual(['items.go:14 the remote call items.Find']);
    expect(await found(SQL, { 'items.go': items('s.db.QueryContext(ctx, "SELECT * FROM items WHERE name = $1", in.GetName())') })).toEqual([]);
    // Registered, by what makes it, from another package
    const store = go('package items', '', 'import (', '\t"context"', '\t"database/sql"', '\t"example.com/shop/pb"', ')', 'type Items struct{ db *sql.DB }', 'func New(db *sql.DB) *Items { return &Items{db} }', 'func (s *Items) Find(ctx context.Context, in *pb.Query) (*pb.Items, error) {', '\t_, err := s.db.Query("SELECT * FROM items ORDER BY " + in.Sort)', '\treturn nil, err', '}', 'func (s *Items) Reindex(ctx context.Context, table string) error { _, err := s.db.Exec("REINDEX TABLE " + table); return err }');
    expect(await found(SQL, { 'items/items.go': store, 'main.go': file(['google.golang.org/grpc', 'example.com/shop/pb', 'example.com/shop/items'], 'func main() { s := grpc.NewServer(); pb.RegisterItemsServer(s, items.New(nil)) }') })).toEqual(['items/items.go:11 the remote call Items.Find']);
    expect(await found(SQL, { 'items/items.go': store })).toEqual([]);
  });

  it('stops at a function that finds what it may be, by the error or the flag it gives', async () => {
    const files = (check: string[], helper: string): Record<string, string> => ({ ...server([], ['sort := r.FormValue("sort")', ...check, 'db.Query("SELECT * FROM items ORDER BY " + sort)']), 'helper.go': file(['errors', 'regexp', 'log'], helper) });
    const byError = ['if err := validSort(sort); err != nil {', '\thttp.Error(w, err.Error(), 400)', '\treturn', '}'];
    const byFlag = ['if !isSort(sort) {', '\treturn', '}'];
    expect(await found(SQL, files(byError, 'var sorts = map[string]bool{"name": true}\nfunc validSort(s string) error {\n\tif !sorts[s] {\n\t\treturn errors.New("unknown sort")\n\t}\n\treturn nil\n}'))).toEqual([]);
    expect(await found(SQL, files(byFlag, 'var plain = regexp.MustCompile(`^[a-z_]+$`)\nfunc isSort(s string) bool { return plain.MatchString(s) }'))).toEqual([]);
    expect(await found(SQL, files(byFlag, 'func isSort(s string) bool {\n\tswitch s {\n\tcase "name", "date":\n\t\treturn true\n\t}\n\treturn false\n}'))).toEqual([]);
    // One that only says it looked finds nothing, whatever it is called
    expect(await found(SQL, files(byError, 'func validSort(s string) error {\n\tlog.Println("sorting by", s)\n\treturn nil\n}'))).toEqual(['main.go:16']);
    expect(await found(SQL, files(byError, 'func validSort(s string) error {\n\tif len(s) > 40 {\n\t\treturn errors.New("too long")\n\t}\n\treturn nil\n}'))).toEqual(['main.go:16']);
    // And one of a package nobody read leaves it what it was
    expect(await found(SQL, { ...files(['if err := checks.Sort(sort); err != nil {', '\treturn', '}'], ''), 'main.go': server(['example.org/checks'], ['sort := r.FormValue("sort")', 'if err := checks.Sort(sort); err != nil {', '\treturn', '}', 'db.Query("SELECT * FROM items ORDER BY " + sort)'])['main.go']! })).toEqual(['main.go:16']);
  });

  it('is what a function gives back, by its place among what it gives', async () => {
    const files = (use: string, helper: string): Record<string, string> => ({ ...server([], ['where, args := conditions(r.FormValue("name"))', use]), 'helper.go': file(['fmt'], helper) });
    const bound = 'func conditions(name string) (string, []any) { return "name = $1", []any{name} }';
    expect(await found(SQL, files('db.Query("SELECT * FROM items WHERE " + where, args...)', bound))).toEqual([]);
    expect(await found(SQL, files('db.Query("SELECT * FROM items WHERE " + where, args...)', 'func conditions(name string) (string, []any) { return fmt.Sprintf("name = \'%s\'", name), nil }'))).toEqual(['main.go:12']);
  });
});

describe('through what an interface may be, and requests no route names', () => {
  it('is followed into every type that is one', async () => {
    const kinds = ['mysql', 'pgsql', 'mssql', 'oracle', 'sqlite'];
    const service = go('package service', '', 'import "database/sql"', 'var db *sql.DB', 'type Database interface {', '\tTables(name string) error', '\tKind() string', '}', 'type Service struct{}', 'func (s *Service) Database(kind string) Database {', '\tswitch kind {', ...kinds.flatMap((k) => [`\tcase "${k}":`, `\t\treturn &${k}{}`]), '\t}', '\treturn nil', '}',
      ...kinds.flatMap((k) => [`type ${k} struct{}`, `func (${k}) Kind() string { return "${k}" }`, `func (${k}) Tables(name string) error { _, err := db.Query(${k === 'mssql' ? '"SELECT name FROM " + name + ".sys.tables"' : '"SELECT name FROM tables WHERE db = ?", name'}); return err }`]));
    const files = { 'service/service.go': service, 'enter.go': file(['example.com/shop/service'], 'var databases = &service.Service{}'), 'main.go': file(['net/http'], 'func main() { http.HandleFunc("/tables", tables); http.ListenAndServe(":80", nil) }', 'func tables(w http.ResponseWriter, r *http.Request) { databases.Database(r.FormValue("kind")).Tables(r.FormValue("db")) }') };
    expect(await found(SQL, files)).toEqual(['service/service.go:33 /tables (any method): databases.Database.Tables()']);
  });

  it('is an argument of a GraphQL field', async () => {
    const resolver = file(['context', 'database/sql'], 'type Resolver struct{ db *sql.DB }', 'type queryResolver struct{ *Resolver }', 'func (r *queryResolver) Items(ctx context.Context, name *string, limit int) ([]string, error) {', '\t_, err := r.db.QueryContext(ctx, "SELECT * FROM items WHERE name LIKE \'%" + *name + "%\'")', '\treturn nil, err', '}', 'func (r *Resolver) unused(ctx context.Context, name string) { r.db.Exec("DROP TABLE " + name) }');
    expect(await found(SQL, { 'resolver.go': resolver })).toEqual(['resolver.go:11 the GraphQL field queryResolver.Items']);
  });
});

describe('programs and addresses, in Go', () => {
  it('a shell is handed request data, or a request names the program', async () => {
    const ran = (...body: string[]): Promise<string[]> => found(SHELL, server(['os/exec', 'fmt'], body));
    expect(await ran('exec.Command("sh", "-c", "ping "+r.FormValue("host")).Run()')).toEqual(['main.go:13']);
    expect(await ran('cmd := fmt.Sprintf("convert %s out.png", r.FormValue("file"))', 'exec.CommandContext(r.Context(), "bash", "-lc", cmd).Output()')).toEqual(['main.go:14']);
    expect(await ran('exec.Command(r.FormValue("tool"), "--version").Run()')).toEqual(['main.go:13']);
    // An argument of a program that is no shell ends nothing
    expect(await ran('exec.Command("ping", "-c", "1", r.FormValue("host")).Run()')).toEqual([]);
    expect(await ran('exec.Command("sh", "-c", "uptime").Run()')).toEqual([]);
    expect(await ran('exec.Command("sh", "-c", "ping \\"$1\\"", "ping", "8.8.8.8").Run()')).toEqual([]);
  });

  it('a request chooses where the server connects', async () => {
    const sent = (imports: string[], body: string[], ...more: string[]): Promise<string[]> => found(URL, server(imports, body, ...more));
    expect(await sent([], ['http.Get(r.FormValue("url"))'])).toEqual(['main.go:11']);
    expect(await sent(['time'], ['client := &http.Client{Timeout: time.Second}', 'req, _ := http.NewRequestWithContext(r.Context(), "GET", "https://"+r.FormValue("host")+"/status", nil)', 'client.Do(req)'])).toEqual(['main.go:14']);
    expect(await sent(['net/url'], ['u := url.URL{Scheme: "https", Host: r.FormValue("host"), Path: "/hook"}', 'http.Post(u.String(), "", nil)'])).toEqual(['main.go:13']);
    // A path after the project's own address, and an address it says
    expect(await sent([], ['http.Get("https://api.example.com/items/" + r.FormValue("id"))'])).toEqual([]);
    expect(await sent(['fmt'], ['http.Get(fmt.Sprintf("%s/items/%s", base, r.FormValue("id")))'], 'const base = "https://api.example.com"')).toEqual([]);
    expect(await sent(['net/url'], ['u := url.URL{Scheme: "https", Host: "api.example.com", Path: r.FormValue("path")}', 'http.Get(u.String())'])).toEqual([]);
    expect(await sent(['net/url'], ['base, _ := url.Parse("https://api.example.com")', 'target := base.ResolveReference(&url.URL{Path: r.URL.Path, RawQuery: r.URL.RawQuery})', 'http.Get(target.String())'])).toEqual([]);
    expect(await sent([], ['http.Get("https://api.example.com" + r.URL.Path + "?" + r.URL.RawQuery)', 'http.NewRequest(r.Method, r.URL.String(), r.Body)'])).toEqual([]);
    expect(await sent(['strings'], ['target := r.FormValue("url")', 'if !strings.HasPrefix(target, "https://hooks.example.com/") {', '\treturn', '}', 'http.Get(target)'])).toEqual([]);
  });

  it('and does not where the code looks at the address first', async () => {
    const sent = (imports: string[], body: string[], ...more: string[]): Promise<string[]> => found(URL, server(imports, body, ...more));
    expect(await sent(['net/url'], ['u, err := url.Parse(r.FormValue("url"))', 'if err != nil || !allowed[u.Host] {', '\treturn', '}', 'http.Get(u.String())'], 'var allowed = map[string]bool{"hooks.example.com": true}')).toEqual([]);
    expect(await sent(['net/url'], ['target := r.FormValue("url")', 'if err := checkPublicURL(target); err != nil {', '\treturn', '}', 'http.Get(target)'], 'func checkPublicURL(s string) error { u, err := url.Parse(s); if err != nil || u.Hostname() == "localhost" { return errPrivate }; return nil }', 'var errPrivate error')).toEqual([]);
    // Looked at when it connects, which is what cannot be got around
    expect(await sent(['net', 'context'], ['client := &http.Client{Transport: &http.Transport{DialContext: publicOnly}}', 'client.Get(r.FormValue("url"))'], 'func publicOnly(ctx context.Context, network, address string) (net.Conn, error) { return nil, nil }')).toEqual([]);
    const made = 'func newClient() *http.Client {\n\ttransport := http.DefaultTransport.(*http.Transport).Clone()\n\ttransport.DialContext = dial\n\treturn &http.Client{Transport: transport}\n}\ntype fetcher struct{ client *http.Client }\nvar f = &fetcher{client: newClient()}\nfunc (f *fetcher) fetch(u string) { f.client.Get(u) }\n';
    expect(await sent(['net', 'context'], ['f.fetch(r.FormValue("url"))'], made, 'func dial(ctx context.Context, network, address string) (net.Conn, error) { return nil, nil }')).toEqual([]);
    expect(await sent(['net', 'context'], ['f.fetch(r.FormValue("url"))'], made, 'var dial = (&net.Dialer{}).DialContext')).toEqual(['main.go:22 /items (any method): fetcher.fetch()']);
    expect(await sent(['net', 'time'], ['client := &http.Client{Transport: &http.Transport{DialContext: (&net.Dialer{Timeout: time.Second}).DialContext}}', 'client.Get(r.FormValue("url"))'])).toEqual(['main.go:14']);
  });
});
