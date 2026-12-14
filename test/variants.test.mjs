// Variantes du conseil d'objet suivant jugées sur les mêmes achats (depuis le 14 décembre 2026).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ADVICE_VARIANTS,
  adviceExtra,
  adviceOf,
  chooseAdvice,
  MIN_VARIANT_DECISIONS,
  pairedGap
} from '../src/nextItems.mjs'

let seed = 11
const random = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}

/** Achats simulés : la variante et l'app suivies ou non, victoire en plus de l'attente. */
function simulate(n, { pV, pR, agree, effectV, effectR }) {
  const cells = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0]
  ]
  const raw = []
  for (let i = 0; i < n; i++) {
    const b = random() < pR ? 1 : 0
    const a = random() < agree ? b : random() < pV ? 1 : 0
    const p = 0.5 + (a ? effectV : 0) + (b ? effectR : 0)
    const ex = (random() < p ? 1 : 0) - 0.5
    const c = cells[a * 2 + b]
    c[0] += 1
    c[1] += ex
    c[2] += ex * ex
    raw.push([a, b, ex])
  }
  return { cells, raw }
}

test('écart apparié : mêmes gains que le calcul direct, erreur type juste', () => {
  const { cells, raw } = simulate(20000, { pV: 0.3, pR: 0.3, agree: 0.8, effectV: 0.03, effectR: 0.01 })
  const g = pairedGap(cells)
  const mean = (xs) => xs.reduce((t, x) => t + x, 0) / xs.length
  const gainOf = (idx) =>
    mean(raw.filter((r) => r[idx] === 1).map((r) => r[2])) - mean(raw.filter((r) => r[idx] === 0).map((r) => r[2]))
  assert.ok(Math.abs(g.gain - gainOf(0)) < 1e-3)
  assert.ok(Math.abs(g.ref - gainOf(1)) < 1e-3)
  assert.ok(Math.abs(g.diff - (g.gain - g.ref)) < 2e-4)
  // Erreur type : comparée à l'écart réel des différences sur 200 tirages.
  const diffs = []
  for (let k = 0; k < 200; k++)
    diffs.push(pairedGap(simulate(5000, { pV: 0.3, pR: 0.3, agree: 0.8, effectV: 0.03, effectR: 0.01 }).cells).diff)
  const m = mean(diffs)
  const sd = Math.sqrt(mean(diffs.map((d) => (d - m) ** 2)))
  const se = pairedGap(simulate(5000, { pV: 0.3, pR: 0.3, agree: 0.8, effectV: 0.03, effectR: 0.01 }).cells).se
  assert.ok(se > sd * 0.8 && se < sd * 1.25, `se ${se} sd ${sd}`)
  // (bien plus précis que deux gains indépendants.)
  assert.ok(se < Math.sqrt(0.25 / 1500 + 0.25 / 3500) * Math.SQRT2 * 0.8)
})

test('variante identique au conseil : écart nul', () => {
  const cells = [
    [100, 5, 25],
    [0, 0, 0],
    [0, 0, 0],
    [60, 9, 15]
  ]
  const g = pairedGap(cells)
  assert.equal(g.diff, 0)
  assert.equal(g.se, 0)
  assert.equal(g.differs, 0)
})

test('configurations : « complet » par défaut, défense et contres coupés selon la variante', () => {
  assert.equal(adviceOf({}), 'complet')
  assert.equal(adviceOf({ advice: { variant: 'brut' } }), 'brut')
  assert.equal(adviceOf({ advice: { variant: 'inconnue' } }), 'complet')
  assert.equal(ADVICE_VARIANTS.brut.minItem, 0)
  const dd = { items: new Map([[1, { id: 1, name: 'Maw of Malmortius', stats: { FlatSpellBlockMod: 40 } }]]) }
  const meta = {
    itemCounters: { 'Maw of Malmortius': { Darius: [500, 0.01] } },
    defense: { fedAp: { followed: 500, other: 5000, gain: 0.02, se: 0.005 } }
  }
  const rec = { enemies: ['Darius'], itemFedCtx: [['fedAp']], itemState: ['e'] }
  const all = adviceExtra(meta, rec, 0, ['all'], dd)('Maw of Malmortius')
  const noDef = adviceExtra(meta, rec, 0, ['all'], dd, ADVICE_VARIANTS.sansDefense)('Maw of Malmortius')
  const none = adviceExtra(meta, rec, 0, ['all'], dd, ADVICE_VARIANTS.brut)('Maw of Malmortius')
  assert.ok(Math.abs(all - 0.03) < 1e-9)
  assert.ok(Math.abs(noDef - 0.01) < 1e-9)
  assert.equal(none, 0)
})

test('choix du conseil : une variante ne le remplace que si elle gagne nettement, toutes métas regroupées', () => {
  const meta = (diff, se, decisions = 200000) => ({
    backtest: { next: { variants: { ref: 'complet', vs: { brut: { diff, se, decisions }, sansSeuil: { diff: 0, se, decisions } } } } }
  })
  // Écart net (+0,4 point ± 0,1 par méta, deux métas) : la variante passe.
  let a = chooseAdvice([meta(0.004, 0.001), meta(0.004, 0.001)], null)
  assert.equal(a.variant, 'brut')
  assert.equal(a.minItem, 0)
  assert.equal(a.counters, false)
  // Écart dans le bruit : on garde le conseil actuel.
  a = chooseAdvice([meta(0.002, 0.002), meta(0.001, 0.002)], { variant: 'complet', since: '2026-12-01' })
  assert.equal(a.variant, 'complet')
  assert.equal(a.since, '2026-12-01')
  // Trop peu d'achats jugés : on attend.
  a = chooseAdvice([meta(0.01, 0.001, MIN_VARIANT_DECISIONS / 4)], null)
  assert.equal(a.variant, 'complet')
  // Nouveau patch (rien de comparé) : le conseil choisi avant est gardé.
  a = chooseAdvice([{ backtest: { next: {} } }], { variant: 'sansSeuil', since: '2026-12-16' })
  assert.equal(a.variant, 'sansSeuil')
  assert.equal(a.since, '2026-12-16')
})
