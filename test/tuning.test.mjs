// Tests du lot 3 : réglage automatique des poids du moteur.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addTuning,
  emptyTuning,
  padTuning,
  solveTuning,
  tuningFeatures,
  TUNING_KEYS
} from '../src/tuning.mjs'
import { addDraftProof, draftProofSummary } from '../src/backtest.mjs'

// Générateur pseudo-aléatoire reproductible.
let seed = 12345
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296)

test('la régression retrouve les vrais poids des critères', () => {
  const truth = { pick: 0.6, vs: 1, pairs: 1.5, famBase: 1, famCtx: 0.3, choiceBase: 1, choiceCtx: 1, counter: 0, comp: 0.5, fit: 1.4 }
  const t = emptyTuning()
  for (let i = 0; i < 200000; i++) {
    const f = {
      pick: (rand() - 0.5) * 0.08,
      vs: (rand() - 0.5) * 0.1,
      pairs: (rand() - 0.5) * 0.08,
      famBase: (rand() - 0.5) * 0.04,
      famCtx: (rand() - 0.5) * 0.06,
      choiceBase: 0, // jamais mesuré : garde 1
      choiceCtx: (rand() - 0.5) * 0.06,
      counter: (rand() - 0.5) * 0.1,
      comp: (rand() - 0.5) * 0.05,
      fit: (rand() - 0.5) * 0.04
    }
    const p = 0.5 + TUNING_KEYS.reduce((s, k) => s + truth[k] * f[k], 0)
    addTuning(t, f, rand() < p)
  }
  const r = solveTuning(t)
  console.log(r)
  assert.equal(r.games, 200000)
  assert.equal(r.weights.choiceBase, 1)
  assert.equal(r.se.choiceBase, null)
  for (const k of ['pick', 'vs', 'pairs', 'famCtx', 'counter', 'comp', 'fit'])
    assert.ok(Math.abs(r.weights[k] - truth[k]) < 3 * r.se[k] + 0.05, `${k} : ${r.weights[k]} (vrai ${truth[k]})`)
  assert.ok(r.weights.counter < 0.4 && r.weights.pairs > 1.2)
})

test('trop peu de parties : pas de réglage', () => {
  const t = emptyTuning()
  addTuning(t, { pick: 0.01 }, true)
  assert.equal(solveTuning(t), null)
})

test('critères calculés comme dans l’app', () => {
  const dd = {
    items: new Map([
      [1, { name: 'Eclipse' }],
      [2, { name: 'Sundered Sky' }],
      [3, { name: 'Guardian Angel' }],
      [10, { name: 'Plated Steelcaps' }],
      [11, { name: "Mercury's Treads" }]
    ])
  }
  const meta = {
    builds: [
      {
        id: 'LeeSin',
        winRate: 0.5,
        variants: [
          { key: 'Eclipse', games: 600, winRate: 0.48, contexts: { ap: [200, 0.44] } },
          { key: 'Sundered Sky', games: 600, winRate: 0.52, contexts: { ap: [200, 0.58] } }
        ],
        choices: {
          boots: [
            { name: 'Plated Steelcaps', games: 700, winRate: 0.5, contexts: {} },
            { name: "Mercury's Treads", games: 400, winRate: 0.5, contexts: { ap: [300, 0.56] } }
          ]
        }
      }
    ],
    junglers: {
      LeeSin: { games: 2000, winRate: 0.51, vs: { Viego: [100, 0.6] }, with: {}, against: {} },
      Viego: { games: 2000, winRate: 0.5, vs: {}, with: {}, against: {} },
      Graves: { games: 2000, winRate: 0.5, vs: { Viego: [300, 0.5] }, with: {}, against: {} }
    },
    itemCounters: { 'Guardian Angel': { Zed: [500, 0.04], '#pctHp': [300, -0.02] } },
    // Lissages faibles pour ce test (les vraies valeurs sont mesurées sur les données).
    priors: { vs: 150, fam: 150, famCtx: 150, boots: 150, choiceCtx: 150 }
  }
  const rec = {
    champ: 'LeeSin',
    win: true,
    core: [2],
    items: [2, 3],
    boots: 11,
    pet: null,
    runeSig: null,
    skills: null,
    enemyJungler: 'Viego',
    allies: [],
    enemies: ['Zed', 'Lux'],
    foeTags: ['#pctHp']
  }
  const f = tuningFeatures(meta, rec, ['all', 'ap'], dd)
  // Lissage bayésien empirique (moins de 10 champions mesurés : moyenne 0,5 et 600 parties a priori).
  assert.ok(Math.abs(f.pick - ((0.51 * 2000 + 0.5 * 600) / 2600 - 0.5)) < 1e-9)
  // Affrontement : écart propre à Lee Sin, une fois retiré l'effet général de Viego (moyenne des
  // champions du poste face à lui : +2,3 points ici), lissé avec 150 parties a priori.
  const base = (0.51 * 2000 + 0.5 * 600) / 2600
  const general = (100 * (0.6 - base) + 300 * (0.5 - (0.5 * 2000 + 0.5 * 600) / 2600)) / 400
  assert.ok(Math.abs(f.vs - (100 / 250) * (0.6 - base - general)) < 1e-9)
  assert.ok(f.vs > 0.02 && f.vs < 0.03)
  assert.ok(f.famBase > 0.01 && f.famCtx > 0.03) // Sundered Sky, meilleure vs AP
  assert.ok(f.choiceCtx > 0.03) // Mercure vs AP
  assert.ok(Math.abs(f.counter - 0.02) < 1e-9) // GA : +0,04 vs Zed, −0,02 vs %PV
  assert.equal(f.pairs, 0)
  // Famille non mesurée (premier objet hors familles) : aucun écart de famille.
  const g = tuningFeatures(meta, { ...rec, core: [3] }, ['all', 'ap'], dd)
  assert.equal(g.famBase, 0)
  assert.equal(g.famCtx, 0)
})

test('lissage bayésien empirique : écarts réels petits → fort lissage', async () => {
  const { shrinkPrior } = await import('../src/tuning.mjs')
  const junglers = {}
  // 30 champions entre 49 % et 51 % sur 1 000 à 3 000 parties : presque tout l'écart est du hasard.
  for (let i = 0; i < 30; i++) junglers[`C${i}`] = { games: 1000 + i * 70, winRate: 0.49 + (i % 5) * 0.005 }
  const p = shrinkPrior(junglers)
  assert.ok(Math.abs(p.mean - 0.5) < 0.005)
  assert.ok(p.k >= 600, `k = ${p.k}`)
  // Peu de champions : valeurs par défaut.
  assert.deepEqual(shrinkPrior({ A: { games: 500, winRate: 0.6 } }), { mean: 0.5, k: 600 })
})

test('nouveaux critères : ancien réglage complété, mesurés sur les parties suivantes', () => {
  // Réglage compté avec les 8 premiers critères (matrices 9 × 9), comme avant l'ajout.
  const old = { v: 3, n: 0, sy: 0, A: Array.from({ length: 9 }, () => new Array(9).fill(0)), b: new Array(9).fill(0) }
  const x0 = (f) => [1, f.pick, f.vs, f.pairs, 0, 0, 0, 0, 0]
  for (let i = 0; i < 100000; i++) {
    const f = { pick: (rand() - 0.5) * 0.08, vs: (rand() - 0.5) * 0.1, pairs: (rand() - 0.5) * 0.08 }
    const y = rand() < 0.5 + 1.3 * f.pick + f.vs + f.pairs ? 1 : 0
    const x = x0(f)
    old.n++
    old.sy += y
    for (let a = 0; a < 9; a++) {
      old.b[a] += x[a] * y
      for (let c = 0; c < 9; c++) old.A[a][c] += x[a] * x[c]
    }
  }
  padTuning(old)
  assert.equal(old.A.length, TUNING_KEYS.length + 1)
  assert.equal(old.from.comp, 100000)
  // Juste après l'ajout : les anciens coefficients sont gardés, les nouveaux valent 1 (non mesurés).
  const before = solveTuning(old)
  assert.ok(Math.abs(before.weights.pick - 1.3) < 0.2, `pick ${before.weights.pick}`)
  assert.equal(before.weights.comp, 1)
  assert.equal(before.se.comp, null)
  // Parties suivantes avec les nouveaux critères : ils se mesurent sans attendre que les anciennes
  // parties (à 0) deviennent minoritaires.
  for (let i = 0; i < 60000; i++) {
    const f = { pick: (rand() - 0.5) * 0.08, comp: (rand() - 0.5) * 0.02, fit: (rand() - 0.5) * 0.02 }
    addTuning(old, f, rand() < 0.5 + 1.3 * f.pick + 0.3 * f.comp + 2 * f.fit)
  }
  const after = solveTuning(old)
  assert.ok(after.se.comp !== null && after.se.fit !== null)
  assert.ok(after.weights.comp < 1, `comp ${after.weights.comp}`)
  assert.ok(after.weights.fit > 1.2, `fit ${after.weights.fit}`)
  assert.ok(Math.abs(after.weights.pick - 1.3) < 0.15)
})

test('composition adverse et équilibre de l’équipe calculés comme dans l’app', () => {
  const junglers = {
    LeeSin: { games: 3000, winRate: 0.5, vs: {}, with: {}, against: {}, contexts: { ap: [1000, 0.53], tank: [800, 0.47] } },
    Viego: { games: 3000, winRate: 0.5, vs: {}, with: {}, against: {}, contexts: { ap: [1000, 0.49], tank: [800, 0.49] } }
  }
  const meta = {
    junglers,
    priors: { comp: 1000 },
    profiles: {
      LeeSin: { ap: 0.1, tank: 0.5, games: 500 },
      Lux: { ap: 0.95, tank: 0.1, games: 500 },
      Garen: { ap: 0.05, tank: 0.9, games: 500 },
      Rare: { ap: 0.1, tank: 0.1, games: 10 }
    },
    fit: { center: { ap: [0.35, 0.5], tank: [0.6, 0.45] }, ap: -0.02, tank: -0.016 }
  }
  const rec = { champ: 'LeeSin', allies: ['Lux', 'Garen', 'Rare'], enemies: [], enemyJungler: null }
  const dd = { items: new Map() }
  const f = tuningFeatures(meta, rec, ['all', 'ap', 'tank', 'vsMelee'], dd)
  // Moins de 10 champions : moyenne 0,5 et 600 parties a priori ; écarts moyens du poste (ap : +1 pt,
  // tank : −2 pts) retirés.
  const ap = (1000 / 2000) * (0.53 - 0.5 - 0.01)
  const tank = (800 / 1800) * (0.47 - 0.5 + 0.02)
  assert.ok(Math.abs(f.comp - (ap + tank) / 2) < 1e-9, `comp ${f.comp}`)
  // Lux complète Lee Sin (dégâts magiques), Garen double sa ligne de front ; Rare : trop peu joué.
  const fit =
    -0.02 * (0.1 - 0.35) * (0.95 - 0.5) -
    0.016 * (0.5 - 0.6) * (0.1 - 0.45) -
    0.02 * (0.1 - 0.35) * (0.05 - 0.5) -
    0.016 * (0.5 - 0.6) * (0.9 - 0.45)
  assert.ok(Math.abs(f.fit - fit) < 1e-9, `fit ${f.fit}`)
  // Contextes hors composition (adversaire direct) ignorés ; sans contexte, aucun effet.
  assert.equal(tuningFeatures(meta, rec, ['all', 'vsMelee'], dd).comp, 0)
})

test('preuve de la draft : gain observé comparé au gain prévu', () => {
  const bt = {}
  const meta = { tuning: { weights: { pick: 1, vs: 1, pairs: 2, comp: 1, fit: 1 } } }
  for (let i = 0; i < 40000; i++) {
    const f = { pick: (rand() - 0.5) * 0.06, vs: (rand() - 0.5) * 0.03, pairs: (rand() - 0.5) * 0.01, comp: 0, fit: 0 }
    // Vrai effet de la draft : la moitié de ce que prévoit le moteur ; force du champion juste.
    const draft = f.vs + 2 * f.pairs
    addDraftProof(bt, meta, f, rand() < 0.5 + f.pick + 0.5 * draft)
  }
  const s = draftProofSummary(bt.draft)
  assert.ok(s.draft.predicted > 0.01 && s.meta.predicted > 0.02)
  const ratio = s.draft.gain / s.draft.predicted
  assert.ok(ratio > 0.2 && ratio < 0.8, `draft ${s.draft.gain} / ${s.draft.predicted}`)
  assert.ok(Math.abs(s.meta.gain - s.meta.predicted) < 3 * s.meta.se, `méta ${s.meta.gain} / ${s.meta.predicted}`)
})

test('critère bien mesuré au-delà de 3 : plus bloqué à 3 (borne 5)', () => {
  const t = emptyTuning()
  for (let i = 0; i < 300000; i++) {
    const f = { pick: (rand() - 0.5) * 0.08, choiceCtx: (rand() - 0.5) * 0.02 }
    addTuning(t, f, rand() < 0.5 + f.pick + 4.5 * f.choiceCtx)
  }
  const r = solveTuning(t)
  assert.ok(r.weights.choiceCtx > 3.3 && r.weights.choiceCtx <= 5, `choiceCtx ${r.weights.choiceCtx}`)
})
