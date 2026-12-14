import {onRequest as handleApi} from './functions/api/[[path]].js';
import {publicBaseOrigin} from './lib/shared/public-base-url.js';
import registry from './server.json';

const workspaceRoutes = new Set([
  '/dashboard', '/research', '/automations', '/teach', '/tools',
  '/developers', '/activity', '/learn', '/settings'
]);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      // An unset public origin still permits browser MCP calls on the requested host.
      const origin = publicBaseOrigin(env.PUBLIC_BASE_URL) ?? url.origin;
      return handleApi({request, env: {...env, PUBLIC_BASE_URL: origin}});
    }
    if (['/googleb5f99c9024a083a5.html', '/google08be17c89ee2cb1c.html'].includes(url.pathname) && ['GET', 'HEAD'].includes(request.method)) {
      // Serve Google's exact verification URL without Cloudflare's .html redirect.
      return env.ASSETS.fetch(new Request(new URL(url.pathname.slice(0, -'.html'.length), url), request));
    }
    if (url.pathname === '/server.json') {
      const origin = publicBaseOrigin(env.PUBLIC_BASE_URL) ?? url.origin;
      return Response.json({
        ...registry,
        remotes: [{type: 'streamable-http', url: new URL('/api/mcp', origin).href}]
      }, {headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}});
    }
    if (workspaceRoutes.has(url.pathname) && ['GET', 'HEAD'].includes(request.method)) {
      return env.ASSETS.fetch(new Request(new URL('/', url), request));
    }
    return new Response('Not found', {status: 404});
  }
};
