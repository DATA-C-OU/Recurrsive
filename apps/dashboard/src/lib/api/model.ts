/** The language model the server asks (admin): which, from whom, and the choosing of it. No answer holds a key. */

import { apiFetch, apiSend } from './client';

export interface ModelProvider {
  id: string;
  name: string;
  /** False for one that runs on the person's own computer. */
  needs_key: boolean;
  /** True for one that is reached only at an address the person gives. */
  needs_address: boolean;
  /** The page where its maker gives a key. */
  keys_at: string | null;
}

export interface ModelInUse {
  provider: { id: string; name: string };
  name: string;
  base_url: string | null;
  has_key: boolean;
  /** `environment`: set where the server runs, and changed there. */
  from: 'environment' | 'saved';
  saved_by: string | null;
  saved_at: string | null;
}

/** Whose model is asked for, and what it is asked with; the key left out means the one saved for the same. */
export interface ModelAsked { provider: string; key?: string; base_url?: string }

/** `GET /api/v1/model` */
export function getModel(): Promise<{ in_use: ModelInUse | null; providers: ModelProvider[] }> {
  return apiFetch('/api/v1/model');
}

/** `POST /api/v1/model/offers`: the models a key opens, which proves it and costs nothing. `usual` is the one the product was measured with, or the only one; else nothing says which, and the person does. */
export function getModelOffers(asked: ModelAsked): Promise<{ models: Array<{ id: string; name: string }>; usual: string | null }> {
  return apiFetch('/api/v1/model/offers', { method: 'POST', body: asked });
}

/** `PUT /api/v1/model` */
export function chooseModel(asked: ModelAsked & { model: string }): Promise<ModelInUse> {
  return apiFetch('/api/v1/model', { method: 'PUT', body: asked });
}

/** `DELETE /api/v1/model` */
export function forgetModel(): Promise<void> {
  return apiSend('/api/v1/model', { method: 'DELETE' });
}
