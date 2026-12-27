import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export interface SketchRecord {
  id: string;
  title: string;
  note: string;
  width: number;
  height: number;
  createdAt: string;
  updatedAt: string;
  pngPath: string;
  mimeType: 'image/png';
  resourceUri: string;
}

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const PNG_DATA_URL_PREFIX = 'data:image/png;base64,';
const MAX_PNG_BYTES = 10 * 1024 * 1024; // 10 MiB hard cap

export function resolveDataDir(overrideDir?: string): string {
  const base =
    overrideDir?.trim() ||
    process.env.SHOWME_DATA_DIR?.trim() ||
    path.join(os.homedir(), '.showme', 'sketches');
  return path.resolve(base);
}

export function isValidSketchId(id: string): boolean {
  return SAFE_ID_RE.test(id);
}

export function generateSketchId(): string {
  const stamp = new Date()
    .toISOString()
    .replace(/[-:T.Z]/g, '')
    .slice(0, 14);
  const rand = randomBytes(3).toString('hex');
  return `sketch-${stamp}-${rand}`;
}

export function resourceUriForSketch(id: string): string {
  return `showme://sketch/${id}.png`;
}

export function parseSketchIdFromUri(uri: string): string | null {
  const match = /^showme:\/\/sketch\/([a-zA-Z0-9_-]{1,64})\.png$/.exec(uri);
  return match ? match[1] : null;
}

function normalizeTitle(title?: string): string {
  const clean = (title ?? '').trim().replace(/\s+/g, ' ');
  return clean.slice(0, 80) || 'Untitled sketch';
}

function normalizeNote(note?: string): string {
  return (note ?? '').trim().slice(0, 2000);
}

export class SketchStore {
  public readonly dir: string;

  constructor(dir?: string) {
    this.dir = resolveDataDir(dir);
  }

  private async ensureDir(): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
  }

  private pngPathFor(id: string): string {
    return path.join(this.dir, `${id}.png`);
  }

  private metaPathFor(id: string): string {
    return path.join(this.dir, `${id}.json`);
  }

  async save(input: {
    id?: string;
    title?: string;
    note?: string;
    width: number;
    height: number;
    pngDataUrl: string;
  }): Promise<SketchRecord> {
    await this.ensureDir();

    const id =
      input.id && isValidSketchId(input.id) ? input.id : generateSketchId();

    const raw = input.pngDataUrl.trim();
    const base64 = raw.startsWith(PNG_DATA_URL_PREFIX)
      ? raw.slice(PNG_DATA_URL_PREFIX.length)
      : raw;

    if (!base64 || !/^[A-Za-z0-9+/=\s]+$/.test(base64)) {
      throw new Error('Invalid PNG base64 payload.');
    }

    const buffer = Buffer.from(base64, 'base64');
    if (buffer.byteLength === 0) {
      throw new Error('Empty PNG payload.');
    }
    if (buffer.byteLength > MAX_PNG_BYTES) {
      throw new Error('PNG exceeds 10 MiB limit.');
    }
    // Verify PNG magic signature (89 50 4E 47 0D 0A 1A 0A)
    const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (buffer.byteLength < 8 || !buffer.subarray(0, 8).equals(pngSig)) {
      throw new Error('Payload is not a valid PNG image.');
    }

    const existing = await this.get(id).catch(() => null);
    const now = new Date().toISOString();
    const pngPath = this.pngPathFor(id);
    const metaPath = this.metaPathFor(id);

    const record: SketchRecord = {
      id,
      title: normalizeTitle(input.title ?? existing?.title),
      note: normalizeNote(input.note ?? existing?.note),
      width: Math.max(1, Math.round(input.width)),
      height: Math.max(1, Math.round(input.height)),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      pngPath,
      mimeType: 'image/png',
      resourceUri: resourceUriForSketch(id),
    };

    await fs.writeFile(pngPath, buffer);
    await fs.writeFile(metaPath, JSON.stringify(record, null, 2), 'utf8');
    return record;
  }

  async get(id: string): Promise<SketchRecord | null> {
    if (!isValidSketchId(id)) return null;
    try {
      const raw = await fs.readFile(this.metaPathFor(id), 'utf8');
      return JSON.parse(raw) as SketchRecord;
    } catch {
      return null;
    }
  }

  async readPngBuffer(id: string): Promise<Buffer | null> {
    if (!isValidSketchId(id)) return null;
    try {
      return await fs.readFile(this.pngPathFor(id));
    } catch {
      return null;
    }
  }

  async readPngBase64(id: string): Promise<string | null> {
    const buf = await this.readPngBuffer(id);
    return buf ? buf.toString('base64') : null;
  }

  async list(limit = 15): Promise<SketchRecord[]> {
    await this.ensureDir();
    let entries: string[];
    try {
      entries = await fs.readdir(this.dir);
    } catch {
      return [];
    }

    const records: SketchRecord[] = [];
    for (const file of entries) {
      if (!file.endsWith('.json')) continue;
      const id = file.slice(0, -5);
      const rec = await this.get(id);
      if (rec) records.push(rec);
    }

    records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return records.slice(0, Math.max(1, Math.min(limit, 50)));
  }

  async latest(): Promise<SketchRecord | null> {
    const items = await this.list(1);
    return items[0] ?? null;
  }

  async remove(id: string): Promise<boolean> {
    if (!isValidSketchId(id)) return false;
    await Promise.allSettled([
      fs.unlink(this.pngPathFor(id)),
      fs.unlink(this.metaPathFor(id)),
    ]);
    return true;
  }
}
