import { useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import './PwaUpdatePrompt.css'

const PwaUpdatePrompt = () => {
  const [updateFailed, setUpdateFailed] = useState(false)
  const [isUpdating, setIsUpdating] = useState(false)
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    immediate: true,
    onRegisterError(error) {
      console.error('Nexus service worker registration failed.', error)
    },
  })

  if (!needRefresh) return null

  const applyUpdate = async () => {
    setIsUpdating(true)
    setUpdateFailed(false)

    try {
      await updateServiceWorker(true)
    } catch (error) {
      console.error('Nexus service worker update failed.', error)
      setIsUpdating(false)
      setUpdateFailed(true)
    }
  }

  const dismissUpdate = () => {
    setNeedRefresh(false)
    setUpdateFailed(false)
  }

  return (
    <aside className="pwa-update-prompt" role="status" aria-live="polite">
      <div className="pwa-update-copy">
        <strong>Update available</strong>
        <span>
          {updateFailed
            ? 'The update could not be applied. Try again when ready.'
            : 'A new version of Nexus is ready.'}
        </span>
      </div>
      <div className="pwa-update-actions">
        <button type="button" onClick={applyUpdate} disabled={isUpdating}>
          {isUpdating ? 'Updating...' : 'Update'}
        </button>
        <button type="button" className="pwa-update-later" onClick={dismissUpdate} disabled={isUpdating}>
          Later
        </button>
      </div>
    </aside>
  )
}

export default PwaUpdatePrompt
