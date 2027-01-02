// Local HTTP/2 negotiation and isolation probe. Accept only a loopback test certificate.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createSecureServer } from 'node:http2';
import { Agent, fetch } from 'undici';

const [keyFile, certFile] = process.argv.slice(2);
const cert = readFileSync(certFile);
const server = createSecureServer({ key: readFileSync(keyFile), cert, allowHTTP1: true });
server.on('request', (req, res) => {
  res.end(req.httpVersion);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const addr = server.address();
assert.ok(addr && typeof addr === 'object');
try {
  for (const allowH2 of [false, true]) {
    const agent = new Agent({ allowH2, connect: { ca: cert } });
    try {
      const url = `https://127.0.0.1:${addr.port}`;
      const result = await fetch(url, { dispatcher: agent, signal: AbortSignal.timeout(5000) });
      const protocol = await result.text();
      assert.equal(protocol, allowH2 ? '2.0' : '1.1');
      const controller = new AbortController();
      controller.abort();
      await assert.rejects(fetch(url, { dispatcher: agent, signal: controller.signal }), {
        name: 'AbortError',
      });
      console.log('verified', protocol);
    } finally {
      await agent.close();
    }
  }
} finally {
  server.close();
}
