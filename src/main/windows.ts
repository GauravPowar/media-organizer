import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import { APP_NAME } from '../shared/constants';

function attachNavigationGuards(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  win.webContents.on('will-navigate', (event, targetUrl) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    const isAllowedDev = devUrl ? targetUrl.startsWith(devUrl) : false;
    const isAllowedFile = targetUrl.startsWith('file://');
    if (!isAllowedDev && !isAllowedFile) {
      event.preventDefault();
    }
  });
}

export function createMainWindow(): BrowserWindow {
  const { workAreaSize } = screen.getPrimaryDisplay();
  const width = Math.min(1440, Math.max(1080, Math.round(workAreaSize.width * 0.85)));
  const height = Math.min(900, Math.max(700, Math.round(workAreaSize.height * 0.85)));

  const preloadPath = path.resolve(__dirname, '../preload/index.js');

  const mainWindow = new BrowserWindow({
    title: APP_NAME,
    width,
    height,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: '#141414',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  attachNavigationGuards(mainWindow);

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    const indexHtmlPath = path.resolve(__dirname, '../../dist/index.html');
    void mainWindow.loadFile(indexHtmlPath);
  }

  return mainWindow;
}

export function createPlayerOverlayWindow(parent: BrowserWindow): BrowserWindow {
  const preloadPath = path.resolve(__dirname, '../preload/index.js');
  const bounds = parent.getContentBounds();

  const overlay = new BrowserWindow({
    parent,
    x: bounds.x,
    y: bounds.y,
    width: Math.max(320, bounds.width),
    height: Math.max(240, bounds.height),
    transparent: true,
    frame: false,
    skipTaskbar: true,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  });

  attachNavigationGuards(overlay);

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void overlay.loadURL(`${devServerUrl.replace(/\/$/, '')}/player-overlay.html`);
  } else {
    const overlayHtmlPath = path.resolve(__dirname, '../../dist/player-overlay.html');
    void overlay.loadFile(overlayHtmlPath);
  }

  return overlay;
}

export function createPipHostWindow(bounds: {
  x: number;
  y: number;
  width: number;
  height: number;
}): BrowserWindow {
  const pipHost = new BrowserWindow({
    title: `${APP_NAME} — Picture in Picture`,
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 280,
    minHeight: 158,
    frame: false,
    thickFrame: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    backgroundColor: '#000000',
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  });

  pipHost.setAlwaysOnTop(true, 'floating');
  attachNavigationGuards(pipHost);
  void pipHost.loadURL('data:text/html;charset=utf-8,%3Cbody%20style%3D%22margin%3A0%3Bbackground%3A%23000%22%3E%3C/body%3E');
  return pipHost;
}

export function createPipOverlayWindow(pipHost: BrowserWindow): BrowserWindow {
  const preloadPath = path.resolve(__dirname, '../preload/index.js');
  const bounds = pipHost.getBounds();

  const pipOverlay = new BrowserWindow({
    parent: pipHost,
    x: bounds.x,
    y: bounds.y,
    width: Math.max(280, bounds.width),
    height: Math.max(158, bounds.height),
    transparent: true,
    frame: false,
    skipTaskbar: true,
    hasShadow: false,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    alwaysOnTop: true,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  });

  pipOverlay.setAlwaysOnTop(true, 'floating');
  attachNavigationGuards(pipOverlay);

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void pipOverlay.loadURL(`${devServerUrl.replace(/\/$/, '')}/player-overlay.html?pip=1`);
  } else {
    const overlayHtmlPath = path.resolve(__dirname, '../../dist/player-overlay.html');
    void pipOverlay.loadFile(overlayHtmlPath, { query: { pip: '1' } });
  }

  return pipOverlay;
}
