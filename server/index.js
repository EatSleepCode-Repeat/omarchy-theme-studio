import Fastify from 'fastify';
import cors from '@fastify/cors';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import os from 'node:os';

const execFileAsync = promisify(execFile);
const app = Fastify({ logger: true });
await app.register(cors);

const HOME = os.homedir();
const USER_THEMES_DIR = path.join(HOME, '.config/omarchy/themes');
const THEME_SEARCH_DIRS = [
  { source: 'user', dir: USER_THEMES_DIR },
  { source: 'system', dir: path.join(HOME, '.local/share/omarchy/themes') },
  { source: 'system', dir: '/usr/share/omarchy/themes' },
];
const CURRENT_THEME_DIR = path.join(HOME, '.local/state/omarchy/current/theme');
const LOOKNFEEL_PATH = path.join(HOME, '.config/hypr/looknfeel.lua');
const FOOT_CONF_PATH = path.join(HOME, '.config/foot/foot.ini');
const CACHE_DIR = path.join(HOME, '.cache/omarchy');

async function readIfExists(filePath) {
  try {
    return await fs.readFile(filePath, 'utf-8');
  } catch {
    return null;
  }
}

async function findThemePath(name) {
  const safeName = path.basename(name);
  for (const { source, dir } of THEME_SEARCH_DIRS) {
    const candidate = path.join(dir, safeName);
    try {
      const stat = await fs.stat(candidate);
      if (stat.isDirectory()) return { source, dir: candidate };
    } catch {
      // keep checking next directory
    }
  }
  return null;
}

function updateTomlColors(toml, colorUpdates) {
  let out = toml;
  for (const [key, value] of Object.entries(colorUpdates)) {
    const regex = new RegExp(`^(\\s*${key}\\s*=\\s*["']?)#?[0-9a-fA-F]{6}(["']?)`, 'm');
    if (regex.test(out)) {
      out = out.replace(regex, `$1${value}$2`);
    }
  }
  return out;
}

function updateLuaBlur(lua, blurSize, blurPasses) {
  if (!lua) return lua;
  let out = lua;
  if (typeof blurSize === 'number') {
    out = out.replace(/(blur\s*=\s*\{[^}]*size\s*=\s*)\d+/s, `$1${blurSize}`);
  }
  if (typeof blurPasses === 'number') {
    out = out.replace(/(blur\s*=\s*\{[^}]*passes\s*=\s*)\d+/s, `$1${blurPasses}`);
  }
  return out;
}

function toDisplayName(slug) {
  return slug
    .split('-')
    .map((w) => (w.toLowerCase() === 'crt' ? 'CRT' : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

function slugifyThemeName(input) {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

app.get('/api/themes', async () => {
  const seen = new Set();
  const themeList = [];

  for (const { source, dir } of THEME_SEARCH_DIRS) {
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (e.isDirectory() && !seen.has(e.name)) {
        seen.add(e.name);
        themeList.push({ name: e.name, source });
      }
    }
  }

  themeList.sort((a, b) => a.name.localeCompare(b.name));
  const activeColors = await readIfExists(path.join(CURRENT_THEME_DIR, 'colors.toml'));

  return {
    themes: themeList.map((t) => t.name),
    themeMeta: themeList,
    hasActive: Boolean(activeColors),
  };
});

app.get('/api/themes/:name', async (req, reply) => {
  const found = await findThemePath(req.params.name);
  if (!found) {
    return reply.code(404).send({ error: `Theme "${req.params.name}" not found` });
  }

  const [colorsToml, hyprlandLua, shellLockToml, bgEntries] = await Promise.all([
    readIfExists(path.join(found.dir, 'colors.toml')),
    readIfExists(path.join(found.dir, 'hyprland.lua')),
    readIfExists(path.join(found.dir, 'shell.lock.toml')),
    fs.readdir(path.join(found.dir, 'backgrounds')).catch(() => []),
  ]);

  if (!colorsToml && !hyprlandLua) {
    return reply.code(404).send({ error: `Theme "${req.params.name}" not found or empty` });
  }

  return {
    name: req.params.name,
    source: found.source,
    colorsToml,
    hyprlandLua,
    shellLockToml,
    backgrounds: bgEntries.filter((f) => /\.(png|jpe?g|webp)$/i.test(f)),
  };
});

app.get('/api/themes/:name/backgrounds/:file', async (req, reply) => {
  const found = await findThemePath(req.params.name);
  if (!found) {
    return reply.code(404).send({ error: 'Theme not found' });
  }

  const fullPath = path.join(found.dir, 'backgrounds', path.basename(req.params.file));
  try {
    await fs.access(fullPath);
    const ext = path.extname(fullPath).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    reply.type(mime);
    return reply.send(createReadStream(fullPath));
  } catch {
    return reply.code(404).send({ error: 'Wallpaper not found' });
  }
});

// Clone any user or system theme into the writable ~/.config/omarchy/themes/ directory
app.post('/api/themes/:name/clone', async (req, reply) => {
  const found = await findThemePath(req.params.name);
  if (!found) {
    return reply.code(404).send({ ok: false, error: `Source theme "${req.params.name}" not found` });
  }

  const rawNewName = req.body?.newName || '';
  const targetName = slugifyThemeName(rawNewName);

  if (!targetName) {
    return reply.code(400).send({ ok: false, error: 'Invalid theme name' });
  }

  const targetDir = path.join(USER_THEMES_DIR, targetName);
  await fs.mkdir(USER_THEMES_DIR, { recursive: true });

  try {
    await fs.access(targetDir);
    return reply.code(409).send({ ok: false, error: `Theme "${targetName}" already exists` });
  } catch {
    // Target does not exist — safe to copy
  }

  await fs.cp(found.dir, targetDir, { recursive: true });
  return { ok: true, name: targetName };
});

app.post('/api/themes/:name', async (req, reply) => {
  const found = await findThemePath(req.params.name);
  if (!found) {
    return reply.code(404).send({ ok: false, error: `Theme "${req.params.name}" not found` });
  }

  if (found.source === 'system') {
    return reply.code(403).send({
      ok: false,
      error: `"${req.params.name}" is a system theme. Clone it first to save edits.`,
    });
  }

  const dir = found.dir;
  const { colors, blurSize, blurPasses, alpha } = req.body || {};
  const updated = [];

  if (colors && typeof colors === 'object') {
    const colorsPath = path.join(dir, 'colors.toml');
    const raw = await readIfExists(colorsPath);
    if (raw) {
      await fs.writeFile(colorsPath, updateTomlColors(raw, colors), 'utf-8');
      updated.push('colors.toml');
    }
  }

  if (typeof blurSize === 'number' || typeof blurPasses === 'number') {
    const luaPath = path.join(dir, 'hyprland.lua');
    const raw = await readIfExists(luaPath);
    if (raw) {
      await fs.writeFile(luaPath, updateLuaBlur(raw, blurSize, blurPasses), 'utf-8');
      updated.push('hyprland.lua');
    }
  }

  if (typeof alpha === 'number') {
    const rawFoot = await readIfExists(FOOT_CONF_PATH);
    if (rawFoot) {
      const nextFoot = /alpha\s*=\s*[0-9.]+/.test(rawFoot)
        ? rawFoot.replace(/alpha\s*=\s*[0-9.]+/, `alpha=${alpha.toFixed(2)}`)
        : `${rawFoot.trimEnd()}\nalpha=${alpha.toFixed(2)}\n`;
      await fs.writeFile(FOOT_CONF_PATH, nextFoot, 'utf-8');
      updated.push('~/.config/foot/foot.ini');
    }
  }

  return { ok: true, updated };
});

app.post('/api/themes/:name/apply', async (req, reply) => {
  const safeName = path.basename(req.params.name);
  const displayName = toDisplayName(safeName);

  try {
    await Promise.all([
      fs.rm(path.join(CACHE_DIR, 'theme-selector'), { recursive: true, force: true }),
      fs.rm(path.join(CACHE_DIR, 'image-selector'), { recursive: true, force: true }),
    ]);

    await execFileAsync('omarchy-theme-set', [displayName]);
    await execFileAsync('hyprctl', ['reload']).catch(() => {});

    return { ok: true, applied: displayName };
  } catch (err) {
    return reply.code(500).send({
      ok: false,
      error: err.message || 'Failed to apply theme',
    });
  }
});

app.get('/api/diagnostics', async () => {
  const [looknfeel, footConf] = await Promise.all([
    readIfExists(LOOKNFEEL_PATH),
    readIfExists(FOOT_CONF_PATH),
  ]);

  const warnings = [];

  if (footConf) {
    const alphaMatch = footConf.match(/alpha\s*=\s*([0-9.]+)/);
    if (!alphaMatch || parseFloat(alphaMatch[1]) >= 1.0) {
      warnings.push({
        file: '~/.config/foot/foot.ini',
        message: 'alpha is missing or >= 1.0 — foot will not show Wayland blur.',
      });
    }
  } else {
    warnings.push({
      file: '~/.config/foot/foot.ini',
      message: 'No user foot.ini override found. Set alpha=0.85 under [colors-dark] for frosted blur.',
    });
  }

  if (looknfeel) {
    const blurBlock = looknfeel.match(/blur\s*=\s*\{([^}]*)\}/s);
    if (blurBlock) {
      const sizeMatch = blurBlock[1].match(/size\s*=\s*(\d+)/);
      const passesMatch = blurBlock[1].match(/passes\s*=\s*(\d+)/);
      if (sizeMatch || passesMatch) {
        warnings.push({
          file: '~/.config/hypr/looknfeel.lua',
          message: `Global blur override detected (size=${sizeMatch?.[1] ?? '?'}, passes=${passesMatch?.[1] ?? '?'}). This may override theme hyprland.lua values.`,
        });
      }
    }
  }

  return { warnings };
});

await app.listen({ port: 4173, host: '127.0.0.1' });
console.log('Omarchy Theme Studio API running on http://localhost:4173');
