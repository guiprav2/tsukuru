#!/usr/bin/env node
// node api/bin/dev.mjs [file.db] [--port 8832]
//   The license service on this computer, for trying things out: with SQLite in a file or, without one, in memory and with a key to use.
//   Its signing key is a new one each time. For the editor to use it, put the API and PUBLIC_KEY that it prints in helpers/license_config.js.
import fs from 'node:fs';
import http from 'node:http';
import { sqlite } from '../lib/db.mjs';
import { makeHandlers } from '../lib/handlers.mjs';
import { addLicense } from '../lib/licenses.mjs';
import { newKeys, tokensWith } from '../lib/tokens.mjs';

let args = process.argv.slice(2), at = args.indexOf('--port'), port = at < 0 ? 8832 : +args.splice(at, 2)[1];
let query = await sqlite(args[0]), { secret, publicKey } = await newKeys();
query.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
let handlers = makeHandlers({ query, tokens: await tokensWith(secret) });
http.createServer(async (req, res) => {
  let chunks = [];
  for await (let c of req) chunks.push(c);
  let fn = handlers[req.url.match(/^\/v1\/(activate|check)$/)?.[1]];
  let answer = fn ? await fn(new Request(`http://localhost${req.url}`, { method: req.method, headers: req.headers, ...(chunks.length && { body: Buffer.concat(chunks) }) })) : new Response('Not found', { status: 404 });
  res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()));
}).listen(port, '127.0.0.1', async () => {
  console.log(`export let API = 'http://localhost:${port}';\nexport let PUBLIC_KEY = ${JSON.stringify(publicKey)};`);
  if (!args[0]) console.log(`A key to try, for 2 devices: ${(await addLicense(query, Math.floor(Date.now() / 1000), { seats: 2 })).key}`);
});
