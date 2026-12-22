/**
 * A Django project's routes, read from repositories on disk and analyzed
 * whole: the URL configuration followed through `include()`, each pattern
 * joined to the view another module defines, the methods a view answers, and
 * what the REST framework's routers make of a viewset. Then what the rules
 * about routes say of them.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { EndpointFact } from '@recurrsive/core';
import { analyzeProject } from '../index.js';
import type { AnalysisRun } from '../index.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

async function analyzed(files: Record<string, string>): Promise<AnalysisRun> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-django-'));
  roots.push(root);
  for (const [path, content] of Object.entries({ 'requirements.txt': 'django==5.1\ndjangorestframework==3.15\n', ...files })) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return analyzeProject(root, { gitHistory: false });
}

const lines = (...text: string[]): string => `${text.join('\n')}\n`;
const routes = (run: AnalysisRun): string[] => run.facts.endpoints.map((e) => `${e.method} ${e.path}`).sort();
const route = (run: AnalysisRun, method: string, path: string): EndpointFact => {
  const found = run.facts.endpoints.filter((e) => e.method === method && e.path === path);
  expect(found, `${method} ${path} among ${routes(run).join(', ')}`).toHaveLength(1);
  return found[0]!;
};
const found = (run: AnalysisRun, ruleId: string): AnalysisRun['findings'] => run.findings.filter((f) => f.metadata?.['rule_id'] === ruleId);
/** What each finding of a rule says, without the paragraph on why it matters. */
const findings = (run: AnalysisRun, ruleId: string): string[] => found(run, ruleId).map((f) => f.description.split('\n\n')[0]!);

describe('the routes of a Django project', () => {
  it('follows the URL configuration through its includes to views in other modules', async () => {
    const run = await analyzed({
      'shop/urls.py': lines(
        'from django.contrib import admin',
        'from django.urls import include, path',
        '',
        'urlpatterns = [',
        "    path('admin/', admin.site.urls),",
        "    path('api/v1/', include('orders.urls')),",
        "    path('accounts/', include(('accounts.urls', 'accounts'), namespace='accounts')),",
        ']',
      ),
      'orders/urls.py': lines(
        'from django.urls import include, path, re_path',
        '',
        'from . import views',
        'from .views import OrderExport',
        '',
        'item_urls = [',
        "    path('', views.items),",
        "    path('<int:item_id>/', views.item),",
        ']',
        '',
        'urlpatterns = [',
        "    path('orders/', views.orders),",
        "    path('orders/<uuid:order_id>/', views.order),",
        "    path('orders/<uuid:order_id>/items/', include(item_urls)),",
        "    path('orders/<uuid:order_id>/refund/', include([path('', views.refund), path('status/', views.refund_status)])),",
        "    re_path(r'^exports/(?P<year>[0-9]{4})/(?P<slug>[\\w-]+)\\.csv$', OrderExport.as_view()),",
        ']',
      ),
      'orders/views.py': lines(
        'import json',
        '',
        'from django.http import JsonResponse',
        'from django.views import View',
        'from django.views.decorators.http import require_GET, require_http_methods, require_POST',
        '',
        'from .forms import RefundForm',
        '',
        '',
        '@require_http_methods(["GET", "POST"])',
        'def orders(request):',
        '    if request.method == "POST":',
        '        order = json.loads(request.body)',
        '        return JsonResponse(order, status=201)',
        '    return JsonResponse([], safe=False)',
        '',
        '',
        'def order(request, order_id):',
        '    return JsonResponse({"id": order_id})',
        '',
        '',
        '@require_GET',
        'def items(request, order_id):',
        '    return JsonResponse([], safe=False)',
        '',
        '',
        'def item(request, order_id, item_id):',
        '    quantity = request.POST["quantity"]',
        '    return JsonResponse({"quantity": quantity})',
        '',
        '',
        '@require_POST',
        'def refund(request, order_id):',
        '    form = RefundForm(',
        '        request.POST,',
        '        order_id=order_id,',
        '    )',
        '    if not form.is_valid():',
        '        return JsonResponse(form.errors, status=400)',
        '    return JsonResponse({"refunded": True})',
        '',
        '',
        'def refund_status(request, order_id):',
        '    return JsonResponse({"state": "none"})',
        '',
        '',
        'class OrderExport(View):',
        '    def get(self, request, year, slug):',
        '        return JsonResponse({})',
      ),
      'orders/forms.py': lines('from django import forms', '', '', 'class RefundForm(forms.Form):', '    reason = forms.CharField()'),
      'accounts/urls.py': lines(
        'from django.contrib.auth.decorators import login_required',
        'from django.urls import path',
        'from django.views.generic import TemplateView',
        '',
        'from accounts import views',
        '',
        'profile = login_required(views.Profile.as_view())',
        '',
        'urlpatterns = [',
        "    path('login/', views.SignIn.as_view(), name='login'),",
        "    path('profile/', profile),",
        "    path('terms/', TemplateView.as_view(template_name='terms.html')),",
        "    path('ping/', lambda request: None),",
        ']',
      ),
      'accounts/views.py': lines(
        'from django.contrib.auth.views import LoginView',
        'from django.views.generic import UpdateView',
        '',
        'from .base import Signed',
        '',
        '',
        'class SignIn(LoginView):',
        "    template_name = 'login.html'",
        '',
        '',
        'class Profile(Signed, UpdateView):',
        "    http_method_names = ['get', 'post']",
        "    fields = ['name']",
      ),
      'accounts/base.py': lines('from django.contrib.auth.mixins import LoginRequiredMixin', '', '', 'class Signed(LoginRequiredMixin):', '    raise_exception = True'),
    });

    expect(run.facts.frameworks).toContain('django');
    expect(routes(run)).toEqual([
      'ALL /accounts/ping/',
      'ALL /api/v1/orders/<uuid:order_id>/',
      'ALL /api/v1/orders/<uuid:order_id>/items/<int:item_id>/',
      'ALL /api/v1/orders/<uuid:order_id>/refund/status/',
      'GET /accounts/login/',
      'GET /accounts/profile/',
      'GET /accounts/terms/',
      'GET /api/v1/exports/<year>/<slug>.csv',
      'GET /api/v1/orders/',
      'GET /api/v1/orders/<uuid:order_id>/items/',
      'POST /accounts/login/',
      'POST /accounts/profile/',
      'POST /api/v1/orders/',
      'POST /api/v1/orders/<uuid:order_id>/refund/',
      'PUT /accounts/login/',
    ]);

    // A view is read where it is written: what it does with the body, and where
    const create = route(run, 'POST', '/api/v1/orders/');
    expect(create).toMatchObject({ framework: 'django', handler: 'orders/views.py#orders', readsBody: 'present', hasValidation: false, router: 'urlpatterns' });
    expect(create.loc).toMatchObject({ file: 'orders/urls.py', line: 12 });
    expect(create.handlerLoc).toMatchObject({ file: 'orders/views.py', line: 11 });
    // A form given the body over several lines, then asked whether it is valid
    expect(route(run, 'POST', '/api/v1/orders/<uuid:order_id>/refund/')).toMatchObject({ readsBody: 'present', hasValidation: true });
    expect(route(run, 'ALL', '/api/v1/orders/<uuid:order_id>/items/<int:item_id>/')).toMatchObject({ readsBody: 'present', hasValidation: false });
    // A class answers what it and its bases define; the framework's own form handler checks the body
    expect(route(run, 'GET', '/api/v1/exports/<year>/<slug>.csv')).toMatchObject({ handler: 'orders/views.py#OrderExport.get', readsBody: 'absent' });
    expect(route(run, 'POST', '/accounts/profile/')).toMatchObject({ handler: 'django.views.generic.UpdateView', readsBody: 'present', hasValidation: true });
    expect(route(run, 'ALL', '/accounts/ping/')).toMatchObject({ readsBody: 'unknown' });
    expect(new Set(run.facts.endpoints.map((e) => e.id)).size).toBe(run.facts.endpoints.length);
  });

  it('makes the routes a REST framework router makes of each viewset', async () => {
    const run = await analyzed({
      'api/urls.py': lines(
        'from django.urls import include, path',
        'from rest_framework.routers import DefaultRouter, SimpleRouter',
        '',
        'from api import views',
        'from api.reports import add_report_urls',
        'from api.reports.names import prefix as reports',
        '',
        'router = DefaultRouter()',
        "router.register(r'users', views.UserViewSet, basename='user')",
        "router.register(r'tags', views.TagViewSet)",
        "router.register(r'audit', views.AuditViewSet)",
        'router = add_report_urls(router)',
        '',
        'bare = SimpleRouter(trailing_slash=False)',
        "bare.register('keys', views.KeyViewSet)",
        '',
        'urlpatterns = [',
        "    path('api/', include(router.urls)),",
        "    path('api/tokens/', views.TokenView.as_view()),",
        "    path('api/me/', views.UserViewSet.as_view({'get': 'retrieve', 'patch': 'partial_update'})),",
        '] + bare.urls',
      ),
      'api/views.py': lines(
        'from rest_framework import mixins, viewsets',
        'from rest_framework.decorators import action',
        'from rest_framework.generics import CreateAPIView',
        'from rest_framework.response import Response',
        '',
        'from .base import OwnedViewSet',
        'from .serializers import PasswordSerializer',
        '',
        '',
        'class UserViewSet(OwnedViewSet):',
        "    lookup_field = 'username'",
        '',
        "    @action(detail=True, methods=['post'], url_path='set-password')",
        '    def set_password(self, request, username=None):',
        '        serializer = PasswordSerializer(data=request.data)',
        '        serializer.is_valid(raise_exception=True)',
        '        return Response({})',
        '',
        '    @action(detail=False)',
        '    def recent(self, request):',
        '        return Response([])',
        '',
        "    @action(detail=True, methods=['post', 'delete'])",
        '    def avatar(self, request, username=None):',
        "        self.get_object().avatar = request.data['image']",
        '        return Response({})',
        '',
        '',
        'class TagViewSet(viewsets.ReadOnlyModelViewSet):',
        '    pass',
        '',
        '',
        'class AuditViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, viewsets.GenericViewSet):',
        '    def create(self, request):',
        "        return Response({'note': request.data['note']})",
        '',
        '',
        'class KeyViewSet(viewsets.ViewSet):',
        '    def list(self, request):',
        '        return Response([])',
        '',
        '    def destroy(self, request, pk=None):',
        '        return Response(status=204)',
        '',
        '',
        'class TokenView(CreateAPIView):',
        '    serializer_class = PasswordSerializer',
      ),
      'api/base.py': lines('from rest_framework import viewsets', '', '', 'class OwnedViewSet(viewsets.ModelViewSet):', '    def get_queryset(self):', '        return super().get_queryset().filter(owner=self.request.user)'),
      'api/serializers.py': lines('from rest_framework import serializers', '', '', 'class PasswordSerializer(serializers.Serializer):', '    password = serializers.CharField()'),
      'api/reports/__init__.py': lines('from .views import ReportViewSet', '', '', 'def add_report_urls(router):', '    from .names import prefix', '    router.register(prefix, ReportViewSet)', '    return router'),
      'api/reports/names.py': lines('prefix = "reports"'),
      'api/reports/views.py': lines('from rest_framework import viewsets', '', '', 'class ReportViewSet(viewsets.ReadOnlyModelViewSet):', '    pass'),
    });

    expect(routes(run)).toEqual([
      'DELETE /api/users/<username>/',
      'DELETE /api/users/<username>/avatar/',
      'DELETE /keys/<pk>',
      'GET /api/audit/',
      'GET /api/me/',
      'GET /api/reports/',
      'GET /api/reports/<pk>/',
      'GET /api/tags/',
      'GET /api/tags/<pk>/',
      'GET /api/users/',
      'GET /api/users/<username>/',
      'GET /api/users/recent/',
      'GET /keys',
      'PATCH /api/me/',
      'PATCH /api/users/<username>/',
      'POST /api/audit/',
      'POST /api/tokens/',
      'POST /api/users/',
      'POST /api/users/<username>/avatar/',
      'POST /api/users/<username>/set-password/',
      'PUT /api/users/<username>/',
    ]);
    // What the framework's own handlers do with the body, and what the project's do
    expect(route(run, 'POST', '/api/users/')).toMatchObject({ handler: 'rest_framework.viewsets.ModelViewSet', readsBody: 'present', hasValidation: true });
    expect(route(run, 'POST', '/api/users/<username>/set-password/')).toMatchObject({ handler: 'api/views.py#UserViewSet.set_password', readsBody: 'present', hasValidation: true });
    expect(route(run, 'POST', '/api/users/<username>/avatar/')).toMatchObject({ readsBody: 'present', hasValidation: false });
    expect(route(run, 'POST', '/api/audit/')).toMatchObject({ handler: 'api/views.py#AuditViewSet.create', readsBody: 'present', hasValidation: false });
    expect(route(run, 'POST', '/api/tokens/')).toMatchObject({ readsBody: 'present', hasValidation: true });
    // A viewset registered by a function another module defines, under a prefix a third module names
    expect(route(run, 'GET', '/api/reports/').loc).toMatchObject({ file: 'api/reports/__init__.py', line: 6 });
    expect(route(run, 'PATCH', '/api/me/')).toMatchObject({ handler: 'rest_framework.viewsets.ModelViewSet', hasValidation: true });
  });

  it('reads the lists a project joins by hand, the routes it writes with a prefix set at deployment, and the views it wraps', async () => {
    const run = await analyzed({
      'site/urls.py': lines(
        'from django.conf import settings',
        'from django.contrib.auth.decorators import login_required',
        'from django.urls import include, re_path',
        'from django.views.decorators.cache import cache_page',
        '',
        'from site import views',
        'from site.pages.urls import urlpatterns as page_urls',
        '',
        'prefix = settings.URL_PREFIX',
        'ui = []',
        'ui += page_urls',
        '',
        'hooks = csrf_exempt_all(views.hooks)',
        '',
        'urlpatterns = [',
        "    re_path(r'^{}'.format(prefix), include(ui)),",
        "    re_path(r'^{}api/status/?$'.format(prefix), cache_page(60)(views.status)),",
        "    re_path(f'^{prefix}hooks/(?P<source>[a-z]+)/$', hooks),",
        "    re_path(r'^files/(.*)$', login_required(views.serve)),",
        "    re_path(r'^legacy/$', 'site.views.legacy'),",
        ']',
        '',
        'if settings.DEBUG:',
        "    urlpatterns += [re_path(r'^debug/(?:(?P<panel>\\w+)/)?$', views.debug)]",
      ),
      'site/pages/urls.py': lines('from django.urls import path', '', 'from site.pages import views', '', 'urlpatterns = [', "    path('', views.home),", "    path('about/', views.about),", ']'),
      'site/pages/views.py': lines('def home(request):', '    return None', '', '', 'def about(request):', '    return None'),
      'site/views.py': lines(
        'from .other import legacy',
        '',
        '',
        'def status(request):',
        '    return None',
        '',
        '',
        'def hooks(request, source):',
        '    return None',
        '',
        '',
        'def serve(request, path):',
        '    return None',
        '',
        '',
        'def debug(request, panel=None):',
        '    return None',
      ),
      'site/other.py': lines('from django.views.decorators.http import require_safe', '', '', '@require_safe', 'def legacy(request):', '    return None'),
    });
    expect(routes(run)).toEqual([
      'ALL /',
      'ALL /about/',
      'ALL /api/status',
      'ALL /debug/<_>',
      'ALL /files/<_>',
      'ALL /hooks/<source>/',
      'GET /legacy/',
      'HEAD /legacy/',
    ]);
    // A view another module imports is the one that module names
    expect(route(run, 'GET', '/legacy/')).toMatchObject({ handler: 'site/other.py#legacy' });
    expect(route(run, 'ALL', '/hooks/<source>/')).toMatchObject({ handler: 'site/views.py#hooks' });
  });

  it('takes a module named twice in a repository for the one beside the file that names it', async () => {
    const project = (name: string): Record<string, string> => ({
      [`${name}/manage.py`]: lines('import sys'),
      [`${name}/config/urls.py`]: lines('from django.urls import include, path', '', 'urlpatterns = [', `    path('${name}/', include('core.urls')),`, ']'),
      [`${name}/core/urls.py`]: lines('from django.urls import path', '', 'from core import views', '', 'urlpatterns = [', "    path('home/', views.home),", ']'),
      [`${name}/core/views.py`]: lines('from django.views.decorators.http import require_GET', '', '', '@require_GET', 'def home(request):', `    return "${name}"`),
    });
    const run = await analyzed({ ...project('billing'), ...project('portal') });
    expect(routes(run)).toEqual(['GET /billing/home/', 'GET /portal/home/']);
    expect(route(run, 'GET', '/billing/home/')).toMatchObject({ handler: 'billing/core/views.py#home' });
    expect(route(run, 'GET', '/portal/home/')).toMatchObject({ handler: 'portal/core/views.py#home' });
  });
  it('takes what a class written first among the bases defines before what the framework\'s class answers', async () => {
    const run = await analyzed({
      'shop/urls.py': lines(
        'from django.urls import include, path',
        'from rest_framework.routers import DefaultRouter',
        '',
        'from .views import ThingViewSet, Upload',
        '',
        'router = DefaultRouter()',
        "router.register('things', ThingViewSet)",
        "urlpatterns = [path('api/', include(router.urls)), path('upload/', Upload.as_view())]",
      ),
      'shop/views.py': lines(
        'from django.views import View',
        'from rest_framework import viewsets',
        'from rest_framework.response import Response',
        '',
        'from .models import Thing',
        '',
        '',
        '# a mixin has no base class of its own: it is read for what it defines all the same',
        'class RawCreateMixin:',
        '    def create(self, request, *args, **kwargs):',
        '        Thing.objects.create(**request.data)',
        '        return Response(status=201)',
        '',
        '',
        'class ThingViewSet(RawCreateMixin, viewsets.ModelViewSet):',
        '    queryset = Thing.objects.all()',
        '',
        '',
        'class PostsRaw:',
        '    def post(self, request):',
        '        Thing.objects.create(**request.POST.dict())',
        '',
        '',
        'class Upload(PostsRaw, View):',
        '    pass',
      ),
      'shop/models.py': lines('class Thing:', '    pass'),
    });
    // The mixin's create answers, not the framework's (which checks the body with the serializer)
    expect(route(run, 'POST', '/api/things/')).toMatchObject({ handler: 'shop/views.py#RawCreateMixin.create', readsBody: 'present', hasValidation: false });
    expect(route(run, 'PUT', '/api/things/<pk>/')).toMatchObject({ handler: 'rest_framework.viewsets.ModelViewSet', hasValidation: true });
    expect(route(run, 'POST', '/upload/')).toMatchObject({ handler: 'shop/views.py#PostsRaw.post', readsBody: 'present', hasValidation: false });
    expect(routes(run).filter((r) => r.endsWith(' /upload/'))).toEqual(['POST /upload/']);
    expect(findings(run, 'api.mutating-endpoint-without-validation')).toEqual([
      '2 write endpoints in shop/views.py have no visible validation: POST /api/things/, POST /upload/.',
    ]);
  });

  it('does not take another module\'s class for the framework\'s one a module imports under the same name', async () => {
    const run = await analyzed({
      'shop/urls.py': lines('from django.urls import path', '', 'from accounts import views', '', "urlpatterns = [path('login/', views.LoginView.as_view())]"),
      'accounts/__init__.py': '',
      // the views module hands on Django's own LoginView
      'accounts/views.py': lines('from django.contrib.auth.views import LoginView', '', "__all__ = ['LoginView']"),
      // and another application has a class of that name, which takes a body unchecked
      'partners/__init__.py': '',
      'partners/api.py': lines(
        'from rest_framework.views import APIView',
        '',
        '',
        'class LoginView(APIView):',
        '    def post(self, request):',
        '        Session.objects.create(**request.data)',
      ),
    });
    expect(route(run, 'POST', '/login/')).toMatchObject({ handler: 'accounts.views.LoginView', hasValidation: true });
    expect(findings(run, 'api.mutating-endpoint-without-validation')).toEqual([]);
  });

  it('reads the methods a function view is given, by place or by name', async () => {
    const run = await analyzed({
      'shop/urls.py': lines('from django.urls import path', '', 'from . import views', '', "urlpatterns = [path('orders/', views.create_order), path('notes/', views.create_note), path('items/', views.items)]"),
      'shop/views.py': lines(
        'from rest_framework.decorators import api_view',
        '',
        '',
        "@api_view(http_method_names=['POST'])",
        'def create_order(request):',
        '    Order.objects.create(**request.data)',
        '',
        '',
        "@api_view(['POST'])",
        'def create_note(request):',
        '    Note.objects.create(**request.data)',
        '',
        '',
        "@api_view(http_method_names=['GET', 'PUT'])",
        'def items(request):',
        '    return None',
      ),
    });
    expect(routes(run)).toEqual(['GET /items/', 'POST /notes/', 'POST /orders/', 'PUT /items/']);
  });

  it('puts the routes of a router nested in another under the parent\'s prefix and object', async () => {
    const run = await analyzed({
      'requirements.txt': 'django==5.1\ndjangorestframework==3.15\ndrf-nested-routers==0.94\n',
      'dns/urls.py': lines(
        'from django.urls import include, path',
        'from rest_framework_nested import routers',
        '',
        'from .views import DomainViewSet, NameserverViewSet, RecordViewSet',
        '',
        'router = routers.SimpleRouter(trailing_slash=False)',
        "router.register(r'domains', DomainViewSet)",
        "domains_router = routers.NestedSimpleRouter(router, r'domains', lookup='domain')",
        "domains_router.register(r'nameservers', NameserverViewSet, basename='domain-nameservers')",
        '# one more level, with nothing said of what its parent is called',
        "records_router = routers.NestedSimpleRouter(domains_router, r'nameservers')",
        "records_router.register(r'records', RecordViewSet)",
        '',
        "urlpatterns = [path('', include(router.urls)), path('', include(domains_router.urls)), path('', include(records_router.urls))]",
      ),
      'dns/views.py': lines(
        'from rest_framework import viewsets',
        '',
        '',
        'class DomainViewSet(viewsets.ReadOnlyModelViewSet):',
        '    pass',
        '',
        '',
        'class NameserverViewSet(viewsets.ReadOnlyModelViewSet):',
        "    lookup_field = 'name'",
        '',
        '',
        'class RecordViewSet(viewsets.ReadOnlyModelViewSet):',
        '    pass',
      ),
    });
    // each nested router ends its routes as its parent does, and names its parent's object `<lookup>_<field>`
    expect(routes(run)).toEqual([
      'GET /domains',
      'GET /domains/<domain_pk>/nameservers',
      'GET /domains/<domain_pk>/nameservers/<name>',
      'GET /domains/<domain_pk>/nameservers/<nested_2_name>/records',
      'GET /domains/<domain_pk>/nameservers/<nested_2_name>/records/<pk>',
      'GET /domains/<pk>',
    ]);
  });
});

describe('what the rules say of a Django project\'s routes', () => {
  const SHOP = {
    'shop/urls.py': lines(
      'from django.urls import include, path',
      '',
      'from . import views',
      '',
      'api = [',
      "    path('orders/', views.create_order),",
      "    path('notes/', views.add_note),",
      ']',
      '',
      'urlpatterns = [',
      "    path('api/v1/', include(api)),",
      "    path('api/v2/', include(api)),",
      "    path('health/', views.health),",
      "    path('health/', views.health_again),",
      ']',
    ),
    'shop/views.py': lines(
      'import json',
      '',
      'from django.http import JsonResponse',
      'from django.views.decorators.http import require_POST',
      '',
      'from .forms import NoteForm',
      '',
      '',
      'def create_order(request):',
      '    order = json.loads(request.body)',
      '    return JsonResponse(order)',
      '',
      '',
      '@require_POST',
      'def add_note(request):',
      '    form = NoteForm(request.POST)',
      '    if form.is_valid():',
      '        form.save()',
      '    return JsonResponse({})',
      '',
      '',
      'def health(request):',
      '    return JsonResponse({})',
      '',
      '',
      'def health_again(request):',
      '    return JsonResponse({})',
    ),
    'shop/forms.py': lines('from django import forms', '', '', 'class NoteForm(forms.Form):', '    text = forms.CharField()'),
  };

  it('reports a view that takes a body unchecked once, where the view is written, however many routes lead to it', async () => {
    const run = await analyzed(SHOP);
    expect(findings(run, 'api.mutating-endpoint-without-validation')).toEqual([
      '1 write endpoint in shop/views.py has no visible validation: /api/v1/orders/ (any method) (and 1 other route it answers).',
    ]);
    // What to do is said in Django's terms, not in those of every framework the rule knows
    expect(found(run, 'api.mutating-endpoint-without-validation')[0]!.suggested_fix).toBe(
      'Declare what each body may hold and refuse a request that does not fit: in Django, a form, or a REST framework serializer, made of the body and asked `is_valid()` before its values are used. Take only the fields the handler means to accept.',
    );
    expect(found(run, 'api.mutating-endpoint-without-validation')[0]!.locations).toMatchObject([{ file: 'shop/views.py', start_line: 9 }]);
  });

  it('reports a pattern written twice in one list, which Django answers with the first', async () => {
    const run = await analyzed(SHOP);
    expect(findings(run, 'api.duplicate-route')).toEqual(['/health/ (any method) is registered 2 times in shop/urls.py.']);
  });

  it('does not take two lists bound to one name under a condition, or a route given a second name, for a pattern written twice', async () => {
    const run = await analyzed({
      'shop/urls.py': lines(
        'from django.conf import settings',
        'from django.urls import path',
        '',
        'from . import views',
        '',
        'if settings.NEW_NAMES:',
        '    urlpatterns = [',
        "        path('assets/', views.assets),",
        "        path('products/', views.assets, name='products'),",
        '    ]',
        'else:',
        '    urlpatterns = [',
        "        path('products/', views.products),",
        "        path('products/', views.products, name='legacy_products'),",
        "        path('assets/', views.products),",
        '    ]',
      ),
      'shop/views.py': lines('def assets(request):', '    return None', '', '', 'def products(request):', '    return None'),
    });
    // What either list answers is a route of the project; the second name of a route is not a second route
    expect(routes(run)).toEqual(['ALL /assets/', 'ALL /assets/', 'ALL /products/', 'ALL /products/']);
    expect(findings(run, 'api.duplicate-route')).toEqual([]);
  });

  it('does not take the arms of a condition, or two expressions that read as one path, for a pattern written twice', async () => {
    const run = await analyzed({
      'shop/urls.py': lines(
        'from django.conf import settings',
        'from django.urls import path, re_path',
        '',
        'from . import views',
        '',
        'urlpatterns = [',
        "    re_path(r'^items/(?P<key>\\d+)/$', views.by_number),",
        "    re_path(r'^items/(?P<key>[a-z-]+)/$', views.by_slug),",
        "    re_path(r'^pages/(?P<slug>[a-z-]+)/$', views.page),",
        "    re_path(r'^pages/(?P<slug>[a-z-]+)/$', views.page_again),",
        ']',
        '',
        'if settings.DEBUG:',
        "    urlpatterns += [path('media/', views.served_here)]",
        'elif settings.STAGING:',
        "    urlpatterns += [path('media/', views.served_by_staging)]",
        'else:',
        "    urlpatterns += [path('media/', views.served_elsewhere), path('media/', views.served_twice)]",
      ),
      'shop/views.py': lines(...['by_number', 'by_slug', 'page', 'page_again', 'served_here', 'served_by_staging', 'served_elsewhere', 'served_twice'].flatMap((name) => [`def ${name}(request, **kwargs):`, '    return None', '', ''])),
    });
    // Django tries each expression in turn: digits and letters under one name are two routes, the same expression twice is one answered by the first
    expect(findings(run, 'api.duplicate-route').sort()).toEqual([
      '/media/ (any method) is registered 2 times in shop/urls.py.',
      '/pages/<slug>/ (any method) is registered 2 times in shop/urls.py.',
    ]);
    // of the three arms one is the list when the project runs: only the arm that writes the pattern twice is reported
    expect(found(run, 'api.duplicate-route').find((f) => f.description.startsWith('/media/'))!.locations.map((l) => l.start_line)).toEqual([18, 18]);
  });

  it('takes a view that answers every method for the route of an operation the API\'s description documents', async () => {
    const run = await analyzed({
      ...SHOP,
      'openapi.yaml': lines(
        'openapi: 3.0.0',
        'info: { title: Shop, version: 1.0.0 }',
        'paths:',
        '  /api/v1/orders/:',
        '    post: { responses: { "200": { description: ok } } }',
        '  /api/v1/notes/:',
        '    post: { responses: { "200": { description: ok } } }',
        '  /api/v2/notes/:',
        '    post: { responses: { "200": { description: ok } } }',
      ),
    });
    // POST /api/v1/orders/ is answered by a view registered for every method: it is not an operation without a route
    expect(findings(run, 'api.spec-drift')).toEqual([]);
    expect(run.coverage.evidenceSkipped.filter((s) => s.needId === 'code.routes')).toEqual([]);
    expect(run.coverage.evidencePartial.filter((s) => s.needId === 'code.routes')).toEqual([]);
  });
});
