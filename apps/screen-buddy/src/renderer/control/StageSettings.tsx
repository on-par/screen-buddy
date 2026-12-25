// What one Stage screen shows (issue 17): a preset, or its own choice of parts. The audience's screens never change here,
// so these apply at once, live or not.
import { useState } from 'react'
import { presetOf, STAGE_FIELDS, STAGE_PRESETS, type StageFields } from '../../shared/stage'
import type { ScreenView } from '../../shared/view'
import { act } from './parts'
import './stage.css'

const FIELD_NAMES = { next: 'Next slide', nextItem: 'Next item title', notes: 'Speaker notes', clock: 'Clock', countdown: 'Countdown' } as const
const PRESET_NAMES = { worship: 'Worship', sermon: 'Sermon' } as const

export function StageSettings({ screen }: { screen: ScreenView }) {
  const [error, setError] = useState('')
  const set = async (fields: StageFields) => {
    const result = await act({ type: 'set_stage_fields', screenId: screen.id, fields })
    setError(result?.ok ? '' : (result?.error ?? "Couldn't update screen. Try again."))
  }
  const preset = presetOf(screen.stage)
  return (
    <>
      <div className="media-row" role="group" aria-label="Stage view">
        {(['worship', 'sermon'] as const).map((name) => (
          <button key={name} type="button" className="btn" aria-pressed={preset === name} onClick={() => void set(STAGE_PRESETS[name])}>
            {PRESET_NAMES[name]}
          </button>
        ))}
      </div>
      <fieldset className="stage-fields" aria-label="Show with the current words">
        {STAGE_FIELDS.map((field) => (
          <label key={field}>
            <input type="checkbox" checked={screen.stage[field]} onChange={(event) => void set({ ...screen.stage, [field]: event.target.checked })} />
            {FIELD_NAMES[field]}
          </label>
        ))}
      </fieldset>
      {error && <div className="error" role="alert">{error}</div>}
    </>
  )
}
