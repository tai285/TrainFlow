import {
  BadRequestException,
  Injectable,
  type PipeTransform,
} from '@nestjs/common';
import type { ZodType } from 'zod';

// Validates request input against a Zod schema and returns the parsed (typed) value.
@Injectable()
export class ZodValidationPipe implements PipeTransform {
  constructor(readonly schema: ZodType) {} // public so the OpenAPI generator can read it

  transform(value: unknown) {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        details: result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }
    return result.data;
  }
}
