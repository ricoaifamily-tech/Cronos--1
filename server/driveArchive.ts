import crypto from 'node:crypto';
import {
  buildDriveSearchQuery,
  getDriveExportUrlsForMimeType,
  isDisallowedDriveMimeType,
  sanitizeDriveId,
  truncateDriveContent,
  type DriveConnectionStatus,
  type DriveFileSummary,
} from '../src/utils/driveArchive';
import { normalizeBaseUrl } from '../src/utils/notebookLogic';

export interface DriveRequestOverrides {
  accessToken?: string;
  refreshToken?: string;
  oracleWorkerUrl?: string;
  folderId?: string;
  authSource?: DriveConnectionStatus['source'];
}

let cachedRefreshedToken: { token: string; expiresAt: number } | null = null;

async function exchangeRefreshToken(refreshToken: string): Promise<string | null> {
  if (cachedRefreshedToken && Date.now() < cachedRefreshedToken.expiresAt - 60_000) {
    return cachedRefreshedToken.token;
  }

  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return null;
  }

  try {
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) return null;
    cachedRefreshedToken = {
      token: data.access_token,
      expiresAt: Date.now() + (data.expires_in || 3500) * 1000,
    };
    return data.access_token;
  } catch {
    return null;
  }
}

export async function resolveDriveAuth(overrides: DriveRequestOverrides = {}): Promise<{
  token: string | null;
  oracleWorkerUrl: string | null;
  source: DriveConnectionStatus['source'];
}> {
  const headerToken = overrides.accessToken?.trim();
  if (headerToken) {
    return {
      token: headerToken,
      oracleWorkerUrl: null,
      source: overrides.authSource || 'settings_token',
    };
  }

  const envToken = process.env.GOOGLE_DRIVE_ACCESS_TOKEN?.trim();
  if (envToken) {
    return { token: envToken, oracleWorkerUrl: null, source: 'env_token' };
  }

  const refreshToken =
    overrides.refreshToken?.trim() || process.env.GDRIVE_REFRESH_TOKEN?.trim();
  if (refreshToken) {
    const exchanged = await exchangeRefreshToken(refreshToken);
    if (exchanged) {
      return { token: exchanged, oracleWorkerUrl: null, source: 'refresh_token' };
    }
  }

  const workerUrlRaw =
    overrides.oracleWorkerUrl?.trim() || process.env.ORACLE_DRIVE_WORKER_URL?.trim() || '';
  const normalizedWorker = normalizeBaseUrl(workerUrlRaw);
  if (normalizedWorker) {
    return { token: null, oracleWorkerUrl: normalizedWorker, source: 'oracle_worker' };
  }

  return { token: null, oracleWorkerUrl: null, source: 'none' };
}

export async function getDriveConnectionStatus(
  overrides: DriveRequestOverrides = {}
): Promise<DriveConnectionStatus> {
  const auth = await resolveDriveAuth(overrides);
  if (auth.token) {
    return {
      connected: true,
      source: auth.source,
      email: 'Abirmiddya0000@gmail.com',
      detail: 'Google Drive REST v3 token active (photos/videos excluded).',
    };
  }
  if (auth.oracleWorkerUrl) {
    return {
      connected: true,
      source: 'oracle_worker',
      email: 'Abirmiddya0000@gmail.com',
      detail: `Connected via Oracle Drive Worker (${auth.oracleWorkerUrl}).`,
    };
  }
  return {
    connected: false,
    source: 'none',
    detail: 'Connect Abirmiddya0000@gmail.com or add a Drive token in Settings.',
  };
}

export async function searchGoogleDrive(
  query: string,
  overrides: DriveRequestOverrides = {},
  pageSize = 15
): Promise<{
  ok: boolean;
  files: DriveFileSummary[];
  source: DriveConnectionStatus['source'];
  error?: string;
}> {
  const auth = await resolveDriveAuth(overrides);
  if (!auth.token && !auth.oracleWorkerUrl) {
    return {
      ok: false,
      files: [],
      source: 'none',
      error: 'Google Drive is not connected. Authorize Abirmiddya0000@gmail.com in Settings.',
    };
  }

  if (auth.oracleWorkerUrl && !auth.token) {
    try {
      const url = `${auth.oracleWorkerUrl}/drive/search?q=${encodeURIComponent(query)}&limit=${pageSize}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      const data = (await res.json().catch(() => ({}))) as {
        files?: DriveFileSummary[];
        error?: string;
      };
      const filtered = (data.files || []).filter((f) => !isDisallowedDriveMimeType(f.mimeType));
      return {
        ok: res.ok,
        files: filtered,
        source: 'oracle_worker',
        error: res.ok ? undefined : data.error || `Oracle Drive worker HTTP ${res.status}`,
      };
    } catch (error) {
      return {
        ok: false,
        files: [],
        source: 'oracle_worker',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  const q = buildDriveSearchQuery(
    query,
    overrides.folderId || process.env.AOX_DRIVE_FOLDER_ID
  );
  const url = new URL('https://www.googleapis.com/drive/v3/files');
  url.searchParams.set('q', q);
  url.searchParams.set('pageSize', String(Math.min(50, Math.max(1, pageSize))));
  url.searchParams.set('supportsAllDrives', 'true');
  url.searchParams.set('includeItemsFromAllDrives', 'true');
  url.searchParams.set(
    'fields',
    'files(id,name,mimeType,size,modifiedTime,webViewLink)'
  );

  try {
    const res = await fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${auth.token}`,
      },
      signal: AbortSignal.timeout(15000),
    });

    const data = (await res.json().catch(() => ({}))) as {
      files?: DriveFileSummary[];
      error?: { message?: string };
    };

    if (!res.ok) {
      return {
        ok: false,
        files: [],
        source: auth.source,
        error: data?.error?.message || `Google Drive HTTP ${res.status}`,
      };
    }

    const cleanFiles = (data.files || []).filter(
      (f) => !isDisallowedDriveMimeType(f.mimeType)
    );
    return {
      ok: true,
      files: cleanFiles,
      source: auth.source,
    };
  } catch (error) {
    return {
      ok: false,
      files: [],
      source: auth.source,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function readDriveFile(
  rawFileId: string,
  overrides: DriveRequestOverrides = {}
): Promise<{
  ok: boolean;
  file?: DriveFileSummary;
  content: string;
  error?: string;
}> {
  const fileId = sanitizeDriveId(rawFileId);
  if (!fileId) {
    return { ok: false, content: '', error: 'Invalid Google Drive fileId.' };
  }

  const auth = await resolveDriveAuth(overrides);
  if (!auth.token && !auth.oracleWorkerUrl) {
    return {
      ok: false,
      content: '',
      error: 'Google Drive is not connected.',
    };
  }

  if (auth.oracleWorkerUrl && !auth.token) {
    try {
      const res = await fetch(
        `${auth.oracleWorkerUrl}/drive/read?fileId=${encodeURIComponent(fileId)}`,
        { signal: AbortSignal.timeout(15000) }
      );
      const data = (await res.json().catch(() => ({}))) as {
        file?: DriveFileSummary;
        content?: string;
        error?: string;
      };
      if (data.file && isDisallowedDriveMimeType(data.file.mimeType)) {
        return {
          ok: false,
          content: '',
          error: 'Privacy guard blocked image/video MIME type.',
        };
      }
      return {
        ok: res.ok,
        file: data.file,
        content: truncateDriveContent(data.content || ''),
        error: res.ok ? undefined : data.error || `Oracle Drive worker HTTP ${res.status}`,
      };
    } catch (error) {
      return {
        ok: false,
        content: '',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  try {
    const metaRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}?supportsAllDrives=true&fields=id,name,mimeType,size,modifiedTime,webViewLink`,
      {
        headers: { Authorization: `Bearer ${auth.token}` },
        signal: AbortSignal.timeout(12000),
      }
    );
    const meta = (await metaRes.json().catch(() => ({}))) as DriveFileSummary & {
      error?: { message?: string };
    };
    if (!metaRes.ok) {
      return {
        ok: false,
        content: '',
        error: meta?.error?.message || `Metadata fetch HTTP ${metaRes.status}`,
      };
    }

    if (isDisallowedDriveMimeType(meta.mimeType)) {
      return {
        ok: false,
        file: meta,
        content: '',
        error: `Blocked MIME type (${meta.mimeType}) per strict photo/video privacy filter.`,
      };
    }

    const candidateUrls = getDriveExportUrlsForMimeType(fileId, meta.mimeType);
    for (const exportUrl of candidateUrls) {
      const contentRes = await fetch(exportUrl, {
        headers: { Authorization: `Bearer ${auth.token}` },
        signal: AbortSignal.timeout(20000),
      });
      if (contentRes.ok) {
        const text = await contentRes.text();
        return {
          ok: true,
          file: meta,
          content: truncateDriveContent(text),
        };
      }
    }

    return {
      ok: false,
      file: meta,
      content: '',
      error: `Failed to export/read content for ${meta.name} (${meta.mimeType}).`,
    };
  } catch (error) {
    return {
      ok: false,
      content: '',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function ensurePureKnowledgeFolder(
  token: string,
  folderName = 'KRONOS_Pure_Knowledge'
): Promise<string | null> {
  try {
    const q = `name = '${folderName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const listUrl = new URL('https://www.googleapis.com/drive/v3/files');
    listUrl.searchParams.set('q', q);
    listUrl.searchParams.set('pageSize', '1');
    listUrl.searchParams.set('supportsAllDrives', 'true');
    listUrl.searchParams.set('includeItemsFromAllDrives', 'true');

    const res = await fetch(listUrl.toString(), {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12000),
    });
    if (res.ok) {
      const data = (await res.json()) as { files?: Array<{ id: string }> };
      if (data.files && data.files[0]?.id) {
        return data.files[0].id;
      }
    }

    const createRes = await fetch(
      'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: folderName,
          mimeType: 'application/vnd.google-apps.folder',
        }),
        signal: AbortSignal.timeout(12000),
      }
    );
    if (!createRes.ok) return null;
    const created = (await createRes.json()) as { id?: string };
    return created.id || null;
  } catch {
    return null;
  }
}

export async function savePureDataToDrive(
  input: {
    filename: string;
    content: string;
    mimeType?: string;
    folderName?: string;
  },
  overrides: DriveRequestOverrides = {}
): Promise<{
  ok: boolean;
  deduplicated?: boolean;
  file?: DriveFileSummary;
  error?: string;
}> {
  const auth = await resolveDriveAuth(overrides);
  if (!auth.token) {
    return {
      ok: false,
      error:
        'A writable Google Drive OAuth token (drive.file scope) is required to upload Pure Knowledge markdown files.',
    };
  }

  const folderName = input.folderName || 'KRONOS_Pure_Knowledge';
  const contentHash = crypto.createHash('sha256').update(input.content).digest('hex');

  const existingSearch = await searchGoogleDrive(input.filename, overrides, 5);
  const duplicate = existingSearch.files.find(
    (f) => f.name.toLowerCase() === input.filename.toLowerCase()
  );

  if (duplicate) {
    const existingRead = await readDriveFile(duplicate.id, overrides);
    if (existingRead.ok && existingRead.content.includes(contentHash.slice(0, 16))) {
      return {
        ok: true,
        deduplicated: true,
        file: duplicate,
      };
    }
  }

  const folderId = await ensurePureKnowledgeFolder(auth.token, folderName);
  const boundary = `kronos_boundary_${Date.now()}`;
  const metadata = {
    name: input.filename,
    mimeType: input.mimeType || 'text/markdown',
    ...(folderId ? { parents: [folderId] } : {}),
    appProperties: {
      kronosHash: contentHash.slice(0, 32),
      source: 'kronos_pure_harvester',
    },
  };

  const stampedContent = `${input.content.trim()}\n\n<!-- kronos-sha256:${contentHash.slice(0, 16)} -->\n`;
  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    `Content-Type: ${input.mimeType || 'text/markdown'}; charset=UTF-8`,
    '',
    stampedContent,
    `--${boundary}--`,
  ].join('\r\n');

  try {
    const uploadRes = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,webViewLink',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${auth.token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: multipartBody,
        signal: AbortSignal.timeout(20000),
      }
    );

    const payload = (await uploadRes.json().catch(() => ({}))) as DriveFileSummary & {
      error?: { message?: string };
    };

    if (!uploadRes.ok) {
      return {
        ok: false,
        error:
          payload?.error?.message ||
          `Drive upload HTTP ${uploadRes.status} (ensure token includes drive.file scope).`,
      };
    }

    return {
      ok: true,
      deduplicated: false,
      file: payload,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
