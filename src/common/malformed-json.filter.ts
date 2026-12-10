import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import { Response } from 'express';

@Catch()
export class MalformedJsonFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const error = exception as { type?: string; status?: number };
    if (exception instanceof HttpException) {
      response.status(exception.getStatus()).json(exception.getResponse());
      return;
    }
    if (error?.type === 'entity.parse.failed' || (error instanceof SyntaxError && error.status === 400)) {
      response.status(400).json({ error: 'MALFORMED_JSON' });
      return;
    }
    if (error?.status === 413) {
      response.status(400).json({ error: 'INVALID_FIELD' });
      return;
    }
    // Let Nest's default handler format unrelated framework errors.
    response.status(500).json({ error: 'INTERNAL_ERROR' });
  }
}
