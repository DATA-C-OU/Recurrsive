/**
 * What the reader of any language says of one file: the facts, and beside
 * them what is joined into facts once every file is read. One shape for
 * every language: a reader fills what its language has.
 */

import type {
  AccessibilityFact, AddressTextFact, CallFact, DangerousCallFact, EndpointFact, EnvVarFact, ErrorHandlingFact, ExportFact, HandedOnFact, ImportFact, KeptStepsFact, LlmCallFact, LlmClientFact,
  ModuleObjectFact, ObjectReconstructionFact, OutboundCallFact, PackageNamedFact, PerformanceFact, RequestHookFact, RouterFact, RouterMountFact, RunsFirstFact, SavedOverFact, SecretFact, SymbolFact,
} from '@recurrsive/core';
import type { SameAsFact } from './given-names.js';
import type { GoFileFact } from './go-packages.js';
import type { RouteConfigFact, RouteModuleFact } from './placed-routes.js';
import type { UrlListFact, ViewFact } from './python-django.js';

export interface FileFacts {
  symbols: SymbolFact[];
  imports: ImportFact[];
  exports: ExportFact[];
  endpoints: EndpointFact[];
  outbound: OutboundCallFact[];
  llmClients: LlmClientFact[];
  llmCalls: LlmCallFact[];
  envVars: EnvVarFact[];
  secrets: SecretFact[];
  dangerous: DangerousCallFact[];
  errorHandling: ErrorHandlingFact[];
  performance: PerformanceFact[];
  requestHooks: RequestHookFact[];
  calls: CallFact[];
  handedOn: HandedOnFact[];
  objects: ModuleObjectFact[];
  /** The names a module keeps what another name is under, followed wherever a name is (./given-names.ts). */
  sameNames: SameAsFact[];
  routers: RouterFact[];
  mounts: RouterMountFact[];
  /** What runs before the routes of a router or an application, and what a module keeps to be run there, joined to the routes a request reaches through it (./passes.ts). */
  runsFirst: RunsFirstFact[];
  keptSteps: KeptStepsFact[];
  addressTexts: AddressTextFact[];
  accessibility: AccessibilityFact[];
  objectReconstructions: ObjectReconstructionFact[];
  savedOver: SavedOverFact[];
  /** Names that may be packages' in a file that loads modules by a value: a package's when a manifest declares it (./ts-loaded-names.ts). */
  packagesNamed: PackageNamedFact[];
  /** Python: the lists of URL patterns the file builds and the views it defines, joined across files into Django's endpoints (./django.ts). */
  urlLists: UrlListFact[];
  views: ViewFact[];
  /** What a module offers a framework that names routes by their files' places, and the routes a configuration lists, joined into endpoints (./placed-routes.ts). */
  routeModules: RouteModuleFact[];
  routeConfigs: RouteConfigFact[];
  /** Go: what each file gives the others of its package and takes from them, joined into imports (./go-packages.ts). */
  goFiles: GoFileFact[];
  frameworks: Set<string>;
}

/** The facts of a file nothing was read of yet. */
export function noFacts(): FileFacts {
  return {
    symbols: [], imports: [], exports: [], endpoints: [], outbound: [], llmClients: [], llmCalls: [], envVars: [], secrets: [], dangerous: [], errorHandling: [], performance: [],
    requestHooks: [], calls: [], handedOn: [], objects: [], sameNames: [], routers: [], mounts: [], runsFirst: [], keptSteps: [], addressTexts: [], accessibility: [], objectReconstructions: [], savedOver: [], packagesNamed: [],
    urlLists: [], views: [], routeModules: [], routeConfigs: [], goFiles: [], frameworks: new Set(),
  };
}
