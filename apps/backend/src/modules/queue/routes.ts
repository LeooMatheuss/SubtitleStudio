import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../../server.js';

export function registerQueueRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db } = ctx;
  // ctx.queue só é atribuído depois de buildServer() (ver src/index.ts): acesso preguiçoso.
  const queue = () => ctx.queue;

  app.get('/api/queue', async () => {
    const jobs = [...db.jobs.listByStatus(['running']), ...db.jobs.listByStatus(['queued'])];
    return {
      paused: queue().isPaused(),
      running: queue().runningCount(),
      lowMemory: queue().isLowMemory(),
      jobs: jobs.map((j) => ({ ...j, project: db.projects.get(j.projectId) })),
    };
  });

  app.post('/api/queue/pause', async () => {
    queue().setPaused(true);
    return { paused: true };
  });

  app.post('/api/queue/resume', async () => {
    queue().setPaused(false);
    return { paused: false };
  });
}
