import type { FastifyRequest } from 'fastify';

/**
 * Some addresses carry a secret: the websocket takes the login token in its query string, and
 * share links have their token in the path. The request log must not keep either.
 */
export function redactUrl(url: string): string {
  return url
    .replace(/([?&]token=)[^&\s]*/gi, '$1[redacted]')
    .replace(/(\/(?:join|share|share-links)\/)[^/?\s]+/g, '$1[redacted]');
}

/** What the request log records about a request. */
export function serializeRequest(request: FastifyRequest) {
  return {
    method: request.method,
    url: redactUrl(request.url),
    host: request.host,
    remoteAddress: request.ip,
  };
}

export const loggerOptions = {
  level: 'info',
  serializers: { req: serializeRequest },
  hooks: {
    // Some messages quote the address too, such as Fastify's "Route GET:/x not found".
    logMethod(this: unknown, args: unknown[], method: (...a: unknown[]) => void) {
      const clean = args.map((arg) => (typeof arg === 'string' ? redactUrl(arg) : arg));
      method.apply(this, clean);
    },
  },
};
