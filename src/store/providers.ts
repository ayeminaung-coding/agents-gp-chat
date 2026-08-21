"use client";

/**
 * Client-side view of the user's providers. Everything here goes through the
 * `/api/providers` routes — provider API keys live in Supabase Vault and are
 * never held in the browser.
 */

export type { Provider, ProviderModel } from "../data/providers";
export { MODEL_CONTEXT_LIMITS, maskKey, estimateTokens, DEFAULT_PROVIDERS } from "../data/providers";

import type { Provider, ProviderModel } from "../data/providers";

export async function fetchProviders(): Promise<Provider[]> {
  const res = await fetch("/api/providers");
  if (!res.ok) return [];
  return (await res.json()).providers ?? [];
}

async function patchProvider(body: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch("/api/providers", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return res.ok ? { ok: true } : { ok: false, error: json.error ?? `Request failed (${res.status})` };
}

export function saveProviderSettings(p: Provider) {
  return patchProvider({
    providerId: p.id,
    baseUrl: p.baseUrl,
    label: p.name,
    isEnabled: p.isEnabled,
    models: p.models,
  });
}

export function saveProviderModels(providerId: string, models: ProviderModel[], p: Provider) {
  return patchProvider({ providerId, baseUrl: p.baseUrl, label: p.name, isEnabled: p.isEnabled, models });
}

/** Sends a key to the server once, to be encrypted into Vault. */
export async function storeApiKey(
  providerId: string,
  apiKey: string,
  baseUrl: string,
  label?: string
): Promise<{ ok: true; lastFour: string } | { ok: false; error: string }> {
  const res = await fetch("/api/providers/credentials", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ providerId, apiKey, baseUrl, label }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: json.error ?? `Request failed (${res.status})` };
  return { ok: true, lastFour: json.lastFour ?? apiKey.slice(-4) };
}

export async function deleteApiKey(providerId: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`/api/providers/credentials?providerId=${encodeURIComponent(providerId)}`, {
    method: "DELETE",
  });
  const json = await res.json().catch(() => ({}));
  return res.ok ? { ok: true } : { ok: false, error: json.error ?? `Request failed (${res.status})` };
}

export async function deleteProvider(providerId: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`/api/providers?providerId=${encodeURIComponent(providerId)}`, {
    method: "DELETE",
  });
  const json = await res.json().catch(() => ({}));
  return res.ok ? { ok: true } : { ok: false, error: json.error ?? `Request failed (${res.status})` };
}

/** Creates a custom provider, storing its key in the same round trip. */
export async function addProvider(input: {
  name: string;
  baseUrl: string;
  apiKey: string;
}): Promise<{ ok: boolean; error?: string }> {
  const providerId = `custom-${input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}`;
  const stored = await storeApiKey(providerId, input.apiKey, input.baseUrl, input.name);
  if (!stored.ok) return stored;
  return patchProvider({
    providerId,
    baseUrl: input.baseUrl,
    label: input.name,
    isEnabled: true,
    models: [],
  });
}
