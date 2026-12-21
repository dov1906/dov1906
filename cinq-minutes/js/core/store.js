// État de l'application, gardé sur l'appareil (localStorage). Aucun compte, aucun serveur.
import { L } from '../i18n.js';
// Plusieurs profils peuvent vivre sur le même appareil ; chacun a ses défis, sa progression, ses notes.

import { deviceTimeZone } from './dates.js';

export const STORAGE_KEY = 'cinq-minutes:v1';
export const SCHEMA_VERSION = 1;
export const SLOTS = ['09:00', '11:00', '13:00', '16:00', '19:00', '20:00'];
export const DEFAULT_SLOTS = { '09:00': true, '11:00': false, '13:00': true, '16:00': false, '19:00': false, '20:00': true };

export const uid = () => (globalThis.crypto?.randomUUID?.() || `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

export function emptyState() {
  return { version: SCHEMA_VERSION, currentProfileId: null, profiles: [], customPacks: [], settings: { theme: 'auto', textSize: 1 } };
}

export function newProfile({ name = '', timezone = deviceTimeZone(), cityId = 2988507 } = {}) {
  return {
    id: uid(), name: String(name).trim().slice(0, 40), timezone, cityId: Number(cityId),
    reminderSlots: { ...DEFAULT_SLOTS }, active: true, createdAt: new Date().toISOString(),
    challenges: [], activeChallengeId: null,
  };
}

export function newChallenge(packId, startDate) {
  return { id: uid(), packId, startDate, status: 'active', createdAt: new Date().toISOString(), progress: {} };
}

/** Répare/complète un état venu du stockage ou d'une sauvegarde importée. */
export function normalize(raw) {
  const s = { ...emptyState(), ...(raw && typeof raw === 'object' ? raw : {}) };
  s.settings = { ...emptyState().settings, ...(s.settings || {}) };
  s.profiles = (Array.isArray(s.profiles) ? s.profiles : []).filter((p) => p && p.id).map((p) => ({
    ...newProfile(), ...p,
    reminderSlots: { ...DEFAULT_SLOTS, ...(p.reminderSlots || {}) },
    challenges: (Array.isArray(p.challenges) ? p.challenges : []).filter((c) => c && c.id && c.packId && c.startDate)
      .map((c) => ({ status: 'active', progress: {}, ...c })),
  }));
  s.customPacks = Array.isArray(s.customPacks) ? s.customPacks.filter((p) => p && p.id) : [];
  if (!s.profiles.some((p) => p.id === s.currentProfileId)) s.currentProfileId = null;
  s.version = SCHEMA_VERSION;
  return s;
}

function storage() { try { return globalThis.localStorage || null; } catch { return null; } }

export function createStore(initial) {
  let state = normalize(initial ?? (() => {
    try { return JSON.parse(storage()?.getItem(STORAGE_KEY) || 'null'); } catch { return null; }
  })());
  const listeners = new Set();
  const persist = () => { try { storage()?.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* stockage plein ou privé */ } };

  const api = {
    get: () => state,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /** Applique une modification ; `fn` reçoit une copie profonde et la modifie. */
    update(fn) {
      const draft = structuredClone(state);
      fn(draft);
      state = normalize(draft);
      persist();
      for (const l of listeners) l(state);
      return state;
    },
    replace(next) { state = normalize(next); persist(); for (const l of listeners) l(state); },

    currentProfile() { return state.profiles.find((p) => p.id === state.currentProfileId) || null; },
    activeChallenge(profile = api.currentProfile()) {
      if (!profile) return null;
      const live = profile.challenges.filter((c) => c.status === 'active');
      return live.find((c) => c.id === profile.activeChallengeId) || live[live.length - 1] || null;
    },
  };
  return api;
}

// ---------- Sauvegarde et transfert ----------

export function exportBackup(state) {
  return JSON.stringify({ app: 'cinq-minutes', exportedAt: new Date().toISOString(), state }, null, 2);
}

export function parseBackup(text) {
  const data = typeof text === 'string' ? JSON.parse(text) : text;
  const st = data?.app === 'cinq-minutes' ? data.state : data;
  if (!st || !Array.isArray(st.profiles)) throw new Error(L('Ce fichier n’est pas une sauvegarde Cinq Minutes.', 'This file is not a Five Minutes backup.'));
  return normalize(st);
}

/** Fusionne une sauvegarde : profils et packs ajoutés ou remplacés par identifiant. */
export function mergeStates(base, incoming) {
  const out = structuredClone(base);
  for (const p of incoming.profiles) {
    const i = out.profiles.findIndex((x) => x.id === p.id);
    if (i >= 0) out.profiles[i] = p; else out.profiles.push(p);
  }
  for (const p of incoming.customPacks) {
    const i = out.customPacks.findIndex((x) => x.id === p.id);
    if (i >= 0) out.customPacks[i] = p; else out.customPacks.push(p);
  }
  if (!out.currentProfileId) out.currentProfileId = incoming.currentProfileId;
  return normalize(out);
}

// Lien de transfert : le profil (sans les packs personnels) encodé dans l'adresse, compressé si possible.
export async function encodeTransfer(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let data = bytes; let prefix = 'j';
  if (globalThis.CompressionStream) {
    const cs = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    data = new Uint8Array(await new Response(cs).arrayBuffer()); prefix = 'z';
  }
  let bin = ''; for (const b of data) bin += String.fromCharCode(b);
  return prefix + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function decodeTransfer(code) {
  const prefix = code[0];
  const b64 = code.slice(1).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
  let bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  if (prefix === 'z') {
    const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    bytes = new Uint8Array(await new Response(ds).arrayBuffer());
  } else if (prefix !== 'j') throw new Error('Lien de transfert invalide.');
  return JSON.parse(new TextDecoder().decode(bytes));
}
