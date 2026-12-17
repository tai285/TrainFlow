import type { Pool } from 'pg';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export interface MailTransport {
  readonly name: string;
  /** `eventId` is the outbox row id; a transport must make a repeat of the same id harmless where it can. */
  send(eventId: string, mail: Mail): Promise<void>;
}

/**
 * Development transport: "sending" is writing to the append-only email_log table. The unique outbox_event_id means
 * a retried job cannot produce a second message, so delivery is exactly-once here. A real SMTP transport would
 * implement the same interface (at-least-once, since a mail server cannot be asked to deduplicate).
 */
export class LogTransport implements MailTransport {
  readonly name = 'log';
  constructor(private readonly pool: Pool) {}

  async send(eventId: string, mail: Mail) {
    await this.pool.query(
      `INSERT INTO email_log (id, outbox_event_id, to_address, subject, body, transport)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5)
       ON CONFLICT (outbox_event_id) DO NOTHING`,
      [eventId, mail.to, mail.subject, mail.text, this.name],
    );
  }
}
