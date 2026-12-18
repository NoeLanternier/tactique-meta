// Victoire attendue plus stricte (depuis le 18 décembre 2026) : écart d'or exact des équipes et
// situation du joueur (son or face à son adversaire direct, mort récente) ; 3e objet du cœur et
// effets d'objets à avance égale.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildDdragon } from '../src/ddragon.mjs'
import { diedBefore, selfLeadAt } from '../src/extract.mjs'
import { expectedWin, observeWin } from '../src/nextItems.mjs'
import { addRecord, emptyState, equalGoldOptions, selectBuild } from '../src/aggregate.mjs'
import { championItemLift, equalGoldTotal } from '../src/priors.mjs'

const runesJson = [
  {
    id: 8000,
    key: 'Precision',
    name: 'Precision',
    slots: [
      { runes: [{ id: 8010, name: 'Conqueror' }] },
      { runes: [{ id: 9111, name: 'Triumph' }] },
      { runes: [{ id: 9104, name: 'Legend: Alacrity' }] },
      { runes: [{ id: 8014, name: 'Coup de Grace' }] }
    ]
  },
  {
    id: 8300,
    key: 'Inspiration',
    name: 'Inspiration',
    slots: [
      { runes: [{ id: 8369, name: 'First Strike' }] },
      { runes: [{ id: 8304, name: 'Magical Footwear' }] },
      { runes: [{ id: 8345, name: 'Biscuit Delivery' }] },
      { runes: [{ id: 8347, name: 'Cosmic Insight' }] }
    ]
  }
]
const item = (name, total, extra = {}) => ({
  name,
  gold: { total },
  maps: { 11: true },
  tags: [],
  stats: { FlatPhysicalDamageMod: 40 },
  description: '',
  ...extra
})
const itemJson = {
  data: {
    3047: item('Plated Steelcaps', 1200, { tags: ['Boots'], stats: {} }),
    1101: item('Scorchclaw Pup', 450, { tags: ['Jungle'], stats: {} }),
    6692: item('Eclipse', 2900),
    3071: item('Black Cleaver', 3000),
    6333: item("Death's Dance", 3300),
    3026: item('Guardian Angel', 3200)
  }
}
const dd = buildDdragon('16.24.1', { data: { LeeSin: { id: 'LeeSin', key: '64' } } }, itemJson, runesJson)
const CONQ = '8000|8010,9111,9104,8014,8304,8347|8300|5005,5008,5001'

test('situation du joueur : or face à son adversaire direct, mort récente', () => {
  const frame = (a, b) => ({ participantFrames: { 2: { totalGold: a }, 7: { totalGold: b } }, events: [] })
  const timeline = { info: { frames: [frame(500, 500), frame(1200, 1000), frame(3000, 2000)] } }
  timeline.info.frames[1].events.push({ type: 'CHAMPION_KILL', victimId: 2, timestamp: 1.5 * 60000 })
  assert.equal(selfLeadAt(timeline, 2, 7, 1.4), 0.2)
  assert.equal(selfLeadAt(timeline, 2, 7, 9), 0.5)
  assert.equal(selfLeadAt(timeline, 2, null, 1), null)
  assert.equal(diedBefore(timeline, 2, 2), true)
  assert.equal(diedBefore(timeline, 2, 5), false)
  assert.equal(diedBefore(timeline, 2, 1), false)
})

test('victoire attendue : écart d’or fin, puis situation du joueur, chacun ramené vers le précédent', () => {
  const s = { lead: {} }
  assert.equal(expectedWin(s, 3, 0.05, 0.4), 0.5)
  for (let i = 0; i < 300; i++) observeWin(s, 3, 0.05, 0.4, false, i % 10 < 8)
  for (let i = 0; i < 300; i++) observeWin(s, 3, 0.05, 0, false, i % 10 < 5)
  for (let i = 0; i < 300; i++) observeWin(s, 3, 0.05, 0, true, i % 10 < 3)
  assert.ok(Math.abs(expectedWin(s, 3, 0.05, 0.4) - 0.8) < 0.03)
  assert.ok(Math.abs(expectedWin(s, 3, 0.05, 0) - 0.5) < 0.03)
  assert.ok(Math.abs(expectedWin(s, 3, 0.05, 0, true) - 0.3) < 0.03)
  // Situation inconnue : tranche fine des équipes ; tranche fine inconnue : courbe des 7 tranches.
  assert.ok(Math.abs(expectedWin(s, 3, 0.05, null) - 0.533) < 0.03)
  assert.ok(Math.abs(expectedWin(s, 3, 0.06, 0.4) - 0.533) < 0.03)
})

/**
 * Lee Sin : Éclipse, Couperet noir, puis Ange gardien (acheté surtout quand il mène face à son
 * adversaire direct) ou Danse de la mort (surtout à égalité, et qui gagne un peu plus à situation
 * égale).
 */
function leeSin() {
  const state = emptyState('16.24', 0)
  for (let i = 0; i < 4000; i++) {
    const ga = i % 2 === 0
    const ahead = ga ? i % 10 !== 0 : i % 10 === 1
    const p = (ahead ? 0.8 : 0.5) + (ga ? 0 : 0.05)
    const win = ((i * 7919) % 1000) / 1000 < p
    const third = ga ? 3026 : 6333
    addRecord(state, {
      champ: 'LeeSin',
      win,
      runeSig: CONQ,
      core: [6692, 3071, third],
      later: [],
      items: [6692, 3071, third],
      itemMin: [12, 18, 24],
      itemLead: [0.01, 0.01, 0.01],
      itemSelf: [0, 0, ahead ? 0.4 : 0],
      itemDied: [false, false, false],
      itemState: ['e', 'e', 'e'],
      boots: 3047,
      pet: 1101,
      skills: 'Q>W>E',
      enemyJungler: 'Viego',
      allies: [],
      enemies: ['Garen'],
      foeTags: [],
      enemy: { minutes: 30, phys: 20000, magic: 60000, heal: 3000, tank: 100000, cc: 30 },
      bench: {}
    })
  }
  return state
}

test('3e objet du cœur à avance égale : plus d’Ange gardien juste parce qu’on mène déjà', () => {
  const state = leeSin()
  const c = state.champs.LeeSin
  // Taux brut : l'Ange gardien gagne bien plus (il est acheté quand on mène).
  const raw = (id) => c.c3[`6692>3071>${id}`][1] / c.c3[`6692>3071>${id}`][0]
  assert.ok(raw(3026) > raw(6333) + 0.1, `${raw(3026)} ${raw(6333)}`)
  // À avance égale : Danse de la mort.
  const eq = equalGoldOptions(c.c3x, '6692>3071>')
  assert.ok(eq['6692>3071>6333'][1] / eq['6692>3071>6333'][0] > eq['6692>3071>3026'][1] / eq['6692>3071>3026'][0])
  assert.deepEqual(selectBuild('LeeSin', c, dd, { minGames: 40 }).core, ['Eclipse', 'Black Cleaver', "Death's Dance"])
  // Sans mesure à avance égale (achats d'avant la mise à jour) : taux brut, Ange gardien.
  const before = { ...c, c3x: {} }
  assert.equal(selectBuild('LeeSin', before, dd, { minGames: 40 }).core[2], 'Guardian Angel')
  // Peu d'achats mesurés ainsi pour ces deux premiers objets : taux brut aussi.
  assert.equal(equalGoldOptions(c.c3x, '6692>3071>', 1e6), null)
})

test('effet d’un objet à avance égale : l’avantage de l’Ange gardien venait de la situation', () => {
  const c = leeSin().champs.LeeSin
  assert.ok(equalGoldTotal(c) >= 300)
  const [n, strict] = championItemLift(c, '3026', {}, 0)
  assert.equal(n, 2000)
  assert.ok(strict < 0, String(strict))
  // Avec les seuls états de la partie (en avance, à égalité, en retard) : avantage apparent.
  const [, coarse] = championItemLift(c, '3026', {}, 0, ['a', 'e', 'b'].slice())
  assert.ok(coarse > 0.05, String(coarse))
})
