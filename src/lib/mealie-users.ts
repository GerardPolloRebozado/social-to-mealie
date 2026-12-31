import { env } from '@/lib/constants'
import type { MealieOwner } from '@/lib/types'

export type MealieUser = {
  id: string
  email: string
  householdId: string
  householdSlug: string
  groupSlug: string
}

type RawUser = {
  id: string
  email?: string | null
  householdId: string
  householdSlug: string
  groupSlug: string
}

// Finds the Mealie user with this email using the admin API key.
// Returns null if no user matches or Mealie can't be reached.
export async function findMealieUserByEmail(email: string): Promise<MealieUser | null> {
  const wanted = email.trim().toLowerCase()
  if (!wanted) return null

  try {
    // perPage=-1 makes Mealie return every user
    const res = await fetch(`${env.MEALIE_URL}/api/admin/users?perPage=-1`, {
      headers: { Authorization: `Bearer ${env.MEALIE_API_KEY}` },
      cache: 'no-store',
    })
    if (!res.ok) {
      console.error(
        `Mealie user lookup failed: HTTP ${res.status}. Nobody can sign in until MEALIE_API_KEY belongs to a Mealie admin, or MEALIE_MAP_USERS=false.`,
      )
      return null
    }
    const body = (await res.json()) as { items?: RawUser[] }
    const match = (body.items ?? []).find((u) => u.email?.trim().toLowerCase() === wanted)
    if (!match) return null

    return {
      id: match.id,
      email: wanted,
      householdId: match.householdId,
      householdSlug: match.householdSlug,
      groupSlug: match.groupSlug,
    }
  } catch (err) {
    console.error('Mealie user lookup error', err)
    return null
  }
}

// Asks Mealie whose API key is in the Authorization header.
// Returns undefined if there is no valid key or Mealie can't be reached.
export async function findMealieOwnerByKey(headers: Headers): Promise<MealieOwner | undefined> {
  const authorization = headers.get('authorization')
  if (!authorization?.startsWith('Bearer ')) return undefined

  try {
    const res = await fetch(`${env.MEALIE_URL}/api/users/self`, {
      headers: { Authorization: authorization },
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) return undefined
    const user = (await res.json()) as RawUser
    // A 200 that isn't a Mealie user (wrong MEALIE_URL, a proxy in front) must not count as a valid key.
    if (!user?.id) return undefined
    return { userId: user.id, householdId: user.householdId, groupSlug: user.groupSlug }
  } catch (err) {
    console.error('Mealie API key check failed', err)
    return undefined
  }
}
