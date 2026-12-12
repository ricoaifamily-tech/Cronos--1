export interface DriveFileSummary {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface DriveConnectionStatus {
  connected: boolean;
  source:
    | 'env_token'
    | 'settings_token'
    | 'oauth_popup'
    | 'refresh_token'
    | 'oracle_worker'
    | 'none';
  email?: string;
  detail?: string;
}

export function isDisallowedDriveMimeType(mimeType?: string | null): boolean {
  if (!mimeType) return false;
  const lower = mimeType.toLowerCase().trim();
  return lower.startsWith('image/') || lower.startsWith('video/');
}

export function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function sanitizeDriveId(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^[A-Za-z0-9_-]{4,128}$/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function buildDriveSearchQuery(userQuery: string, folderId?: string): string {
  const parts: string[] = [
    'trashed = false',
    "not mimeType contains 'image/'",
    "not mimeType contains 'video/'",
  ];

  const safeFolder = sanitizeDriveId(folderId);
  if (safeFolder && safeFolder !== '1Aox5TbKronosIndexRoot_2026') {
    parts.push(`'${safeFolder}' in parents`);
  }

  const cleaned = userQuery.trim();
  if (cleaned) {
    const escaped = escapeDriveQueryValue(cleaned.slice(0, 120));
    parts.push(`(name contains '${escaped}' or fullText contains '${escaped}')`);
  }

  return parts.join(' and ');
}

export function getDriveExportUrlsForMimeType(
  fileId: string,
  mimeType?: string
): string[] {
  const safeId = sanitizeDriveId(fileId);
  if (!safeId) return [];
  if (mimeType === 'application/vnd.google-apps.document') {
    return [
      `https://www.googleapis.com/drive/v3/files/${safeId}/export?mimeType=text/markdown`,
      `https://www.googleapis.com/drive/v3/files/${safeId}/export?mimeType=text/plain`,
    ];
  }
  if (mimeType === 'application/vnd.google-apps.spreadsheet') {
    return [
      `https://www.googleapis.com/drive/v3/files/${safeId}/export?mimeType=text/csv`,
    ];
  }
  if (mimeType === 'application/vnd.google-apps.presentation') {
    return [
      `https://www.googleapis.com/drive/v3/files/${safeId}/export?mimeType=text/plain`,
    ];
  }
  return [
    `https://www.googleapis.com/drive/v3/files/${safeId}?alt=media&supportsAllDrives=true`,
  ];
}

export function truncateDriveContent(content: string, maxChars = 12000): string {
  if (!content) return '';
  if (content.length <= maxChars) return content;
  return `${content.slice(0, maxChars)}\n\n[Truncated at ${maxChars} chars]`;
}

export function isDriveArchiveIntent(prompt: string): boolean {
  const text = prompt.trim();
  if (!text) return false;
  return /\b(google drive|my drive|drive file|drive archive|past code|my old code|my script|my project|saved script|backup|archive|from drive|search drive|read file)\b/i.test(
    text
  );
}
