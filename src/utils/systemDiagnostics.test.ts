import test from 'node:test';
import assert from 'node:assert/strict';
import { bytesToGb, formatDiagnosticsFromStats } from './systemDiagnostics';

test('bytesToGb and formatDiagnosticsFromStats compute RAM, disk, CPU, and mode', () => {
  assert.equal(bytesToGb(12 * 1024 ** 3), 12);
  const cloudRun = formatDiagnosticsFromStats({
    totalMemBytes: 12 * 1024 ** 3,
    freeMemBytes: 4 * 1024 ** 3,
    cpus: new Array(6).fill({ model: 'AMD EPYC' }),
    diskBlocks: 1000,
    diskBsize: 1024 ** 3,
    diskBavail: 400,
    kService: 'kronos-service',
  });
  assert.equal(cloudRun.ramTotalGb, 12);
  assert.equal(cloudRun.cpuCores, 6);
  assert.equal(cloudRun.runtimeMode, 'Deployed Cloud Run');
});
