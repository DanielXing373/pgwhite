<!-- PGWhite WeRead Import (Beta). Text follows the site language (zh / en). -->
<template>
  <div class="import-page">
    <header class="import-header">
      <h1 class="import-title">
        {{ t('import.title') }}
        <span class="beta-badge">{{ t('import.beta') }}</span>
      </h1>
      <p class="import-sub">{{ t('import.sub') }}</p>
      <NuxtLink to="/" class="import-home-link">{{ t('import.back') }}</NuxtLink>
    </header>

    <section class="import-card">
      <label class="import-label" for="invite-code">{{ t('import.inviteLabel') }}</label>
      <input
        id="invite-code"
        v-model="inviteCode"
        class="import-input"
        type="password"
        autocomplete="off"
        :placeholder="t('import.invitePlaceholder')"
        :disabled="running || loading"
      />
      <p class="import-hint">{{ t('import.inviteHint') }}</p>
      <label class="import-label" for="weread-key">{{ t('import.keyLabel') }}</label>
      <input
        id="weread-key"
        v-model="apiKey"
        class="import-input"
        type="password"
        autocomplete="off"
        placeholder="wrk-…"
        :disabled="running || loading"
      />
      <div class="import-actions">
        <button class="import-btn" type="button" :disabled="running || loading || !apiKey.trim() || !inviteCode.trim()" @click="loadNotebooks">
          {{ loading ? t('import.loading') : t('import.loadBooks') }}
        </button>
      </div>
      <p v-if="error" class="import-error">{{ error }}</p>
    </section>

    <section v-if="running || progress.total" class="import-card import-progress-card">
      <p class="import-safety-title">{{ t('import.safetyTitle') }}</p>
      <p class="import-safety-body">{{ t('import.safetyBody') }}</p>
      <div class="progress-track" role="progressbar" :aria-valuenow="progress.done" :aria-valuemax="progress.total">
        <div class="progress-fill" :style="{ width: progressPercent + '%' }" />
      </div>
      <p class="progress-line">
        {{ t('import.progress', { done: progress.done, total: progress.total }) }}
        <template v-if="running">
          · {{ etaMinutes == null ? t('import.etaUnknown') : t('import.eta', { min: etaMinutes }) }}
        </template>
      </p>
      <p v-if="running && progress.currentTitle" class="progress-line">
        {{ t('import.current', { title: progress.currentTitle }) }}
      </p>
      <p v-if="!running && stopped" class="progress-line">{{ t('import.stopped') }}</p>
      <p v-else-if="!running && summary" class="progress-line progress-done">{{ t('import.done') }}</p>
      <div v-if="running" class="import-actions">
        <button class="import-btn import-btn--ghost" type="button" :disabled="stopRequested" @click="stopRequested = true">
          {{ t('import.stop') }}
        </button>
      </div>
    </section>

    <section v-if="summary" class="import-card import-result">
      <h2 class="import-h2">{{ t('import.resultTitle') }}</h2>
      <p>
        {{ t('import.resultSummary', { books: bookResults.length, quotes: totalNewQuotes, published: totalPublished }) }}
      </p>
      <p class="import-hint">{{ t('import.resultStatus', { id: summary.importId, status: summary.status }) }}</p>
    </section>

    <section v-if="books.length" class="import-card">
      <div class="import-picker-head">
        <h2 class="import-h2">{{ t('import.notebooks', { n: books.length }) }}</h2>
        <div class="import-actions">
          <button class="import-btn import-btn--ghost" type="button" :disabled="running" @click="selectNew">
            {{ t('import.selectNew') }}
          </button>
          <button class="import-btn import-btn--ghost" type="button" :disabled="running" @click="selectAll">
            {{ t('import.selectAll') }}
          </button>
          <button class="import-btn import-btn--ghost" type="button" :disabled="running" @click="selectedIds = []">
            {{ t('import.selectNone') }}
          </button>
          <button
            class="import-btn import-btn--primary"
            type="button"
            :disabled="running || selectedIds.length === 0"
            @click="runImport"
          >
            {{ t('import.importSelected', { n: selectedIds.length }) }}
          </button>
        </div>
      </div>
      <ul class="book-list">
        <li v-for="b in books" :key="b.bookId" class="book-row">
          <label class="book-row-label">
            <input v-model="selectedIds" type="checkbox" :value="b.bookId" :disabled="running" />
            <img
              v-if="b.cover"
              class="book-cover"
              :src="b.cover"
              :alt="b.title"
              loading="lazy"
              referrerpolicy="no-referrer"
            />
            <div v-else class="book-cover book-cover--ph" aria-hidden="true" />
            <div class="book-meta">
              <div class="book-title">
                {{ b.title }}
                <span v-if="b.importedQuotes > 0" class="book-imported">
                  {{ t('import.importedBadge', { n: b.importedQuotes }) }}
                </span>
              </div>
              <div class="book-author">{{ b.author }}</div>
              <div class="book-stats">
                {{ t('import.stats', { p: b.readingProgress, notes: b.noteCount, reviews: b.reviewCount }) }}
              </div>
              <div v-if="resultByBook[b.bookId]" class="book-result" :class="{ 'book-result--error': resultByBook[b.bookId]!.error }">
                <template v-if="resultByBook[b.bookId]!.error">
                  {{ t('import.bookFailed', { error: resultByBook[b.bookId]!.error }) }}
                </template>
                <template v-else>
                  {{
                    t('import.bookResult', {
                      quotes: resultByBook[b.bookId]!.newQuotes,
                      published: resultByBook[b.bookId]!.publishedQuotes,
                      notes: resultByBook[b.bookId]!.newNotes,
                      already: resultByBook[b.bookId]!.alreadyImported
                    })
                  }}
                  <NuxtLink
                    v-if="resultByBook[b.bookId]!.pgBookId"
                    class="import-home-link"
                    :to="{ path: '/', query: { books: String(resultByBook[b.bookId]!.pgBookId) } }"
                  >
                    {{ t('import.view') }}
                  </NuxtLink>
                </template>
              </div>
            </div>
          </label>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup lang="ts">
type NotebookBook = {
  bookId: string
  title: string
  author: string
  cover: string | null
  readingProgress: number
  noteCount: number
  reviewCount: number
  importedQuotes: number
}

type BookResult = {
  bookId: string
  pgBookId: number | null
  newQuotes: number
  publishedQuotes: number
  newNotes: number
  alreadyImported: number
  error: string | null
}

type ImportSummary = { importId: number; status: string }

const { t } = useI18n()
const apiKey = ref('')
/** Kept in page memory only; sent with every import request and checked by the server. */
const inviteCode = ref('')
const books = ref<NotebookBook[]>([])
const selectedIds = ref<string[]>([])
const loading = ref(false)
const running = ref(false)
const stopRequested = ref(false)
const stopped = ref(false)
const error = ref('')
const summary = ref<ImportSummary | null>(null)
const bookResults = ref<BookResult[]>([])
const progress = reactive({ done: 0, total: 0, currentTitle: '', startedAt: 0 })

const resultByBook = computed(() => Object.fromEntries(bookResults.value.map(r => [r.bookId, r])))
const progressPercent = computed(() =>
  progress.total ? Math.round((progress.done / progress.total) * 100) : 0
)
const etaMinutes = computed(() => {
  if (progress.done === 0 || !progress.startedAt) return null
  const perBook = (Date.now() - progress.startedAt) / progress.done
  return Math.max(1, Math.ceil((perBook * (progress.total - progress.done)) / 60000))
})
const totalNewQuotes = computed(() => bookResults.value.reduce((s, r) => s + r.newQuotes, 0))
const totalPublished = computed(() => bookResults.value.reduce((s, r) => s + r.publishedQuotes, 0))

function errorText(e: unknown, fallback: string): string {
  const err = e as { data?: { statusMessage?: string }; statusMessage?: string; message?: string; statusCode?: number }
  if (err?.statusCode === 403) return t('import.inviteRejected')
  return err?.data?.statusMessage || err?.statusMessage || err?.message || fallback
}

function selectNew() {
  selectedIds.value = books.value.filter(b => b.importedQuotes === 0).map(b => b.bookId)
}

function selectAll() {
  selectedIds.value = books.value.map(b => b.bookId)
}

function warnBeforeLeave(e: BeforeUnloadEvent) {
  if (!running.value) return
  e.preventDefault()
  e.returnValue = t('import.leaveWarning')
}

onMounted(() => window.addEventListener('beforeunload', warnBeforeLeave))
onBeforeUnmount(() => window.removeEventListener('beforeunload', warnBeforeLeave))
onBeforeRouteLeave(() => (running.value ? window.confirm(t('import.leaveWarning')) : true))

async function loadNotebooks() {
  error.value = ''
  loading.value = true
  try {
    const data = await $fetch<{ books: NotebookBook[] }>('/api/weread/notebooks', {
      method: 'POST',
      body: { inviteCode: inviteCode.value.trim(), apiKey: apiKey.value.trim() }
    })
    books.value = data.books || []
    selectedIds.value = []
  } catch (e: unknown) {
    error.value = errorText(e, t('import.loadFailed'))
    books.value = []
  } finally {
    loading.value = false
  }
}

/** No HTTP response at all: the server is down or the network dropped. */
function isConnectionLost(e: unknown): boolean {
  const err = e as { response?: unknown; statusCode?: number }
  return !err?.response && !err?.statusCode
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** One book; a lost connection is retried a few times before giving up. */
async function importOneBook(importId: number, bookId: string) {
  const waits = [3000, 10000, 30000]
  for (let attempt = 0; ; attempt++) {
    try {
      return await $fetch<Omit<BookResult, 'bookId' | 'error'>>('/api/weread/import/book', {
        method: 'POST',
        body: { inviteCode: inviteCode.value.trim(), importId, apiKey: apiKey.value.trim(), bookId }
      })
    } catch (e: unknown) {
      if (!isConnectionLost(e) || attempt >= waits.length) throw e
      await sleep(waits[attempt]!)
    }
  }
}

async function runImport() {
  error.value = ''
  summary.value = null
  bookResults.value = []
  stopRequested.value = false
  stopped.value = false
  const queue = books.value.filter(b => selectedIds.value.includes(b.bookId))
  Object.assign(progress, { done: 0, total: queue.length, currentTitle: '', startedAt: Date.now() })
  running.value = true
  try {
    const { importId } = await $fetch<{ importId: number }>('/api/weread/import/start', {
      method: 'POST',
      body: { inviteCode: inviteCode.value.trim() }
    })
    for (const b of queue) {
      if (stopRequested.value) {
        stopped.value = true
        break
      }
      progress.currentTitle = b.title
      try {
        const r = await importOneBook(importId, b.bookId)
        bookResults.value.push({ ...r, bookId: b.bookId, error: null })
        b.importedQuotes += r.newQuotes
      } catch (e: unknown) {
        if (isConnectionLost(e)) {
          // The server is unreachable: stop instead of marking every remaining book failed.
          error.value = t('import.connectionLost')
          stopped.value = true
          break
        }
        bookResults.value.push({
          bookId: b.bookId,
          pgBookId: null,
          newQuotes: 0,
          publishedQuotes: 0,
          newNotes: 0,
          alreadyImported: 0,
          error: errorText(e, t('import.importFailed'))
        })
      }
      progress.done++
    }
    try {
      summary.value = await $fetch<ImportSummary>('/api/weread/import/finish', {
        method: 'POST',
        body: { inviteCode: inviteCode.value.trim(), importId }
      })
    } catch {
      // Every finished book is already saved; only the Import's counters are missing.
      if (!error.value) error.value = t('import.connectionLost')
    }
    selectedIds.value = []
  } catch (e: unknown) {
    error.value = errorText(e, t('import.importFailed'))
  } finally {
    running.value = false
    progress.currentTitle = ''
  }
}
</script>

<style scoped>
.import-page {
  padding: 1.5rem 0 3rem;
  max-width: 720px;
}
.import-header {
  margin-bottom: 1.25rem;
}
.import-title {
  font-size: 1.5rem;
  font-weight: 600;
  margin: 0 0 0.35rem;
}
.import-sub {
  color: #6b7280;
  margin: 0 0 0.75rem;
  font-size: 0.95rem;
}
.import-home-link {
  color: #1d4ed8;
  text-decoration: underline;
  font-size: 0.9rem;
}
.import-card {
  border: 1px solid #e7e5e4;
  border-radius: 12px;
  padding: 1rem 1.1rem;
  margin-bottom: 1rem;
  background: #fff;
}
.import-label {
  display: block;
  font-size: 0.85rem;
  margin-bottom: 0.35rem;
  color: #44403c;
}
.import-input {
  width: 100%;
  border: 1px solid #d6d3d1;
  border-radius: 8px;
  padding: 0.55rem 0.7rem;
  font-size: 0.95rem;
}
.import-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 0.75rem;
}
.import-btn {
  border: 1px solid #d6d3d1;
  background: #fafaf9;
  border-radius: 8px;
  padding: 0.45rem 0.85rem;
  cursor: pointer;
  font-size: 0.9rem;
}
.import-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.import-btn--primary {
  background: #1c1917;
  color: #fff;
  border-color: #1c1917;
}
.import-btn--ghost {
  background: #fff;
}
.import-error {
  color: #b91c1c;
  margin: 0.75rem 0 0;
  font-size: 0.9rem;
}
.import-h2 {
  font-size: 1.1rem;
  margin: 0;
}
.import-picker-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}
.import-hint {
  color: #78716c;
  font-size: 0.85rem;
  margin: 0.5rem 0 0.75rem;
}
.book-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
  max-height: 28rem;
  overflow: auto;
}
.book-row-label {
  display: flex;
  gap: 0.75rem;
  align-items: flex-start;
  cursor: pointer;
}
.book-cover {
  width: 48px;
  height: 68px;
  object-fit: cover;
  border-radius: 4px;
  background: #f5f5f4;
  flex-shrink: 0;
}
.book-cover--ph {
  background: linear-gradient(145deg, #e7e5e4, #d6d3d1);
}
.book-title {
  font-weight: 600;
  font-size: 0.95rem;
}
.book-author {
  color: #57534e;
  font-size: 0.85rem;
}
.book-stats {
  color: #a8a29e;
  font-size: 0.8rem;
  margin-top: 0.15rem;
}
.beta-badge {
  display: inline-block;
  margin-left: 0.4rem;
  padding: 0.05rem 0.45rem;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 600;
  vertical-align: middle;
  color: #9a3412;
  background: #ffedd5;
}
.import-progress-card {
  border-color: #fcd34d;
  background: #fffbeb;
}
.import-safety-title {
  font-weight: 600;
  margin: 0 0 0.3rem;
}
.import-safety-body {
  color: #57534e;
  font-size: 0.88rem;
  margin: 0 0 0.8rem;
}
.progress-track {
  height: 8px;
  border-radius: 999px;
  background: #e7e5e4;
  overflow: hidden;
}
.progress-fill {
  height: 100%;
  background: #1c1917;
  transition: width 0.3s ease;
}
.progress-line {
  margin: 0.5rem 0 0;
  font-size: 0.9rem;
}
.progress-done {
  color: #15803d;
  font-weight: 600;
}
.book-result {
  margin-top: 0.2rem;
  font-size: 0.8rem;
  color: #15803d;
}
.book-result--error {
  color: #b91c1c;
}
.book-imported {
  margin-left: 0.4rem;
  font-size: 0.75rem;
  font-weight: 500;
  color: #15803d;
}
.import-result ul {
  padding-left: 1.1rem;
}
</style>
