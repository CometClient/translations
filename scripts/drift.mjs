#!/usr/bin/env node
/**
 * Catch keys the launcher has that this repository does not.
 *
 * Translators work from this repository, so a key that only exists in the
 * launcher can never be translated — and the next sync will overwrite it away,
 * so the launcher loses it too. The launcher has its own check for this, but its
 * Actions are blocked by a billing problem, so this runs here instead: this
 * repository is public, so its Actions are free.
 *
 * Needs LAUNCHER_TOKEN — the launcher is private. Read-only is enough; the sync
 * workflow already has it with write access.
 */
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const DIR = join(HERE, '..', 'locales')
const LAUNCHER = 'CometClient/Launcher-Rust'
const PATH = 'apps/desktop-tauri/src/locales/en.json'

const parse = (source) => JSON.parse(source.slice(source.indexOf('{')))

const flatten = (tree, prefix = '', out = new Set()) => {
    for (const [key, value] of Object.entries(tree)) {
        // File info, not a string anyone translates.
        if (!prefix && key === '_meta') continue

        const path = prefix ? `${prefix}.${key}` : key

        if (typeof value === 'string') out.add(path)
        else if (value && typeof value === 'object') flatten(value, path, out)
    }

    return out
}

const token = process.env.GH_TOKEN ?? process.env.LAUNCHER_TOKEN

if (!token) {
    console.error(
        'error LAUNCHER_TOKEN is not set. The launcher is private, so this ' +
            'check cannot read it without one. See README.md.',
    )
    process.exit(1)
}

const response = await fetch(
    `https://api.github.com/repos/${LAUNCHER}/contents/${PATH}`,
    {
        headers: {
            Accept: 'application/vnd.github.raw',
            Authorization: `Bearer ${token}`,
        },
    },
)

if (!response.ok) {
    console.error(
        `error could not read ${LAUNCHER}/${PATH} — HTTP ${response.status}`,
    )
    process.exit(1)
}

const launcher = flatten(parse(await response.text()))
const here = flatten(parse(readFileSync(join(DIR, 'en.json'), 'utf-8')))

// The launcher has these; translators cannot see them.
const missing = [...launcher].filter((key) => !here.has(key)).sort()

// We have these and the launcher dropped them — harmless, but tidy up.
const stale = [...here].filter((key) => !launcher.has(key)).sort()

if (stale.length > 0) {
    console.log(
        `note  ${stale.length} key(s) here are no longer in the launcher and ` +
            `can be removed: ${stale.slice(0, 8).join(', ')}`,
    )
}

if (missing.length > 0) {
    console.error(
        `${missing.length} key(s) exist in the launcher but not in ` +
            'locales/en.json, so nobody can translate them:',
    )

    for (const key of missing) console.error(`  ${key}`)

    console.error(
        '\nAdd them here (and to the other locales, in English, as a starting ' +
            'point). Until then the launcher shows English for these and the ' +
            'next sync will drop them.',
    )

    process.exit(1)
}

console.log(
    `\n${launcher.size} key(s) in the launcher, ${here.size} here — nothing is ` +
        'untranslatable.',
)
