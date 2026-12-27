export type Health = {
  status: string
  components: Record<string, { status: string }>
}

// The backend answers 503 with the same body when a component is down, so the status code is not checked.
export async function fetchHealth(signal: AbortSignal): Promise<Health> {
  const response = await fetch('/actuator/health', { signal })
  const body: unknown = await response.json()
  if (typeof body !== 'object' || body === null || !('status' in body)) {
    throw new Error('Unexpected health response')
  }
  return { components: {}, ...(body as { status: string }) }
}
