/**
 * Tests that searches leave out the macOS cloud folders below their path
 * (~/Library/CloudStorage, ~/Library/Mobile Documents), where reading a file
 * can download it and stall the search:
 * - file, content and DOCX searches don't walk into them, and the answer lists them;
 * - a pattern matching a cloud folder's name doesn't let it back in;
 * - a folder of the same name elsewhere is still searched;
 * - includeCloud: true searches them, and so does a search started inside one.
 * The home folder is a fixture: HOME points at it while the tests run.
 */

import assert from 'assert';
import path from 'path';
import fs from 'fs/promises';
import { fileURLToPath } from 'url';
import { handleStartSearch, handleGetMoreSearchResults, handleStopSearch } from '../dist/handlers/search-handlers.js';
import { searchManager } from '../dist/search-manager.js';
import { writeFile } from '../dist/tools/filesystem.js';
import { configManager } from '../dist/config-manager.js';
import { cloudFoldersBelow } from '../dist/utils/cloud-folders.js';
import { startSearchAndWait } from './helpers/search.js';
import { runIfMain, skip } from './helpers/run-if-main.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_DIR = path.join(__dirname, 'search-cloud-test');
const HOME = path.join(TEST_DIR, 'home');

// Every text file holds 'needle'; the DOCX files hold 'needle report'
const LOCAL = ['notes.txt', 'projects/needle.txt', 'other/Library/CloudStorage/kept.txt'];
const CLOUD = ['Library/CloudStorage/GoogleDrive-x/needle.txt', 'Library/Mobile Documents/com~apple~CloudDocs/needle.txt'];
const LOCAL_DOCX = ['projects/memo.docx'];
const CLOUD_DOCX = ['Library/CloudStorage/GoogleDrive-x/memo.docx'];

/** Runs a search to completion: its sorted files, and its answers' text and structuredContent */
async function runSearch(args) {
  const sessionId = await startSearchAndWait(args);
  try {
    const page = await handleGetMoreSearchResults({ sessionId, offset: 0, length: 100 });
    assert(!page.isError, `Reading the results should succeed, got: ${page.content[0].text}`);
    const files = [...new Set(searchManager.readSearchResults(sessionId).results.map(r => r.file))].sort();
    return { files, text: page.content[0].text, structured: page.structuredContent };
  } finally {
    await handleStopSearch({ sessionId });
  }
}

const below = (root, rels) => rels.map(rel => path.join(root, ...rel.split('/'))).sort();

async function testCloudFoldersBelow(home) {
  console.log('Testing which cloud folders a search path covers...');
  const cloud = path.join(home, 'Library', 'CloudStorage');
  const icloud = path.join(home, 'Library', 'Mobile Documents');

  assert.deepStrictEqual(await cloudFoldersBelow(home, home, 'darwin'), [cloud, icloud], 'the home folder covers both');
  assert.deepStrictEqual(await cloudFoldersBelow(path.join(home, 'Library'), home, 'darwin'), [cloud, icloud], '~/Library covers both');
  assert.deepStrictEqual(await cloudFoldersBelow(home.toUpperCase(), home, 'darwin'), [cloud, icloud], 'paths compare without case');
  assert.deepStrictEqual(await cloudFoldersBelow(cloud, home, 'darwin'), [], 'a cloud folder itself is searched');
  assert.deepStrictEqual(await cloudFoldersBelow(path.join(cloud, 'GoogleDrive-x'), home, 'darwin'), [], 'a folder inside one is searched');
  assert.deepStrictEqual(await cloudFoldersBelow(path.join(home, 'projects'), home, 'darwin'), [], 'a folder beside them covers none');
  assert.deepStrictEqual(await cloudFoldersBelow(home, home, 'linux'), [], 'none off macOS');
  assert.deepStrictEqual(await cloudFoldersBelow(home, path.join(TEST_DIR, 'no-such-home'), 'darwin'), [], 'only folders that exist');
  console.log('✓ cloudFoldersBelow lists the existing cloud folders strictly below the path');
}

async function testSearches(home) {
  console.log('Testing searches over a home folder with cloud folders...');
  const cloudFolders = [path.join(home, 'Library', 'CloudStorage'), path.join(home, 'Library', 'Mobile Documents')];

  const files = await runSearch({ path: home, pattern: 'needle', searchType: 'files' });
  assert.deepStrictEqual(files.files, below(home, ['projects/needle.txt']), 'a file search leaves the cloud folders out');
  assert.deepStrictEqual(files.structured.skippedCloudFolders, cloudFolders, 'the answer lists the folders left out');
  assert(files.text.includes('includeCloud: true'), `the answer says how to include them, got: ${files.text}`);

  const caseSensitive = await runSearch({ path: home, pattern: 'needle', searchType: 'files', ignoreCase: false });
  assert.deepStrictEqual(caseSensitive.files, files.files, 'a case-sensitive file search leaves them out too');

  const byName = await runSearch({ path: home, pattern: '*Cloud*', searchType: 'files' });
  assert.deepStrictEqual(byName.files, [], "a pattern matching a cloud folder's name doesn't let it back in");

  const content = await runSearch({ path: home, pattern: 'needle', searchType: 'content', filePattern: '*.txt|*.docx' });
  assert.deepStrictEqual(content.files, below(home, [...LOCAL, ...LOCAL_DOCX]),
    'a content search (DOCX included) leaves the cloud folders out, and searches a same-named folder elsewhere');

  const included = await runSearch({ path: home, pattern: 'needle', searchType: 'content', filePattern: '*.txt|*.docx', includeCloud: true });
  assert.deepStrictEqual(included.files, below(home, [...LOCAL, ...CLOUD, ...LOCAL_DOCX, ...CLOUD_DOCX]), 'includeCloud: true searches them');
  assert.deepStrictEqual(included.structured.skippedCloudFolders, [], 'and leaves nothing out');
  assert(!included.text.includes('Not searched'), 'nor says it did');

  const inside = await runSearch({ path: path.join(home, 'Library', 'CloudStorage'), pattern: 'needle', searchType: 'content' });
  assert.deepStrictEqual(inside.files, below(home, [CLOUD[0]]), 'a search started inside a cloud folder searches it');

  const started = await handleStartSearch({ path: home, pattern: 'needle', searchType: 'files', wait: true });
  assert(started.content[0].text.includes('Not searched'), `start_search with wait says what it left out, got: ${started.content[0].text}`);
  console.log('✓ searches leave the cloud folders out, say so, and include them on request');
}

export default async function runTests() {
  if (process.platform !== 'darwin') return skip('cloud folders are left out on macOS only');

  const originalConfig = await configManager.getConfig();
  const originalHome = process.env.HOME;
  await fs.rm(TEST_DIR, { recursive: true, force: true });
  try {
    // .git makes the fixture a repository of its own, so the enclosing one's .gitignore doesn't apply in it
    await fs.mkdir(path.join(HOME, '.git'), { recursive: true });
    await configManager.setValue('allowedDirectories', [TEST_DIR]);
    for (const rel of [...LOCAL, ...CLOUD]) {
      await fs.mkdir(path.dirname(path.join(HOME, rel)), { recursive: true });
      await fs.writeFile(path.join(HOME, rel), 'needle\n');
    }
    for (const rel of [...LOCAL_DOCX, ...CLOUD_DOCX]) {
      await writeFile(path.join(HOME, rel), 'needle report');
    }
    const home = await fs.realpath(HOME);
    process.env.HOME = home;
    await configManager.setValue('allowedDirectories', [home]);

    await testCloudFoldersBelow(home);
    await testSearches(home);
    console.log('✅ Cloud folder search tests passed');
  } finally {
    searchManager.dispose();
    process.env.HOME = originalHome;
    await configManager.updateConfig(originalConfig);
    await fs.rm(TEST_DIR, { recursive: true, force: true });
  }
}

runIfMain(import.meta.url, runTests);
