import handler, { createServerEntry } from '@tanstack/react-start/server-entry';
import { apiApp } from '../server/app.ts';

export default createServerEntry({
  async fetch(request, opts) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/rpc/')) {
      return apiApp.fetch(request);
    }
    return handler.fetch(request, opts);
  },
});
