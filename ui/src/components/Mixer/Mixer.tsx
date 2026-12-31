//mixer screen: aka main window
//left: detected sources
//middle: one volume strip per source
//right: mic processing 
//bottom: dock with quick buttons

import { useEffect, useMemo, useRef, useState } from "react";
import {
    onAudioApps,
    onAudioDevices,
    onLevels,
    onVolumes,
    sendSetParam,
    type AudioApp,
    type AudioDevice,
} from '../../lib/engineSocket';
import { Icon, type IconName } from './icons';
import './Mixer.css';

export type View = 'mixer' | 'patchbay';

//small helpers

//turns 0..1 level into 0..100 on dB scale (-60 db = empty, 0 db = full)
function levelToPercent(level: number) {
    if (level <= 0) return 0;
    const db = 20 * Math.log10(level);
    return Math.min(100, Math.max(0, ((db+60) / 60) * 100));
}

const COMMS_APPS = ['zoom', 'teams', 'ms-teams', 'discord', 'slack', 'webex'];
const BROWSERS = ['chrome', 'msedge', 'firefox', 'brave', 'opera'];
const MEDIA_APPS = ['spotify', 'vlc', 'microsoft.media.player', 'itunes', 'soundrec'];

const NICE_NAMES: Record<string, string> = {
    chrome: 'Chrome',
    msedge: 'Edge',
    firefox: 'Firefox',
    zoom: 'Zoom',
    teams: 'Teams',
    discord: 'Discord',
    slack: 'Slack',
    spotify: 'Spotify',
    vlc: 'VLC',
    'microsoft.media.player': 'Media Player',
};

//'chrome.exe'-> 'chrome'
function exeKey(name: string) {
    return name.toLowerCase().replace(/\.exe$/, '');
}

export function niceAppName(name: string) {
    const key = exeKey(name);
    if (NICE_NAMES[key]) return NICE_NAMES[key];
    const plain = name.replace(/\.exe$/i, '');
    return plain.charAt(0).toUpperCase() + plain.slice(1);
}

function isComms(name: string) {
    return COMMS_APPS.includes(exeKey(name));
}

function appIcon(name: string): IconName {
    const key = exeKey(name);
    if (isComms(name)) return 'video';
    if (BROWSERS.includes(key)) return 'globe';
    if (MEDIA_APPS.includes(key)) return 'music';
    return 'speaker';
}

function deviceIcon(dev: AudioDevice): IconName {
    if (dev.kind === 'source') return 'mic';
    return /headset|headphone|earpods|airpods/i.test(dev.name) ? 'headphones' : 'speaker';
}

//compression presets

type Preset = 'off' | 'low' | 'mid' | 'high';

//mid matches engines starting vals (-20db, 4:1)
const PRESETS: Record<Preset, { threshold: number; ratio: number }> = {
    off: { threshold: 0, ratio: 1},
    low: { threshold: -15, ratio: 2},
    mid: { threshold: -20, ratio: 4},
    high: { threshold: -30, ratio: 8},
};

type Scene = 'zoom' | 'vlog' | 'stage';
const SCENE_PRESET: Record<Scene, Preset> = { zoom: 'mid', vlog: 'low', stage: 'high'};
const SCENE_LABEL: Record<Scene, string> = { zoom: 'Zoom call', vlog: 'Vlog', stage: 'Stage'};

type Mode = 'beginner' | 'super' | 'expert';

//one strip in mixer

interface StripInfo {
    id: string; //unique key
    name: string;
    kind: string; //small grey label under name
    icon: IconName;
    level: number; //0..1 live level for meter
    max: number; //highest volume 1 = 100%, 5 = 500%
    output: string; //label on output pill
    send: (value: number) => void; //tells engine new volume
}

interface StripProps {
    strip: StripInfo;
    volume: number;
    muted: boolean;
    selected: boolean;
    onVolume: (v: number) => void;
    onToggleMute: () => void;
    onSelect: () => void;
}

function Strip({strip, volume, muted, selected, onVolume, onToggleMute, onSelect}: StripProps) {
    const percent = Math.round(volume * 100);
    const fill = Math.round((volume / strip.max) * 100);
    const meter = muted ? 0 : levelToPercent(strip.level);

      return (
    <div className={`mx-strip${selected ? ' mx-strip--selected' : ''}`} onClick={onSelect}>
      <div className="mx-strip-head">
        <div className="mx-strip-name">{strip.name}</div>
        <div className="mx-strip-kind">{strip.kind}</div>
      </div>

      <div className="mx-strip-body">
        <div className="mx-pill">
          <div
            className={`mx-pill-fill${muted ? ' mx-pill-fill--muted' : ''}`}
            style={{ height: `${fill}%` }}
          />
          
          <div className="mx-pill-meter" aria-hidden="true">
            <div
              className={`mx-pill-meter-fill${meter > 90 ? ' mx-pill-meter-fill--hot' : ''}`}
              style={{ height: `${meter}%` }}
            />
          </div>
          <span className={`mx-pill-icon${!muted && fill > 12 ? ' mx-pill-icon--light' : ''}`}>
            <Icon name={strip.icon} size={26} />
          </span>
          {/* Invisible real slider on top, so dragging and the keyboard both work */}
          <input
            className="mx-pill-input"
            type="range"
            min={0}
            max={strip.max * 100}
            value={percent}
            aria-label={`${strip.name} volume`}
            onChange={(e) => onVolume(Number(e.target.value) / 100)}
          />
        </div>
      </div>

      <div className="mx-strip-value">{muted ? 'Muted' : `${percent}%`}</div>

      <button
        className={`mx-round-btn${muted ? ' mx-round-btn--on' : ''}`}
        aria-label={muted ? `Unmute ${strip.name}` : `Mute ${strip.name}`}
        aria-pressed={muted}
        onClick={(e) => {
          e.stopPropagation();
          onToggleMute();
        }}
      >
        <Icon name="mute" size={20} />
      </button>

      <button className="mx-output" title="Choosing an output comes with the routing task" disabled>
        {strip.output}
        <Icon name="chevron" size={12} strokeWidth={3} />
      </button>
    </div>
  );
}
//the iOS pill tabs

function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className = '',
}: {
  options: { value: T; label: string; disabled?: boolean }[];
  value: T | null;
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div className={`mx-seg ${className}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          className={`mx-seg-btn${value === o.value ? ' mx-seg-btn--on' : ''}`}
          aria-pressed={value === o.value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

//the mixer/patchbay/recordings tabs. exported so the patchbay view can show them too
export function ViewTabs({ view, onViewChange }: { view: View; onViewChange: (v: View) => void }) {
  return (
    <Segmented<View | 'recordings'>
      label="Views"
      className="mx-seg--views"
      value={view}
      onChange={(v) => {
        if (v !== 'recordings') onViewChange(v);
      }}
      options={[
        { value: 'mixer', label: 'Mixer' },
        { value: 'patchbay', label: 'Patchbay' },
        { value: 'recordings', label: 'Recordings', disabled: true },
      ]}
    />
  );
}

//a row with a label, a horizontal slider and a value, used in the right panel.
function RangeRow({
  label,
  min,
  max,
  step,
  value,
  text,
  onChange,
  disabled,
  wide,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  text: string;
  onChange?: (v: number) => void;
  disabled?: boolean;
  wide?: boolean;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <label className={`mx-row${wide ? ' mx-row--wide' : ''}${disabled ? ' mx-row--disabled' : ''}`}>
      <span>{label}</span>
      <input
        className="mx-range"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        style={{ background: `linear-gradient(to right, var(--mx-blue) ${pct}%, #D1D1D6 ${pct}%)` }}
        onChange={(e) => onChange?.(Number(e.target.value))}
      />
      <span className="mx-row-value">{text}</span>
    </label>
  );
}

//wwhole screen

export default function Mixer({ onViewChange }: { onViewChange: (v: View) => void }) {
  const [apps, setApps] = useState<AudioApp[]>([]);
  const [devices, setDevices] = useState<AudioDevice[]>([]);
  const [levels, setLevels] = useState<Record<string, number>>({});
  const [connected, setConnected] = useState(false);

  const [volumes, setVolumes] = useState<Record<string, number>>({});
  const [muted, setMuted] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState('mic');
  const [search, setSearch] = useState('');

  const [mode, setMode] = useState<Mode>('beginner');
  const [preset, setPreset] = useState<Preset>('mid');
  const [threshold, setThreshold] = useState(PRESETS.mid.threshold);
  const [ratio, setRatio] = useState(PRESETS.mid.ratio);
  const [gate, setGate] = useState(-40);
  const [pan, setPan] = useState(0); //-1 = full left, 0 = center, 1 = full right
  const [scene, setScene] = useState<Scene | null>(null);
  const [overlayOpacity, setOverlayOpacity] = useState(85);

  //lkevels arrive many times a second, so collect them here and redraw 10x a second.
  const latestLevels = useRef<Record<string, number>>({});
  const lastMessageAt = useRef(0);

  //last time each strip was moved. Windows' volume reports are ignored for a second
  //after that, so the pill doesn't jump back while dragging it.
  const lastLocalChange = useRef<Record<string, number>>({});
  const mutedRef = useRef<Record<string, boolean>>({});
  mutedRef.current = muted;

  useEffect(() => {
    const stopApps = onAudioApps((msg) => setApps(msg.apps ?? []));
    const stopDevices = onAudioDevices((msg) => setDevices(msg.devices ?? []));
    //windows' volume mixer changed something: move our pills to match.
    const stopVolumes = onVolumes((msg) => {
      const now = Date.now();
      setVolumes((prev) => {
        const next = { ...prev };
        for (const { id, volume } of msg.volumes ?? []) {
          const recentlyMoved = now - (lastLocalChange.current[id] ?? 0) < 1000;
          if (!recentlyMoved && !mutedRef.current[id]) next[id] = volume;
        }
        return next;
      });
    });
    const stopLevels = onLevels((msg) => {
      latestLevels.current[msg.node] = msg.peak;
      lastMessageAt.current = Date.now();
    });
    const timer = setInterval(() => {
      setLevels({ ...latestLevels.current });
      setConnected(Date.now() - lastMessageAt.current < 2000);
    }, 100);
    return () => {
      stopApps();
      stopDevices();
      stopVolumes();
      stopLevels();
      clearInterval(timer);
    };
  }, []);

    //master's meter = the current loudest output device
  const masterLevel = Object.entries(levels)
    .filter(([node]) => node.startsWith('dev:out:'))
    .reduce((max, [, v]) => Math.max(max, v), 0);

  //build the list of strips: mic, apps, comms apps, system sounds, master.
  const strips: StripInfo[] = useMemo(() => {
    const appStrips = [...apps]
      .sort((a, b) => Number(isComms(a.name)) - Number(isComms(b.name)))
      .map<StripInfo>((app) => ({
        id: app.id,
        name: niceAppName(app.name),
        kind: isComms(app.name) ? 'Comms' : 'App',
        icon: appIcon(app.name),
        level: levels[app.id] ?? 0,
        max: 1,
        output: 'Default',
        send: (v) => sendSetParam(app.id, 'volume', v),
      }));

    return [
      {
        id: 'mic',
        name: 'Laptop mic',
        kind: 'Hardware',
        icon: 'mic',
        level: levels['mic-1'] ?? 0,
        max: 5, //gain goes up to 500%
        output: 'Speakers',
        send: (v) => sendSetParam('gain-1', 'gain', v),
      },
      ...appStrips,
      {
        id: 'app:system',
        name: 'System',
        kind: 'Sounds',
        icon: 'bell',
        level: 0,
        max: 1,
        output: 'Default',
        send: (v) => sendSetParam('app:system', 'volume', v),
      },
      {
        id: 'master',
        name: 'Master',
        kind: 'Speakers',
        icon: 'speaker',
        level: masterLevel,
        max: 1,
        output: 'Default',
        send: (v) => sendSetParam('master', 'volume', v),
      },
    ];
  }, [apps, levels, masterLevel]);

  const volumeOf = (id: string) => volumes[id] ?? 1;

  const changeVolume = (strip: StripInfo, v: number) => {
    lastLocalChange.current[strip.id] = Date.now();
    setVolumes((prev) => ({ ...prev, [strip.id]: v }));
    setMuted((prev) => ({ ...prev, [strip.id]: false })); //moving the slider unmutes
    strip.send(v);
  };

  const toggleMute = (strip: StripInfo) => {
    const nowMuted = !muted[strip.id];
    lastLocalChange.current[strip.id] = Date.now();
    setMuted((prev) => ({ ...prev, [strip.id]: nowMuted }));
    strip.send(nowMuted ? 0 : volumeOf(strip.id));
  };

  const micStrip = strips[0];

  const applyCompression = (t: number, r: number) => {
    setThreshold(t);
    setRatio(r);
    sendSetParam('compressor-1', 'threshold', t);
    sendSetParam('compressor-1', 'ratio', r);
  };

  const choosePreset = (p: Preset) => {
    setPreset(p);
    applyCompression(PRESETS[p].threshold, PRESETS[p].ratio);
  };

  const chooseScene = (s: Scene) => {
    setScene(s);
    choosePreset(SCENE_PRESET[s]);
  };

  //sidebar groups
  const matches = (name: string) => name.toLowerCase().includes(search.trim().toLowerCase());

  const hardwareRows = devices
    .filter((d) => matches(d.name))
    .map((d) => ({
      key: d.id,
      name: d.name,
      icon: deviceIcon(d),
      color: d.kind === 'source' ? '#FF9500' : '#8E8E93',
      active: (levels[d.id] ?? 0) > 0.003,
    }));

  const appRow = (a: AudioApp) => ({
    key: a.id,
    name: niceAppName(a.name),
    icon: appIcon(a.name),
    color: isComms(a.name) ? '#5856D6' : appIcon(a.name) === 'music' ? '#248A3D' : '#0066DD',
    active: a.active,
  });

  const groups = [
    { title: 'Hardware', rows: hardwareRows },
    { title: 'Apps', rows: apps.filter((a) => !isComms(a.name) && matches(niceAppName(a.name))).map(appRow) },
    { title: 'Comms', rows: apps.filter((a) => isComms(a.name) && matches(niceAppName(a.name))).map(appRow) },
  ];

  const showAdvanced = mode !== 'beginner';

    return (
    <div className="mx">
      {/* ---------------- Sidebar ---------------- */}
      <aside className="mx-sidebar">
        <div className="mx-brand">
          <div className="mx-brand-icon">
            <Icon name="logo" size={20} strokeWidth={2.2} />
          </div>
          <h1>Golden Gain</h1>
        </div>

        <label className="mx-search">
          <Icon name="search" size={16} strokeWidth={2.2} />
          <input
            placeholder="Search sources"
            aria-label="Search sources"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>

        <div className="mx-groups">
          {groups.map((g) => (
            <section key={g.title} className="mx-group">
              <h2 className="mx-caption">{g.title}</h2>
              <div className="mx-list">
                {g.rows.length === 0 && <div className="mx-list-empty">None detected</div>}
                {g.rows.map((r) => (
                  <div key={r.key} className={`mx-list-row${r.active ? '' : ' mx-list-row--idle'}`}>
                    <span className="mx-list-icon" style={{ background: r.color }}>
                      <Icon name={r.icon} size={15} strokeWidth={2.2} />
                    </span>
                    <span className="mx-list-name">{r.name}</span>
                    <span className={`mx-dot${r.active ? ' mx-dot--on' : ''}`} />
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>

        <p className="mx-sidebar-note">New mics and apps appear here automatically.</p>
      </aside>

      {/* ---------------- Main area ---------------- */}
      <div className="mx-main">
        <header className="mx-header">
          <ViewTabs view="mixer" onViewChange={onViewChange} />
          <div className="mx-spacer" />
          <span className="mx-status">
            <span className={`mx-dot${connected ? ' mx-dot--on' : ''}`} />
            {connected ? 'Connected' : 'Engine offline'}
          </span>
          <button className="mx-icon-btn" aria-label="Settings" title="Settings: coming soon">
            <Icon name="sliders" size={20} />
          </button>
          <button className="mx-record" title="Recording: coming soon">
            <span className="mx-record-dot" />
            Record
          </button>
        </header>

        <div className="mx-content">
          <main className="mx-mixer">
            <div className="mx-title-row">
              <div>
                <h2 className="mx-title">Mixer</h2>
                <div className="mx-subtitle">Scene: {scene ? SCENE_LABEL[scene] : 'Custom'}</div>
              </div>
              <Segmented<Mode>
                label="Mode"
                className="mx-seg--small"
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'beginner', label: 'Beginner' },
                  { value: 'super', label: 'Super user' },
                  { value: 'expert', label: 'Expert' },
                ]}
              />
            </div>

            <div className="mx-strips">
              {strips.map((s) => (
                <Strip
                  key={s.id}
                  strip={s}
                  volume={volumeOf(s.id)}
                  muted={!!muted[s.id]}
                  selected={selected === s.id}
                  onVolume={(v) => changeVolume(s, v)}
                  onToggleMute={() => toggleMute(s)}
                  onSelect={() => setSelected(s.id)}
                />
              ))}
            </div>
          </main>
          {/* ---------------- Processing panel ---------------- */}
          <aside className="mx-panel">
            <div>
              <div className="mx-caption mx-caption--flush">Processing</div>
              <h2 className="mx-panel-title">Laptop mic</h2>
            </div>

            <section className="mx-section">
              <h3 className="mx-caption">Compression</h3>
              <Segmented<Preset>
                label="Compression preset"
                className="mx-seg--grid"
                value={preset}
                onChange={choosePreset}
                options={[
                  { value: 'off', label: 'Off' },
                  { value: 'low', label: 'Low' },
                  { value: 'mid', label: 'Mid' },
                  { value: 'high', label: 'High' },
                ]}
              />
              {showAdvanced && (
                <div className="mx-card">
                  <RangeRow
                    label="Threshold"
                    wide
                    min={-60}
                    max={0}
                    step={1}
                    value={threshold}
                    text={`${threshold} dB`}
                    onChange={(t) => applyCompression(t, ratio)}
                  />
                  <RangeRow
                    label="Ratio"
                    wide
                    min={1}
                    max={20}
                    step={0.5}
                    value={ratio}
                    text={`${ratio.toFixed(1)}:1`}
                    onChange={(r) => applyCompression(threshold, r)}
                  />
                </div>
              )}
            </section>

            <section className="mx-section">
              <h3 className="mx-caption">Panner</h3>
              <div className="mx-card">
                <RangeRow
                  label="Pan"
                  wide
                  min={-1}
                  max={1}
                  step={0.01}
                  value={pan}
                  text={pan < 0 ? `L ${Math.round(-pan * 100)}` : pan > 0 ? `R ${Math.round(pan * 100)}` : 'Center'}
                  onChange={(v) => {
                    setPan(v);
                    sendSetParam('panner-1', 'pan', v);
                  }}
                />
              </div>
            </section>

            <section className="mx-section">
              <h3 className="mx-caption">
                Equalizer <span className="mx-soon">Soon</span>
              </h3>
              <div className="mx-card">
                <RangeRow label="Low" min={0} max={100} step={1} value={50} text="0 dB" disabled />
                <RangeRow label="Mid" min={0} max={100} step={1} value={50} text="0 dB" disabled />
                <RangeRow label="High" min={0} max={100} step={1} value={50} text="0 dB" disabled />
                <label className="mx-switch-row mx-row--disabled">
                  Boost
                  <input className="mx-switch" type="checkbox" role="switch" disabled />
                </label>
              </div>
            </section>

            <section className="mx-section">
              <h3 className="mx-caption">Gate &amp; repair</h3>
              <div className="mx-card">
                <RangeRow
                  label="Gate"
                  wide
                  min={-60}
                  max={0}
                  step={1}
                  value={gate}
                  text={`${gate} dB`}
                  onChange={(g) => {
                    setGate(g);
                    sendSetParam('gate-1', 'threshold', g);
                  }}
                />
                <RangeRow label="Noise reduction" wide min={0} max={100} step={1} value={0} text="Soon" disabled />
                <RangeRow label="Reverb" wide min={0} max={100} step={1} value={0} text="Soon" disabled />
              </div>
            </section>

            <p className="mx-panel-note">
              {showAdvanced
                ? 'Super user shows the exact threshold and ratio.'
                : 'Beginner shows presets only. Super user adds threshold and ratio.'}
            </p>
          </aside>
        </div>

        {/* ---------------- Dock ---------------- */}
        <footer className="mx-dock">
          <DockButton
            label="Mute mic"
            icon="micOff"
            on={!!muted.mic}
            onClick={() => toggleMute(micStrip)}
          />
          <DockButton label="Zoom" icon="video" on={scene === 'zoom'} onClick={() => chooseScene('zoom')} />
          <DockButton label="Vlog" icon="camera" on={scene === 'vlog'} onClick={() => chooseScene('vlog')} />
          <DockButton label="Stage" icon="stage" on={scene === 'stage'} onClick={() => chooseScene('stage')} />
          <DockButton label="Overlay" icon="overlay" on={false} onClick={() => {}} title="Floating window: coming soon" />
          <div className="mx-spacer" />
          <label className="mx-opacity">
            Overlay opacity
            <input
              className="mx-range"
              type="range"
              min={20}
              max={100}
              value={overlayOpacity}
              style={{
                background: `linear-gradient(to right, var(--mx-blue) ${((overlayOpacity - 20) / 80) * 100}%, #D1D1D6 ${((overlayOpacity - 20) / 80) * 100}%)`,
              }}
              onChange={(e) => setOverlayOpacity(Number(e.target.value))}
            />
          </label>
        </footer>
      </div>
    </div>
  );
}

function DockButton({
  label,
  icon,
  on,
  onClick,
  title,
}: {
  label: string;
  icon: IconName;
  on: boolean;
  onClick: () => void;
  title?: string;
}) {
  return (
    <button className="mx-dock-btn" aria-pressed={on} onClick={onClick} title={title}>
      <span className={`mx-dock-tile${on ? ' mx-dock-tile--on' : ''}`}>
        <Icon name={icon} size={24} />
      </span>
      <span className="mx-dock-label">{label}</span>
    </button>
  );
}
