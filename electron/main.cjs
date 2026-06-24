const { app, BrowserWindow } = require('electron');
const path = require('path');

const isDev = process.env.NODE_ENV === 'development';

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    autoHideMenuBar: true, // Hide default Windows menu
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      // enable webSecurity but allow local files
      webSecurity: true 
    }
  });

  if (isDev) {
    win.loadURL('http://localhost:5173');
  } else {
    // In production, load the built Vite HTML file
    win.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
