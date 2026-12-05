/**
 * 预加载脚本：当前桌面版不需要暴露任何 Node API，
 * 保持最小权限（contextIsolation 开启、nodeIntegration 关闭）。
 *
 * 若将来需要文件导出等功能，在此通过 contextBridge 暴露白名单接口。
 */
'use strict';
