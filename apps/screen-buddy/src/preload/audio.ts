// Audio window preload: the play plan in, the device list and import probe answers out. Nothing else.
import { contextBridge, ipcRenderer } from 'electron'
import type { AudioDevice, AudioPlan } from '../shared/audio'

contextBridge.exposeInMainWorld('audio', {
  onPlan(listener: (plan: AudioPlan) => void): void {
    ipcRenderer.on('audio:plan', (_event, plan: AudioPlan) => listener(plan))
  },
  devices: (devices: AudioDevice[]): void => ipcRenderer.send('audio:devices', devices),
  onProbe(listener: (request: { id: number; url: string; kind: 'image' | 'video' | 'audio' }) => void): void {
    ipcRenderer.on('audio:probe', (_event, request: { id: number; url: string; kind: 'image' | 'video' | 'audio' }) => listener(request))
  },
  failed: (url: string): void => ipcRenderer.send('audio:failed', url),
  probed: (id: number, result: unknown): void => ipcRenderer.send('audio:probed', id, result),
})
