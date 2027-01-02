import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

// A failed fixture must terminate the request instead of leaving a benchmark hanging.
export function createFixtureServer(
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<unknown>,
) {
  return createServer((req, res) => {
    handler(req, res).catch(() => {
      if (res.headersSent) res.destroy();
      else res.writeHead(500).end('Fixture request failed');
    });
  });
}
