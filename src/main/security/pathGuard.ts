import fs from 'node:fs';
import path from 'node:path';

/**
 * Enforces strict filesystem containment within a configured root directory.
 * Prevents path traversal (..), sibling prefix spoofing (E:\Media2 vs E:\Media),
 * and symlink/junction escapes outside the root.
 */
export class PathGuard {
  static normalizeForCompare(targetPath: string): string {
    const resolved = path.resolve(targetPath);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  }

  static resolveCanonical(targetPath: string): string {
    const resolved = path.resolve(targetPath);
    try {
      return fs.realpathSync.native(resolved);
    } catch {
      return resolved;
    }
  }

  static isInsideRoot(targetPath: string, rootPath: string): boolean {
    if (!targetPath || !rootPath) {
      return false;
    }
    const canonicalRoot = PathGuard.resolveCanonical(rootPath);
    const canonicalTarget = PathGuard.resolveCanonical(targetPath);

    const normRoot = PathGuard.normalizeForCompare(canonicalRoot).replace(/[\\/]+$/, '');
    const normTarget = PathGuard.normalizeForCompare(canonicalTarget).replace(/[\\/]+$/, '');

    if (normTarget === normRoot) {
      return true;
    }

    const prefix = normRoot + path.sep;
    return normTarget.startsWith(prefix);
  }

  static assertInsideRoot(targetPath: string, rootPath: string, label = 'path'): string {
    const canonical = PathGuard.resolveCanonical(targetPath);
    if (!PathGuard.isInsideRoot(canonical, rootPath)) {
      throw new Error(
        `Access denied: ${label} "${targetPath}" is outside allowed directory "${rootPath}".`
      );
    }
    return canonical;
  }
}
