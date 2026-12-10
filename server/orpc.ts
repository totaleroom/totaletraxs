import { OpenAPIGenerator } from '@orpc/openapi';
import { ORPCError, onError, os } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { ZodToJsonSchemaConverter } from '@orpc/zod/zod4';
import { z } from 'zod';
import type { Project, Task } from '../src/types/project.ts';
import { getAdminOverview, getBootstrapStatus, verifyAuthenticatedSession } from './authService.ts';
import {
  getDocumentEngineStatus,
  serializeProjectToMspdiXml,
  validateProjectForExport,
} from './documentEngine.ts';
import { resolveServerRole } from './security.ts';
import { getTransitDropStatus } from './transitBridgeService.ts';

export interface OrpcContext {
  bearerToken?: string;
  transitSecret?: string;
}

const base = os.$context<OrpcContext>();

const memberProcedure = base.use(async ({ context, next }) => {
  const verified = verifyAuthenticatedSession(context.bearerToken);
  if (!verified.ok) {
    throw new ORPCError(verified.status === 403 ? 'FORBIDDEN' : 'UNAUTHORIZED', {
      message: verified.error,
    });
  }
  return next({ context: { ...context, auth: verified } });
});

const superAdminProcedure = memberProcedure.use(async ({ context, next }) => {
  if (context.auth.account.role !== 'super_admin') {
    throw new ORPCError('FORBIDDEN', {
      message: 'Akses ditolak. Hanya Super Administrator yang diizinkan.',
    });
  }
  return next({ context });
});

const projectSchema = z.object({ id: z.string(), name: z.string() }).passthrough();
const taskSchema = z.object({ id: z.string(), name: z.string() }).passthrough();

export const orpcRouter = {
  health: base.route({ method: 'GET', path: '/health' }).handler(() => ({
    ok: true as const,
    version: '3.0.0',
    stack: 'bun+hono+orpc+tanstack-start',
    serverRole: resolveServerRole(),
    timestamp: new Date().toISOString(),
  })),

  auth: {
    bootstrapStatus: base
      .route({ method: 'GET', path: '/auth/bootstrap-status' })
      .handler(() => getBootstrapStatus()),

    verifySession: base
      .route({ method: 'POST', path: '/auth/verify-session' })
      .input(
        z
          .object({
            deviceId: z.string().optional(),
            deviceFingerprint: z.string().optional(),
          })
          .optional()
      )
      .handler(({ context, input }) => {
        const verified = verifyAuthenticatedSession(context.bearerToken, {
          deviceId: input?.deviceId,
          deviceFingerprint: input?.deviceFingerprint,
        });
        if (!verified.ok) {
          throw new ORPCError(verified.status === 403 ? 'FORBIDDEN' : 'UNAUTHORIZED', {
            message: verified.error,
          });
        }
        return {
          ok: true as const,
          account: verified.account,
          device: verified.device,
          pendingAccessRequestsCount: verified.pendingAccessRequestsCount,
        };
      }),
  },

  admin: {
    overview: superAdminProcedure
      .route({ method: 'GET', path: '/admin/overview' })
      .handler(() => getAdminOverview()),
  },

  transit: {
    status: memberProcedure
      .route({ method: 'GET', path: '/transit/status' })
      .handler(({ context }) => getTransitDropStatus(context.auth.account.id)),
  },

  documents: {
    status: memberProcedure
      .route({ method: 'GET', path: '/documents/status' })
      .handler(() => getDocumentEngineStatus()),

    validateExport: memberProcedure
      .route({ method: 'POST', path: '/documents/validate-export' })
      .input(
        z.object({
          project: projectSchema,
          tasks: z.array(taskSchema),
          format: z.string().optional(),
        })
      )
      .handler(({ input }) =>
        validateProjectForExport(
          input.project as unknown as Project,
          input.tasks as unknown as Task[],
          input.format || 'xml'
        )
      ),

    exportXml: memberProcedure
      .route({ method: 'POST', path: '/documents/export-xml' })
      .input(
        z.object({
          project: projectSchema,
          tasks: z.array(taskSchema),
        })
      )
      .handler(({ input }) => {
        const project = input.project as unknown as Project;
        const tasks = input.tasks as unknown as Task[];
        const validation = validateProjectForExport(project, tasks, 'mspdi_xml');
        const xml = serializeProjectToMspdiXml(project, tasks);
        return { xml, validation };
      }),
  },
};

export type AppRouter = typeof orpcRouter;

export const rpcHandler = new RPCHandler(orpcRouter, {
  interceptors: [
    onError((error) => {
      console.error('[oRPC error]', error);
    }),
  ],
});

const openApiGenerator = new OpenAPIGenerator({
  schemaConverters: [new ZodToJsonSchemaConverter()],
});

export async function generateOpenApiSpec() {
  const publicUrl = process.env.APP_URL?.trim() || 'https://traxs.totale.web.id';
  return openApiGenerator.generate(orpcRouter, {
    info: {
      title: 'Totale Traxs API',
      version: '3.0.0',
    },
    servers: [{ url: `${publicUrl}/api` }],
  });
}
