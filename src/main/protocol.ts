import { protocol } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { PathGuard } from './security/pathGuard';

export const THUMB_PROTOCOL_SCHEME = 'media-thumb';

const ALLOWED_IMAGE_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

export function registerThumbSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: THUMB_PROTOCOL_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
      },
    },
  ]);
}

export function registerThumbProtocolHandler(
  thumbnailsDir: string,
  artworkDir?: string
): void {
  const resolvedThumbDir = path.resolve(thumbnailsDir);
  fs.mkdirSync(resolvedThumbDir, { recursive: true });

  const resolvedArtDir = artworkDir ? path.resolve(artworkDir) : null;
  if (resolvedArtDir) {
    fs.mkdirSync(resolvedArtDir, { recursive: true });
  }

  protocol.handle(THUMB_PROTOCOL_SCHEME, async (request) => {
    try {
      const parsed = new URL(request.url);
      let baseDir: string | null = null;
      if (parsed.hostname === 'thumb') {
        baseDir = resolvedThumbDir;
      } else if (parsed.hostname === 'art' && resolvedArtDir) {
        baseDir = resolvedArtDir;
      } else {
        return new Response('Not Found', { status: 404 });
      }

      const rawName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
      const ext = path.extname(rawName).toLowerCase();
      const mime = ALLOWED_IMAGE_MIME[ext];
      if (
        !rawName ||
        rawName.includes('/') ||
        rawName.includes('\\') ||
        path.basename(rawName) !== rawName ||
        !mime
      ) {
        return new Response('Forbidden', { status: 403 });
      }

      const candidatePath = PathGuard.assertInsideRoot(
        path.join(baseDir, rawName),
        baseDir,
        'cached media image'
      );

      if (!fs.existsSync(candidatePath)) {
        return new Response('Not Found', { status: 404 });
      }

      const bytes = await fs.promises.readFile(candidatePath);
      return new Response(bytes, {
        status: 200,
        headers: {
          'Content-Type': mime,
          'Content-Length': String(bytes.byteLength),
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      });
    } catch {
      return new Response('Bad Request', { status: 400 });
    }
  });
}
