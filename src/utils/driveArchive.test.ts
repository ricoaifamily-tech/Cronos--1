import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isDisallowedDriveMimeType,
  escapeDriveQueryValue,
  sanitizeDriveId,
  buildDriveSearchQuery,
  getDriveExportUrlsForMimeType,
  truncateDriveContent,
  isDriveArchiveIntent,
} from './driveArchive';

test('isDisallowedDriveMimeType strictly blocks image/* and video/* MIME types', () => {
  assert.equal(isDisallowedDriveMimeType('image/jpeg'), true);
  assert.equal(isDisallowedDriveMimeType('video/mp4'), true);
  assert.equal(isDisallowedDriveMimeType('application/json'), false);
});

test('escapeDriveQueryValue escapes single quotes and backslashes', () => {
  assert.equal(escapeDriveQueryValue("abi's\\file"), "abi\\'s\\\\file");
});

test('sanitizeDriveId accepts valid Drive IDs and rejects traversal', () => {
  assert.equal(sanitizeDriveId('1Aox5TbKronosIndexRoot_2026'), '1Aox5TbKronosIndexRoot_2026');
  assert.equal(sanitizeDriveId('../etc/passwd'), null);
});

test('buildDriveSearchQuery excludes images and videos', () => {
  const q = buildDriveSearchQuery('kronos router');
  assert.match(q, /not mimeType contains 'image\/'/);
  assert.match(q, /not mimeType contains 'video\/'/);
});

test('getDriveExportUrlsForMimeType returns Workspace export URLs and media fallback', () => {
  const docUrls = getDriveExportUrlsForMimeType('file_1234', 'application/vnd.google-apps.document');
  assert.match(docUrls[0], /mimeType=text\/markdown/);
  const rawUrls = getDriveExportUrlsForMimeType('file_1234', 'text/typescript');
  assert.match(rawUrls[0], /\?alt=media&supportsAllDrives=true/);
});

test('truncateDriveContent and isDriveArchiveIntent behave accurately', () => {
  assert.equal(truncateDriveContent('hello', 10), 'hello');
  assert.equal(isDriveArchiveIntent('Find my old code in Google Drive'), true);
});
