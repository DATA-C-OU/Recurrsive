/**
 * A Python import is joined to the file of the repository it loads, however
 * it names it: from the top of the project (`from app.models import Order`)
 * or from where the file is (`from . import models`). What a project's
 * import graph says of it (cycles, what tests reach, which files depend on
 * each other in the code) rests on this. Repositories on disk, analyzed whole.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyzeProject } from '../index.js';
import type { AnalysisRun } from '../index.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

async function analyzed(files: Record<string, string>): Promise<AnalysisRun> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-python-imports-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return analyzeProject(root, { gitHistory: false });
}

const lines = (...text: string[]): string => `${text.join('\n')}\n`;
/** The files of the repository each file's imports load, as `file > target`. */
const edges = (run: AnalysisRun): string[] => [...new Set(run.facts.imports.filter((i) => i.resolved).map((i) => `${i.file} > ${i.resolved}`))].sort();
const cycles = (run: AnalysisRun): string[] => run.findings.filter((f) => f.metadata?.['rule_id'] === 'architecture.import-cycle').map((f) => f.description.split('\n\n')[0]!);

describe('a Python import', () => {
  it('is joined to the file it loads, named from the top of the project or from where the file is', async () => {
    const run = await analyzed({
      'app/__init__.py': '',
      'app/main.py': lines(
        'import json',
        'import requests',
        'import app.settings as settings',
        'from app import models, services',
        'from app.models import Order',
        'from . import helpers',
        'from .services import *',
        'from .services.billing import (',
        '    charge,  # the one the checkout uses',
        '    refund as give_back,',
        ')',
      ),
      'app/settings.py': lines('DEBUG = False'),
      'app/models.py': lines('class Order:', '    pass'),
      'app/helpers.py': lines('def slug(text):', '    return text'),
      'app/services/__init__.py': lines('from .billing import charge'),
      'app/services/billing.py': lines('def charge(order):', '    return order', '', '', 'def refund(order):', '    return order'),
      // A script that shares a library's name is not what `import requests` loads from another directory
      'tools/requests.py': lines('def get(url):', '    return url'),
      // Nor is the module beside a file inside a package: `import jwt` next to `jwt.py` is the library
      'app/auth/jwt.py': lines('def read(token):', '    return token'),
      'app/auth/keys.py': lines('import jwt', '', '', 'def decode(token):', '    return jwt.decode(token)'),
    });
    expect(edges(run)).toEqual([
      'app/main.py > app/helpers.py',
      'app/main.py > app/models.py',
      'app/main.py > app/services/__init__.py',
      'app/main.py > app/services/billing.py',
      'app/main.py > app/settings.py',
      'app/services/__init__.py > app/services/billing.py',
    ]);
    // What is not the repository's stays a package the project depends on, or the language's own
    const others = run.facts.imports.filter((i) => i.file === 'app/main.py' && !i.resolved).map((i) => `${i.specifier}: ${i.kind}`);
    expect(others).toEqual(['json: builtin', 'requests: package']);
    expect(run.facts.imports.find((i) => i.specifier === 'requests')).toMatchObject({ packageName: 'requests' });
    expect(run.facts.imports.find((i) => i.file === 'app/auth/keys.py')).toMatchObject({ kind: 'package', packageName: 'jwt' });
    expect(run.facts.imports.find((i) => i.specifier === 'app.models')).not.toHaveProperty('packageName');
  });

  it('is found from the directory Python is started in, in a repository that holds several projects', async () => {
    const project = (name: string): Record<string, string> => ({
      [`${name}/manage.py`]: lines('import sys'),
      [`${name}/core/__init__.py`]: '',
      [`${name}/core/views.py`]: lines('from core.models import Thing', 'from core import forms'),
      [`${name}/core/models.py`]: lines('class Thing:', '    pass'),
      [`${name}/core/forms.py`]: lines('class ThingForm:', '    pass'),
    });
    const run = await analyzed({ ...project('billing'), ...project('portal') });
    expect(edges(run)).toEqual([
      'billing/core/views.py > billing/core/forms.py',
      'billing/core/views.py > billing/core/models.py',
      'portal/core/views.py > portal/core/forms.py',
      'portal/core/views.py > portal/core/models.py',
    ]);
  });
});

describe('what the import graph of a Python project says', () => {
  const PROJECT = {
    'shop/__init__.py': '',
    // Two modules that load each other when they are loaded
    'shop/orders.py': lines('from shop import stock', '', '', 'def place(item):', '    return stock.take(item)'),
    'shop/stock.py': lines('from shop.orders import place', '', '', 'def take(item):', '    return item', '', '', 'def reorder(item):', '    return place(item)'),
    // Two that name each other for the type checker alone
    'shop/customers.py': lines(
      'from __future__ import annotations',
      '',
      'from typing import TYPE_CHECKING',
      '',
      'if TYPE_CHECKING:',
      '    from shop.invoices import Invoice',
      '',
      '',
      'class Customer:',
      '    invoices: list[Invoice]',
    ),
    'shop/invoices.py': lines('from shop.customers import Customer', '', '', 'class Invoice:', '    customer: Customer'),
    // Two where one waits until it is called
    'shop/mail.py': lines('def send(order):', '    from shop.receipts import render', '    return render(order)'),
    'shop/receipts.py': lines('from shop.mail import send', '', '', 'def render(order):', '    return str(order)', '', '', 'def resend(order):', '    return send(order)'),
    'tests/__init__.py': '',
    'tests/test_orders.py': lines('from shop.orders import place', '', '', 'def test_place():', '    assert place(1) == 1'),
  };

  it('reports the cycle of two modules that load each other, and not one an import for the type checker or inside a function avoids', async () => {
    const run = await analyzed(PROJECT);
    expect(cycles(run)).toEqual(['2 modules import each other in a cycle: shop/orders.py → shop/stock.py → shop/orders.py.']);
    const how = (file: string, target: string) => run.facts.imports.find((i) => i.file === file && i.resolved === target);
    expect(how('shop/customers.py', 'shop/invoices.py')).toMatchObject({ typeOnly: true, dynamic: false });
    expect(how('shop/mail.py', 'shop/receipts.py')).toMatchObject({ typeOnly: false, dynamic: true });
    expect(how('shop/orders.py', 'shop/stock.py')).toMatchObject({ typeOnly: false, dynamic: false });
  });

  it('knows what a test reaches through the imports it writes from the top of the project', async () => {
    const run = await analyzed(PROJECT);
    expect(edges(run)).toContain('tests/test_orders.py > shop/orders.py');
  });

  it('reads the condition for the type checker written with its negation first', async () => {
    const run = await analyzed({
      'shop/__init__.py': '',
      // the import is in the arm the type checker reads: nothing loads it when the code runs
      'shop/customers.py': lines(
        'from typing import TYPE_CHECKING',
        '',
        'if not TYPE_CHECKING:',
        '    Invoice = object',
        'else:',
        '    from shop.invoices import Invoice',
        '',
        '',
        'class Customer:',
        '    invoices: "list[Invoice]"',
      ),
      'shop/invoices.py': lines('from shop.customers import Customer', '', '', 'class Invoice:', '    customer: Customer'),
      // and here it is in the arm that runs: these two do load each other
      'shop/orders.py': lines('from typing import TYPE_CHECKING', '', 'if not TYPE_CHECKING:', '    from shop import stock', '', '', 'def place(item):', '    return stock.take(item)'),
      'shop/stock.py': lines('from shop.orders import place', '', '', 'def take(item):', '    return item'),
    });
    const how = (file: string, target: string) => run.facts.imports.find((i) => i.file === file && i.resolved === target);
    expect(how('shop/customers.py', 'shop/invoices.py')).toMatchObject({ typeOnly: true });
    expect(how('shop/orders.py', 'shop/stock.py')).toMatchObject({ typeOnly: false });
    expect(cycles(run)).toEqual(['2 modules import each other in a cycle: shop/orders.py → shop/stock.py → shop/orders.py.']);
  });

  it('finds a package kept in a sources directory from the files outside it that import it', async () => {
    // tests, scripts and docs are not under `src`, and name the package as it is installed
    const run = await analyzed({
      'pyproject.toml': lines('[project]', 'name = "shop"', 'version = "1.0.0"', '', '[tool.setuptools.packages.find]', 'where = ["src"]'),
      'src/shop/__init__.py': '',
      'src/shop/cart.py': lines('from shop.prices import of', '', '', 'def total(items):', '    return sum(of(i) for i in items)'),
      'src/shop/prices.py': lines('def of(item):', '    return 1'),
      'tests/test_cart.py': lines('from shop.cart import total', '', '', 'def test_total():', '    assert total([1]) == 1'),
      'scripts/report.py': lines('from shop.cart import total', '', 'print(total([]))'),
    });
    expect(edges(run)).toEqual([
      'scripts/report.py > src/shop/cart.py',
      'src/shop/cart.py > src/shop/prices.py',
      'tests/test_cart.py > src/shop/cart.py',
    ]);
  });

  it('does not guess between two packages of one name kept in two sources directories', async () => {
    const run = await analyzed({
      'api/src/shop/__init__.py': '',
      'api/src/shop/cart.py': lines('def total(items):', '    return 0'),
      'worker/src/shop/__init__.py': '',
      'worker/src/shop/cart.py': lines('def total(items):', '    return 1'),
      'tests/test_cart.py': lines('from shop.cart import total', '', '', 'def test_total():', '    assert total([]) == 0'),
    });
    expect(edges(run)).toEqual([]);
  });
});

describe('what Django loads by a name the code writes', () => {
  it('counts as loaded: a module a URL configuration includes, and the URL configuration a test asks through its client', async () => {
    const run = await analyzed({
      'requirements.txt': 'django==5.1\n',
      'shop/__init__.py': '',
      'shop/settings.py': lines("ROOT_URLCONF = 'shop.urls'"),
      'shop/urls.py': lines('from django.urls import include, path', '', 'urlpatterns = [', "    path('orders/', include('orders.urls')),", ']'),
      'orders/__init__.py': '',
      'orders/urls.py': lines('from django.urls import path', '', 'from orders import views', '', 'urlpatterns = [', "    path('', views.orders),", ']'),
      'orders/views.py': lines('from orders.pricing import total', '', '', 'def orders(request):', '    return total([])'),
      'orders/pricing.py': lines('def total(items):', '    return sum(items)'),
      'orders/reports.py': lines('def monthly():', '    return []'),
      // The test asks for a URL: no import of its own leads to the view
      'orders/tests/__init__.py': '',
      'orders/tests/test_orders.py': lines(
        'from django.test import TestCase',
        '',
        '',
        'class OrdersTest(TestCase):',
        '    def test_list(self):',
        "        self.assertEqual(self.client.get('/orders/').status_code, 200)",
      ),
    });
    expect(edges(run)).toEqual([
      'orders/tests/test_orders.py > shop/urls.py',
      'orders/urls.py > orders/views.py',
      'orders/views.py > orders/pricing.py',
      'shop/urls.py > orders/urls.py',
    ]);
    // Made when a URL is resolved, not when a module is loaded: none of them can close an import cycle
    const how = (file: string, target: string) => run.facts.imports.find((i) => i.file === file && i.resolved === target);
    expect(how('shop/urls.py', 'orders/urls.py')).toMatchObject({ dynamic: true, typeOnly: false });
    expect(how('orders/tests/test_orders.py', 'shop/urls.py')).toMatchObject({ dynamic: true });
    expect(cycles(run)).toEqual([]);
  });
});

