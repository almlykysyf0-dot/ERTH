// Published Google MediaPipe model bundles, float16 revision 1. The hashes are
// fixed at build time so a broken local copy cannot be fed to the interpreter.
export const trackingModels = {
  body: {
    path: 'pose_landmarker_full.task',
    size: 9398198,
    hash: '5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1',
  },
  hands: {
    path: 'hand_landmarker.task',
    size: 7819105,
    hash: 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1',
  },
  face: {
    path: 'face_landmarker.task',
    size: 3758596,
    hash: '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
  },
} as const

export type Point = { x: number; y: number; z: number; visibility?: number }
export type Person = { body: Point[]; left?: Point[]; right?: Point[]; face?: Point[] }
export type TrackingOptions = { hands?: boolean; face?: boolean; mask?: boolean; video?: boolean }
export type FrameRequest = { id: number; frame: ImageBitmap; options: TrackingOptions; time: number }
export type FrameReply = {
  id: number
  subjects?: (Person & { mask?: ImageBitmap })[]
  error?: string
  loaded?: (keyof typeof trackingModels)[]
}
