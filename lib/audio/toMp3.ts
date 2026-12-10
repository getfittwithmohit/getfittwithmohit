// Converts any recording the browser can decode (iPhone MP4/AAC, Chrome or
// Android WebM/Opus, Firefox Ogg) into a mono MP3, the one audio format that
// plays on every phone and browser. Runs entirely on the device.

type AnyAudioContext = typeof AudioContext

function audioContextClass(): AnyAudioContext | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { AudioContext?: AnyAudioContext; webkitAudioContext?: AnyAudioContext }
  return w.AudioContext || w.webkitAudioContext || null
}

function decode(ctx: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  // Older Safari only supports the callback form
  return new Promise((resolve, reject) => {
    const p = ctx.decodeAudioData(data, resolve, reject)
    if (p && typeof p.then === 'function') p.then(resolve, reject)
  })
}

export async function toMp3(input: Blob, kbps = 64): Promise<Blob> {
  const Ctx = audioContextClass()
  if (!Ctx) throw new Error('This browser cannot convert audio')
  const ctx = new Ctx()
  let audio: AudioBuffer
  try {
    audio = await decode(ctx, await input.arrayBuffer())
  } finally {
    ctx.close?.().catch(() => {})
  }

  // Mix down to mono
  const len = audio.length
  const mono = new Float32Array(len)
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const ch = audio.getChannelData(c)
    for (let i = 0; i < len; i++) mono[i] += ch[i] / audio.numberOfChannels
  }
  const pcm = new Int16Array(len)
  for (let i = 0; i < len; i++) {
    const s = Math.max(-1, Math.min(1, mono[i]))
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff
  }

  const { Mp3Encoder } = await import('@breezystack/lamejs')
  const enc = new Mp3Encoder(1, audio.sampleRate, kbps)
  const parts: Uint8Array[] = []
  const block = 1152
  for (let i = 0; i < len; i += block) {
    const out = enc.encodeBuffer(pcm.subarray(i, i + block))
    if (out.length) parts.push(new Uint8Array(out))
    // Let the screen breathe on long recordings
    if (i % (block * 400) === 0) await new Promise(r => setTimeout(r, 0))
  }
  const end = enc.flush()
  if (end.length) parts.push(new Uint8Array(end))
  return new Blob(parts as BlobPart[], { type: 'audio/mpeg' })
}
