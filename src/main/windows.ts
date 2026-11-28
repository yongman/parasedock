type WindowVisibility = { isVisible: () => boolean }

export function hideSearchWindow(
  reason: 'blur' | 'dismiss',
  effects: {
    platform: string
    search: { hide: () => void }
    manager: WindowVisibility
    hideApp: () => void
  },
) {
  effects.search.hide()
  if (reason === 'dismiss' && effects.platform === 'darwin' && !effects.manager.isVisible()) effects.hideApp()
}
