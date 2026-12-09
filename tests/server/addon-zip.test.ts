// The add-on zip under its old name (ForeverRaids, up to 2.0.0) sends to the current one.

import { describe, expect, it } from 'vitest'
import { createApp } from '../../src/server/app.ts'
import { createAuth } from '../../src/server/auth.ts'
import { loadConfig } from '../../src/server/config.ts'
import { createBus } from '../../src/server/events.ts'
import { testRepo } from './fixtures/gear/helpers.ts'

describe('add-on zip', () => {
  it('redirects the old ForeverRaids.zip link to BigoutsNaddon.zip', async () => {
    const auth = createAuth({ secret: 's3cret', officerPassword: 'officer-pass', memberCode: null })
    const app = createApp({ config: loadConfig({}), repo: testRepo(), bus: createBus(), auth, discord: null, gear: null })
    const res = await app.request('/addon/ForeverRaids.zip')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/addon/BigoutsNaddon.zip')
  })
})
