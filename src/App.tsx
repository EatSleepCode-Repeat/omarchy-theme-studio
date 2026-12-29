import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Palette,
  Sparkles,
  Terminal,
  Save,
  Play,
  CheckCircle2,
  CopyPlus,
  X,
} from 'lucide-react';

interface ThemeData {
  name: string;
  colorsToml: string | null;
  hyprlandLua: string | null;
  shellLockToml: string | null;
  backgrounds: string[];
}

interface DiagnosticWarning {
  file: string;
  message: string;
}

function parseHexMap(toml: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!toml) return out;
  for (const line of toml.split('\n')) {
    const m = line.match(/^\s*([a-zA-Z0-9_]+)\s*=\s*["']?(#?[0-9a-fA-F]{6})["']?/);
    if (m) {
      out[m[1]] = m[2].startsWith('#') ? m[2] : `#${m[2]}`;
    }
  }
  return out;
}

function hexToRgba(hex: string, alpha: number) {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(10, 10, 14, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getLuminance(hex: string) {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return 0;
  const rgb = [0, 2, 4].map((i) => {
    const c = parseInt(clean.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function getContrastRatio(hex1: string, hex2: string) {
  const l1 = getLuminance(hex1);
  const l2 = getLuminance(hex2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function getReadableTextColor(hex: string) {
  return getLuminance(hex) > 0.35 ? '#09090b' : '#f4f4f5';
}

function isAnsiKey(key: string) {
  return /^(color\d{1,2}|regular[0-7]|bright[0-7])$/.test(key);
}

function sortAnsiKeys(entries: [string, string][]) {
  const order = (k: string) => {
    const c = k.match(/^color(\d+)$/);
    if (c) return Number(c[1]);
    const r = k.match(/^regular(\d+)$/);
    if (r) return Number(r[1]);
    const b = k.match(/^bright(\d+)$/);
    if (b) return 8 + Number(b[1]);
    return 99;
  };
  return [...entries].sort((a, b) => order(a[0]) - order(b[0]));
}

export default function App() {
  const [themes, setThemes] = useState<string[]>([]);
  const [selected, setSelected] = useState<string>('');
  const [themeData, setThemeData] = useState<ThemeData | null>(null);
  const [warnings, setWarnings] = useState<DiagnosticWarning[]>([]);

  const [bgIndex, setBgIndex] = useState(0);
  const [alpha, setAlpha] = useState(0.85);
  const [blurSize, setBlurSize] = useState(6);
  const [blurPasses, setBlurPasses] = useState(3);
  const [customColors, setCustomColors] = useState<Record<string, string>>({});

  const [showClone, setShowClone] = useState(false);
  const [cloneName, setCloneName] = useState('');

  const [busy, setBusy] = useState<'save' | 'apply' | 'clone' | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 3500);
  };

  const refreshThemes = () => {
    return fetch('/api/themes')
      .then((r) => r.json())
      .then((d) => {
        setThemes(d.themes || []);
        return d.themes || [];
      });
  };

  const refreshDiagnostics = () => {
    fetch('/api/diagnostics')
      .then((r) => r.json())
      .then((d) => setWarnings(d.warnings || []));
  };

  useEffect(() => {
    refreshThemes().then((list: string[]) => {
      if (list.length && !list.includes(selected)) {
        setSelected(list[0]);
      }
    });
    refreshDiagnostics();
  }, []);

  useEffect(() => {
    if (!selected) return;
    fetch(`/api/themes/${encodeURIComponent(selected)}`)
      .then((r) => r.json())
      .then((d: ThemeData) => {
        setThemeData(d);
        setBgIndex(0);
        setCustomColors(parseHexMap(d.colorsToml));
        const lua = d.hyprlandLua || '';
        const s = lua.match(/blur\s*=\s*\{[^}]*size\s*=\s*(\d+)/s);
        const p = lua.match(/blur\s*=\s*\{[^}]*passes\s*=\s*(\d+)/s);
        if (s) setBlurSize(Number(s[1]));
        if (p) setBlurPasses(Number(p[1]));
      });
  }, [selected]);

  const handleClone = async () => {
    if (!cloneName.trim()) return;
    setBusy('clone');
    try {
      const res = await fetch(`/api/themes/${encodeURIComponent(selected)}/clone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newName: cloneName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Clone failed');
      await refreshThemes();
      setSelected(data.name);
      setCloneName('');
      setShowClone(false);
      showToast('ok', `Cloned to "${data.name}"`);
    } catch (e: any) {
      showToast('err', e.message || 'Clone failed');
    } finally {
      setBusy(null);
    }
  };

  const handleSave = async () => {
    setBusy('save');
    try {
      const res = await fetch(`/api/themes/${encodeURIComponent(selected)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          colors: customColors,
          blurSize,
          blurPasses,
          alpha,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Save failed');
      showToast('ok', `Saved: ${(data.updated || []).join(', ') || 'nothing changed'}`);
      refreshDiagnostics();
    } catch (e: any) {
      showToast('err', e.message || 'Save failed');
    } finally {
      setBusy(null);
    }
  };

  const handleApply = async () => {
    setBusy('apply');
    try {
      await handleSave();
      const res = await fetch(`/api/themes/${encodeURIComponent(selected)}/apply`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Apply failed');
      showToast('ok', `Applied "${data.applied}" live!`);
    } catch (e: any) {
      showToast('err', e.message || 'Apply failed');
    } finally {
      setBusy(null);
    }
  };

  const allEntries = Object.entries(customColors);
  const coreEntries = allEntries.filter(([k]) => !isAnsiKey(k));
  const ansiEntries = sortAnsiKeys(allEntries.filter(([k]) => isAnsiKey(k)));

  const bg = customColors.background || customColors.bg || '#12100d';
  const fg = customColors.foreground || customColors.fg || '#f2d9a6';
  const accent = customColors.accent || customColors.color3 || '#ffb000';
  const border = customColors.border_active || customColors.border || accent;
  const muted = customColors.muted || customColors.color8 || customColors.bright0 || '#71717a';

  const cRed = customColors.color1 || customColors.regular1 || '#ef4444';
  const cGreen = customColors.color2 || customColors.regular2 || '#22c55e';
  const cYellow = customColors.color3 || customColors.regular3 || accent;
  const cBlue = customColors.color4 || customColors.regular4 || '#3b82f6';
  const cMagenta = customColors.color5 || customColors.regular5 || '#a855f7';
  const cCyan = customColors.color6 || customColors.regular6 || '#06b6d4';

  const contrast = useMemo(() => getContrastRatio(fg, bg), [fg, bg]);
  const contrastGrade = contrast >= 7 ? 'AAA' : contrast >= 4.5 ? 'AA' : 'LOW';

  const activeWallpaper = useMemo(() => {
    if (!themeData?.backgrounds?.length) return null;
    const file = themeData.backgrounds[bgIndex] || themeData.backgrounds[0];
    return `/api/themes/${encodeURIComponent(themeData.name)}/backgrounds/${encodeURIComponent(file)}`;
  }, [themeData, bgIndex]);

  const blurPx = Math.round(blurSize * (0.7 + blurPasses * 0.35));

  return (
    <div className="h-screen bg-zinc-950/90 text-zinc-100 flex flex-col overflow-hidden">
      {/* Top Bar */}
      <header className="h-12 shrink-0 border-b border-zinc-800/80 px-4 flex items-center justify-between bg-zinc-950/80 backdrop-blur">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
          <h1 className="font-semibold tracking-tight text-sm truncate">
            Omarchy Theme Studio
          </h1>
          <span className="hidden sm:inline-block text-[10px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400 font-mono">
            v0.3
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {toast && (
            <span
              className={`hidden md:flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full ${
                toast.type === 'ok'
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  : 'bg-red-500/15 text-red-300 border border-red-500/30'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {toast.text}
            </span>
          )}

          <button
            onClick={handleSave}
            disabled={busy !== null}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-100 transition disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{busy === 'save' ? 'Saving...' : 'Save'}</span>
          </button>

          <button
            onClick={handleApply}
            disabled={busy !== null}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-amber-500 hover:bg-amber-400 text-zinc-950 transition disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{busy === 'apply' ? 'Applying...' : 'Apply Live'}</span>
          </button>
        </div>
      </header>

      {/* Responsive Split Workspace */}
      <div className="flex-1 min-h-0 grid grid-cols-1 min-[780px]:grid-cols-[290px_1fr] lg:grid-cols-[330px_1fr]">
        {/* Left Control Rail */}
        <aside className="border-b min-[780px]:border-b-0 min-[780px]:border-r border-zinc-800/80 p-3.5 flex flex-col gap-4 overflow-y-auto bg-zinc-950/85">
          {warnings.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 flex flex-col gap-1.5">
              <div className="flex items-center gap-1.5 text-amber-300 text-xs font-medium">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Override Diagnostics</span>
              </div>
              {warnings.map((w, i) => (
                <div key={i} className="text-[11px] text-amber-100/80 leading-relaxed">
                  <span className="font-mono text-amber-300">{w.file}:</span> {w.message}
                </div>
              ))}
            </div>
          )}

          {/* Installed Themes + Clone */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider">
                Installed Themes
              </label>
              <button
                onClick={() => {
                  setShowClone((v) => !v);
                  setCloneName(`${selected}-copy`);
                }}
                className="flex items-center gap-1 text-[10px] px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition"
                title="Clone selected theme"
              >
                {showClone ? <X className="w-3 h-3" /> : <CopyPlus className="w-3 h-3" />}
                <span>{showClone ? 'Cancel' : 'Clone'}</span>
              </button>
            </div>

            {showClone && (
              <div className="flex gap-1.5 my-1">
                <input
                  type="text"
                  value={cloneName}
                  onChange={(e) => setCloneName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleClone()}
                  placeholder="new-theme-name"
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs font-mono text-zinc-100 focus:outline-none focus:border-amber-500"
                />
                <button
                  onClick={handleClone}
                  disabled={busy === 'clone' || !cloneName.trim()}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-medium disabled:opacity-50"
                >
                  {busy === 'clone' ? '...' : 'Create'}
                </button>
              </div>
            )}

            <div className="flex flex-col gap-1">
              {themes.map((t) => (
                <button
                  key={t}
                  onClick={() => setSelected(t)}
                  className={`text-left px-2.5 py-1.5 rounded-lg text-xs font-mono transition ${
                    selected === t
                      ? 'bg-zinc-800 text-white ring-1 ring-zinc-600'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {/* Glass & Blur */}
          <div className="flex flex-col gap-2.5 pt-2 border-t border-zinc-800/80">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-400 uppercase tracking-wider">
              <Terminal className="w-3.5 h-3.5" />
              <span>Glass &amp; Blur Tuner</span>
            </div>

            <label className="flex flex-col gap-1 text-xs">
              <div className="flex justify-between">
                <span className="text-zinc-300">foot alpha</span>
                <span className="font-mono text-amber-400">{alpha.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.3}
                max={1}
                step={0.01}
                value={alpha}
                onChange={(e) => setAlpha(Number(e.target.value))}
                className="accent-amber-400"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs">
              <div className="flex justify-between">
                <span className="text-zinc-300">blur size</span>
                <span className="font-mono text-amber-400">{blurSize}</span>
              </div>
              <input
                type="range"
                min={0}
                max={16}
                step={1}
                value={blurSize}
                onChange={(e) => setBlurSize(Number(e.target.value))}
                className="accent-amber-400"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs">
              <div className="flex justify-between">
                <span className="text-zinc-300">blur passes</span>
                <span className="font-mono text-amber-400">{blurPasses}</span>
              </div>
              <input
                type="range"
                min={1}
                max={6}
                step={1}
                value={blurPasses}
                onChange={(e) => setBlurPasses(Number(e.target.value))}
                className="accent-amber-400"
              />
            </label>
          </div>

          {/* Core Palette */}
          {coreEntries.length > 0 && (
            <div className="flex flex-col gap-2 pt-2 border-t border-zinc-800/80">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-400 uppercase tracking-wider">
                <Palette className="w-3.5 h-3.5" />
                <span>Core Colors</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {coreEntries.map(([k, v]) => (
                  <label
                    key={k}
                    className="flex items-center gap-2 rounded-lg bg-zinc-900 px-2 py-1.5 border border-zinc-800 cursor-pointer"
                  >
                    <input
                      type="color"
                      value={v}
                      onChange={(e) =>
                        setCustomColors((prev) => ({ ...prev, [k]: e.target.value }))
                      }
                      className="w-4 h-4 rounded bg-transparent border-0 cursor-pointer shrink-0"
                    />
                    <div className="flex flex-col min-w-0">
                      <span className="text-[10px] text-zinc-300 truncate">{k}</span>
                      <span className="text-[9px] font-mono text-zinc-500">{v}</span>
                    </div>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Full 16-Color ANSI Palette */}
          {ansiEntries.length > 0 && (
            <div className="flex flex-col gap-2 pt-2 border-t border-zinc-800/80">
              <div className="flex items-center justify-between text-[11px] font-medium text-zinc-400 uppercase tracking-wider">
                <span>ANSI 16-Color</span>
                <span className="font-mono text-[10px] text-zinc-500">
                  {ansiEntries.length} keys
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {ansiEntries.map(([k, v]) => (
                  <label
                    key={k}
                    className="flex items-center gap-2 rounded-lg bg-zinc-900 px-2 py-1.5 border border-zinc-800 cursor-pointer"
                  >
                    <input
                      type="color"
                      value={v}
                      onChange={(e) =>
                        setCustomColors((prev) => ({ ...prev, [k]: e.target.value }))
                      }
                      className="w-4 h-4 rounded bg-transparent border-0 cursor-pointer shrink-0"
                    />
                    <div className="flex flex-col min-w-0">
                      <span className="text-[10px] text-zinc-300 truncate">{k}</span>
                      <span className="text-[9px] font-mono text-zinc-500">{v}</span>
                    </div>
                  </label>
                ))}
              </div>
            </div>
          )}
        </aside>

        {/* Right Live Preview Canvas */}
        <main className="relative flex flex-col justify-center items-center p-4 sm:p-6 overflow-hidden bg-zinc-900 min-h-[260px]">
          {activeWallpaper && (
            <img
              src={activeWallpaper}
              alt="Theme wallpaper preview"
              className="absolute inset-0 w-full h-full object-cover"
            />
          )}

          {themeData && themeData.backgrounds.length > 1 && (
            <div className="absolute top-3 right-3 z-20 flex items-center gap-1 bg-black/50 backdrop-blur-md px-2 py-1 rounded-full border border-white/10 text-[11px]">
              {themeData.backgrounds.map((_, idx) => (
                <button
                  key={idx}
                  onClick={() => setBgIndex(idx)}
                  className={`px-2 py-0.5 rounded-full transition ${
                    idx === bgIndex ? 'bg-white/20 text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  BG {idx + 1}
                </button>
              ))}
            </div>
          )}

          <div
            className="relative z-10 w-full max-w-2xl rounded-xl p-4 font-mono text-xs sm:text-sm shadow-2xl border transition-all duration-150"
            style={{
              backgroundColor: hexToRgba(bg, alpha),
              color: fg,
              borderColor: hexToRgba(border, 0.75),
              backdropFilter: `blur(${blurPx}px)`,
              WebkitBackdropFilter: `blur(${blurPx}px)`,
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-white/10 text-[11px]">
              <span className="opacity-75">foot — {selected}</span>
              <div className="flex items-center gap-2">
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                    contrastGrade === 'LOW'
                      ? 'bg-red-500/25 text-red-200'
                      : 'bg-emerald-500/25 text-emerald-200'
                  }`}
                >
                  {contrast.toFixed(1)}:1 {contrastGrade}
                </span>
                <span className="opacity-75">
                  alpha={alpha.toFixed(2)} · blur={blurSize}/{blurPasses}
                </span>
              </div>
            </div>

            {/* Live Syntax-Highlighted Terminal Preview */}
            <div className="space-y-1 leading-relaxed text-[12px]">
              <p>
                <span style={{ color: cGreen }}>❯</span>{' '}
                <span style={{ color: cCyan }}>omarchy-theme-set</span>{' '}
                <span style={{ color: cYellow }}>&quot;{selected}&quot;</span>
              </p>
              <p style={{ color: muted }}>// live ANSI syntax &amp; contrast check</p>
              <p>
                <span style={{ color: cMagenta }}>const</span>{' '}
                <span style={{ color: cBlue }}>glass</span> = {'{'} alpha:{' '}
                <span style={{ color: cYellow }}>{alpha.toFixed(2)}</span>, blur:{' '}
                <span style={{ color: cYellow }}>{blurSize}</span>, passes:{' '}
                <span style={{ color: cYellow }}>{blurPasses}</span> {'}'};
              </p>
              <p>
                <span style={{ color: cRed }}>warn</span>:{' '}
                <span style={{ color: fg }}>
                  {warnings.length > 0 ? 'override detected in looknfeel.lua' : 'all clear'}
                </span>
              </p>
            </div>

            {/* Full 16-color swatch strip */}
            {ansiEntries.length > 0 && (
              <div className="mt-3 pt-3 border-t border-white/10 grid grid-cols-8 gap-1">
                {ansiEntries.map(([k, v]) => (
                  <div
                    key={k}
                    title={`${k}: ${v}`}
                    className="h-5 rounded border border-white/10 flex items-center justify-center text-[8px] font-semibold"
                    style={{ backgroundColor: v, color: getReadableTextColor(v) }}
                  >
                    {k.replace(/[^0-9]/g, '')}
                  </div>
                ))}
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
