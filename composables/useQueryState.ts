// =====================================================
// File: composables/useQueryState.ts
// 标题：查询状态（与 URL 同步）
// 规则：空数组 = 该维度不筛选；id 与数据库一致（逗号分隔）
//
// 与 GET /api/quotes 对齐：authors / books / characters / times / themes / devices、
// q、timesAll / themesAll / devicesAll（'true' 或省略）。用户改选标签 → ref 更新 →
// router.replace → 首页 watch 触发重新请求（当前页码由 index 内逻辑重置）。
// =====================================================
type DimKey = 'authors' | 'books' | 'characters' | 'times' | 'themes' | 'devices'

function parseArr(val: unknown): string[] {
  if (Array.isArray(val)) return val as string[]
  if (typeof val === 'string' && val.length) return val.split(',').filter(Boolean)
  return []
}
function joinArr(arr: string[]) { return arr.length ? arr.join(',') : undefined }

/** 句子排序：random（默认，按种子洗牌）/ desc 最新 / asc 最早 */
export type QuoteSortOrder = 'random' | 'desc' | 'asc'
function parseSort(val: unknown): QuoteSortOrder {
  return val === 'asc' || val === 'desc' ? val : 'random'
}
/** 随机排序的种子：6 位小写字母数字，写进网址后分享或后退都能看到同一批 */
export function newSortSeed(): string {
  return Math.random().toString(36).slice(2, 8).padEnd(6, '0')
}
function parseSeed(val: unknown): string | null {
  return typeof val === 'string' && /^[a-z0-9]{1,16}$/i.test(val) ? val : null
}

export function useQueryState() {
  const route = useRoute()
  const router = useRouter()

  const q = ref<string>(typeof route.query.q === 'string' ? route.query.q : '')

  const authors = ref<string[]>(parseArr(route.query.authors))
  const books   = ref<string[]>(parseArr(route.query.books))
  const characters  = ref<string[]>(parseArr(route.query.characters))
  const times   = ref<string[]>(parseArr(route.query.times))
  const themes  = ref<string[]>(parseArr(route.query.themes))
  const devices = ref<string[]>(parseArr(route.query.devices))

  // 后三个维度的"满足所有筛选"复选框状态
  const timesAll = ref<boolean>(route.query.timesAll === 'true')
  const themesAll = ref<boolean>(route.query.themesAll === 'true')
  const devicesAll = ref<boolean>(route.query.devicesAll === 'true')

  // 排序（默认随机）和随机种子；“清空全部”不影响它们
  const sort = ref<QuoteSortOrder>(parseSort(route.query.sort))
  const seed = ref<string>(parseSeed(route.query.seed) ?? newSortSeed())

  // —— 写回 URL（防抖，避免跳动） —— //
  function debounce<T extends (...args: any[]) => void>(fn: T, delay = 200): T {
    let timer: ReturnType<typeof setTimeout> | null = null
    return ((...args: Parameters<T>) => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => fn(...args), delay)
    }) as T
  }
  
  const updateUrl = debounce(() => {
    router.replace({
      query: {
        q: q.value || undefined,
        authors: joinArr(authors.value),
        books:   joinArr(books.value),
        characters:  joinArr(characters.value),
        times:   joinArr(times.value),
        themes:  joinArr(themes.value),
        devices: joinArr(devices.value),
        timesAll: timesAll.value ? 'true' : undefined,
        themesAll: themesAll.value ? 'true' : undefined,
        devicesAll: devicesAll.value ? 'true' : undefined,
        sort: sort.value === 'random' ? undefined : sort.value,
        seed: sort.value === 'random' ? seed.value : undefined
      }
    })
  }, 200)

  watch([q, authors, books, characters, times, themes, devices, timesAll, themesAll, devicesAll, sort, seed], updateUrl, { deep: true })

  /**
   * 只清除文本搜索，不影响标签筛选
   */
  function clearSearch() {
    q.value = ''
  }

  /**
   * 清除所有搜索条件（文本搜索 + 所有标签）
   */
  function resetAll() {
    q.value = ''
    authors.value = []
    books.value = []
    characters.value = []
    times.value = []
    themes.value = []
    devices.value = []
    timesAll.value = false
    themesAll.value = false
    devicesAll.value = false
  }

  return { q, authors, books, characters, times, themes, devices, timesAll, themesAll, devicesAll, sort, seed, clearSearch, resetAll }
}