// Also used as an inline script before theme initialization and island hydration.
if (typeof window !== 'undefined' && !window.blogStorage) {
  const fallbacks = new Map()
  let reportFallback

  function createStorage(name) {
    const memory = new Map()

    function recordFallback(error) {
      if (fallbacks.has(name)) return
      const reason = error?.name || 'Error'
      fallbacks.set(name, reason)
      reportFallback?.(name, reason)
    }

    return {
      getItem(key) {
        const cached = memory.get(key)
        // A failed write may have left an older value in browser storage.
        if (cached?.pending) return cached.value

        try {
          const value = window[name].getItem(key)
          memory.set(key, { value, pending: false })
          return value
        } catch (error) {
          recordFallback(error)
          return cached?.value ?? null
        }
      },
      setItem(key, value) {
        try {
          window[name].setItem(key, value)
        } catch (error) {
          memory.set(key, { value, pending: true })
          recordFallback(error)
          return false
        }

        memory.set(key, { value, pending: false })
        return true
      }
    }
  }

  const localStorage = createStorage('localStorage')
  window.blogStorage = {
    localStorage,
    sessionStorage: createStorage('sessionStorage'),
    getTheme() {
      return localStorage.getItem('theme') ||
        (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    },
    reportFallbacks(report) {
      reportFallback = report
      for (const [name, reason] of fallbacks) report(name, reason)
    }
  }
}
