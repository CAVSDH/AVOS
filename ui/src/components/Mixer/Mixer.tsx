//placeholder mixer

export type View = 'mixer' | 'patchbay';

//tab that switches screens
export function ViewTabs({ view, onViewChange }: { view: View; onViewChange: (v:View) => void }) {
    return (
        <div>
            <button onClick={() => onViewChange('mixer')} disabled={view === 'mixer'}>
              Mixer
            </button>
            <button onClick={() => onViewChange('patchbay')} disabled={view === 'patchbay'}>
                Patchbay
            </button>
        </div>
    );
}

export default function Mixer({ onViewChange }: { onViewChange: (v: View) => void }) {
    return (
        <div style = {{ padding: 24 }}>
            <ViewTabs view="mixer" onViewChange={onViewChange} />
            <h1>Mixer coming soon</h1>
        </div>
    );
}