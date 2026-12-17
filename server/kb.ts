import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ErpModule, PastTicket, PracticeTicket, RetrievedSource } from './types.ts';

function resolveDataDir(): string {
  const cwdData = path.join(process.cwd(), 'data');
  if (fs.existsSync(cwdData)) {
    return cwdData;
  }
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(moduleDir, '..', 'data');
}

const DATA_DIR = resolveDataDir();
const MODULES_DIR = path.join(DATA_DIR, 'modules');
const PAST_TICKETS_PATH = path.join(DATA_DIR, 'tickets', 'past_tickets.json');
const PRACTICE_TICKETS_PATH = path.join(DATA_DIR, 'tickets', 'practice_tickets.json');

export interface ModuleNoteDoc {
  source_id: string;
  module: ErpModule;
  title: string;
  content: string;
}

interface IndexedDoc {
  source_id: string;
  source_type: 'past_ticket' | 'module_note';
  title: string;
  module: ErpModule;
  fullText: string;
  tokens: string[];
  termFreq: Map<string, number>;
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of',
  'with', 'by', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have',
  'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could', 'should',
  'may', 'might', 'can', 'this', 'that', 'these', 'those', 'it', 'its',
  'we', 'our', 'us', 'you', 'your', 'they', 'their', 'from', 'as', 'when',
  'how', 'what', 'why', 'not', 'no', 'if', 'then', 'so', 'into', 'all', 'any'
]);

export function tokenize(text: string): string[] {
  const clean = text
    .toLowerCase()
    .replace(/[^a-z0-9_\-\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
  return clean;
}

export function loadModuleNotes(): ModuleNoteDoc[] {
  const modules: ErpModule[] = ['finance', 'inventory', 'sales', 'procurement', 'hr_payroll'];
  return modules.map((mod) => {
    const filePath = path.join(MODULES_DIR, `${mod}.txt`);
    const content = fs.readFileSync(filePath, 'utf-8');
    const firstLine = content.split('\n')[0] || `Module ${mod}`;
    return {
      source_id: `module:${mod}`,
      module: mod,
      title: firstLine.replace(/^MODULE:\s*/i, '').trim(),
      content,
    };
  });
}

export function loadPastTickets(): PastTicket[] {
  const raw = fs.readFileSync(PAST_TICKETS_PATH, 'utf-8');
  return JSON.parse(raw) as PastTicket[];
}

export function loadPracticeTickets(): PracticeTicket[] {
  const raw = fs.readFileSync(PRACTICE_TICKETS_PATH, 'utf-8');
  return JSON.parse(raw) as PracticeTicket[];
}

export class KnowledgeBaseIndex {
  private docs: IndexedDoc[] = [];
  private pastTicketsMap = new Map<string, PastTicket>();
  private moduleNotesMap = new Map<string, ModuleNoteDoc>();
  private idf = new Map<string, number>();
  private avgDocLen = 1;

  constructor() {
    this.rebuild();
  }

  public rebuild(): void {
    const moduleNotes = loadModuleNotes();
    const pastTickets = loadPastTickets();

    this.docs = [];
    this.pastTicketsMap.clear();
    this.moduleNotesMap.clear();

    for (const note of moduleNotes) {
      this.moduleNotesMap.set(note.source_id, note);
      const fullText = `${note.title}\n${note.content}`;
      const tokens = tokenize(fullText);
      const termFreq = new Map<string, number>();
      for (const t of tokens) {
        termFreq.set(t, (termFreq.get(t) ?? 0) + 1);
      }
      this.docs.push({
        source_id: note.source_id,
        source_type: 'module_note',
        title: `${note.module.toUpperCase()} Module Notes`,
        module: note.module,
        fullText,
        tokens,
        termFreq,
      });
    }

    for (const ticket of pastTickets) {
      this.pastTicketsMap.set(ticket.ticket_id, ticket);
      const fullText = `${ticket.title}\n${ticket.description}\n${ticket.solution}`;
      const tokens = tokenize(fullText);
      const termFreq = new Map<string, number>();
      for (const t of tokens) {
        termFreq.set(t, (termFreq.get(t) ?? 0) + 1);
      }
      this.docs.push({
        source_id: ticket.ticket_id,
        source_type: 'past_ticket',
        title: ticket.title,
        module: ticket.module,
        fullText,
        tokens,
        termFreq,
      });
    }

    const N = this.docs.length || 1;
    const totalLen = this.docs.reduce((sum, d) => sum + d.tokens.length, 0);
    this.avgDocLen = totalLen / N || 1;

    const docFreq = new Map<string, number>();
    for (const doc of this.docs) {
      const unique = new Set(doc.tokens);
      for (const term of unique) {
        docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
      }
    }

    this.idf.clear();
    for (const [term, df] of docFreq.entries()) {
      const val = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      this.idf.set(term, val);
    }
  }

  public hasSource(sourceId: string): boolean {
    return this.pastTicketsMap.has(sourceId) || this.moduleNotesMap.has(sourceId);
  }

  public getPastTicket(id: string): PastTicket | undefined {
    return this.pastTicketsMap.get(id);
  }

  public getModuleNote(id: string): ModuleNoteDoc | undefined {
    return this.moduleNotesMap.get(id);
  }

  public retrieve(queryText: string, topK = 5): RetrievedSource[] {
    const queryTokens = tokenize(queryText);
    if (queryTokens.length === 0) {
      return [];
    }

    const k1 = 1.5;
    const b = 0.75;
    const querySet = new Set(queryTokens);

    const scored: Array<{ doc: IndexedDoc; rawScore: number; overlapRatio: number }> = [];

    for (const doc of this.docs) {
      let bm25 = 0;
      let matchedTerms = 0;
      const dl = doc.tokens.length || 1;

      for (const term of querySet) {
        const tf = doc.termFreq.get(term) ?? 0;
        if (tf > 0) {
          matchedTerms++;
          const idf = this.idf.get(term) ?? 0.5;
          const num = tf * (k1 + 1);
          const den = tf + k1 * (1 - b + b * (dl / this.avgDocLen));
          bm25 += idf * (num / den);
        }
      }

      if (bm25 > 0) {
        const overlapRatio = matchedTerms / querySet.size;
        // Slight boost for exact past_ticket matches when overlap is high
        const typeMultiplier = doc.source_type === 'past_ticket' ? 1.08 : 0.95;
        scored.push({
          doc,
          rawScore: bm25 * typeMultiplier,
          overlapRatio,
        });
      }
    }

    scored.sort((a, b) => b.rawScore - a.rawScore);

    // Normalize score into [0, 1] sensibly based on query length & match coverage
    const maxTheoretical = Math.max(querySet.size * 2.4, 4.0);

    return scored.slice(0, topK).map((entry) => {
      const normalized = Math.min(
        0.99,
        Math.max(0.05, Number(((entry.rawScore / maxTheoretical) * 0.65 + entry.overlapRatio * 0.35).toFixed(3)))
      );
      const snippet =
        entry.doc.source_type === 'past_ticket'
          ? (this.pastTicketsMap.get(entry.doc.source_id)?.solution ?? entry.doc.fullText.slice(0, 200))
          : entry.doc.fullText.slice(0, 260).replace(/\s+/g, ' ').trim();

      return {
        source_id: entry.doc.source_id,
        source_type: entry.doc.source_type,
        title: entry.doc.title,
        module: entry.doc.module,
        score: normalized,
        snippet,
      };
    });
  }
}

export const kbIndex = new KnowledgeBaseIndex();
