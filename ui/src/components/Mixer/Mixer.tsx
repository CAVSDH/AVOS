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

function niceAppName(name: string) {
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
    off: { threshold: 0, ratio: 1}
    low: {threshold: -15, ratio: 2}
    mid: {threshold: -20, ratio: 4}
    high: {threshold: -30, ratio: 8}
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
    onVolume: (v: number) => voidl
    onToggleMute: () => void;
    onSelect: () => void;
}

function Strip({strip, volume, muted, selected, onVolume, onToggleMute, onSelect}: StripProps) {
    const percent = Math.round(volume * 100);
    const fill = Math.round((volume / strip.max) * 100);
    const meter = muted ? 0 : levelToPercent(strip.level);

    return (
        <>
            <>
                <> </>
                <> </>
            </>

            <>
                <>
                </>
                <>
                    </>
                    </>
                    <span className={`mx-pill`}>
                        <Icon name={strip.icon} size={26} />
                    </span>
                    <input
                        classname="mx-pill-input"
                        type="range"
                        min={0}
                        max={strip.max * 100}
                        value={percent}
                        aria-label={`${strip.name} volume`}
                    />
                </div>
            </div>

            <div className="mx-strip-value">{muted ? 'Muted' : `${percent}%`}</div>

            <button
                className={`mx-round-btn${muted ? ' mx-round-btn--on' : ''}`}
                aria-label={muted ? `Unmute $(strip.name)` : `Mute ${strip.name}`}
                aria-pressed={muted}
                onClick={{e} => {
                    e.stopPropagation();
                    onToggleMute();
                }}
            >
                <Icon name = "mute" size={20} />
            </button>

            <button className="mx-output" title="Choosing an output comes with the routing task" disabled>
                {strip.output}
                <Icon name= "chevron" size={12} strokeWidth={3} />
            </button>
        </div>
    );
}