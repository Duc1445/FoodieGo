import { execFileSync } from 'node:child_process';
import { CONFIG } from './config.mjs';
import { request, waitFor } from './http.mjs';

const FORBIDDEN_SERVICES = new Set(['prometheus', 'grafana', 'gofood-monitoring-prometheus-1', 'gofood-monitoring-grafana-1']);

function assertSafeServiceName(serviceName) {
  if (!serviceName || FORBIDDEN_SERVICES.has(serviceName)) {
    throw new Error(`Refusing docker compose operation on protected service: ${serviceName}`);
  }
}

function runCompose(args) {
  return execFileSync('docker', ['compose', ...args], {
    cwd: CONFIG.COMPOSE_PROJECT_DIR,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

export function stopService(serviceName) {
  assertSafeServiceName(serviceName);
  return runCompose(['stop', serviceName]);
}

export function startService(serviceName) {
  assertSafeServiceName(serviceName);
  return runCompose(['start', serviceName]);
}

export function psService(serviceName) {
  assertSafeServiceName(serviceName);
  return runCompose(['ps', serviceName]);
}

export function getServiceLogs(serviceName, { tail = 120 } = {}) {
  assertSafeServiceName(serviceName);
  return runCompose(['logs', '--no-color', '--tail', String(tail), serviceName]);
}

export async function waitForServiceHealth(healthUrl, { timeoutMs = 30_000, intervalMs = 300 } = {}) {
  const url = new URL(healthUrl);
  const baseUrl = `${url.protocol}//${url.host}`;
  const pathWithQuery = `${url.pathname}${url.search}`;
  return waitFor(
    async () => {
      const res = await request(baseUrl, pathWithQuery, { timeoutMs: 2500 });
      return res.status === 200 ? res : false;
    },
    { timeoutMs, intervalMs, label: `health ${healthUrl}` }
  );
}

/** Read-only SELECT inside the postgres container, for facts no HTTP endpoint shows (stock). */
export function queryDb(sql) {
  const user = process.env.POSTGRES_USER || 'foodiego';
  const db = process.env.POSTGRES_DB || 'foodiego';
  const readOnly = 'PGOPTIONS=-cdefault_transaction_read_only=on';
  return runCompose([
    ...['exec', '-T', '-e', readOnly, 'postgres'],
    ...['psql', '-U', user, '-d', db, '-At', '-c', sql],
  ]).trim();
}
