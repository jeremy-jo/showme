import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// Valid 1x1 red PNG
const TEST_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const TEST_PNG_DATA_URL = `data:image/png;base64,${TEST_PNG_BASE64}`;

const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'showme-smoke-'));
const serverPath = path.resolve(import.meta.dirname, '..', 'dist', 'server.js');

const proc = spawn(process.execPath, [serverPath, `--data-dir=${tmpDir}`], {
  stdio: ['pipe', 'pipe', 'pipe'],
});

let stderr = '';
proc.stderr.on('data', (d) => {
  stderr += d.toString();
});

let buffer = '';
let nextId = 1;
const pending = new Map();

proc.stdout.on('data', (chunk) => {
  buffer += chunk.toString();
  let nl;
  while ((nl = buffer.indexOf('\n')) !== -1) {
    const line = buffer.slice(0, nl).trim();
    buffer = buffer.slice(nl + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.id !== undefined && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    }
  }
});

function rpc(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Timeout waiting for ${method} (stderr: ${stderr})`));
    }, 5000);
    pending.set(id, {
      resolve: (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      reject: (e) => {
        clearTimeout(timer);
        reject(e);
      },
    });
    proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
}

function notify(method, params = {}) {
  proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
}

try {
  const init = await rpc('initialize', {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'showme-smoke', version: '0.1.0' },
  });
  assert.equal(init.serverInfo.name, 'showme');
  assert.ok(init.capabilities.tools, 'tools capability missing');
  assert.ok(init.capabilities.resources, 'resources capability missing');
  assert.ok(init.capabilities.prompts, 'prompts capability missing');
  notify('notifications/initialized');

  // Tools
  const toolsRes = await rpc('tools/list');
  const names = toolsRes.tools.map((t) => t.name);
  for (const expected of [
    'open_canvas',
    'open_canvas_pane',
    'open_mobile_canvas',
    'get_latest_sketch',
    'list_sketches',
    'app_save_sketch',
    'app_list_sketches',
    'app_load_sketch',
  ]) {
    assert.ok(names.includes(expected), `Missing tool: ${expected}`);
  }
  const openTool = toolsRes.tools.find((t) => t.name === 'open_canvas');
  assert.equal(openTool._meta?.ui?.resourceUri, 'ui://showme/canvas.html');
  assert.equal(
    openTool._meta?.['com.google.antigravity/ui'],
    undefined,
    'open_canvas should render inline (no aux_pane redirect)',
  );
  const paneTool = toolsRes.tools.find((t) => t.name === 'open_canvas_pane');
  assert.equal(
    paneTool._meta?.['com.google.antigravity/ui']?.entrypoints?.[0]?.type,
    'aux_pane',
  );

  // Prompts
  const promptsRes = await rpc('prompts/list');
  assert.ok(
    promptsRes.prompts.some((p) => p.name === 'sketch'),
    'Missing sketch prompt',
  );

  // UI Resource
  const resourcesRes = await rpc('resources/list');
  const uiRes = resourcesRes.resources.find(
    (r) => r.uri === 'ui://showme/canvas.html',
  );
  assert.ok(uiRes, 'Missing ui://showme/canvas.html resource');
  assert.equal(uiRes.mimeType, 'text/html;profile=mcp-app');

  const readUi = await rpc('resources/read', { uri: 'ui://showme/canvas.html' });
  assert.equal(readUi.contents[0].mimeType, 'text/html;profile=mcp-app');
  assert.ok(readUi.contents[0].text.includes('sketch-canvas'));
  assert.ok(readUi.contents[0].text.length < 10 * 1024 * 1024);

  // Call open_canvas from a client WITHOUT MCP Apps UI capability -> must auto-start localhost fallbackUrl
  const openRes = await rpc('tools/call', {
    name: 'open_canvas',
    arguments: { title: 'Header test', prompt: 'Move CTA left' },
  });
  assert.equal(openRes.structuredContent.title, 'Header test');
  assert.equal(openRes.structuredContent.hint, 'Move CTA left');
  assert.equal(openRes.structuredContent.note, '');
  assert.equal(openRes.structuredContent.supportsMcpApps, false);
  assert.ok(
    openRes.structuredContent.fallbackUrl?.startsWith('http://127.0.0.1:'),
    'Non-UI client should receive automatic localhost fallbackUrl',
  );

  // Save sketch via app_save_sketch
  const saveRes = await rpc('tools/call', {
    name: 'app_save_sketch',
    arguments: {
      id: openRes.structuredContent.sketchId,
      title: 'Header test',
      note: 'Move CTA left',
      width: 640,
      height: 480,
      pngDataUrl: TEST_PNG_DATA_URL,
    },
  });
  const saved = saveRes.structuredContent;
  assert.ok(saved.pngPath.endsWith('.png'));
  assert.ok(saved.resourceUri.startsWith('showme://sketch/'));

  // Read sketch resource link back
  const readSketch = await rpc('resources/read', { uri: saved.resourceUri });
  assert.equal(readSketch.contents[0].mimeType, 'image/png');
  assert.equal(readSketch.contents[0].blob, TEST_PNG_BASE64);

  // Retrieve via get_latest_sketch
  const latest = await rpc('tools/call', {
    name: 'get_latest_sketch',
    arguments: {},
  });
  assert.ok(
    latest.content.some((c) => c.type === 'image' && c.mimeType === 'image/png'),
    'get_latest_sketch did not return an image block',
  );

  // Reject path traversal IDs gracefully
  const badLoad = await rpc('tools/call', {
    name: 'app_load_sketch',
    arguments: { id: '../secret' },
  });
  assert.equal(badLoad.isError, true);

  // Start tokenized LAN mobile session and confirm unauthorized requests get 401
  const mobile = await rpc('tools/call', {
    name: 'open_mobile_canvas',
    arguments: { title: 'Bauhaus mobile' },
  });
  const localUrl = mobile.structuredContent.localUrl;
  assert.ok(localUrl.includes('?t='), 'Mobile URL missing session token');
  const baseOnly = localUrl.split('?')[0];
  const unauthRes = await fetch(`${baseOnly}api/health`);
  assert.equal(unauthRes.status, 401, 'LAN server must reject missing token');
  const authRes = await fetch(`${baseOnly}api/health?t=${new URL(localUrl).searchParams.get('t')}`);
  assert.equal(authRes.status, 200, 'LAN server must accept valid token');

  console.log('ALL SMOKE CHECKS PASSED!');
} finally {
  proc.kill();
  await fs.rm(tmpDir, { recursive: true, force: true });
}
