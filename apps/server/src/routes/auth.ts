import { loginSchema, registerSchema } from '@mirro/shared';
import type { FastifyPluginAsync, preHandlerAsyncHookHandler } from 'fastify';
import type { AuthService } from '../services/auth.js';

interface AuthRouteDeps {
  authService: AuthService;
  authenticate: preHandlerAsyncHookHandler;
}

export const authRoutes =
  ({ authService, authenticate }: AuthRouteDeps): FastifyPluginAsync =>
  async (app) => {
    app.post('/register', async (request, reply) => {
      const input = registerSchema.parse(request.body);
      return reply.status(201).send(await authService.register(input));
    });

    app.post('/login', async (request) => {
      const input = loginSchema.parse(request.body);
      return authService.login(input);
    });

    app.get('/me', { preHandler: authenticate }, async (request) => ({ user: request.user }));
  };
