//floating hud
//opened from mixers overlay button

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { onAudioApps, onVolumes, sendSetParam, type AudioApp } from '../../lib/engineSocket';
import { Icon } from '../Mixer/icons';
import { niceAppName} from '../Mixer/Mixer';
import './Hud.css';

const OPACITY_KEY = 'gg-hud-opacity';
const MIN_W = 320;
const MIN_H = 500;
const OPEN_W = 560;

interface Row {
    id: string;
    name: string;
    max: number;
    send: (value: number) => void;
}

export default function Hud() {
    const [apps, setApps] = useState<AudioApp[]>([]);
    const [volumes, setVolumes] = useState<Record<string, number>>({});
    const [muted, setMuted] = useState<Record<string, boolean>>({});
    const [opacity, setOpacity] = useState(() => Number(localStorage.getItem(OPACITY_KEY) ?? 85));;
    const [size, setSize] = useState({ w: MIN_W, h: MIN_H });
    const [dragging, setDragging] = useState(false);

    const dragStart = useRef({ x: 0, y: 0, w: MIN_W, h: MIN_H });
    const lastLocalChange = useRef<Record<string, number>>({});
    const mutedRef = useRef<Record<string, boolean>>({});
    mutedRef.current = muted;

    useEffect(() => {
        document.documentElement.style.background = 'transparent';
        document.body.style.background = 'transparent';
        window.goldenGain?.setHudOpacity(opacity / 100);
    }, []);

    useEffect(() => {
        const stopApps = onAudioApps((msg) => setApps(msg.apps ?? []));
        const  stopVolumes = onVolumes((msg) => {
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
        return () => {
            stopApps();
            stopVolumes();
        };
    }, []);

    const rows: Row[] = [
        { id: 'mic', name: 'Laptop mic', max: 5, send: (v) => sendSetParam('gain-1', 'gain', v) },
        ...apps.map((a) => ({
            id: a.id,
            name: niceAppName(a.name),
            max: 1,
            send: (v: number) => sendSetParam(a.id, 'volume', v),
        })),
        { id: 'master', name: 'Master', max: 1, send: (v) => sendSetParam('master', 'volume', v) },
    ];
    
    const volumeOf = (id: string) => volumes[id] ?? 1;

    const changeVolume = (row: Row, v: number) => {
        lastLocalChange.current[row.id] = Date.now();
        setVolumes((prev) => ({ ...prev, [row.id]: v }));
        setMuted((prev) => ({ ...prev, [row.id]: false }));
        row.send(v);
    };

    const toggleMute = (row: Row) => {
        const nowMuted = !muted[row.id];
        lastLocalChange.current[row.id] = Date.now();
        setMuted((prev) => ({...prev, [row.id]: nowMuted }));
        row.send(nowMuted ? 0 : volumeOf(row.id));
    };

    const changeOpacity = (v: number) => {
        setOpacity(v);
        localStorage.setItem(OPACITY_KEY, String(v));
        window.goldenGain?.setHudOpacity(v/ 100);
    };

    const ready = size.w >= OPEN_W;

    const onGripDown = (e: PointerEvent<HTMLButtonElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragStart.current = { x: e.screenX, y: e.screenY, w: size.w, h: size.h };
        setDragging(true);
    };

    const onGripMove = (e: PointerEvent<HTMLButtonElement>) => {
        if (!dragging) return;
        const d = dragStart.current;
        const w = Math.max(MIN_W, d.w + e.screenX - d.x);
        const h = Math.max(MIN_H, d.h, e.screenY - d.y);
        setSize({ w, h });
        window.goldenGain?.resizeHud(w, h);
    };

    const onGripUp = () => {
        if (!dragging) return;
        setDragging(false);
        if (ready) {
            window.goldenGain?.expandHud();
        } else {
            setSize({ w: MIN_W, h: MIN_H })
            window.goldenGain?.resizeHud(MIN_W, MIN_H);
        }
    };

    return (
        <div className={`hud${ready ? ' hud--ready' : ''}`}>
            <div className="hud-top">
                <h1>Golden Gain</h1>
                <button className="hud-icon-btn" aria-label="Open full mixer" onClick={() => window.goldenGain?.expandHud()}>
                    <Icon name ="expand" size={14} strokeWidth={2.6} />
                </button>
                <button className="hud-icon-btn" aria-label="Close overlay" onClick={() => window.goldenGain?.closeHud()}>
                    <Icon name = "close" size={14} strokeWidth={2.6} />
                </button>
            </div>

            <div className>
    )
