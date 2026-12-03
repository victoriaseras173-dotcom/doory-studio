import { useEffect, useState } from 'react'

type Listener = (ids: string[]) => void

let currentIds: string[] = []
const listeners = new Set<Listener>()

export function setFreeSelection(ids: string[]): void {
  currentIds = ids
  for (const fn of listeners) fn(currentIds)
}

export function useFreeSelection(): [string[], (ids: string[]) => void] {
  const [ids, setIds] = useState<string[]>(currentIds)
  useEffect(() => {
    const fn: Listener = (next) => setIds(next)
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  }, [])
  return [ids, setFreeSelection]
}
