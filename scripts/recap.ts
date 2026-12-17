// Publishes a raid recap (docs/recap-api.md) from a JSON file, with the officer password.
//
//   npm run recap -- raids                          recent raids and their ids
//   npm run recap -- check recap.json               validates the file, nothing is sent
//   npm run recap -- push 3 recap.json              publishes (replaces) the recap of raid 3
//   npm run recap -- push 3 recap.json --kills amethrax,well-of-sorrow --logs https://…
//                                                   also sets the bosses killed and the logs
//   npm run recap -- get 3                          prints the published recap
//   npm run recap -- delete 3                       removes it
//
// The site is http://localhost:8080 unless --url (or RECAP_URL) says otherwise, e.g.
// --url https://forever-raids.fly.dev. The password comes from OFFICER_PASSWORD (.env.local).
//
// Writing one: a section per fight, and in it each claim as a sentence before the chart or table
// that proves it (docs/recap-api.md, "Bien raconter").

import fs from 'node:fs'
import { recapProblems } from '../src/server/recap/schema.ts'
import { RAIDS } from '../src/shared/game/raids.ts'
import type { RaidRecap, RecapDocument } from '../src/shared/recap.ts'
import type { RaidSummary } from '../src/shared/types.ts'

interface Options {
  url: string
  kills: string[] | null
  logs: string | null
}

function usage(message?: string): never {
  if (message) console.error(message)
  console.error('Usage : recap raids | check <fichier> | push <raid> <fichier> [--kills a,b] [--logs URL] | get <raid> | delete <raid> [--url URL]')
  console.error('Un récap : une section par combat, la phrase d’abord, le graphique qui la prouve ensuite (docs/recap-api.md, « Bien raconter »).')
  process.exit(2)
}

function parseArgs(argv: string[]): { positional: string[]; options: Options } {
  const positional: string[] = []
  const options: Options = { url: process.env.RECAP_URL ?? 'http://localhost:8080', kills: null, logs: null }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    const value = () => argv[++i] ?? usage(`${arg} attend une valeur`)
    if (arg === '--url') options.url = value()
    else if (arg === '--kills') options.kills = value().split(',').map((k) => k.trim()).filter(Boolean)
    else if (arg === '--logs') options.logs = value()
    else if (arg.startsWith('--')) usage(`Option inconnue : ${arg}`)
    else positional.push(arg)
  }
  options.url = options.url.replace(/\/+$/, '')
  return { positional, options }
}

function readDocument(file: string): RecapDocument {
  let data: unknown
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (err) {
    console.error(`Lecture de ${file} impossible : ${(err as Error).message}`)
    process.exit(1)
  }
  const problems = recapProblems(data)
  if (problems.length > 0) {
    console.error(`${file} n’est pas un récap valide :`)
    for (const p of problems.slice(0, 20)) console.error(`  - ${p}`)
    process.exit(1)
  }
  return data as RecapDocument
}

function raidId(raw: string | undefined): number {
  const id = Number(raw)
  if (!Number.isInteger(id) || id <= 0) usage('Numéro de raid attendu (voir « recap raids »)')
  return id
}

class Site {
  private cookie = ''
  private readonly base: string

  constructor(base: string) {
    this.base = base
  }

  async login(): Promise<void> {
    const password = process.env.OFFICER_PASSWORD
    if (!password) throw new Error('OFFICER_PASSWORD manque (lance via npm run recap, qui lit .env.local)')
    const res = await fetch(`${this.base}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    })
    if (!res.ok) throw new Error(`Connexion refusée (${res.status}) : ${await res.text()}`)
    const cookie = res.headers.get('set-cookie')?.split(';')[0]
    if (!cookie) throw new Error('Le site n’a pas renvoyé de session')
    this.cookie = cookie
  }

  async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.base}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(this.cookie ? { cookie: this.cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    if (!res.ok) {
      let message = text
      try {
        message = (JSON.parse(text) as { message?: string }).message ?? text
      } catch {
        // Not JSON: keep the raw text.
      }
      throw new Error(`${method} ${path} : ${res.status} ${message}`)
    }
    return (text ? JSON.parse(text) : null) as T
  }
}

async function main(): Promise<void> {
  const { positional, options } = parseArgs(process.argv.slice(2))
  const [command, ...rest] = positional
  const site = new Site(options.url)

  switch (command) {
    case 'check': {
      const doc = readDocument(rest[0] ?? usage('Fichier attendu'))
      const blocks = doc.sections.reduce((n, s) => n + s.blocks.length, 0)
      console.log(`OK : « ${doc.title} », ${doc.sections.length} sections, ${blocks} blocs.`)
      return
    }
    case 'raids': {
      await site.login()
      const raids = await site.call<RaidSummary[]>('GET', '/raids?scope=all')
      for (const r of raids.slice(0, 15))
        console.log(
          `${String(r.id).padStart(4)}  ${r.startsAt.slice(0, 10)}  ${r.status.padEnd(9)}  ${r.recapAt ? 'récap ' : '      '}${r.title} (${RAIDS[r.instance]?.short ?? r.instance})`,
        )
      return
    }
    case 'push': {
      const id = raidId(rest[0])
      const doc = readDocument(rest[1] ?? usage('Fichier attendu'))
      await site.login()
      const patch: Record<string, unknown> = {}
      if (options.kills) patch.bossesKilled = options.kills
      if (options.logs) patch.logUrl = options.logs
      if (Object.keys(patch).length > 0) {
        await site.call('PATCH', `/raids/${id}`, patch)
        console.log(`Raid ${id} : ${Object.keys(patch).join(', ')} mis à jour.`)
      }
      const recap = await site.call<RaidRecap>('PUT', `/raids/${id}/recap`, doc)
      console.log(`Récap publié (${recap.sections.length} sections) : ${options.url}/raids/${id}/recap`)
      return
    }
    case 'get': {
      const id = raidId(rest[0])
      await site.login()
      console.log(JSON.stringify(await site.call<RaidRecap | null>('GET', `/raids/${id}/recap`), null, 2))
      return
    }
    case 'delete': {
      const id = raidId(rest[0])
      await site.login()
      const res = await site.call<{ removed: boolean }>('DELETE', `/raids/${id}/recap`)
      console.log(res.removed ? `Récap du raid ${id} supprimé.` : `Le raid ${id} n’avait pas de récap.`)
      return
    }
    default:
      usage(command ? `Commande inconnue : ${command}` : undefined)
  }
}

main().catch((err: unknown) => {
  console.error((err as Error).message)
  process.exit(1)
})
