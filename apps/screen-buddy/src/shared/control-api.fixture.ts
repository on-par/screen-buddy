// The golden files of control-fixtures/ as typed values, so the compiler holds every field of them to control-api.ts.
// To change one on purpose: edit it here, then run `UPDATE_CONTROL_FIXTURES=1 npx --no-install vitest run
// src/shared/control-api.spec.ts`, which writes both folders. The Swift tests read the second one.
import {
  CONTROL_API_VERSION, type ActionRequest, type ActionResponse, type Capabilities, type ControlState, type HelloResponse,
  type PairRequest, type PairResponse, type ServiceOutline, type SlideText, type SlideTextActionResponse, type StaleSlideErrorResponse,
  type UpdateSlideTextArgs, type WsAccessFrame, type WsHelloFrame, type WsRevokedFrame, type WsServiceChangedFrame, type WsStateFrame,
} from './control-api'

const NOW = 1_798_390_800_000
const STARTED = NOW - 1_200_000
const [LIVE, SERVICE, REVISION] = [STARTED + 41, STARTED + 36, STARTED + 42]
const revisions = { revision: REVISION, liveRevision: LIVE, serviceRevision: SERVICE }

const capabilities: Capabilities = {
  cues: true, layers: true, hold: true, graphics: true, countdownPause: true, video: true, music: true, stageMessage: true, stream: false, macros: true, slideText: false,
}
const host = { id: 'b7c1f0de-5a34-4c1b-9b7e-2f6d1c0a8e55', name: 'Studio Mac' }
const clientId = '3f0c8a1e-2d3b-4d57-9a2e-0e5b6c8f1a11'

const hello: HelloResponse = { app: 'Screen Buddy', appVersion: '0.0.0', api: CONTROL_API_VERSION, host, pairing: true, capabilities }

const pairRequest: PairRequest = { code: '048213', deviceName: 'Booth iPad', scopes: ['read', 'live', 'edit'] }
/** The operator left editing off, so asking for it did not give it. */
const pairResponse: PairResponse = { clientId, token: 'EXAMPLE-ONLY-not-a-real-token-0123456789abc', scopes: ['read', 'live'], host }

const controlState: ControlState = {
  ...revisions,
  now: NOW,
  documentId: 1,
  serviceName: 'Sunday 10 AM',
  onAir: true,
  hold: null,
  hasLogo: true,
  live: { itemId: 'amazing-grace', cueIndex: 0 },
  onScreen: { itemId: 'amazing-grace', slideId: 'amazing-grace-s1-1' },
  next: { itemId: 'amazing-grace', cueIndex: 1 },
  layers: [
    { kind: 'background', name: 'Aurora', cleared: false, opacity: 1 },
    { kind: 'slide', name: 'Amazing Grace', cleared: false, opacity: 1 },
    { kind: 'lowerThird', content: { title: 'Sam Rivera', subtitle: 'Worship leader', hideAfter: 8 }, cleared: true, opacity: 1 },
    { kind: 'overlay', content: { type: 'countdown', itemId: 'countdown-1', startedAt: NOW - 60_000, endsAt: NOW + 240_000 }, cleared: false, opacity: 0.8 },
  ],
  screens: [
    { id: 'screen-1', name: 'Main', layout: 'full', status: 'live', preview: 'live', label: 'Amazing grace! How sweet the sound\nThat saved a wretch like me!' },
    { id: 'screen-2', name: 'Band', layout: 'stage', status: 'live', preview: 'private', label: 'Amazing grace! How sweet the sound\nThat saved a wretch like me!' },
    { id: 'screen-3', name: 'Livestream', layout: 'stream', status: 'stopped', preview: 'off', label: 'Amazing grace! How sweet the sound\nThat saved a wretch like me!' },
  ],
  video: null,
  music: {
    itemId: 'media-4', slideId: 'media-4-1', title: 'Walk-in music', duration: 184.5, queued: false,
    clock: { playing: true, startAt: NOW - 90_000, loop: true }, fadeAt: NOW - 1000,
  },
  stageMessage: { text: 'Two more minutes', screenId: 'screen-2', until: NOW + 30_000 },
  macroRun: { macroId: 'macro-1', name: 'Start the sermon', resumeAt: NOW + 5000, next: 'Clear the overlay' },
}

const serviceOutline: ServiceOutline = {
  revision: REVISION,
  serviceRevision: SERVICE,
  documentId: 1,
  name: 'Sunday 10 AM',
  groups: [{ id: 'group-1', name: 'Worship' }],
  items: [
    { id: 'countdown-1', kind: 'countdown', title: 'Service starts soon', groupId: null, countdown: '5:00', cues: [] },
    {
      id: 'amazing-grace', kind: 'song', title: 'Amazing Grace', groupId: 'group-1', countdown: null,
      cues: [
        {
          cueIndex: 0, slideId: 'amazing-grace-s1-1', section: 'Verse 1', media: null, duration: null, unverified: false,
          lines: ['Amazing grace! How sweet the sound', 'That saved a wretch like me!'],
          edit: { lines: ['Amazing grace! How sweet the sound', 'That saved a wretch like me!'], stateRevision: 'q3Zr0mT1c9vLx7Pa' },
        },
        {
          cueIndex: 1, slideId: 'amazing-grace-s1-2', section: 'Verse 1', media: null, duration: null, unverified: true,
          lines: ['I once was lost, but now am found;', 'Was blind, but now I see.'],
          edit: { lines: ['I once was lost, but now am found;', 'Was blind, but now I see.'], stateRevision: 'Hn2bK8sYw4dUe6Jf' },
        },
      ],
    },
    { id: 'slot-3', kind: 'slot', title: 'Offering song', groupId: 'group-1', countdown: null, cues: [] },
    {
      id: 'media-4', kind: 'media', title: 'Walk-in music', groupId: 'group-1', countdown: null,
      cues: [{ cueIndex: 0, slideId: 'media-4-1', section: 'Audio', lines: [], media: 'audio', duration: 184.5, unverified: false }],
    },
  ],
  macros: [
    { id: 'macro-1', name: 'Start the sermon', problem: null },
    { id: 'macro-2', name: 'Band view', problem: 'There is no Stage screen called Choir.' },
  ],
  lowerThirds: [{ id: 'lower-third-1', title: 'Sam Rivera', subtitle: 'Worship leader', hideAfter: 8 }],
}

const actionRequest: ActionRequest = {
  commandId: '0d9f6a52-7c1e-4a83-8f0b-6b1d2e3c4a5f', baseRevision: REVISION, args: { itemId: 'amazing-grace', cueIndex: 1 },
}
const actionResponse: ActionResponse = { ok: true, revision: REVISION + 1, liveRevision: REVISION + 1, serviceRevision: SERVICE }

const slide = { itemId: 'amazing-grace', slideId: 'amazing-grace-s1-1' }
const updateSlideTextRequest: ActionRequest<UpdateSlideTextArgs> = {
  commandId: '9b1e4c70-3a5d-4f26-b8c4-1d7e0f9a2b3c',
  baseRevision: REVISION,
  args: { ...slide, lines: ['Amazing grace, how sweet the sound', 'That saved a wretch like me!'], stateRevision: 'q3Zr0mT1c9vLx7Pa' },
}
const updateSlideTextResponse: SlideTextActionResponse = {
  ok: true, revision: REVISION + 1, liveRevision: LIVE, serviceRevision: REVISION + 1,
  slide: { ...slide, lines: ['Amazing grace, how sweet the sound', 'That saved a wretch like me!'], stateRevision: 'V5gXo1RtB7iNz3Ck' },
  onScreen: true,
}
const current: SlideText = { ...slide, lines: ['Amazing grace, how sweet the sound', 'That saved a soul like me!'], stateRevision: 'Wd8uE2pQm6hSy0Al' }
const staleSlide: StaleSlideErrorResponse = {
  ok: false, code: 'stale_slide', error: 'Someone changed this slide. Look at the new words and try again.', revision: REVISION + 1, current,
}

const frame = { v: 1, revision: REVISION, ts: NOW } as const
const wsHello: WsHelloFrame = { ...frame, type: 'hello', data: { api: CONTROL_API_VERSION, clientId, scopes: ['read', 'live'], capabilities, state: controlState } }
/** Off air, with a paused video, the logo held and the other shapes `control-state` does not have. */
const wsState: WsStateFrame = {
  ...frame, type: 'state',
  data: {
    ...controlState,
    onAir: false,
    hold: 'logo',
    live: { itemId: 'media-5', cueIndex: 0 },
    onScreen: { itemId: 'media-5', slideId: 'media-5-1' },
    next: null,
    layers: [
      { kind: 'background', name: null, cleared: false, opacity: 1 },
      { kind: 'slide', name: 'Baptism story', cleared: false, opacity: 1 },
      { kind: 'lowerThird', content: null, cleared: false, opacity: 1 },
      { kind: 'overlay', content: { type: 'message', text: 'Please move the blue car', placement: 'banner' }, cleared: false, opacity: 1 },
    ],
    screens: [{ id: 'screen-1', name: 'Main', layout: 'full', status: 'ready', preview: 'off', label: 'Logo' }],
    video: {
      itemId: 'media-5', slideId: 'media-5-1', title: 'Baptism story', kind: 'video', duration: 92.4, queued: false,
      clock: { playing: false, position: 12.5 }, end: 'advance',
    },
    music: null,
    stageMessage: null,
    macroRun: null,
  },
}
const wsServiceChanged: WsServiceChangedFrame = { ...frame, type: 'service.changed', data: { serviceRevision: SERVICE, documentId: 1 } }
const wsAccess: WsAccessFrame = { ...frame, type: 'access', data: { scopes: ['read', 'live', 'edit'] } }
const wsRevoked: WsRevokedFrame = { ...frame, type: 'revoked', data: { reason: 'host' } }

export const FIXTURES = {
  'hello.json': hello,
  'pair-request.json': pairRequest,
  'pair-response.json': pairResponse,
  'control-state.json': controlState,
  'service-outline.json': serviceOutline,
  'action-request.json': actionRequest,
  'action-response.json': actionResponse,
  'update-slide-text-request.json': updateSlideTextRequest,
  'update-slide-text-response.json': updateSlideTextResponse,
  'error-stale-slide.json': staleSlide,
  'ws-hello.json': wsHello,
  'ws-state.json': wsState,
  'ws-service-changed.json': wsServiceChanged,
  'ws-access.json': wsAccess,
  'ws-revoked.json': wsRevoked,
}
