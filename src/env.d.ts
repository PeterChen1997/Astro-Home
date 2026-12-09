/// <reference types="astro/client" />

export {}

declare global {
  type BlogStorageName = 'localStorage' | 'sessionStorage'

  interface BlogStorageArea {
    getItem(key: string): string | null
    /** Returns whether the value was persisted by the browser. */
    setItem(key: string, value: string): boolean
  }

  interface Window {
    WEIXINSHARE: any
    blogStorage: Record<BlogStorageName, BlogStorageArea> & {
      getTheme(): string
      reportFallbacks(report: (storage: BlogStorageName, reason: string) => void): void
    }
  }
}
