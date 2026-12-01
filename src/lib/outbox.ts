'use client';
import type { SupabaseClient } from '@supabase/supabase-js';

// Coda dei movimenti salvati senza rete. Vive nel telefono (IndexedDB) finché il server non li ha
// ricevuti: i file restano sul telefono come dati binari, l'invio è idempotente (client_uuid del movimento e di ogni
// documento), quindi un invio interrotto e ripetuto non crea doppioni.

export type OutFile = {
  key: string;                 // client_uuid del documento
  name: string; type: string; size: number;
  original: Blob; enhanced?: Blob | null; pdf?: Blob | null;
  sha?: string | null;         // impronta del file scelto (la foto intera), se si invia la versione compressa
  docId?: string;              // valorizzato quando il server ha registrato il documento
};
export type OutItem = {
  id: string;                  // client_uuid del movimento
  createdAt: string;
  orgId: string; userId: string;
  label: string; amount: number; currency: string; opDate: string;
  payload: Record<string, unknown>;
  cpNew: { name: string; kind: 'donor' | 'supplier' } | null;
  docIds: string[];            // documenti già sul server al momento del salvataggio
  files: OutFile[];
  state: 'pending' | 'error';
  error?: string;
  attempts: number;
};

const DB = 'youcount';
const STORE = 'outbox';
export const OUTBOX_EVENT = 'youcount-outbox';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(r.result); };
    t.onerror = () => { db.close(); reject(t.error); };
  });
}
const changed = () => window.dispatchEvent(new Event(OUTBOX_EVENT));

export async function listOutbox(): Promise<OutItem[]> {
  if (typeof indexedDB === 'undefined') return [];
  const all = await tx<OutItem[]>('readonly', (s) => s.getAll() as IDBRequest<OutItem[]>);
  return all.map((it) => ({ ...it, files: (it.files ?? []).map(thaw) })).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
// I file si salvano come dati binari (ArrayBuffer) con il loro tipo, non come Blob (1/12): il motore di Safari su iPhone
// può rifiutare i Blob in IndexedDB («Salvataggio non riuscito: null»), e senza rete la spesa con la foto non si registrava.
type Frozen = { buf: ArrayBuffer; type: string };
const isFrozen = (v: unknown): v is Frozen => Boolean(v) && typeof v === 'object' && (v as Frozen).buf instanceof ArrayBuffer;
const freezeBlob = async (b?: Blob | null): Promise<Frozen | null> => (b ? (isFrozen(b) ? b : { buf: await b.arrayBuffer(), type: b.type }) : null);
const thawBlob = (v: unknown): Blob | null => (isFrozen(v) ? new Blob([v.buf], { type: v.type }) : (v as Blob | null) ?? null);
const thaw = (f: OutFile): OutFile => ({ ...f, original: thawBlob(f.original) as Blob, enhanced: thawBlob(f.enhanced), pdf: thawBlob(f.pdf) });
export async function putOutbox(item: OutItem) {
  const files = await Promise.all((item.files ?? []).map(async (f) => ({ ...f, original: await freezeBlob(f.original), enhanced: await freezeBlob(f.enhanced), pdf: await freezeBlob(f.pdf) })));
  await tx('readwrite', (s) => s.put({ ...item, files }));
  changed();
}
export async function deleteOutbox(id: string) { await tx('readwrite', (s) => s.delete(id)); changed(); }

// identificativo stabile del dispositivo, per il registro di sincronizzazione del server
export function deviceId() {
  try {
    let id = localStorage.getItem('yc-device');
    if (!id) { id = `web-${crypto.randomUUID().slice(0, 8)}`; localStorage.setItem('yc-device', id); }
    return id;
  } catch { return 'web'; }
}

// errore di rete (nessuna risposta dal server) o errore applicativo (il server ha rifiutato)
export function isNetworkError(e: unknown) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const msg = String((e as { message?: string })?.message ?? e);
  return e instanceof TypeError || /Failed to fetch|NetworkError|Load failed|network|fetch failed|ERR_INTERNET/i.test(msg);
}

export async function sha256(blob: Blob) {
  const buf = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Carica un giustificativo (originale, scansione e PDF) e lo registra. Idempotente: se il file è già
// in archivio (stessa impronta) non lo ricarica; register_document con lo stesso client_uuid restituisce il precedente.
export async function uploadDocument(supabase: SupabaseClient, o: {
  orgId: string; year: string; key: string; file: Blob; name: string; type: string; size: number;
  enhanced?: Blob | null; pdf?: Blob | null; docDate?: string | null; sha?: string | null;
}): Promise<{ id: string; outcome: string }> {
  // sha = impronta del file scelto (anche quando si invia la versione compressa), per riconoscere i doppioni
  const hash = o.sha ?? await sha256(o.file);
  const ext = (o.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
  const base = `${o.orgId}/${o.year}/${o.key}`;
  const paths = { original: `${base}.${ext}`, enhanced: o.enhanced ? `${base}-scan.jpg` : null, pdf: o.pdf ? `${base}.pdf` : null };
  const { data: found, error: fErr } = await supabase.from('documents').select('id').eq('sha256', hash).maybeSingle();
  if (fErr) throw fErr;
  if (!found) {
    const put = async (path: string, body: Blob, type: string) => {
      const up = await supabase.storage.from('documents').upload(path, body, { contentType: type, upsert: false });
      // "già esistente": un invio precedente interrotto dopo il caricamento del file
      if (up.error && !/exists|Duplicate/i.test(up.error.message)) throw up.error;
    };
    // invii in parallelo (25/11): con la rete mobile la latenza pesa quanto la banda
    await Promise.all([
      put(paths.original, o.file, o.type || 'application/octet-stream'),
      o.enhanced && paths.enhanced ? put(paths.enhanced, o.enhanced, 'image/jpeg') : null,
      o.pdf && paths.pdf ? put(paths.pdf, o.pdf, 'application/pdf') : null,
    ]);
  }
  const { data, error } = await supabase.rpc('register_document', {
    p: { client_uuid: o.key, sha256: hash, original_path: paths.original, enhanced_path: paths.enhanced, pdf_path: paths.pdf,
         mime: o.type || 'application/octet-stream', file_name: o.name, size_bytes: o.size, doc_date: o.docDate || null },
  });
  if (error) throw error;
  return { id: data.id, outcome: data.outcome };
}

// Dopo la registrazione il server crea i PDF delle foto e li collega (25/11); non si aspetta la risposta.
export function requestPdf(movementId: string) {
  try { void fetch('/api/v1/documenti/pdf', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ movement_id: movementId }), keepalive: true }).catch(() => {}); } catch { /* niente */ }
}

// Invia la coda, un movimento alla volta. Un solo invio per volta anche se chiamato da più punti.
let running: Promise<{ sent: number; failed: number }> | null = null;
export function flushOutbox(supabase: SupabaseClient, opts: { retryErrors?: boolean } = {}) {
  if (!running) running = doFlush(supabase, opts).finally(() => { running = null; });
  return running;
}

async function doFlush(supabase: SupabaseClient, { retryErrors = false }: { retryErrors?: boolean }) {
  let sent = 0, failed = 0;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return { sent, failed };
  const { data: auth } = await supabase.auth.getUser();
  for (const item of await listOutbox()) {
    if (item.state === 'error' && !retryErrors) continue;
    if (!auth.user || auth.user.id !== item.userId) continue;   // mai inviare a nome di un altro utente
    try {
      // 1. giustificativi: ognuno salvato nella coda appena registrato, così un'interruzione non lo ricarica
      for (const f of item.files) {
        if (f.docId) continue;
        const r = await uploadDocument(supabase, { orgId: item.orgId, year: item.opDate.slice(0, 4), key: f.key, file: f.original,
          name: f.name, type: f.type, size: f.size, enhanced: f.enhanced, pdf: f.pdf, sha: f.sha ?? null, docDate: (item.payload.doc_date as string) ?? null });
        f.docId = r.id;
        await putOutbox(item);
      }
      // 2. controparte nuova: si riusa se nel frattempo esiste già con lo stesso nome
      let counterparty = (item.payload.counterparty_id as string | null) ?? null;
      if (item.cpNew) {
        const { data: ex } = await supabase.from('counterparties').select('id').eq('org_id', item.orgId).ilike('name', item.cpNew.name).limit(1).maybeSingle();
        if (ex) counterparty = ex.id;
        else {
          const { data, error } = await supabase.from('counterparties')
            .insert({ org_id: item.orgId, name: item.cpNew.name, kind: item.cpNew.kind, created_by: item.userId }).select('id').single();
          if (error) throw error;
          counterparty = data.id;
        }
      }
      // 3. movimento: client_uuid = id della coda (un secondo invio risponde "duplicate", non crea un doppione)
      const p = { ...item.payload, counterparty_id: counterparty, client_uuid: item.id, device_id: deviceId(),
        document_ids: [...item.docIds, ...item.files.map((f) => f.docId!)] };
      const { data, error } = await supabase.rpc('save_movement', { p });
      if (error) throw error;
      if (data?.outcome === 'conflict') throw new Error('conflict');
      await deleteOutbox(item.id);
      sent++;
      if (data?.id && (item.files.length || item.docIds.length)) requestPdf(data.id);
    } catch (e) {
      if (isNetworkError(e)) break;    // rete caduta: si riprova al prossimo giro, la coda resta com'è
      failed++;
      await putOutbox({ ...item, state: 'error', error: String((e as { message?: string })?.message ?? e).slice(0, 300), attempts: item.attempts + 1 });
    }
  }
  return { sent, failed };
}
