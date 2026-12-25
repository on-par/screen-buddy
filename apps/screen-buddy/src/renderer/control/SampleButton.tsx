import { warn } from '../../shared/warn'

/** Fills an empty service with the sample Sunday, so there is something to click straight away. */
export const SampleButton = () => (
  <button type="button" className="btn" title="Practice with a ready made Sunday service"
    onClick={() => void window.files.command('sample').catch((error: unknown) => warn('sample-open', error))}>
    Open sample service
  </button>
)
