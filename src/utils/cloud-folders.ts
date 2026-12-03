import os from 'os';
import path from 'path';
import fs from 'fs/promises';

/**
 * The macOS folders whose files may live only in the cloud: File Provider
 * storage (Google Drive, Dropbox, OneDrive... in ~/Library/CloudStorage) and
 * iCloud Drive (~/Library/Mobile Documents). Reading a file there that isn't
 * downloaded, or even stat'ing an entry below a folder that isn't, makes the
 * system fetch it first: a search that walks them can stall for as long as the
 * downloads take. Each is listed under the home folder and under the data
 * volume's own path (/System/Volumes/Data), which a walk from "/" also reaches.
 */
function cloudFolderCandidates(home: string): string[] {
  const homes = [home, path.join('/System/Volumes/Data', home)];
  return homes.flatMap(base => [
    path.join(base, 'Library', 'CloudStorage'),
    path.join(base, 'Library', 'Mobile Documents'),
  ]);
}

/** APFS is case-insensitive by default: paths are compared without case */
const comparable = (text: string): string => text.toLowerCase();

/** Whether `child` is strictly below `parent` (both absolute) */
function isStrictlyBelow(parent: string, child: string): boolean {
  const relative = path.relative(comparable(parent), comparable(child));
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * The cloud folders a search of `root` would walk into: those that exist and
 * are strictly below it. None when the search starts in or below a cloud
 * folder (searching there is what was asked), or off macOS.
 */
export async function cloudFoldersBelow(root: string, home: string = os.homedir(), platform: NodeJS.Platform = process.platform): Promise<string[]> {
  if (platform !== 'darwin') return [];
  const candidates = cloudFolderCandidates(home);
  const insideCloudFolder = candidates.some(folder =>
    comparable(path.resolve(folder)) === comparable(path.resolve(root)) || isStrictlyBelow(folder, root));
  if (insideCloudFolder) return [];
  const below = candidates.filter(folder => isStrictlyBelow(root, folder));
  const existing = await Promise.all(below.map(async folder => {
    try {
      return (await fs.lstat(folder)).isDirectory() ? folder : undefined;
    } catch {
      return undefined;
    }
  }));
  return existing.filter((folder): folder is string => folder !== undefined);
}

/** A cloud folder's path below `root`, as ripgrep's anchored globs match it (relative to the search root) */
export function relativeToRoot(root: string, folder: string): string {
  return path.relative(comparable(root), comparable(folder)).split(path.sep).join('/');
}

/** Whether a folder a walk reaches is one of `skipped` (as cloudFoldersBelow lists them) */
export function isSkippedFolder(fullPath: string, skipped: readonly string[]): boolean {
  const candidate = comparable(path.resolve(fullPath));
  return skipped.some(folder => comparable(folder) === candidate);
}
