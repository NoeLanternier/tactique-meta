// Formes de champion (Kayn) : forme de chaque partie, build par forme et forme selon le nombre
// d'adversaires à distance (depuis le 18 décembre 2026).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildDdragon } from '../src/ddragon.mjs'
import { FORMS, formOf, rangedCount } from '../src/extract.mjs'
import { addRecord, buildMeta, emptyState, formOdds } from '../src/aggregate.mjs'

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
    id: 8100,
    key: 'Domination',
    name: 'Domination',
    slots: [
      { runes: [{ id: 8128, name: 'Dark Harvest' }] },
      { runes: [{ id: 8143, name: 'Sudden Impact' }] },
      { runes: [{ id: 8140, name: 'Grisly Mementos' }] },
      { runes: [{ id: 8135, name: 'Treasure Hunter' }] }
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
    3158: item('Ionian Boots of Lucidity', 900, { tags: ['Boots'], stats: {} }),
    1101: item('Scorchclaw Pup', 450, { tags: ['Jungle'], stats: {} }),
    6699: item('Voltaic Cyclosword', 2900),
    6692: item('Eclipse', 2900),
    3071: item('Black Cleaver', 3000),
    6333: item("Death's Dance", 3300),
    6697: item('Hubris', 3000),
    3036: item("Lord Dominik's Regards", 3000)
  }
}
const champ = (id, key, range) => ({ id, key: String(key), stats: { attackrange: range } })
const championJson = {
  data: {
    Kayn: champ('Kayn', 141, 175),
    Garen: champ('Garen', 86, 175),
    Darius: champ('Darius', 122, 175),
    Jinx: champ('Jinx', 222, 525),
    Lux: champ('Lux', 99, 550),
    Viego: champ('Viego', 234, 175)
  }
}
const dd = buildDdragon('16.24.1', championJson, itemJson, runesJson)
const CONQ = '8000|8010,9111,9104,8014,8143,8135|8100|5005,5008,5001'
const DH = '8100|8128,8143,8140,8135,9111,8014|8000|5008,5008,5001'

function rec(over) {
  return {
    champ: 'Kayn',
    role: 'jungle',
    win: true,
    runeSig: CONQ,
    core: [6692, 3071, 6333],
    later: [],
    items: [6692, 3071, 6333],
    itemMin: [12, 18, 24],
    boots: 3047,
    pet: 1101,
    skills: 'Q>E>W',
    enemyJungler: 'Viego',
    allies: [],
    enemies: ['Garen'],
    foeTags: [],
    enemy: { minutes: 30, phys: 20000, magic: 60000, heal: 3000, tank: 100000, cc: 30 },
    bench: {},
    duels: [],
    opening: { side: null, first: null },
    ...over
  }
}

test('forme de la partie : championTransform de Kayn seulement', () => {
  assert.deepEqual(FORMS.Kayn, { 1: 'slayer', 2: 'assassin' })
  assert.equal(formOf('Kayn', { championTransform: 1 }), 'slayer')
  assert.equal(formOf('Kayn', { championTransform: 2 }), 'assassin')
  assert.equal(formOf('Kayn', { championTransform: 0 }), null)
  assert.equal(formOf('Kayn', {}), null)
  assert.equal(formOf('Garen', { championTransform: 1 }), null)
  assert.equal(rangedCount(['Garen', 'Jinx', 'Lux', 'Darius', 'Inconnu'], dd), 2)
})

test('un build par forme à la place des familles d’objets, et forme selon les adversaires', () => {
  const state = emptyState('16.24', 0)
  for (let i = 0; i < 300; i++) {
    // Rhaast face aux équipes de mêlée (0 à 2 adversaires à distance), Assassin sinon ; les deux
    // achètent souvent Voltaic Cyclosword en premier, avant de se transformer.
    const slayer = i % 3 !== 0
    const first = i % 2 === 0 ? 6699 : slayer ? 6692 : 6697
    addRecord(
      state,
      rec({
        win: i % 5 < (slayer ? 3 : 2),
        form: slayer ? 'slayer' : 'assassin',
        rangedFoes: slayer ? (i >> 1) % 3 : 3 + (i % 2),
        runeSig: slayer ? CONQ : DH,
        core: slayer ? [first, 3071, 6333] : [first, 6697 === first ? 6699 : 6697, 3036],
        items: slayer ? [first, 3071, 6333] : [first, 6697 === first ? 6699 : 6697, 3036],
        boots: slayer ? 3047 : 3158
      })
    )
  }
  // Partie terminée avant la transformation : ni build de forme, ni compte des formes.
  addRecord(state, rec({ form: null, rangedFoes: 4 }))
  const meta = buildMeta(state, dd, null, { minGames: 40 })
  const kayn = meta.builds.find((b) => b.id === 'Kayn')
  assert.deepEqual(
    kayn.variants.map((v) => v.form),
    ['slayer', 'assassin']
  )
  const [red, blue] = kayn.variants
  assert.deepEqual(red.core.slice(1), ['Black Cleaver', "Death's Dance"])
  assert.equal(red.boots, 'Plated Steelcaps')
  assert.equal(red.runes.keystone, 'Conqueror')
  assert.ok(blue.core.includes('Hubris') && blue.core.includes("Lord Dominik's Regards"))
  assert.equal(blue.boots, 'Ionian Boots of Lucidity')
  assert.equal(blue.runes.keystone, 'Dark Harvest')
  assert.ok(Math.abs(red.share - 0.667) < 0.01)
  assert.ok(red.winRate > blue.winRate)
  assert.ok(red.contexts.all[0] >= 190)
  // Forme selon le nombre d'adversaires à distance.
  assert.deepEqual(Object.keys(kayn.forms.byRanged).sort(), ['0', '1', '2', '3', '4'])
  assert.ok(kayn.forms.byRanged['0'].slayer[0] > 40)
  assert.equal(kayn.forms.byRanged['0'].assassin, undefined)
  assert.ok(kayn.forms.byRanged['4'].assassin[0] > 40)
  assert.equal(kayn.forms.byRanged['4'].slayer, undefined)
})

test('une seule forme assez jouée : familles d’objets habituelles', () => {
  const state = emptyState('16.24', 0)
  for (let i = 0; i < 200; i++) {
    const first = i % 3 === 0 ? 6699 : 6692
    addRecord(
      state,
      rec({
        win: i % 2 === 0,
        form: i < 190 ? 'slayer' : 'assassin',
        rangedFoes: 1,
        core: [first, 3071, 6333],
        items: [first, 3071, 6333]
      })
    )
  }
  const meta = buildMeta(state, dd, null, { minGames: 40 })
  const kayn = meta.builds.find((b) => b.id === 'Kayn')
  assert.deepEqual(
    kayn.variants.map((v) => v.key),
    ['Eclipse', 'Voltaic Cyclosword']
  )
  assert.ok(kayn.variants.every((v) => !v.form))
  assert.equal(formOdds({}), null)
  assert.ok(kayn.forms.byRanged['1'].slayer[0] >= 190)
})
