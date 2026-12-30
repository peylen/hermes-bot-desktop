export type FolderState = {
  names: string[]
  hidden: string[]
  unread: string[]
  folded: string[]
  rooms: Record<string, { section: string; pinned: boolean }>
}

function stored(key: string): unknown {
  try {
    const value = localStorage.getItem(key)
    return value && JSON.parse(value)
  } catch {
    // A single corrupt preference must not block login or the workspace.
    return undefined
  }
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((item): item is string => typeof item === 'string' && !!item))]
    : []
}

export const readOrder = (key: string) => strings(stored(key))

export function readFolders(key?: string): FolderState {
  const raw = key ? stored(key) : null
  const saved = raw && typeof raw === 'object' ? (raw as Partial<FolderState>) : {}
  const rooms: FolderState['rooms'] = {}
  if (saved.rooms && typeof saved.rooms === 'object') {
    for (const [id, entry] of Object.entries(saved.rooms)) {
      if (!id.startsWith('room:') || !entry || typeof entry !== 'object') continue
      rooms[id] = {
        section: typeof entry.section === 'string' ? entry.section : '',
        pinned: entry.pinned === true,
      }
    }
  }
  return {
    names: strings(saved.names),
    hidden: strings(saved.hidden),
    unread: strings(saved.unread),
    folded: strings(saved.folded),
    rooms,
  }
}
