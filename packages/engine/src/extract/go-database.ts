/**
 * How a Go program speaks to a database: the packages it does so with, by
 * the types their methods are called on, and which argument of a call is the
 * SQL it runs, or a piece of it.
 */

import { isAddress } from './go-input.js';
import type { GoScopes } from './go-scopes.js';
import { argumentsOf, calleeOf, lastName, listedIn, operandOf, pointedAt, unwrapped } from './go-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';

const PACKAGES = 'database/sql|github\\.com/(jmoiron/sqlx|jackc/(pgx|pgconn)|go-pg/pg|uptrace/bun|pocketbase/dbx|go-gorp/gorp|gocql/gocql|Masterminds/squirrel|doug-martin/goqu|upper/db|ClickHouse/clickhouse-go|mattn/go-sqlite3|go-sql-driver/mysql|lib/pq)|gorm\\.io/|xorm\\.io/|zombiezen\\.com/go/sqlite|modernc\\.org/sqlite';
const DATABASE_TYPE = new RegExp(`^(${PACKAGES})[^ ]*\\.\\w+$`);
const DATABASE_PACKAGE = new RegExp(`^(${PACKAGES})`);
/** What a database is reached through, by the last name of what a method is called on, where its type is another file's to say. */
const CONNECTION = /(^|_)(db|dbx|sqldb|database|conn|connection|tx|txn|trx|transaction|pool|pg|postgres|mysql|sqlite|orm|querier|queryer|execer|q)$|(DB|Conn|Tx|Pool|Orm)$/i;

/** A query built up under one name after another is followed through this many. */
const MOST_NAMES = 8;

/** Whether a type is one a database is spoken to through. */
export const isDatabase = (type: string | undefined): boolean => type !== undefined && DATABASE_TYPE.test(type);

/** Methods that run the SQL they are handed first, after a context if they take one. */
const RUNS = /^(Query|QueryRow|Exec|Prepare|Queryx|QueryRowx|MustExec|Preparex|Prepared?Named|NamedExec|NamedQuery|MustQuery)(Context|Contextx)?$/;
/** Methods that put what the SQL gives into what they are handed first: sqlx's. */
const PUTS_INTO = /^(Get|Select)(Context)?$/;
/** Methods of a query builder, or of an ORM, that take a condition: one made as an object, or a value they compare the key with, is none of SQL's text. */
const TAKES_CONDITION = /^(Where|WhereOr|AndWhere|OrWhere|Having|Not|Or|And|Joins|Join|LeftJoin|RightJoin|InnerJoin|JoinClause)$/;
/** Methods that take SQL as it is written, a whole query or a piece of one. */
const TAKES_SQL = /^(Raw|NewRaw|NewQuery|SQL|Sql|Order|OrderBy|OrderExpr|OrderByClause|AndOrderBy|Group|GroupBy|GroupExpr|Expr|ColumnExpr|TableExpr|ModelTableExpr|Select|AndSelect|Columns|Column|Table|From|Distinct|Suffix|Prefix)$/;
/** Package functions that write their text into a query as it is: `squirrel.Expr(…)`, `gorm.Expr(…)`, `dbx.NewExp(…)`. */
const EXPRESSES = /^(Expr|NewExp|Raw|Literal|L|Lit|Safe)$/;

/** How a call takes the SQL it is given: as a query to run, or as a piece of one written as it is (`condition` for one that is only when it is put together as text); and whether what it is called on is a database, by its type (`typed`) or by its name. */
export interface QueryRun { text: SyntaxNode; piece: boolean; condition?: true; database: boolean; typed?: true }

/** Whether an argument is the context a call is made in: `ctx`, `r.Context()`, `context.Background()`. */
function isContext(e: SyntaxNode, scopes: GoScopes): boolean {
  const x = unwrapped(e);
  if (x.type === 'call_expression') return lastName(calleeOf(x)) === 'Context' || /^context\./.test(scopes.packageFunction(calleeOf(x)) ?? '');
  return scopes.typeOf(x) === 'context.Context' || /^(ctx|context|c)$|Ctx$/.test(lastName(x) ?? '');
}

/** A statement prepared before: what it is run with is bound, and no SQL. */
const PREPARED = /^database\/sql\.Stmt$|\.(Named)?Stmt$|\.Prepare\w*$/;

/**
 * Whether what a method is called on is a database, or a query being built
 * on one: by its type, by its name where the type is another file's to say
 * (`global.DB`, `s.tx`), or by where the chain of calls starts
 * (`db.Model(&user).Where(…)`).
 */
function isOfDatabase(e: SyntaxNode, scopes: GoScopes): boolean {
  let x = pointedAt(e);
  for (let names = 0; names < MOST_NAMES;) {
    const type = scopes.typeOf(x);
    if (isDatabase(type)) return true;
    if (x.type === 'call_expression') {
      const operand = operandOf(calleeOf(x));
      if (!operand) return false;
      if (scopes.packageOf(operand) !== undefined) return DATABASE_PACKAGE.test(scopes.packageOf(operand)!);
      x = pointedAt(operand);
      continue;
    }
    if (CONNECTION.test(lastName(x) ?? '')) return true;
    // A name given what a method of one gives: `query := global.DB.Model(&user)`
    const [given, ...others] = x.type === 'identifier' ? scopes.origins(x) : [];
    if (given?.type !== 'call_expression' || others.length > 0) return false;
    x = given;
    names++;
  }
  return false;
}

/** Whether an argument may be SQL written out: not a condition made as an object, whose values the builder binds (`builder.Like{"ref", name}`, `&Item{Name: name}`). */
function mayBeText(e: SyntaxNode, scopes: GoScopes): boolean {
  return !scopes.origins(e).every((made) => made?.type === 'composite_literal' || made?.type === 'func_literal');
}

export function queryRun(call: SyntaxNode, scopes: GoScopes): QueryRun | undefined {
  const run = queryIn(call, scopes);
  if (!run || !mayBeText(run.text, scopes)) return undefined;
  // `db.Query(args...)`: the query is the first of a list, and the rest is bound
  return listedIn(call.childForFieldName('arguments')).some((a) => a.type === 'variadic_argument' && a.namedChildren[0] === run.text) ? undefined : run;
}

function queryIn(call: SyntaxNode, scopes: GoScopes): QueryRun | undefined {
  const callee = calleeOf(call);
  const operand = operandOf(callee);
  const args = argumentsOf(call);
  const method = lastName(callee) ?? '';
  if (!operand || args.length === 0) return undefined;
  const path = scopes.packageOf(operand);
  if (path !== undefined) return DATABASE_PACKAGE.test(path) && EXPRESSES.test(method) ? { text: args[0]!, piece: true, database: true } : undefined;
  if (PREPARED.test(scopes.typeOf(operand) ?? '') || /^_?stmt|Stmt$/.test(lastName(pointedAt(operand)) ?? '')) return undefined;
  // What it is called on is asked last: it is the whole chain it was made by
  const database = (): boolean => isOfDatabase(operand, scopes);
  const after = isContext(args[0]!, scopes) ? 1 : 0;
  if (RUNS.test(method)) return args[after] && { text: args[after]!, piece: false, database: database(), ...(isDatabase(scopes.typeOf(operand)) ? { typed: true } : {}) };
  if (PUTS_INTO.test(method) && args.length > after + 1 && isAddress(args[after]!) && database()) return { text: args[after + 1]!, piece: false, database: true };
  const condition = TAKES_CONDITION.test(method);
  if ((!condition && !TAKES_SQL.test(method)) || !database()) return undefined;
  return { text: args[0]!, piece: true, ...(condition ? { condition } : {}), database: true };
}
