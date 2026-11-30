/**
 * Playback cache for songs you listened to recently.
 *
 * Why: streaming goes phone -> gateway -> NewPipe extractor -> YouTube. Any slow or failing step makes a song start
 * late, fail, or get skipped. Songs played before (and the home "Recently played" tiles) are kept as a file in the app's
 * private cache folder, so tapping them plays from the device: instant and independent of the backend.
 *
 * Not a download: it is not listed on the Downloads screen, is capped (newest kept, oldest evicted) and the OS may clear
 * it at any time. Playback falls back to streaming whenever a file is missing or not yet complete.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';

import { catalog, type CatalogTrack } from './catalog';
import { downloads } from './downloads';
import { getPref } from './prefs';
import { isLocalTrack } from './local-music';

type Entry = { path: string; bytes: number; usedAt: number };

const INDEX_KEY = 'zoyra.audioCache.index.v1';
const DIR_NAME = 'audio-cache';
/** Songs kept and a byte ceiling (whichever is hit first evicts the least recently used). */
const MAX_SONGS = 60;
const MAX_BYTES = 400 * 1024 * 1024;
const MIN_BYTES = 100 * 1024; // anything smaller is an error page / truncated file
const MIN_BYTES_PER_SECOND = 4000; // ~32 kbps: below this for a known duration the file is cut short

let index: Record<string, Entry> = {};
let ready: Promise<void> | null = null;
const inflight = new Map<string, Promise<void>>();
const failedAt = new Map<string, number>();
const RETRY_AFTER_MS = 10 * 60 * 1000;

const dir = () => {
  const d = new Directory(Paths.cache, DIR_NAME);
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
};

const safeDelete = (uri?: string) => {
  if (!uri) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // already gone
  }
};

const save = () => AsyncStorage.setItem(INDEX_KEY, JSON.stringify(index)).catch(() => undefined);

async function init() {
  try {
    const raw = await AsyncStorage.getItem(INDEX_KEY);
    if (raw) index = JSON.parse(raw) as Record<string, Entry>;
  } catch {
    index = {};
  }
  let changed = false;
  for (const [id, e] of Object.entries(index)) {
    let ok = false;
    try {
      ok = new File(e.path).exists;
    } catch {
      ok = false;
    }
    if (!ok) {
      delete index[id];
      changed = true;
    }
  }
  if (changed) void save();
}

const total = () => Object.values(index).reduce((n, e) => n + e.bytes, 0);

function evict() {
  const ids = Object.keys(index).sort((a, b) => index[a].usedAt - index[b].usedAt);
  while (ids.length && (ids.length > MAX_SONGS || total() > MAX_BYTES)) {
    const id = ids.shift() as string;
    safeDelete(index[id]?.path);
    delete index[id];
  }
}

/** Caching uses data: not offline, and not on mobile data while "Wi-Fi only streaming" is on. */
function allowed() {
  if (!downloads.isOnline()) return false;
  if (getPref('wifiOnlyStreaming', false)) {
    const c = downloads.getSnapshot().connection;
    if (c !== 'wifi' && c !== 'ethernet') return false;
  }
  return true;
}

export const audioCache = {
  /** Starts loading the index. Safe to call many times. */
  init(): Promise<void> {
    if (!ready) ready = init();
    return ready;
  },

  /** Local file for a cached song (sync, for the player), or null. Marks it as recently used. */
  uriFor(trackId: string): string | null {
    const e = index[trackId];
    if (!e) return null;
    e.usedAt = Date.now();
    return e.path;
  },

  has: (trackId: string) => !!index[trackId],

  /** Forget a cached file that turned out unplayable, so the next play streams again. */
  drop(trackId: string) {
    const e = index[trackId];
    if (!e) return;
    safeDelete(e.path);
    delete index[trackId];
    void save();
  },

  /** Saves one song in the background (no-op when already cached, running, offline or not allowed). Never throws. */
  cache(track: CatalogTrack): Promise<void> {
    if (isLocalTrack(track) || track.id.startsWith('librivox:') || downloads.localUri(track.id)) return Promise.resolve();
    if (index[track.id]) return Promise.resolve();
    const running = inflight.get(track.id);
    if (running) return running;
    if ((failedAt.get(track.id) ?? 0) > Date.now() - RETRY_AFTER_MS) return Promise.resolve();
    if (!allowed()) return Promise.resolve();

    const job = (async () => {
      await audioCache.init();
      const file = new File(dir(), `${track.id.replace(/[^A-Za-z0-9_-]/g, '_')}.m4a`);
      try {
        // Same stream the player uses, fetched whole. Written to the final name only once it checks out.
        const saved = await File.downloadFileAsync(catalog.streamUrl(track.id), file, { idempotent: true });
        const bytes = saved.size ?? 0;
        const minForLength = track.duration > 0 ? track.duration * MIN_BYTES_PER_SECOND : 0;
        if (bytes < MIN_BYTES || bytes < minForLength) throw new Error('incomplete');
        index[track.id] = { path: saved.uri, bytes, usedAt: Date.now() };
        evict();
        void save();
      } catch {
        safeDelete(file.uri);
        failedAt.set(track.id, Date.now());
      }
    })().finally(() => inflight.delete(track.id));
    inflight.set(track.id, job);
    return job;
  },

  /** Saves several songs one after another, in order (home "Recently played"). */
  async warm(tracks: CatalogTrack[]): Promise<void> {
    for (const t of tracks) await audioCache.cache(t);
  },

  bytes: () => total(),

  /** Deletes every cached song. */
  clear() {
    try {
      const d = new Directory(Paths.cache, DIR_NAME);
      if (d.exists) d.delete();
    } catch {
      Object.values(index).forEach((e) => safeDelete(e.path));
    }
    index = {};
    void save();
  },
};

void audioCache.init();
