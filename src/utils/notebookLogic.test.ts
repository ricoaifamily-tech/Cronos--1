import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CONFIG,
  createInitialMeshState,
  selectFailoverNode,
  createStarterCells,
  addCellAfter,
  moveCellByDelta,
  removeCell,
  cycleCellRuntime,
  tokenizeCodeLine,
} from './notebookLogic';

test('starter cells, failover, CRUD, runtime cycling, and tokenization', () => {
  const cells = createStarterCells();
  assert.equal(cells.length, 2);

  const mesh = createInitialMeshState();
  mesh['ORACLE-02'].status = 'online';
  assert.equal(selectFailoverNode('COLAB-GPU', mesh), 'ORACLE-02');

  const added = addCellAfter(cells, 'markdown', cells[0].id, 'cell-new');
  assert.equal(added.length, 3);
  assert.equal(moveCellByDelta(added, 'cell-new', 'up')[0].id, 'cell-new');
  assert.equal(removeCell(added, 'cell-new').length, 2);
  assert.equal(cycleCellRuntime('PYTHON'), 'BASH');
  assert.equal(tokenizeCodeLine('import os # comment')[0].kind, 'keyword');
  assert.equal(DEFAULT_CONFIG.masterApiKey, 'RHS_AOX_SECRET_2026');
});
