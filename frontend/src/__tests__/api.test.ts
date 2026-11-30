import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, request, setUnauthorizedHandler } from '../lib/api'

describe('API client', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    setUnauthorizedHandler(null)
  })

  it('attaches credentials: include and X-Requested-With CSRF header', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ status: 'ok' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )

    const res = await request<{ status: string }>('/health', {
      method: 'POST',
      body: { ping: true },
    })

    expect(res.status).toBe('ok')
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const [, init] = fetchSpy.mock.calls[0]
    expect(init?.credentials).toBe('include')
    expect((init?.headers as Record<string, string>)['X-Requested-With']).toBe('StarFinance')
    expect((init?.headers as Record<string, string>)['Content-Type']).toBe('application/json')
  })

  it('parses structured backend errors and triggers unauthorized handler on 401', async () => {
    const onUnauth = vi.fn()
    setUnauthorizedHandler(onUnauth)

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'unauthorized',
            message: 'Please sign in to continue.',
            details: null,
          },
        }),
        { status: 401, headers: { 'content-type': 'application/json' } },
      ),
    )

    await expect(request('/products')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'unauthorized',
      message: 'Please sign in to continue.',
    })
    expect(onUnauth).toHaveBeenCalledTimes(1)
  })

  it('preserves validation details on 422 responses', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'validation_error',
            message: 'Please check the highlighted information and try again.',
            details: [{ field: 'selling_price', message: 'Input should be greater than 0' }],
          },
        }),
        { status: 422, headers: { 'content-type': 'application/json' } },
      ),
    )

    try {
      await request('/products', { method: 'POST', body: {} })
      expect.unreachable('Should have thrown')
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError)
      const apiErr = err as ApiError
      expect(apiErr.code).toBe('validation_error')
      expect(Array.isArray(apiErr.details)).toBe(true)
    }
  })
})
