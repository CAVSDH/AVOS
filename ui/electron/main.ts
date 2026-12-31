//main process, opens golden gain windows and loads react

import { app, BrowserWindow, ipcMain, screen } from 'electron';
import { fileURLToPath } from 'node:url';

const PAGE = 'http://localhost:5173';
const preload = fileURLToPath(new URL('./preload.cjs', import.meta.url));

let mainWin: BrowserWindow | null = null;
let hudWin: BrowserWindow | null = null;

   function createMainWindow() {
     mainWin = new BrowserWindow({
       width: 1440,
       height: 900,
       minWidth: 1200,
       minHeight: 760,
       webPreferences: { contextIsolation: true, nodeIntegration: false, preload },
     });
    mainWin.loadURL(PAGE);
    mainWin.on('closed', () => {
      mainWin = null;
     });
   }

   //floating HUD: small, no title bar, see thru, always on top
   function openHud() {
    if (hudWin) {
      hudWin.show();
      hudWin.focus();
      return;
    }
    const { workArea } = screen.getPrimaryDisplay();
    hudWin = new BrowserWindow({
      width: 320,
      height: 500,
      x: workArea.x + workArea.width - 340,
      y: workArea.y + 20,
      frame: false,
      transparent: true,
      resizable: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      webPreferences: { contextIsolation: true, nodeIntegration: false, preload },
    });
    hudWin.setAlwaysOnTop(true, 'floating');
    hudWin.loadURL(PAGE + '/#hud');
    hudWin.on('closed', () => {
      hudWin = null;
    });
   }

   //messages from the pages sent thru preload.cjs
   ipcMain.on('hud:open', () => openHud());
   ipcMain.on('hud:close', () => hudWin?.close());
   ipcMain.on('hud:opacity', (_event, opacity: number) => hudWin?.setOpacity(opacity));
   ipcMain.on('hud.resize', (_event, width: number, height: number) => {
    hudWin?.setSize(Math.round(width), Math.round(height));
   });
   ipcMain.on('hud:expand', () => {
    if (mainWin) {
      if (mainWin.isMinimized()) mainWin.restore();
      mainWin.show();
      mainWin.focus();
    } else {
      createMainWindow();
    }
    hudWin?.close();
   });

   app.whenReady().then(createMainWindow);