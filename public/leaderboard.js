(() => {
  const apiPath = "/api/leaderboard"
  const databaseName = "color-balls-offline-v1"
  const objectStore = "records"
  const games = ["chain", "mem", "tap"]
  let databasePromise
  let syncing = false
  let currentDialog = null
  let currentGame = "chain"
  let refreshController = null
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
          nameLabel: "כינוי ציבורי",
          namePrivacy: "הכינוי גלוי לכל השחקנים. אין צורך בחשבון.",
          namePlaceholder: "הכינוי שלך",
          saveName: "שמור כינוי",
          nameSaved: "הכינוי נשמר",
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
          nameLabel: "Public nickname",
          namePrivacy: "This nickname is visible to all players. No account is needed.",
          namePlaceholder: "Your nickname",
          saveName: "Save name",
          nameSaved: "Nickname saved",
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
    if (typeof storedName === "string" && storedName.trim()) return storedName
    const strings = copy()
    const name = `${strings.guest}-${(await getPlayerId()).slice(0, 4).toUpperCase()}`
    await writeValue("player-name", name)
    return name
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

    if (!entries.length) {
      const existingEmptyState = list.firstElementChild
      if (list.children.length === 1 && existingEmptyState?.classList.contains("lb-empty")) return
      const empty = document.createElement("li")
      empty.className = "lb-empty"
      empty.textContent = strings.empty
      list.replaceChildren(empty)
      return
    }

    const formattedEntries = entries.map((entry, index) => ({
      rank: String(index + 1),
      playerName: String(entry.playerName || strings.guest),
      score: Number(entry.score || 0).toLocaleString(document.documentElement.lang === "he" ? "he-IL" : "en-US"),
    }))
    const rows = Array.from(list.querySelectorAll(".lb-row"))
    const unchanged = rows.length === formattedEntries.length && formattedEntries.every((entry, index) => {
      const row = rows[index]
      return row.children[0]?.textContent === entry.rank &&
        row.children[1]?.textContent === entry.playerName &&
        row.children[2]?.textContent === entry.score
    })
    if (unchanged) return

    if (rows.length === 0) list.replaceChildren()
    rows.slice(formattedEntries.length).forEach((row) => row.remove())
    formattedEntries.forEach((entry, index) => {
      let row = rows[index]
      if (!row) {
        row = document.createElement("li")
        row.className = "lb-row"
        const rank = document.createElement("span")
        rank.className = "lb-rank"
        const name = document.createElement("span")
        name.className = "lb-player"
        const score = document.createElement("strong")
        score.className = "lb-score"
        row.append(rank, name, score)
        list.append(row)
      }
      row.children[0].textContent = entry.rank
      row.children[1].textContent = entry.playerName
      row.children[2].textContent = entry.score
    })
  }

  async function refreshLeaderboard(game, dialog = currentDialog) {
    if (!dialog || currentDialog !== dialog) return
    currentGame = game
    refreshController?.abort()
    const requestController = new AbortController()
    refreshController = requestController
    const isCurrentRequest = () => currentDialog === dialog && currentGame === game && refreshController === requestController
    const strings = currentStrings()
    dialog.querySelectorAll("[data-game]").forEach((button) => {
      const selected = button.dataset.game === game
      button.setAttribute("aria-pressed", String(selected))
      button.classList.toggle("is-selected", selected)
    })

    const status = dialog.querySelector("[data-status]")
    const cached = await readValue(`leaderboard:${game}`)
    if (!isCurrentRequest()) return
    if (cached && Array.isArray(cached.entries)) renderEntries(dialog, cached.entries, game)

    if (!navigator.onLine) {
      if (status.textContent !== strings.statusOffline) status.textContent = strings.statusOffline
      updatePendingMessage(dialog)
      return
    }

    if (!cached && status.textContent !== strings.statusOnline) status.textContent = strings.statusOnline
    try {
      const response = await fetch(`${apiPath}?game=${encodeURIComponent(game)}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: requestController.signal,
      })
      if (!isCurrentRequest()) return
      if (!response.ok) throw new Error("Leaderboard unavailable")
      const data = await response.json()
      if (!Array.isArray(data.entries) || !isCurrentRequest()) return
      await writeValue(`leaderboard:${game}`, data)
      if (!isCurrentRequest()) return
      renderEntries(dialog, data.entries, game)
      if (status.textContent !== strings.statusUpdated) status.textContent = strings.statusUpdated
    } catch {
      if (requestController.signal.aborted || !isCurrentRequest()) return
      if (status.textContent !== strings.statusUnavailable) status.textContent = strings.statusUnavailable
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
    refreshController?.abort()
    refreshController = null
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
          <div class="lb-name-row"><input id="lb-player-name" data-player-name maxlength="24" autocomplete="nickname" required><button class="ib" type="submit">${strings.saveName}</button></div>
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
