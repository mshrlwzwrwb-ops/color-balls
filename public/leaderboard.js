(() => {
  const apiPath = "/api/leaderboard"
  const databaseName = "color-balls-offline-v1"
  const objectStore = "records"
  const games = ["chain", "mem", "tap"]
  let databasePromise
  let syncing = false
  let currentDialog = null
  let currentGame = "chain"
  let refreshInterval = 0
  let syncTimer = 0

  const copy = () => {
    const he = document.documentElement.lang === "he"
    return he
      ? {
          title: "לוח מובילים",
          close: "סגירה",
          statusOnline: "מתעדכן אוטומטית כל 20 שניות",
          statusOffline: "אין חיבור — מוצגות תוצאות שמורות",
          statusUnavailable: "הלוח לא זמין כרגע; הניקוד נשמר לסנכרון",
          statusUpdated: "עודכן עכשיו",
          pending: "הניקוד ממתין לסנכרון כשהלוח יהיה זמין.",
          nameLabel: "שם משתמש",
          namePrivacy: "שם המשתמש גלוי לכל השחקנים. אין צורך בחשבון.",
          namePlaceholder: "בחרו שם משתמש",
          saveName: "שמור שם משתמש",
          nameSaved: "שם המשתמש נשמר",
          empty: "עדיין אין תוצאות. שחק כדי להופיע כאן.",
          gameNames: { chain: "שרשרת כדורים", mem: "זיכרון כדורים", tap: "לחיצת צבע" },
          guest: "שחקן",
          network: { online: "מחובר", offline: "אופליין" },
        }
      : {
          title: "Leaderboard",
          close: "Close",
          statusOnline: "Auto-refreshes every 20 seconds",
          statusOffline: "Offline — showing saved results",
          statusUnavailable: "Leaderboard unavailable; scores are queued to sync",
          statusUpdated: "Updated just now",
          pending: "Scores are queued until the leaderboard is available.",
          nameLabel: "Username",
          namePrivacy: "Your username is visible to all players. No account is needed.",
          namePlaceholder: "Choose a username",
          saveName: "Save username",
          nameSaved: "Username saved",
          empty: "No scores yet. Play a game to appear here.",
          gameNames: { chain: "Ball Chain", mem: "Ball Memory", tap: "Color Tap" },
          guest: "Guest",
          network: { online: "Online", offline: "Offline" },
        }
  }

  function openDatabase() {
    if (databasePromise) return databasePromise
    databasePromise = new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error("IndexedDB unavailable"))
        return
      }

      const request = indexedDB.open(databaseName, 1)
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(objectStore)) {
          request.result.createObjectStore(objectStore, { keyPath: "key" })
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error("IndexedDB blocked"))
    })
    return databasePromise
  }

  async function readValue(key) {
    try {
      const database = await openDatabase()
      return await new Promise((resolve, reject) => {
        const request = database.transaction(objectStore, "readonly").objectStore(objectStore).get(key)
        request.onsuccess = () => resolve(request.result?.value ?? null)
        request.onerror = () => reject(request.error)
      })
    } catch {
      try {
        const value = localStorage.getItem(`cb-offline:${key}`)
        return value ? JSON.parse(value) : null
      } catch {
        return null
      }
    }
  }

  async function writeValue(key, value) {
    try {
      const database = await openDatabase()
      await new Promise((resolve, reject) => {
        const transaction = database.transaction(objectStore, "readwrite")
        transaction.objectStore(objectStore).put({ key, value })
        transaction.oncomplete = resolve
        transaction.onerror = () => reject(transaction.error)
        transaction.onabort = () => reject(transaction.error)
      })
      return true
    } catch {
      try {
        localStorage.setItem(`cb-offline:${key}`, JSON.stringify(value))
        return true
      } catch {
        return false
      }
    }
  }

  function createPlayerId() {
    if (crypto.randomUUID) return crypto.randomUUID()
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  }

  async function getPlayerId() {
    let playerId = await readValue("player-id")
    if (typeof playerId !== "string" || !/^[0-9a-f-]{36}$/i.test(playerId)) {
      playerId = createPlayerId()
      await writeValue("player-id", playerId)
    }
    return playerId
  }

  async function getPlayerName() {
    const storedName = await readValue("player-name")
    if (typeof storedName !== "string") return ""
    const name = storedName.normalize("NFKC").replace(/[\\p{Cc}\\p{Cf}]/gu, "").trim()
    if (!name || /^Guest-[0-9A-F]{4}$/i.test(name) || /^שחקן-[0-9A-F]{4}$/i.test(name)) return ""
    return name
  }

  async function hasPlayerName() {
    return Boolean(await getPlayerName())
  }

  async function requirePlayerName() {
    if (await hasPlayerName()) return true
    await openLeaderboard()
    return false
  }

  function currentStrings() {
    return copy()
  }

  async function getPendingScores() {
    const pending = await readValue("pending-scores")
    return pending && typeof pending === "object" ? pending : {}
  }

  async function queueScore(game, score) {
    if (!games.includes(game) || !Number.isSafeInteger(score) || score <= 0) return
    const pending = await getPendingScores()
    pending[game] = Math.max(Number(pending[game]) || 0, score)
    await writeValue("pending-scores", pending)
    if (currentDialog) updatePendingMessage(currentDialog)
    if (navigator.onLine) {
      clearTimeout(syncTimer)
      syncTimer = window.setTimeout(() => void syncPendingScores(), 1200)
    }
  }

  async function syncPendingScores() {
    if (syncing || !navigator.onLine) return
    syncing = true

    try {
      const pending = await getPendingScores()
      const playerId = await getPlayerId()
      const playerName = await getPlayerName()

      for (const game of games) {
        const score = Number(pending[game])
        if (!Number.isSafeInteger(score) || score <= 0) continue

        const response = await fetch(apiPath, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ game, playerId, playerName, score }),
          cache: "no-store",
        })
        if (!response.ok) break

        const latestPending = await getPendingScores()
        if (Number(latestPending[game]) === score) {
          delete latestPending[game]
          await writeValue("pending-scores", latestPending)
        }
      }
    } catch {
      return
    } finally {
      syncing = false
      if (currentDialog) updatePendingMessage(currentDialog)
    }
  }

  function updatePendingMessage(dialog) {
    const element = dialog.querySelector("[data-pending]")
    if (!element) return
    const strings = currentStrings()
    void getPendingScores().then((pending) => {
      if (currentDialog !== dialog) return
      element.textContent = Object.values(pending).some((score) => Number(score) > 0) ? strings.pending : ""
    })
  }

  function renderEntries(dialog, entries, game) {
    const list = dialog.querySelector("[data-entries]")
    const strings = currentStrings()
    list.replaceChildren()

    if (!entries.length) {
      const empty = document.createElement("li")
      empty.className = "lb-empty"
      empty.textContent = strings.empty
      list.append(empty)
      return
    }

    entries.forEach((entry, index) => {
      const row = document.createElement("li")
      row.className = "lb-row"
      const rank = document.createElement("span")
      rank.className = "lb-rank"
      rank.textContent = String(index + 1)
      const name = document.createElement("span")
      name.className = "lb-player"
      name.textContent = String(entry.playerName || strings.guest)
      const score = document.createElement("strong")
      score.className = "lb-score"
      score.textContent = Number(entry.score || 0).toLocaleString(document.documentElement.lang === "he" ? "he-IL" : "en-US")
      row.append(rank, name, score)
      list.append(row)
    })
  }

  async function refreshLeaderboard(game, dialog = currentDialog) {
    if (!dialog || currentDialog !== dialog) return
    currentGame = game
    const strings = currentStrings()
    dialog.querySelectorAll("[data-game]").forEach((button) => {
      const selected = button.dataset.game === game
      button.setAttribute("aria-pressed", String(selected))
      button.classList.toggle("is-selected", selected)
    })

    const status = dialog.querySelector("[data-status]")
    const cached = await readValue(`leaderboard:${game}`)
    if (cached && Array.isArray(cached.entries)) renderEntries(dialog, cached.entries, game)

    if (!navigator.onLine) {
      status.textContent = strings.statusOffline
      updatePendingMessage(dialog)
      return
    }

    if (!cached) status.textContent = strings.statusOnline
    try {
      const response = await fetch(`${apiPath}?game=${encodeURIComponent(game)}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
      })
      if (!response.ok) throw new Error("Leaderboard unavailable")
      const data = await response.json()
      if (!Array.isArray(data.entries) || currentDialog !== dialog || currentGame !== game) return
      await writeValue(`leaderboard:${game}`, data)
      renderEntries(dialog, data.entries, game)
      status.textContent = strings.statusUpdated
    } catch {
      status.textContent = strings.statusUnavailable
      if (!cached) renderEntries(dialog, [], game)
    }
    updatePendingMessage(dialog)
  }

  async function saveName(dialog) {
    const input = dialog.querySelector("[data-player-name]")
    const strings = currentStrings()
    const name = input.value.normalize("NFKC").replace(/[\p{Cc}\p{Cf}]/gu, "").trim()
    const length = Array.from(name).length
    if (length < 1 || length > 24) {
      input.setCustomValidity(document.documentElement.lang === "he" ? "הכינוי חייב להכיל 1–24 תווים" : "Nickname must be 1–24 characters")
      input.reportValidity()
      return
    }
    input.setCustomValidity("")
    input.value = name
    await writeValue("player-name", name)

    const pending = await getPendingScores()
    const localScores = { chain: "cb_chain", mem: "cb_mem", tap: "cb_tap" }
    for (const [game, key] of Object.entries(localScores)) {
      let score = 0
      try {
        score = Number(localStorage.getItem(key))
      } catch {}
      if (Number.isSafeInteger(score) && score > 0) pending[game] = Math.max(Number(pending[game]) || 0, score)
    }
    await writeValue("pending-scores", pending)
    await syncPendingScores()
    const status = dialog.querySelector("[data-status]")
    status.textContent = strings.nameSaved
    updatePendingMessage(dialog)
    void refreshLeaderboard(currentGame, dialog)
  }

  function closeLeaderboard(dialog) {
    if (currentDialog !== dialog) return
    currentDialog = null
    window.clearInterval(refreshInterval)
    refreshInterval = 0
    dialog.remove()
  }

  async function openLeaderboard() {
    if (currentDialog) return
    const host = document.querySelector("#view")
    if (!host) return

    const strings = currentStrings()
    const dialog = document.createElement("section")
    dialog.className = "ov lb-view"
    dialog.setAttribute("role", "dialog")
    dialog.setAttribute("aria-modal", "true")
    dialog.setAttribute("aria-labelledby", "lb-title")
    dialog.dir = document.documentElement.dir
    dialog.innerHTML = `
      <div class="in lb-content">
        <header class="lb-heading">
          <div><h2 id="lb-title">${strings.title}</h2><p data-status aria-live="polite"></p></div>
          <button class="ib" type="button" data-close aria-label="${strings.close}">×</button>
        </header>
        <div class="lb-tabs" role="group" aria-label="${strings.title}">
          ${games.map((game) => `<button class="ib" type="button" data-game="${game}" aria-pressed="false">${strings.gameNames[game]}</button>`).join("")}
        </div>
        <form class="lb-name-form" data-name-form>
          <label for="lb-player-name">${strings.nameLabel}</label>
          <div class="lb-name-row"><input id="lb-player-name" data-player-name maxlength="24" autocomplete="nickname" placeholder="${strings.namePlaceholder}" required><button class="ib" type="submit">${strings.saveName}</button></div>
          <p class="lb-privacy">${strings.namePrivacy}</p>
        </form>
        <p class="lb-pending" data-pending aria-live="polite"></p>
        <ol class="lb-list" data-entries aria-live="polite"></ol>
      </div>`

    host.append(dialog)
    currentDialog = dialog
    const input = dialog.querySelector("[data-player-name]")
    input.value = await getPlayerName()
    if (currentDialog !== dialog) return

    dialog.querySelector("[data-close]").addEventListener("click", () => closeLeaderboard(dialog))
    dialog.querySelectorAll("[data-game]").forEach((button) => {
      button.addEventListener("click", () => void refreshLeaderboard(button.dataset.game, dialog))
    })
    dialog.querySelector("[data-name-form]").addEventListener("submit", (event) => {
      event.preventDefault()
      void saveName(dialog)
    })
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeLeaderboard(dialog)
    })
    dialog.querySelector("[data-close]").focus()
    void syncPendingScores()
    void refreshLeaderboard(currentGame, dialog)
    refreshInterval = window.setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void syncPendingScores()
        void refreshLeaderboard(currentGame, dialog)
      }
    }, 20_000)
  }

  function updateNetworkStatus() {
    const badge = document.querySelector("#net-status")
    if (!badge) return
    const strings = currentStrings()
    const online = navigator.onLine
    badge.textContent = online ? strings.network.online : strings.network.offline
    badge.classList.toggle("is-offline", !online)
    badge.setAttribute("aria-label", badge.textContent)
  }

  window.openLeaderboard = openLeaderboard
  window.requirePlayerName = requirePlayerName
  window.recordLocalScore = queueScore
  window.updateNetworkStatus = updateNetworkStatus
  window.addEventListener("online", () => {
    updateNetworkStatus()
    void syncPendingScores()
    if (currentDialog) void refreshLeaderboard(currentGame, currentDialog)
  })
  window.addEventListener("offline", () => {
    updateNetworkStatus()
    if (currentDialog) void refreshLeaderboard(currentGame, currentDialog)
  })
  window.addEventListener("load", updateNetworkStatus, { once: true })
})()
