import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AuditRecord } from '@/lib/audit-constants';
import type { CreateAuditRecordSchema } from '@/lib/audit-schema';
import type { z } from 'zod';

export type CreateAuditInput = z.infer<typeof CreateAuditRecordSchema>;

export interface AuditRepository {
  list(): Promise<AuditRecord[]>;
  create(input: CreateAuditInput): Promise<AuditRecord>;
  remove(id: string): Promise<boolean>;
}

const MAX_STORED_AUDITS = 50;

export class JsonFileAuditStore implements AuditRepository {
  private readonly filePath: string;

  constructor(
    filePath = path.join(process.cwd(), 'data', 'audits.json'),
  ) {
    this.filePath = filePath;
  }

  private async ensureFile(): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      await fs.access(this.filePath);
    } catch {
      await fs.writeFile(this.filePath, '[]', 'utf8');
    }
  }

  private async readAll(): Promise<AuditRecord[]> {
    await this.ensureFile();
    const raw = await fs.readFile(this.filePath, 'utf8');
    try {
      const parsed = JSON.parse(raw) as AuditRecord[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private async writeAll(records: AuditRecord[]): Promise<void> {
    await this.ensureFile();
    const tempPath = `${this.filePath}.${process.pid}.tmp`;
    await fs.writeFile(tempPath, JSON.stringify(records, null, 2), 'utf8');
    await fs.rename(tempPath, this.filePath);
  }

  async list(): Promise<AuditRecord[]> {
    const records = await this.readAll();
    return [...records].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async create(input: CreateAuditInput): Promise<AuditRecord> {
    const records = await this.readAll();
    const record: AuditRecord = {
      id: `aud_${crypto.randomUUID().slice(0, 12)}`,
      source: input.source,
      targetUrl: input.targetUrl,
      pageTitle: input.pageTitle,
      structure: input.structure,
      audit: input.audit,
      telemetry: input.telemetry,
      createdAt: new Date().toISOString(),
    };

    const next = [record, ...records].slice(0, MAX_STORED_AUDITS);
    await this.writeAll(next);
    return record;
  }

  async remove(id: string): Promise<boolean> {
    const records = await this.readAll();
    const filtered = records.filter((item) => item.id !== id);
    if (filtered.length === records.length) {
      return false;
    }
    await this.writeAll(filtered);
    return true;
  }
}

export function getAuditStore(): AuditRepository {
  return new JsonFileAuditStore();
}
