import type { Server } from 'node:http';
import { CONTENT_SECURITY_POLICY } from '../html/page.ts';

export class ServeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ServeError';
  }
}

export interface ServerHandle {
  port: number;
  url: string;
  close(): Promise<void>;
}

// Imported here and not at the top: loading node:http slows every run, and only --serve uses it.
export async function startServer(html: string | Uint8Array, port: number): Promise<ServerHandle> {
  const { createServer } = await import('node:http');
  const server = createServer((request, response) => {
    if (!isLocalHost(request.headers.host, server.address())) {
      response.writeHead(421, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Misdirected request');
      return;
    }
    const path = (request.url ?? '/').split('?')[0] ?? '/';
    if (request.method === 'GET' && (path === '/' || path === '/index.html')) {
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': CONTENT_SECURITY_POLICY,
      });
      response.end(html);
      return;
    }
    response.writeHead(404, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Security-Policy': CONTENT_SECURITY_POLICY,
    });
    response.end('Not found');
  });

  return listen(server, port);
}

function isLocalHost(host: string | undefined, address: ReturnType<Server['address']>): boolean {
  if (host === undefined || typeof address !== 'object' || address === null) return false;
  const port = address.port;
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

function listen(server: Server, port: number): Promise<ServerHandle> {
  return new Promise((resolve, reject) => {
    const fail = (error: NodeJS.ErrnoException) => {
      const message = error.code === 'EADDRINUSE' ? 'The port is in use' : 'Serving failed';
      reject(new ServeError(message));
    };
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', fail);
      const address = server.address();
      const chosen = typeof address === 'object' && address ? address.port : port;
      resolve({
        port: chosen,
        url: `http://127.0.0.1:${chosen}/`,
        close: () => new Promise((done, rejectClose) => {
          server.close((error) => error ? rejectClose(error) : done());
        }),
      });
    });
  });
}
