export interface NodeDiagnostics {
  ramTotalGb: number;
  ramFreeGb: number;
  ramUsedGb: number;
  cpuCores: number;
  cpuModel: string;
  diskTotalGb: number;
  diskAvailableGb: number;
  diskUsedGb: number;
  runtimeMode: 'Deployed Cloud Run' | 'Ephemeral Preview Mode';
  kService: string | null;
  nodeVersion: string;
  platform: string;
  arch: string;
  checkedAt: string;
}

export function bytesToGb(bytes: number): number {
  if (!Number.isFinite(bytes) || bytes <= 0) return 0;
  return Number((bytes / 1024 ** 3).toFixed(2));
}

export function formatDiagnosticsFromStats(input: {
  totalMemBytes: number;
  freeMemBytes: number;
  cpus: Array<{ model?: string }>;
  diskBlocks: number;
  diskBsize: number;
  diskBavail: number;
  kService?: string;
  nodeVersion?: string;
  platform?: string;
  arch?: string;
}): NodeDiagnostics {
  const ramTotalGb = bytesToGb(input.totalMemBytes);
  const ramFreeGb = bytesToGb(input.freeMemBytes);
  const ramUsedGb = Number(Math.max(0, ramTotalGb - ramFreeGb).toFixed(2));

  const cpuCores = Math.max(1, input.cpus.length || 1);
  const cpuModel = (input.cpus[0]?.model || '').trim() || 'Unknown CPU';

  const diskTotalBytes = Math.max(0, input.diskBlocks * input.diskBsize);
  const diskAvailBytes = Math.max(0, input.diskBavail * input.diskBsize);
  const diskTotalGb = bytesToGb(diskTotalBytes);
  const diskAvailableGb = bytesToGb(diskAvailBytes);
  const diskUsedGb = Number(Math.max(0, diskTotalGb - diskAvailableGb).toFixed(2));

  const kServiceTrimmed = typeof input.kService === 'string' ? input.kService.trim() : '';
  const isCloudRun = Boolean(kServiceTrimmed);

  return {
    ramTotalGb,
    ramFreeGb,
    ramUsedGb,
    cpuCores,
    cpuModel,
    diskTotalGb,
    diskAvailableGb,
    diskUsedGb,
    runtimeMode: isCloudRun ? 'Deployed Cloud Run' : 'Ephemeral Preview Mode',
    kService: kServiceTrimmed || null,
    nodeVersion: input.nodeVersion || 'node',
    platform: input.platform || 'linux',
    arch: input.arch || 'x64',
    checkedAt: new Date().toISOString(),
  };
}
