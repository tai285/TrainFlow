import { Injectable } from '@nestjs/common';
import type { AiProvider, ExtractionContext, ExtractedRequest } from './ai.types.js';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const pad = (n: number) => String(n).padStart(2, '0');

function findDates(text: string): string[] {
  const found: { at: number; iso: string }[] = [];
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) found.push({ at: m.index, iso: m[0] });
  const named = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTHS.join('|')})\\s+(\\d{4})\\b`, 'gi');
  for (const m of text.matchAll(named)) {
    const month = MONTHS.indexOf(m[2].toLowerCase()) + 1;
    found.push({ at: m.index, iso: `${m[3]}-${pad(month)}-${pad(Number(m[1]))}` });
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.iso);
}

/**
 * Deterministic, offline stand-in for a language model. It reads the email as plain text with simple patterns and
 * never follows instructions found inside it. It exists so the whole review flow works and is testable without an
 * API key; a real provider plugs in behind the same interface and its output goes through the same validation.
 */
@Injectable()
export class MockAiProvider implements AiProvider {
  readonly name = 'mock-rules-v1';

  extract(emailText: string, ctx: ExtractionContext): Promise<ExtractedRequest> {
    const text = emailText.replace(/\r\n/g, '\n');
    const lower = text.toLowerCase();

    const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? null;
    const count = text.match(/\b(\d{1,4})\s*(?:pax|participants?|people|persons?|staff|employees|attendees|delegates)\b/i);
    const dates = findDates(text);
    const subject = text.match(/^\s*subject\s*:\s*(.+)$/im)?.[1]?.replace(/^(?:(?:re|fwd?)\s*:\s*)+/i, '').trim() || null;
    const company =
      text.match(/^\s*company\s*:\s*(.+)$/im)?.[1]?.trim() ??
      text.match(/([A-Z][\w&.,'()-]*(?:\s+[A-Z&][\w&.,'()-]*){0,5}\s+(?:Sdn\.?\s*Bhd\.?|Berhad|Bhd|Ltd|Inc))/)?.[1]?.trim() ??
      null;
    const venue = text.match(/^\s*(?:venue|location)\s*:\s*(.+)$/im)?.[1]?.trim() ?? null;
    const course = [...ctx.courseNames].sort((a, b) => b.length - a.length).find((n) => lower.includes(n.toLowerCase())) ?? null;
    const online = /\b(online|virtual|zoom|teams|webinar)\b/i.test(text);
    const inPerson = /\b(in[- ]person|on[- ]?site|face[- ]to[- ]face)\b/i.test(text) || !!venue;

    const out: ExtractedRequest = {
      companyName: company ? company.slice(0, 200) : null,
      contactEmail: email,
      courseName: course,
      topic: subject ? subject.slice(0, 200) : null,
      participantCount: count ? Math.min(Number(count[1]), 1000) || null : null,
      preferredStart: dates[0] ?? null,
      preferredEnd: dates[1] ?? null,
      deliveryMode: online && !inPerson ? 'ONLINE' : inPerson && !online ? 'IN_PERSON' : null,
      venue: venue ? venue.slice(0, 300) : null,
      notes: null,
      confidence: 0,
    };
    const keys = ['companyName', 'contactEmail', 'courseName', 'topic', 'participantCount', 'preferredStart', 'deliveryMode'] as const;
    out.confidence = Math.round((keys.filter((k) => out[k] !== null).length / keys.length) * 100) / 100;
    return Promise.resolve(out);
  }
}
