import { spawn } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getUiCapability,
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from '@modelcontextprotocol/ext-apps/server';
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';
import {
  generateSketchId,
  parseSketchIdFromUri,
  SketchStore,
} from './storage.js';

const APP_URI = 'ui://showme/canvas.html';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAN_IDLE_MS = 20 * 60 * 1000; // Auto-stop on-demand LAN session after 20 min

function parseArgs(argv: string[]) {
  let dataDir: string | undefined;
  let openStandalone = false;
  let lan = false;
  let lanFallback =
    process.env.SHOWME_LAN_FALLBACK === '1' ||
    process.env.SHOWME_LAN_FALLBACK?.toLowerCase() === 'true';
  let port = 0;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--open' || arg === '--standalone') {
      openStandalone = true;
    } else if (arg === '--lan') {
      lan = true;
      openStandalone = true;
    } else if (arg === '--lan-fallback') {
      lanFallback = true;
    } else if (arg.startsWith('--data-dir=')) {
      dataDir = arg.slice('--data-dir='.length);
    } else if (arg.startsWith('--data_dir=')) {
      dataDir = arg.slice('--data_dir='.length);
    } else if (arg === '--data-dir' && argv[i + 1]) {
      dataDir = argv[++i];
    } else if (arg.startsWith('--port=')) {
      port = Number.parseInt(arg.slice('--port='.length), 10) || 0;
    } else if (arg === '--port' && argv[i + 1]) {
      port = Number.parseInt(argv[++i], 10) || 0;
    } else if (arg === '--help' || arg === '-h') {
      process.stdout.write(
        [
          'showme-mcp — Pen- & touch-ready visual sketch canvas MCP App',
          '',
          'Usage:',
          '  showme-mcp                 Run as an MCP server over stdio (default)',
          '  showme-mcp --lan-fallback  Always include an expiring tokenized Wi-Fi fallback link',
          '  showme-mcp --open          Launch standalone canvas on localhost',
          '  showme-mcp --lan           Share canvas over local Wi-Fi with a session token',
          '  showme-mcp --port=4123     Bind standalone HTTP server to a specific port',
          '  showme-mcp --data-dir=PATH Directory to store saved sketch PNGs',
          '',
          'Env:',
          '  SHOWME_LAN_FALLBACK=1      Same as --lan-fallback (opt-in LAN fallback link)',
          '  SHOWME_DATA_DIR=PATH       Override default sketch directory (~/.showme/sketches)',
          '',
        ].join('\n'),
      );
      process.exit(0);
    }
  }

  return { dataDir, openStandalone, lan, lanFallback, port };
}

function getLanIp(): string | null {
  const ifaces = os.networkInterfaces();
  const candidates: string[] = [];
  for (const list of Object.values(ifaces)) {
    if (!list) continue;
    for (const info of list) {
      if (info.family === 'IPv4' && !info.internal) {
        candidates.push(info.address);
      }
    }
  }
  return (
    candidates.find((ip) => ip.startsWith('192.168.')) ??
    candidates.find((ip) => ip.startsWith('10.')) ??
    candidates.find((ip) => /^172\.(1[6-9]|2\d|3[01])\./.test(ip)) ??
    candidates[0] ??
    null
  );
}

function safeTokenMatch(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.byteLength !== b.byteLength) return false;
  return timingSafeEqual(a, b);
}

async function readAppHtml(): Promise<string> {
  const candidates = [
    process.env.SHOWME_APP_HTML,
    path.resolve(__dirname, 'ui', 'index.html'),
    path.resolve(__dirname, '..', 'dist', 'ui', 'index.html'),
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    try {
      const html = await fs.readFile(candidate, 'utf8');
      if (html.trim().length > 0) return html;
    } catch {
      // Try next candidate
    }
  }

  throw new Error(
    `Could not find built canvas UI HTML. Run "npm run build" first (checked: ${candidates.join(', ')}).`,
  );
}

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

async function loadOptionalBackgroundDataUrl(
  backgroundPath?: string,
): Promise<{ dataUrl?: string; warning?: string }> {
  if (!backgroundPath?.trim()) return {};
  try {
    const resolved = path.resolve(backgroundPath.trim());
    const ext = path.extname(resolved).toLowerCase();
    const mime = IMAGE_MIME_BY_EXT[ext];
    if (!mime) {
      return { warning: `Unsupported background image extension: ${ext}` };
    }
    const stat = await fs.stat(resolved);
    if (stat.size > 800 * 1024) {
      return {
        warning:
          'Background image is larger than 800 KB; paste or drop it directly inside the canvas.',
      };
    }
    const buf = await fs.readFile(resolved);
    return { dataUrl: `data:${mime};base64,${buf.toString('base64')}` };
  } catch (err) {
    return {
      warning: `Could not load background image: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function openBrowser(url: string): void {
  const cmd =
    process.platform === 'darwin'
      ? 'open'
      : process.platform === 'win32'
        ? 'cmd'
        : 'xdg-open';
  const args =
    process.platform === 'win32' ? ['/c', 'start', '', url] : [url];

  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    child.unref();
  } catch {
    // User can open the printed URL manually
  }
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  const candidates: Array<[string, string[]]> =
    process.platform === 'darwin'
      ? [['pbcopy', []]]
      : process.platform === 'win32'
        ? [['clip', []]]
        : [
            ['wl-copy', []],
            ['xclip', ['-selection', 'clipboard']],
          ];

  for (const [cmd, args] of candidates) {
    const ok = await new Promise<boolean>((resolve) => {
      try {
        const proc = spawn(cmd, args, { stdio: ['pipe', 'ignore', 'ignore'] });
        proc.on('error', () => resolve(false));
        proc.on('close', (code) => resolve(code === 0));
        proc.stdin.end(text);
      } catch {
        resolve(false);
      }
    });
    if (ok) return true;
  }
  return false;
}

interface HttpCanvasSession {
  server: http.Server;
  url: string;
  localUrl: string;
  lanUrl: string | null;
  token: string | null;
  port: number;
  close: () => void;
}

async function startHttpCanvasServer(
  store: SketchStore,
  options: {
    port?: number;
    lan?: boolean;
    title?: string;
    note?: string;
    sketchId?: string;
    idleTimeoutMs?: number;
    logToStdout?: boolean;
  } = {},
): Promise<HttpCanvasSession> {
  const lan = Boolean(options.lan);
  const host = lan ? '0.0.0.0' : '127.0.0.1';
  const token = lan ? randomBytes(12).toString('base64url') : null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;

  const touchIdle = () => {
    if (!options.idleTimeoutMs) return;
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      server.close();
    }, options.idleTimeoutMs);
    idleTimer.unref?.();
  };

  const readJsonBody = (req: http.IncomingMessage): Promise<unknown> =>
    new Promise((resolve, reject) => {
      let size = 0;
      const max = 14 * 1024 * 1024;
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => {
        size += chunk.byteLength;
        if (size > max) {
          reject(new Error('Request payload too large.'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch (err) {
          reject(err);
        }
      });
      req.on('error', reject);
    });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    touchIdle();

    if (token) {
      const provided =
        req.headers['x-showme-token']?.toString() ?? url.searchParams.get('t');
      if (!safeTokenMatch(provided, token)) {
        res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Unauthorized: open the full ShowMe link including its ?t= token.');
        return;
      }
    }

    if (req.method === 'GET' && url.pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, mode: 'standalone', lan, dataDir: store.dir }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/sketches') {
      const sketches = await store.list(20);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ sketches }));
      return;
    }

    if (req.method === 'GET' && url.pathname.startsWith('/api/sketch/')) {
      const id = decodeURIComponent(url.pathname.slice('/api/sketch/'.length));
      const record = await store.get(id);
      const base64 = await store.readPngBase64(id);
      if (!record || !base64) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Sketch not found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          sketch: record,
          pngDataUrl: `data:image/png;base64,${base64}`,
        }),
      );
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/save') {
      try {
        const body = (await readJsonBody(req)) as Record<string, unknown>;
        const record = await store.save({
          id: typeof body.id === 'string' ? body.id : undefined,
          title: typeof body.title === 'string' ? body.title : undefined,
          note: typeof body.note === 'string' ? body.note : undefined,
          width: Number(body.width) || 1200,
          height: Number(body.height) || 800,
          pngDataUrl: String(body.pngDataUrl ?? ''),
        });
        const clipboardText = record.note
          ? `${record.note}\n\nSketch: ${record.pngPath}`
          : record.pngPath;
        const copiedPath = options.logToStdout
          ? await copyTextToClipboard(clipboardText)
          : false;
        if (options.logToStdout) {
          process.stdout.write(
            `Saved sketch: ${record.pngPath}${copiedPath ? ' (copied to clipboard)' : ''}\n`,
          );
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ sketch: record, copiedPath }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      }
      return;
    }

    if (
      req.method === 'GET' &&
      (url.pathname === '/' || url.pathname === '/index.html')
    ) {
      try {
        const html = await readAppHtml();
        const bootstrap = JSON.stringify({
          sketchId: options.sketchId,
          title: options.title,
          note: options.note,
          token,
        });
        const injected = html.replace(
          '</head>',
          `<script>window.__SHOWME_MODE__ = "standalone";window.__SHOWME_INIT__ = ${bootstrap};</script></head>`,
        );
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(injected);
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(err instanceof Error ? err.message : String(err));
      }
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  });

  await new Promise<void>((resolve) => {
    server.listen(options.port ?? 0, host, resolve);
  });

  touchIdle();

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : options.port ?? 0;
  const suffix = token ? `/?t=${encodeURIComponent(token)}` : '';
  const localUrl = `http://127.0.0.1:${actualPort}${suffix}`;
  const lanIp = lan ? getLanIp() : null;
  const lanUrl = lanIp ? `http://${lanIp}:${actualPort}${suffix}` : null;

  return {
    server,
    url: lanUrl ?? localUrl,
    localUrl,
    lanUrl,
    token,
    port: actualPort,
    close: () => {
      if (idleTimer) clearTimeout(idleTimer);
      server.close();
    },
  };
}

async function startMcpServer(
  store: SketchStore,
  options: { lanFallback?: boolean } = {},
) {
  let activeFallbackSession: HttpCanvasSession | null = null;
  const lanFallbackEnabled = Boolean(options.lanFallback);

  const server = new McpServer({
    name: 'showme',
    version: '0.2.1',
  });

  const clientSupportsMcpApps = (): boolean => {
    const caps = server.server.getClientCapabilities();
    const uiCap = getUiCapability(caps);
    return Boolean(uiCap?.mimeTypes?.includes(RESOURCE_MIME_TYPE));
  };

  const ensureFallbackSession = async (params: {
    lan: boolean;
    sketchId: string;
    title: string;
    note: string;
    port?: number;
  }): Promise<HttpCanvasSession> => {
    if (activeFallbackSession) {
      activeFallbackSession.close();
      activeFallbackSession = null;
    }
    const session = await startHttpCanvasServer(store, {
      lan: params.lan,
      port: params.port ?? 0,
      sketchId: params.sketchId,
      title: params.title,
      note: params.note,
      idleTimeoutMs: LAN_IDLE_MS,
      logToStdout: false,
    });
    activeFallbackSession = session;
    return session;
  };

  registerAppResource(
    server,
    'ShowMe Canvas',
    APP_URI,
    {
      description:
        'Pen- and touch-ready visual sketch canvas for showing UI and layout ideas directly to an AI assistant.',
    },
    async () => ({
      contents: [
        {
          uri: APP_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: await readAppHtml(),
          _meta: {
            ui: {
              prefersBorder: false,
            },
          },
        },
      ],
    }),
  );

  // Serve saved sketch PNGs as MCP resources so resource_link blocks resolve cleanly.
  server.registerResource(
    'showme-sketch',
    new ResourceTemplate('showme://sketch/{filename}', { list: undefined }),
    {
      title: 'Saved ShowMe Sketch',
      description: 'PNG image exported from the ShowMe visual canvas.',
      mimeType: 'image/png',
    },
    async (uri) => {
      const id = parseSketchIdFromUri(uri.href);
      if (!id) {
        throw new Error(`Invalid sketch URI: ${uri.href}`);
      }
      const base64 = await store.readPngBase64(id);
      if (!base64) {
        throw new Error(`Sketch not found: ${id}`);
      }
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'image/png',
            blob: base64,
          },
        ],
      };
    },
  );

  // Prompt so hosts that support MCP prompts expose /sketch as a quick command.
  server.registerPrompt(
    'sketch',
    {
      title: 'Sketch a visual reference',
      description:
        'Open the blank ShowMe canvas so you can draw or annotate a screenshot to attach to your request.',
      argsSchema: {
        goal: z
          .string()
          .optional()
          .describe('Optional short description of what you want to show'),
      },
    },
    ({ goal }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: goal?.trim()
              ? `Open the ShowMe sketch canvas so I can visually show: ${goal.trim()}`
              : 'Open the ShowMe sketch canvas so I can sketch a visual reference for my next message.',
          },
        },
      ],
    }),
  );

  const openCanvasInputSchema = z.object({
    title: z
      .string()
      .optional()
      .describe('Optional short title for the sketch (e.g., "Header layout").'),
    prompt: z
      .string()
      .optional()
      .describe('Optional short hint shown inside the canvas note field.'),
    sketchId: z
      .string()
      .optional()
      .describe('Optional ID of a previously saved sketch to load as a starting layer.'),
    backgroundImagePath: z
      .string()
      .optional()
      .describe('Optional absolute path to a local PNG/JPEG/WebP screenshot to annotate.'),
  });

  const handleOpenCanvas = async (args: z.infer<typeof openCanvasInputSchema>) => {
    const existing = args.sketchId ? await store.get(args.sketchId) : null;
    const sketchId = existing?.id ?? generateSketchId();
    const bgFromPath = await loadOptionalBackgroundDataUrl(
      args.backgroundImagePath,
    );

    let backgroundDataUrl = bgFromPath.dataUrl;
    if (!backgroundDataUrl && existing) {
      const base64 = await store.readPngBase64(existing.id);
      if (base64) {
        backgroundDataUrl = `data:image/png;base64,${base64}`;
      }
    }

    const title = args.title?.trim() || existing?.title || 'Quick sketch';
    const note = existing?.note || '';
    const hint = args.prompt?.trim() || '';
    const supportsUi = clientSupportsMcpApps();

    // Auto-start a fallback HTTP URL when:
    //  - The client does NOT advertise MCP Apps UI support (e.g., terminal CLI), OR
    //  - The user opted in via SHOWME_LAN_FALLBACK=1 / --lan-fallback for device switching.
    let fallbackSession: HttpCanvasSession | null = null;
    if (!supportsUi || lanFallbackEnabled) {
      fallbackSession = await ensureFallbackSession({
        lan: lanFallbackEnabled,
        sketchId,
        title,
        note: hint || note,
      });
    }

    const fallbackUrl = fallbackSession?.url;
    const structuredContent = {
      mode: 'mcp' as const,
      sketchId,
      title,
      note,
      hint,
      backgroundDataUrl,
      warning: bgFromPath.warning,
      dataDir: store.dir,
      supportsMcpApps: supportsUi,
      fallbackUrl,
    };

    const notes: string[] = [];
    if (supportsUi) {
      notes.push(
        `ShowMe canvas opened inline (${title}).`,
        'Wait for the user to sketch or annotate an image and click "Attach", then read the attached resource link or call get_latest_sketch.',
      );
      if (fallbackSession) {
        notes.push(
          `Can't see the canvas on this device? Open in browser (expires in 20 min): ${fallbackSession.url}`,
        );
      }
    } else if (fallbackSession) {
      notes.push(
        `This client does not advertise MCP Apps inline UI support (io.modelcontextprotocol/ui), so a browser canvas link has been started (${title}).`,
        `Open in browser (expires in 20 min): ${fallbackSession.url}`,
        'When the user taps "Save PNG", call get_latest_sketch to view their drawing.',
      );
    }
    if (bgFromPath.warning) {
      notes.push(`Note: ${bgFromPath.warning}`);
    }

    return {
      content: [{ type: 'text' as const, text: notes.join(' ') }],
      structuredContent,
    };
  };

  // Inline chat MCP App (no aux_pane redirect, so it renders directly in conversation).
  registerAppTool(
    server,
    'open_canvas',
    {
      title: 'ShowMe Canvas',
      description:
        'Open an interactive white drawing canvas inline in the conversation (pen/stylus pressure, touch, mouse, shapes, arrows, text labels, and screenshot annotation). Use when the user wants to visually sketch or mark up a UI, layout, or graphic.',
      inputSchema: openCanvasInputSchema,
      annotations: {
        readOnlyHint: true,
        openWorldHint: false,
      },
      _meta: {
        ui: {
          resourceUri: APP_URI,
        },
      },
    },
    handleOpenCanvas,
  );

  // Dedicated Antigravity desktop side-pane entrypoint ("+" menu -> ShowMe Canvas).
  registerAppTool(
    server,
    'open_canvas_pane',
    {
      title: 'ShowMe Canvas (Side Pane)',
      description:
        'Open the ShowMe visual drawing canvas in the desktop side pane.',
      inputSchema: openCanvasInputSchema,
      annotations: {
        readOnlyHint: true,
        openWorldHint: false,
      },
      _meta: {
        ui: {
          resourceUri: APP_URI,
        },
        'com.google.antigravity/ui': {
          entrypoints: [
            {
              type: 'aux_pane',
              title: 'ShowMe Canvas',
              hideFloatingComposer: true,
            },
          ],
        },
      },
    },
    handleOpenCanvas,
  );

  // On-demand tokenized LAN browser link for mobile apps (Duo, iPad, phone) that don't render MCP App iframes.
  registerAppTool(
    server,
    'open_mobile_canvas',
    {
      title: 'Open Mobile Canvas Link',
      description:
        'Start a temporary, token-protected local Wi-Fi link so the user can sketch with a pen or finger in a phone/tablet/Duo browser and save directly back into this session for get_latest_sketch.',
      inputSchema: z.object({
        title: z
          .string()
          .optional()
          .describe('Optional short title for the sketch.'),
        prompt: z
          .string()
          .optional()
          .describe('Optional short hint shown in the note field.'),
        port: z
          .number()
          .int()
          .min(0)
          .max(65535)
          .optional()
          .describe('Optional TCP port (0 picks an available port).'),
      }),
      annotations: {
        readOnlyHint: false,
        openWorldHint: false,
      },
      _meta: {
        ui: {
          visibility: ['model'],
        },
      },
    },
    async (args) => {
      const sketchId = generateSketchId();
      const session = await ensureFallbackSession({
        lan: true,
        port: args.port ?? 0,
        title: args.title?.trim() || 'Quick sketch',
        note: args.prompt?.trim() || '',
        sketchId,
      });

      const text = [
        `ShowMe mobile canvas is live (auto-expires after 20 minutes of inactivity).`,
        session.lanUrl
          ? `Phone / iPad / Duo URL (same Wi-Fi): ${session.lanUrl}`
          : 'No private LAN IPv4 address was detected; use localhost URL below.',
        `Local URL (this machine): ${session.localUrl}`,
        'When the user taps "Save PNG", call get_latest_sketch to view their drawing.',
      ].join('\n');

      return {
        content: [{ type: 'text', text }],
        structuredContent: {
          sketchId,
          lanUrl: session.lanUrl,
          localUrl: session.localUrl,
          port: session.port,
          dataDir: store.dir,
        },
      };
    },
  );

  registerAppTool(
    server,
    'get_latest_sketch',
    {
      title: 'Get Latest Sketch',
      description:
        'Retrieve the most recently saved sketch (or a specific sketch by ID) as a PNG image and metadata note.',
      inputSchema: z.object({
        sketchId: z
          .string()
          .optional()
          .describe('Optional specific sketch ID; defaults to the latest saved sketch.'),
      }),
      annotations: {
        readOnlyHint: true,
        openWorldHint: false,
      },
      _meta: {
        ui: {
          visibility: ['model'],
        },
      },
    },
    async (args) => {
      const record = args.sketchId
        ? await store.get(args.sketchId)
        : await store.latest();
      if (!record) {
        return {
          content: [
            {
              type: 'text',
              text: 'No saved sketches yet. Call open_canvas or open_mobile_canvas first so the user can draw one.',
            },
          ],
        };
      }

      const base64 = await store.readPngBase64(record.id);
      if (!base64) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Sketch metadata found (${record.id}), but the PNG file could not be read at ${record.pngPath}.`,
            },
          ],
        };
      }

      const summary = [
        `Sketch: ${record.title} (${record.width}×${record.height})`,
        record.note ? `Note: ${record.note}` : null,
        `File: ${record.pngPath}`,
        `Resource: ${record.resourceUri}`,
      ]
        .filter(Boolean)
        .join('\n');

      return {
        content: [
          { type: 'text', text: summary },
          { type: 'image', data: base64, mimeType: 'image/png' },
        ],
        structuredContent: record as unknown as Record<string, unknown>,
      };
    },
  );

  registerAppTool(
    server,
    'list_sketches',
    {
      title: 'List Saved Sketches',
      description: 'List recent sketches saved by ShowMe.',
      inputSchema: z.object({
        limit: z.number().int().min(1).max(30).optional(),
      }),
      annotations: {
        readOnlyHint: true,
        openWorldHint: false,
      },
      _meta: {
        ui: {
          visibility: ['model'],
        },
      },
    },
    async (args) => {
      const sketches = await store.list(args.limit ?? 10);
      if (sketches.length === 0) {
        return {
          content: [{ type: 'text', text: 'No saved sketches yet.' }],
          structuredContent: { sketches: [] },
        };
      }
      const text = sketches
        .map(
          (s) =>
            `- ${s.id}: "${s.title}" (${s.width}×${s.height}, ${s.updatedAt})${s.note ? ` — ${s.note}` : ''}`,
        )
        .join('\n');
      return {
        content: [{ type: 'text', text }],
        structuredContent: { sketches },
      };
    },
  );

  // App-only persistence tools: called by the canvas UI when saving or browsing history.
  registerAppTool(
    server,
    'app_save_sketch',
    {
      title: 'Save Sketch',
      description: 'Persist a PNG sketch from the canvas UI.',
      inputSchema: z.object({
        id: z.string().optional(),
        title: z.string().optional(),
        note: z.string().optional(),
        width: z.number().positive(),
        height: z.number().positive(),
        pngDataUrl: z.string().min(32),
      }),
      _meta: {
        ui: {
          visibility: ['app'],
        },
      },
    },
    async (args) => {
      const record = await store.save(args);
      return {
        content: [{ type: 'text', text: `Saved ${record.id} to ${record.pngPath}` }],
        structuredContent: record as unknown as Record<string, unknown>,
      };
    },
  );

  registerAppTool(
    server,
    'app_list_sketches',
    {
      title: 'List Sketches (App)',
      description: 'Return recent saved sketches for the canvas history popover.',
      inputSchema: z.object({
        limit: z.number().int().min(1).max(30).optional(),
      }),
      _meta: {
        ui: {
          visibility: ['app'],
        },
      },
    },
    async (args) => {
      const sketches = await store.list(args.limit ?? 12);
      return {
        content: [{ type: 'text', text: `${sketches.length} sketches` }],
        structuredContent: { sketches },
      };
    },
  );

  registerAppTool(
    server,
    'app_load_sketch',
    {
      title: 'Load Sketch (App)',
      description: 'Load a saved sketch PNG into the canvas.',
      inputSchema: z.object({
        id: z.string(),
      }),
      _meta: {
        ui: {
          visibility: ['app'],
        },
      },
    },
    async (args) => {
      const record = await store.get(args.id);
      const base64 = await store.readPngBase64(args.id);
      if (!record || !base64) {
        return {
          isError: true,
          content: [{ type: 'text', text: `Sketch not found: ${args.id}` }],
        };
      }
      return {
        content: [{ type: 'text', text: `Loaded ${record.id}` }],
        structuredContent: {
          sketch: record,
          pngDataUrl: `data:image/png;base64,${base64}`,
        },
      };
    },
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

async function main() {
  const { dataDir, openStandalone, lan, lanFallback, port } = parseArgs(
    process.argv.slice(2),
  );
  const store = new SketchStore(dataDir);

  if (openStandalone || port > 0) {
    const session = await startHttpCanvasServer(store, {
      port,
      lan,
      logToStdout: true,
    });
    process.stdout.write(`ShowMe canvas running locally: ${session.localUrl}\n`);
    if (session.lanUrl) {
      process.stdout.write(`Open on your phone / iPad / Duo (same Wi-Fi): ${session.lanUrl}\n`);
    }
    process.stdout.write(`Sketches saved to: ${store.dir}\n`);
    process.stdout.write('Press Ctrl+C to stop.\n');
    if (!lan) {
      openBrowser(session.localUrl);
    }
  } else {
    await startMcpServer(store, { lanFallback });
  }
}

main().catch((err) => {
  process.stderr.write(
    `[showme-mcp] fatal: ${err instanceof Error ? err.stack ?? err.message : String(err)}\n`,
  );
  process.exit(1);
});
