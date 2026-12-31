//tells TypeScript abt window.goldenGain

export {};

declare global {
    interface Window {
        goldenGain?: {
            openHud: () => void;
            closeHud: () => void;
            setHudOpacity: (opacity: number) => void;
            resizeHud: (width, height) => ipcRenderer.send('hud:resize', width, height),
            expandHud: () => void; //close HUD and bring up full mixer
        }
    }
}