import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { request } from 'node:http';
import type { AddressInfo, Server } from 'node:net';
import { PlannerDb } from '../server/src/db';
import { createApp } from '../server/src/app';

let server: Server, port = 0;
const db = new PlannerDb(':memory:');
const doc = { masters: [{ id: 'm1', name: 'M', missions: [] }], cm: 'm1', cur: 'master' };

function call(method: string, headers: Record<string, string>, body?: string): Promise<number> {
  return new Promise((res, rej) => {
    const r = request({ host: '127.0.0.1', port, method, path: '/api/state', headers }, x => { x.resume(); x.on('end', () => res(x.statusCode!)); });
    r.on('error', rej);
    if (body) r.write(body);
    r.end();
  });
}

beforeAll(async () => {
  server = createApp(db, { ports: [0] }).listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  port = (server.address() as AddressInfo).port;
  /* allow the actual ephemeral port */
  server.close();
  server = createApp(db, { ports: [port] }).listen(port, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
});
afterAll(() => { server.close(); });

describe('API protection', () => {
  const json = { 'Content-Type': 'application/json' };
  const body = JSON.stringify({ doc });

  it('accepts the planner itself', async () => {
    expect(await call('PUT', { ...json, Host: `localhost:${port}`, Origin: `http://localhost:${port}` }, body)).toBe(200);
    expect(await call('POST', { ...json, Host: `127.0.0.1:${port}` }, body)).toBe(200);
    expect(await call('GET', { Host: `localhost:${port}` })).toBe(200);
  });

  it('rejects another website', async () => {
    expect(await call('POST', { ...json, Host: `localhost:${port}`, Origin: 'https://evil.example' }, body)).toBe(403);
    expect(await call('POST', { ...json, Host: `localhost:${port}`, Origin: 'null' }, body)).toBe(403);
    expect(await call('PUT', { ...json, Host: `localhost:${port}`, Origin: 'http://localhost:9999' }, body)).toBe(403);
  });

  it('rejects DNS rebinding', async () => {
    expect(await call('GET', { Host: `evil.example:${port}` })).toBe(403);
    expect(await call('PUT', { ...json, Host: `evil.example:${port}` }, body)).toBe(403);
  });

  it('requires JSON', async () => {
    expect(await call('POST', { 'Content-Type': 'text/plain', Host: `localhost:${port}` }, body)).toBe(415);
  });
});
