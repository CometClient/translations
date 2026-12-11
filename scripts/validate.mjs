#!/usr/bin/env node
/**
 * Validate every locale file.
 *
 * Runs on pull requests and before the sync, so a broken catalogue can never
 * reach the launcher. No dependencies on purpose: a translation repo should be
 * editable with nothing installed.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const DIR = join(HERE, '..', 'locales')

/** Keys that would be both a leaf and a branch, which nesting cannot express. */
const findConflicts = (keys) => {
    const set = new Set(keys)

    return keys.filter((key) => {
        let prefix = ''

        for (const part of key.split('.').slice(0, -1)) {
            prefix = prefix ? `${prefix}.${part}` : part
            if (set.has(prefix)) return true
        }

        return false
    })
}

/** Flatten a nested catalogue back to dotted paths. */
const flatten = (tree, prefix = '', out = {}) => {
    for (const [key, value] of Object.entries(tree)) {
        const path = prefix ? `${prefix}.${key}` : key

        // File info, not a string anyone translates.
        if (!prefix && key === '_meta') continue

        if (typeof value === 'string') out[path] = value
        else if (value && typeof value === 'object') flatten(value, path, out)
        else out[path] = value
    }

    return out
}

/**
 * Files carry their info in a leading "_meta" object, which is ordinary JSON.
 * Older files used a comment header instead (everything before the first
 * brace), so anything before the brace is cut off and both styles still parse.
 */
const parse = (source) => {
    const start = source.indexOf('{')

    if (start === -1) throw new Error('no JSON object found')

    return JSON.parse(source.slice(start))
}

const readHeader = (source, tree) => {
    const meta = tree._meta

    if (meta && typeof meta === 'object') {
        return {
            language: meta.language,
            revised: meta.revised,
            editor: meta.editor,
        }
    }

    const header = source.slice(0, source.indexOf('{'))
    const field = (name) =>
        header.match(new RegExp(`^//\\s*${name}:\\s*(.+)$`, 'm'))?.[1]?.trim()

    return {
        language: field('language'),
        revised: field('revised'),
        editor: field('editor'),
    }
}

const files = readdirSync(DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()

if (files.length === 0) {
    console.error('No locale files found in locales/.')
    process.exit(1)
}

const problems = []
const catalogues = {}

for (const name of files) {
    const code = name.replace(/\.json$/, '')
    const source = readFileSync(join(DIR, name), 'utf-8')
    const where = `locales/${name}`

    let tree
    try {
        tree = parse(source)
    } catch (err) {
        problems.push(`${where}: not valid JSON — ${err.message}`)
        continue
    }

    const header = readHeader(source, tree)

    if (!header.language) problems.push(`${where}: "_meta" is missing "language"`)
    else if (header.language !== code)
        problems.push(
            `${where}: "_meta" says language "${header.language}" but the file is "${code}"`,
        )

    if (!header.revised) problems.push(`${where}: "_meta" is missing "revised"`)
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(header.revised))
        problems.push(`${where}: "revised" should be YYYY-MM-DD, got "${header.revised}"`)

    if (!header.editor) problems.push(`${where}: "_meta" is missing "editor"`)

    const flat = flatten(tree)
    const conflicts = findConflicts(Object.keys(flat))

    for (const key of conflicts)
        problems.push(
            `${where}: "${key}" is both a value and a section — rename one, or move the label to "${key}.tab"`,
        )

    for (const [key, value] of Object.entries(flat))
        if (typeof value !== 'string')
            problems.push(`${where}: "${key}" should be a string`)

    catalogues[code] = flat
}

// English is the reference. Anything a translation adds that English lacks is a
// typo or a leftover; anything it lacks is simply untranslated, which is fine.
const reference = catalogues.en
const notes = []

if (!reference) {
    problems.push('locales/en.json is required — it is the reference catalogue.')
} else {
    for (const [code, flat] of Object.entries(catalogues)) {
        if (code === 'en') continue

        const extra = Object.keys(flat).filter((k) => !(k in reference))
        const missing = Object.keys(reference).filter((k) => !(k in flat))

        for (const key of extra)
            problems.push(
                `locales/${code}.json: "${key}" is not in en.json — a typo, or a key English dropped`,
            )

        if (missing.length > 0)
            notes.push(
                `locales/${code}.json: ${missing.length}/${Object.keys(reference).length} keys untranslated (English is used for those)`,
            )
    }
}

for (const note of notes) console.log(`note  ${note}`)

if (problems.length > 0) {
    for (const problem of problems) console.error(`error ${problem}`)

    console.error(`\n${problems.length} problem(s).`)
    process.exit(1)
}

console.log(
    `\n${files.length} locale(s) OK, ${Object.keys(reference ?? {}).length} keys in the reference.`,
)
