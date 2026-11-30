import { contextBridge, ipcRenderer } from 'electron';

// The only bridge between the window and the main process: one generic, validated call.
contextBridge.exposeInMainWorld('itemApi', {
  call: (method: string, arg?: unknown) => ipcRenderer.invoke('api', method, arg),
  platform: process.platform,
});
