import { useState } from 'react'
import type { AudioView } from '../../shared/audio'
import { warn } from '../../shared/warn'

export function ToneButton({ audio, live }: { audio: AudioView; live: boolean }) {
  const [error, setError] = useState('')
  const playing = audio.tone === 'playing'
  const disabled = live || audio.status !== 'ok' || !audio.masterVolume
  async function toggle() {
    try {
      const result = await window.media.tone(!playing)
      setError(result.ok ? '' : result.error)
    } catch (cause) {
      warn('test-tone', cause)
      setError('Could not reach the sound output.')
    }
  }
  return <>
    <button type="button" className={playing ? 'btn destructive' : 'btn'} disabled={!playing && disabled}
      onClick={() => void toggle()}>{playing ? 'Stop test tone' : 'Play test tone · 1.5 s'}</button>
    {audio.tone === 'failed' || error
      ? <span className="warn-text" role="alert">{error || 'Could not play the test tone. Check the output.'}</span>
      : <span className="mute small">{live ? 'Test tone is available off air.' : audio.status === 'stopped' ? 'Restart sound to test.' : disabled
        ? 'Choose a sound output and raise master volume to test.'
        : '440 Hz · −24 dBFS before master volume'}</span>}
  </>
}
