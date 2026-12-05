/**
 * 日麻教练 —— Electron 主进程
 *
 * 纯离线：不联网、不加载远程内容，只读本地的 app/ 目录。
 */
const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');

// app/ 目录：打包后位于 resources/app/app，开发时位于项目上级目录
function resolveWebRoot() {
  const candidates = [];
  // 打包后：resources/app
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'app'));
  // 开发时：desktop/ 的上一级
  candidates.push(path.join(__dirname, '..', 'app'));
  candidates.push(path.join(__dirname, 'app'));
  for (const p of candidates) {
    if (fs.existsSync(path.join(p, 'index.html'))) return p;
  }
  return candidates[0];
}

const WEB_ROOT = resolveWebRoot();
const BASE = 'https://appassets.electron/';

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 640,
    backgroundColor: '#0f1216',
    title: '日麻教练',
    icon: path.join(WEB_ROOT, 'tiles', '33.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  // 拦截虚拟域名请求，从本地读取文件（保证 ES Module 可正常加载）
  win.webContents.session.protocol.handle('https', async (request) => {
    const url = new URL(request.url);
    if (url.origin !== 'https://appassets.electron') {
      return new Response('Not found', { status: 404 });
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/' || rel === '') rel = '/index.html';
    const filePath = path.join(WEB_ROOT, rel);
    // 安全：禁止越出 WEB_ROOT
    if (!filePath.startsWith(WEB_ROOT)) {
      return new Response('Forbidden', { status: 403 });
    }
    try {
      const data = fs.readFileSync(filePath);
      return new Response(data, { headers: { 'content-type': mimeOf(filePath) } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });

  win.loadURL(BASE + 'index.html');

  // 外部链接用系统浏览器打开
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  win.on('closed', () => {
    win = null;
  });
}

function mimeOf(p) {
  const ext = path.extname(p).toLowerCase();
  const map = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.json': 'application/json; charset=utf-8',
  };
  return map[ext] || 'application/octet-stream';
}

// 精简菜单（保留复制粘贴）
function buildMenu() {
  const template = [
    {
      label: '文件',
      submenu: [{ role: 'quit', label: '退出' }],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  buildMenu();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
