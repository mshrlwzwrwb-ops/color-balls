const CACHE_VERSION = "v10"
const CACHE_NAME = `color-balls-shell-${CACHE_VERSION}`
const APP_SHELL = [
  `/color-balls-game.html?offline=${CACHE_VERSION}`,
  `/leaderboard.js?offline=${CACHE_VERSION}`,
  `/manifest.webmanifest?offline=${CACHE_VERSION}`,
  `/color-balls-icon-192.png?offline=${CACHE_VERSION}`,
  `/color-balls-icon-512.png?offline=${CACHE_VERSION}`,
]

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(APP_SHELL)
      await self.skipWaiting()
    }),
  )
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then(async (keys) => {
      await Promise.all(
        keys
          .filter((key) => key.startsWith("color-balls-shell-") && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      )
      await self.clients.claim()
    }),
  )
})

self.addEventListener("fetch", (event) => {
  const { request } = event
  const url = new URL(request.url)

  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) {
    return
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cachedPage = await caches.match(request, { ignoreSearch: true })
        return cachedPage || (await caches.match("/color-balls-game.html", { ignoreSearch: true })) || Response.error()
      }),
    )
    return
  }

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then(async (cached) => {
      if (cached) return cached

      try {
        const response = await fetch(request)
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME)
          void cache.put(request, response.clone())
        }
        return response
      } catch {
        return new Response("Offline", { status: 503, statusText: "Offline" })
      }
    }),
  )
})
