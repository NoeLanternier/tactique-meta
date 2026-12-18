// Objet suivant : quel 3e, 4e, 5e ou 6e objet légendaire acheter, compte tenu des objets déjà
// achetés, de la composition des deux équipes et de l'état de la partie au moment de l'achat (avance
// ou retard, adversaire très en avance).
//
// Pourquoi une mesure à part. Comparer le taux de victoire des parties où un objet tardif a été
// acheté ne dit presque rien : on achète un 5e objet surtout dans les parties longues, on se paie
// un objet coûteux ou un Ange gardien surtout quand on mène déjà. Ici, chaque achat est une
// décision comparée aux autres décisions prises au même moment :
// - victoire « attendue » à cet achat, d'après l'écart d'or entre les équipes à cette minute et le
//   rang de l'objet (courbe mesurée sur tout le poste) : l'écart à cette attente (« victoires en
//   plus ») retire l'effet de la situation dans laquelle l'objet est acheté ;
// - écart propre de l'objet pour ce champion (lissé vers son effet tous champions confondus) ;
// - écart propre après chaque objet déjà possédé (un objet qui va bien avec ceux qu'on a), selon
//   la composition adverse et selon qu'on mène ou non : interactions, lissées vers zéro.
// La force de chaque lissage est mesurée sur les données (méthode des moments, voir stats.mjs).
// L'app calcule la même estimation (nextEstimate) avec ce qui est publié dans build.next, et le
// backtest la vérifie sur les parties du lendemain (evaluateNext).

import { momPrior, posterior } from './stats.mjs'
import { defenseOf } from './extract.mjs'

/**
 * Rangs évalués (0 = 1er objet légendaire) : du 2e au 6e objet. Les 2e et 3e objets complètent le
 * cœur ; les mesurer ici permet de les remplacer quand la partie l'exige (adversaire très en
 * avance…). (2e objet ajouté le 24 novembre 2026, avec sa propre preuve : backtest.next.ranks.)
 */
export const NEXT_RANKS = [1, 2, 3, 4, 5]
/**
 * Contextes : composition adverse et alliée, avance ou retard au moment de l'achat, et menace à ce
 * moment, selon ses dégâts (fedAp : surtout magiques, fedAd : physiques) : adversaire très en
 * avance ou qui cause la plupart de tes morts récentes (voir threatContexts).
 */
export const NEXT_CONTEXTS = [
  'ap',
  'ad',
  'crit',
  'heal',
  'tank',
  'cc',
  'allyAp',
  'allyAd',
  'ahead',
  'behind',
  'fedAp',
  'fedAd'
]

/** Passifs qui multiplient les chances de critique (comme l'app). */
const CRIT_KIT = { Yasuo: 2, Yone: 2 }

const clamp01 = (x) => Math.max(0, Math.min(1, x))

/**
 * Part magique des dégâts d'un adversaire, comme l'app en partie (liveProfile) : son profil mesuré,
 * corrigé par l'écart de ses objets du moment (valeurs en or magiques / physiques) à ceux qu'il
 * construit d'habitude. Sans profil : ses objets seuls (0,5 s'il n'en a pas).
 */
export function foeApShare(p, apVal = 0, adVal = 0) {
  const dmg = p ? (p.phys ?? 0) + (p.magic ?? 0) : 0
  const itemAp = apVal + adVal > 0 ? apVal / (apVal + adVal) : null
  if (!p || !(dmg > 0) || (p.g ?? 0) < 20) return itemAp ?? 0.5
  const baseAp = p.magic / dmg
  if (itemAp === null) return baseAp
  const baseItemAp = (p.itemN ?? 0) >= 10 ? p.itemAp / p.itemN : null
  const dmgKnown = clamp01((apVal + adVal) / 6000)
  return baseItemAp !== null
    ? clamp01(baseAp + 0.8 * dmgKnown * (itemAp - baseItemAp))
    : (1 - 0.75 * dmgKnown) * baseAp + 0.75 * dmgKnown * itemAp
}

/** Adversaire très en avance : 30 % d'objets de plus que la moyenne de son équipe et 1 500 d'écart. */
export const FED_RATIO = 1.3
export const FED_GAP = 1500

/**
 * Menace au moment de chaque achat, définie comme dans l'app (threat.ts) : l'adversaire qui a le
 * plus d'objets (or dépensé, ce que l'app voit de ses objets), s'il en a 30 % de plus que la
 * moyenne de son équipe et 1 500 pièces d'or d'écart ; et l'adversaire qui cause la plupart de tes
 * morts récentes (rec.itemFocus). Contexte 'fedAp' ou 'fedAd' selon ses dégâts du moment (profil
 * corrigé par ses objets, comme l'app) : magiques à partir de 60 %, physiques jusqu'à 40 %.
 */
export function threatContexts(profiles, itemFoes, itemFocus) {
  return (itemFoes ?? []).map((foes, k) => {
    if (!Array.isArray(foes) || foes.length < 5) return []
    const typeOf = (row) => {
      const ap = foeApShare(profiles?.[row[0]], row[2], row[3])
      return ap >= 0.6 ? 'fedAp' : ap <= 0.4 ? 'fedAd' : null
    }
    const out = new Set()
    const mean = foes.reduce((t, f) => t + (f[1] ?? 0), 0) / foes.length
    const top = [...foes].sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))[0]
    if (mean > 0 && top[1] >= FED_RATIO * mean && top[1] - mean >= FED_GAP) {
      const t = typeOf(top)
      if (t) out.add(t)
    }
    const killer = itemFocus?.[k] ? foes.find((f) => f[0] === itemFocus[k]) : null
    if (killer) {
      const t = typeOf(killer)
      if (t) out.add(t)
    }
    return [...out]
  })
}

/**
 * Composition adverse au moment de chaque achat (rec.itemFoes, voir extract.mjs foesAt), calculée
 * comme l'app en partie : les objets de chaque adversaire remplacent peu à peu son profil habituel
 * (critiques : seuls ses objets comptent vers 7 000 pièces d'or dépensées ; dégâts magiques ou
 * physiques : écart de ses objets à ceux qu'il construit d'habitude). Renvoie, pour chaque achat,
 * les contextes 'ap' / 'ad' (part magique des dégâts adverses, mêmes seuils que la composition
 * attendue) et 'crit' (au moins l'équivalent de 1,2 adversaire entièrement critique), ou null.
 */
export function purchaseContexts(profiles, itemFoes) {
  return (itemFoes ?? []).map((foes) => {
    if (!Array.isArray(foes) || !foes.length) return null
    let magic = 0
    let phys = 0
    let crit = 0
    let known = 0
    for (const [champ, spent, apVal, adVal, critChance] of foes) {
      const p = profiles?.[champ]
      if (!p || (p.g ?? 0) < 20 || !(p.minutes > 0)) continue
      known++
      const dmg = (p.phys ?? 0) + (p.magic ?? 0)
      const apShare = foeApShare(p, apVal, adVal)
      const perMin = dmg / p.minutes
      magic += perMin * apShare
      phys += perMin * (1 - apShare)
      const k = clamp01(spent / 7000)
      const baseCrit = Math.min(1, (p.crit ?? 0) / p.g / 2)
      crit += (1 - k) * baseCrit + k * clamp01((critChance * (CRIT_KIT[champ] ?? 1)) / 0.5)
    }
    if (known < 3 || !(magic + phys > 0)) return null
    const share = magic / (magic + phys)
    const out = []
    if (share >= 0.55) out.push('ap')
    else if (share <= 0.35) out.push('ad')
    if (crit / 2 >= 0.6) out.push('crit')
    return out
  })
}

/**
 * (Ancienne définition, avant le 24 novembre 2026 : voir threatContexts.) Contexte « adversaire très
 * en avance » de chaque achat (rec.itemFed : son champion) : 'fedAp' si
 * ses dégâts sont surtout magiques, 'fedAd' s'ils sont surtout physiques (profils mesurés).
 */
export function fedContexts(profiles, fed) {
  return (fed ?? []).map((champ) => {
    const p = champ ? profiles?.[champ] : null
    const dmg = p ? (p.phys ?? 0) + (p.magic ?? 0) : 0
    if (!p || !(dmg > 0) || (p.g ?? 0) < 20) return null
    const ap = p.magic / dmg
    return ap >= 0.6 ? 'fedAp' : ap <= 0.4 ? 'fedAd' : null
  })
}
/** Bornes des tranches d'écart d'or entre les équipes (part de l'or adverse). */
export const LEAD_EDGES = [-0.15, -0.07, -0.025, 0.025, 0.07, 0.15]
/**
 * Victoire attendue plus stricte (depuis le 18 décembre 2026) : écart d'or des équipes par
 * tranches de 2,5 points (de -20 % à +20 %), puis, dans chaque tranche, situation du joueur
 * lui-même : son or face à son adversaire direct et s'il vient de mourir. Avec les 7 tranches
 * seules, un objet qu'on s'offre quand tout va bien (l'Ange gardien : +2,5 points pour tous les
 * champions, trois fois plus que tout autre objet) gardait un avantage qui venait de la situation.
 */
export const FINE_EDGES = Array.from({ length: 17 }, (_, i) => Math.round((-0.2 + i * 0.025) * 1000) / 1000)
export const SELF_EDGES = [-0.3, -0.15, -0.05, 0.05, 0.15, 0.3]
/** Parties « empruntées » à la tranche plus large quand une case a peu d'achats. */
const EXPECT_SHRINK = 30
/** Poids de la popularité essayés par le backtest (1 : la popularité décide presque seule). */
export const GAMMAS = [0, 0.02, 0.05, 0.15, 1]
/** Modèle par défaut tant que le backtest n'a pas assez de décisions. */
export const DEFAULT_MODEL = { gamma: 0.05, slope: 1, measured: false }
const MIN_MODEL_DECISIONS = 1000
/** Écart-type a priori de la pente de calibration autour de 1 (voir tuning.mjs). */
const SLOPE_PRIOR_SD = 0.5

const r3 = (x) => Math.round(x * 1000) / 1000
const r4 = (x) => Math.round(x * 10000) / 10000

export function leadBucket(lead) {
  let b = 0
  while (b < LEAD_EDGES.length && lead > LEAD_EDGES[b]) b++
  return b
}

/** Victoire attendue d'un compteur [achats, victoires] (rapprochée de 50 % s'il est petit). */
const expected = (cell) => ((cell?.[1] ?? 0) + 10) / ((cell?.[0] ?? 0) + 20)

const bucketOf = (x, edges) => {
  let b = 0
  while (b < edges.length && x > edges[b]) b++
  return b
}
/** Case de la situation du joueur : tranche de son écart d'or (sinon « ? ») et mort récente. */
const selfKey = (self, died) =>
  `${typeof self === 'number' && Number.isFinite(self) ? bucketOf(self, SELF_EDGES) : '?'}${died ? 'd' : ''}`
const shrinkTo = (cell, prior) =>
  cell ? (cell[1] + EXPECT_SHRINK * prior) / (cell[0] + EXPECT_SHRINK) : prior

/**
 * Victoire attendue d'un achat au rang k : courbe des 7 tranches, affinée par la tranche fine de
 * l'écart d'or des équipes, puis par la situation du joueur ; chaque niveau est ramené vers le
 * précédent quand il a peu d'achats.
 */
export function expectedWin(state, k, lead, self = null, died = false) {
  const coarse = expected(state.lead?.[k]?.[leadBucket(lead)])
  const fb = bucketOf(lead, FINE_EDGES)
  const team = shrinkTo(state.leadFine?.[k]?.[fb], coarse)
  return shrinkTo(state.leadSelf?.[k]?.[fb]?.[selfKey(self, died)], team)
}

/** Ajoute l'issue d'un achat aux trois courbes (après le calcul de sa victoire attendue). */
export function observeWin(state, k, lead, self, died, win) {
  const add = (cell) => {
    cell[0] += 1
    if (win) cell[1] += 1
  }
  add(((state.lead[k] ??= {})[leadBucket(lead)] ??= [0, 0]))
  const fb = bucketOf(lead, FINE_EDGES)
  add((((state.leadFine ??= {})[k] ??= {})[fb] ??= [0, 0]))
  add(((((state.leadSelf ??= {})[k] ??= {})[fb] ??= {})[selfKey(self, died)] ??= [0, 0]))
}

const STATE_CTX = { a: 'ahead', b: 'behind' }

/**
 * Achats d'un objet par ce champion à ce stade pour qu'il puisse être conseillé (comme l'app depuis
 * le 1er décembre 2026) : en dessous, son estimation vient presque entièrement des autres champions
 * du poste (Médaillon de l'Iron Solari sur Lee Sin : 11 achats, l'effet des tanks).
 */
export const NEXT_ITEM_MIN = 100
/**
 * Version du conseil jugé par le backtest (2 : conseil de l'app depuis le 1er décembre 2026, objets
 * rares écartés, objets face aux adversaires et défense mesurée compris). Les compteurs `since` ne
 * gardent que les achats jugés depuis la dernière version : le backtest du patch mélange sinon
 * l'ancien et le nouveau conseil.
 */
export const NEXT_ADVICE = 2
/** Effet maximal des objets face aux adversaires précis dans le conseil (comme l'app). */
const COUNTER_CAP = 0.024

/**
 * Pièces du conseil d'objet suivant, testées une à une sur les mêmes achats (backtest.next.variants,
 * depuis le 14 décembre 2026) : seuil d'achats pour qu'un objet soit conseillé, objets face aux
 * adversaires précis, défense mesurée face à une menace. « complet » est le conseil de l'app depuis
 * le 1er décembre 2026 ; « brut », celui d'avant (objet suivant mesuré seul).
 */
export const ADVICE_VARIANTS = {
  complet: { minItem: NEXT_ITEM_MIN, counters: true, defense: true },
  brut: { minItem: 0, counters: false, defense: false },
  sansSeuil: { minItem: 0, counters: true, defense: true },
  sansContres: { minItem: NEXT_ITEM_MIN, counters: false, defense: true },
  sansDefense: { minItem: NEXT_ITEM_MIN, counters: true, defense: false }
}
/** Conseil utilisé par l'app d'après la méta (meta.advice), « complet » par défaut. */
export function adviceOf(meta) {
  const name = meta?.advice?.variant
  return ADVICE_VARIANTS[name] ? name : 'complet'
}
/**
 * Une variante ne remplace le conseil de l'app que si elle gagne nettement plus sur les mêmes
 * achats, toutes métas regroupées (écart moins deux erreurs types au-dessus de 0), sur assez
 * d'achats jugés.
 */
export const MIN_VARIANT_DECISIONS = 300000

const byNameCache = new WeakMap()
function itemByName(dd, name) {
  let m = byNameCache.get(dd)
  if (!m) {
    m = new Map([...(dd?.items?.values() ?? [])].map((it) => [it.name, it]))
    byNameCache.set(dd, m)
  }
  return m.get(name)
}

const proven = (g) => !!g && g.followed >= 100 && g.other >= 100 && g.gain - 2 * g.se > 0

/**
 * Ce que l'app ajoute à l'objet suivant mesuré (depuis le 1er décembre 2026), en victoires :
 * objets face aux adversaires de la partie (écarts publiés × coefficient du réglage, bornés), et
 * gain mesuré de la défense adaptée face à une menace (là où il est nettement positif). Le conseil
 * jugé par le backtest est ainsi celui que l'app donne.
 */
export function adviceExtra(meta, rec, k, contexts, dd, use = { counters: true, defense: true }) {
  const table = use.counters ? meta?.itemCounters : null
  const weight = meta?.tuning?.weights?.counter ?? 1
  const foes = [...(rec.enemies ?? []), rec.enemyJungler, ...(rec.itemTags?.[k] ?? rec.foeTags ?? [])].filter(Boolean)
  const fed = fedOf(rec, k)
  const behind = rec.itemState?.[k] === 'b'
  const heal = contexts.includes('heal')
  const d = meta?.defense ?? {}
  const gain = (kind) => (use.defense && proven(d[kind]) ? d[kind].gain : 0)
  return (item) => {
    let counter = 0
    const row = table?.[item]
    if (row) for (const foe of foes) counter += row[foe]?.[1] ?? 0
    const def = defenseOf(itemByName(dd, item))
    const defense = Math.max(
      fed.includes('fedAp') && /m/.test(def) ? gain('fedAp') : 0,
      fed.includes('fedAd') && /a/.test(def) ? gain('fedAd') : 0,
      behind && /[amh]/.test(def) ? gain('behind') : 0,
      heal && /g/.test(def) ? gain('heal') : 0
    )
    return Math.max(-COUNTER_CAP, Math.min(COUNTER_CAP, weight * counter)) + defense
  }
}

/**
 * Contextes de composition d'un achat : ceux de la partie, sauf dégâts magiques / physiques et
 * critiques, pris dans la composition adverse au moment de l'achat quand elle est connue
 * (rec.itemComp, voir purchaseContexts).
 */
function contextsAt(contexts, rec, k) {
  const now = rec.itemComp?.[k]
  const base = contexts.filter((x) => x !== 'all' && NEXT_CONTEXTS.includes(x))
  if (!Array.isArray(now)) return base
  return [...base.filter((x) => x !== 'ap' && x !== 'ad' && x !== 'crit'), ...now]
}

/** Menaces d'un achat (rec.itemFedCtx : liste par achat ; une seule chaîne dans les anciennes données). */
export const fedOf = (rec, k) => [].concat(rec.itemFedCtx?.[k] ?? []).filter(Boolean)

function addCell(map, key, win, e) {
  const cell = (map[key] ??= [0, 0, 0])
  cell[0] += 1
  if (win) cell[1] += 1
  cell[2] = Math.round((cell[2] + e) * 1000) / 1000
}

/**
 * Ajoute les achats d'une partie : courbe de victoire du poste par rang et tranche d'écart d'or
 * (state.lead), et décisions du 3e au 6e objet du champion (c.nx : '*' tous achats, a[objet
 * possédé], x[contexte]), chacune avec sa victoire attendue (cellules [achats, victoires,
 * victoires attendues]).
 */
export function addNext(state, c, rec, contexts) {
  const items = rec.items ?? []
  const leads = rec.itemLead ?? []
  // Victoire attendue à chaque achat (null sans écart d'or connu), renvoyée pour les autres mesures
  // faites à avance égale (objets face aux objets adverses, voir aggregate.mjs).
  const expect = items.map(() => null)
  const nx = (c.nx ??= {})
  nx['*'] ??= {}
  nx.a ??= {}
  nx.x ??= {}
  state.lead ??= {}
  for (let k = 0; k < items.length; k++) {
    const lead = leads[k]
    if (typeof lead !== 'number' || !Number.isFinite(lead)) continue
    const self = rec.itemSelf?.[k] ?? null
    const died = !!rec.itemDied?.[k]
    const e = expectedWin(state, k, lead, self, died)
    expect[k] = e
    observeWin(state, k, lead, self, died, rec.win)
    if (!NEXT_RANKS.includes(k)) continue
    const id = String(items[k])
    addCell(nx['*'], id, rec.win, e)
    for (const owned of items.slice(0, k)) addCell((nx.a[owned] ??= {}), id, rec.win, e)
    const ctx = contextsAt(contexts, rec, k)
    const st = STATE_CTX[rec.itemState?.[k]]
    if (st) ctx.push(st)
    ctx.push(...fedOf(rec, k))
    for (const x of ctx) addCell((nx.x[x] ??= {}), id, rec.win, e)
  }
  return expect
}

/** Courbe publiée : victoire attendue par rang (3 à 5) et tranche d'écart d'or. */
export function publishLead(state) {
  const p = {}
  for (const k of NEXT_RANKS) {
    const curve = state.lead?.[k]
    if (!curve) continue
    p[k] = Array.from({ length: LEAD_EDGES.length + 1 }, (_, b) => r3(expected(curve[b])))
  }
  return Object.keys(p).length ? { edges: LEAD_EDGES, p } : null
}

/** Achats d'un groupe et victoires en plus par achat (écart à l'attente). */
function groupOf(map) {
  let n = 0
  let ex = 0
  let w = 0
  for (const [g, wins, e] of Object.values(map ?? {})) {
    n += g
    ex += wins - e
    w += wins
  }
  return { n, mean: n > 0 ? ex / n : 0, p: n > 0 ? w / n : 0.5 }
}

/** Écart d'un objet dans un groupe (victoires en plus par achat, comparé au groupe). */
const devOf = ([g, w, e], group) => (w - e) / g - group.mean

/** Variance due au hasard d'un écart sur g achats parmi N (même calcul que partitionCells). */
const noiseOf = (g, group) => ((group.p * (1 - group.p)) / g) * (1 - g / Math.max(group.n, g))

/** Effet de chaque objet tous champions confondus (au 4e objet et après), lissé : { id: lift }. */
export function pooledNext(state) {
  const acc = {}
  for (const c of Object.values(state.champs ?? {})) {
    const all = c.nx?.['*']
    if (!all) continue
    const group = groupOf(all)
    if (group.n < 30) continue
    for (const [id, cell] of Object.entries(all)) {
      const a = (acc[id] ??= [0, 0, 0])
      a[0] += cell[0]
      a[1] += cell[0] * devOf(cell, group)
      a[2] += cell[0] * noiseOf(cell[0], group)
    }
  }
  const rows = Object.entries(acc)
    .filter(([, [n]]) => n >= 100)
    .map(([id, [n, s, v]]) => [id, n, s / n, v / (n * n)])
  const { k } = momPrior(
    rows.map(([, n, lift, v]) => [n, lift, v]),
    { fallback: 3000, minCells: 20, minGames: 10000 }
  )
  const out = {}
  for (const [id, n, lift] of rows) out[id] = posterior(n, lift, k)
  return out
}

/**
 * Cellules de la méthode des moments : écart propre de l'objet pour le champion (nx0 : par
 * rapport à son effet tous champions), après un objet possédé (nxJ) et selon le contexte (nxC) :
 * écart à celui de l'objet pour le champion.
 */
export function nextCells(state, pooled = pooledNext(state)) {
  const cells = { nx0: [], nxJ: [], nxC: [] }
  for (const c of Object.values(state.champs ?? {})) {
    const all = c.nx?.['*']
    if (!all) continue
    const group = groupOf(all)
    if (group.n < 300) continue
    const raw = {}
    for (const [id, cell] of Object.entries(all)) {
      if (cell[0] < 5) continue
      raw[id] = devOf(cell, group)
      if (cell[0] >= 20)
        cells.nx0.push([cell[0], raw[id] - (pooled[id] ?? 0), noiseOf(cell[0], group)])
    }
    for (const [kind, maps] of [
      ['nxJ', c.nx.a],
      ['nxC', c.nx.x]
    ])
      for (const map of Object.values(maps ?? {})) {
        const g = groupOf(map)
        if (g.n < 100) continue
        for (const [id, cell] of Object.entries(map))
          if (cell[0] >= 15 && raw[id] !== undefined)
            cells[kind].push([cell[0], devOf(cell, g) - raw[id], noiseOf(cell[0], g)])
      }
  }
  return cells
}

/** Achats minimaux du champion (3e au 6e objet) pour publier ses mesures. */
const MIN_NEXT_GAMES = 60
/** Achats minimaux d'un objet après un autre (ou dans un contexte) pour être publié. */
const MIN_LISTED = 5

/**
 * Mesures publiées pour un champion (build.next), noms d'objets anglais :
 * - base : { objet: [achats, écart lissé, part des achats] } ;
 * - after : { objet possédé: { t: achats après lui, i: { objet: [achats, interaction, part] } } } ;
 * - ctx : { contexte: { objet: [achats, interaction] } }.
 * Écarts en victoires en plus par achat (0,01 = 1 point), à avance égale.
 */
export function buildNext(c, dd, priors, pooled) {
  const all = c?.nx?.['*']
  if (!all) return null
  const group = groupOf(all)
  if (group.n < MIN_NEXT_GAMES) return null
  const name = (id) => dd.items.get(Number(id))?.name ?? null
  const k0 = priors?.nx0 ?? 3000
  const kJ = priors?.nxJ ?? 5000
  const kC = priors?.nxC ?? 5000
  const base = {}
  const lift = {}
  for (const [id, cell] of Object.entries(all)) {
    const n = name(id)
    if (!n || cell[0] < 3) continue
    lift[id] = posterior(cell[0], devOf(cell, group), k0, pooled?.[id] ?? 0)
    base[n] = [Math.round(cell[0]), r4(lift[id]), r3(cell[0] / group.n)]
  }
  const after = {}
  for (const [owned, map] of Object.entries(c.nx.a ?? {})) {
    const on = name(owned)
    const g = groupOf(map)
    if (!on || g.n < 30) continue
    // (tous les objets pris au moins 5 fois : un objet absent de la liste ne l'est presque jamais.)
    const i = {}
    for (const [id, cell] of Object.entries(map)) {
      const n = name(id)
      if (!n || cell[0] < MIN_LISTED || lift[id] === undefined) continue
      i[n] = [
        Math.round(cell[0]),
        r4(posterior(cell[0], devOf(cell, g) - lift[id], kJ)),
        r3(cell[0] / g.n)
      ]
    }
    if (Object.keys(i).length) after[on] = { t: Math.round(g.n), i }
  }
  const ctx = {}
  for (const [x, map] of Object.entries(c.nx.x ?? {})) {
    const g = groupOf(map)
    if (g.n < 30) continue
    const i = {}
    for (const [id, cell] of Object.entries(map)) {
      const n = name(id)
      if (!n || cell[0] < MIN_LISTED || lift[id] === undefined) continue
      i[n] = [Math.round(cell[0]), r4(posterior(cell[0], devOf(cell, g) - lift[id], kC))]
    }
    if (Object.keys(i).length) ctx[x] = i
  }
  return { n: Math.round(group.n), base, after, ctx }
}

/**
 * Estimation pour un objet candidat (même calcul dans l'app, engine/nextItems.ts) : écart de
 * l'objet, interactions moyennes avec les objets possédés (pondérées : voir plus bas) et avec les
 * contextes de la partie
 * ([contexte, poids de 0 à 1]), et part des joueurs qui le prennent après ces objets. `excluded` :
 * presque jamais pris avec l'un des objets possédés (effet unique en double, rôle incompatible…).
 */
export function nextEstimate(next, item, owned, contexts = []) {
  const b = next?.base?.[item]
  if (!b) return null
  // Interactions pondérées par ce que chaque objet possédé distingue : un objet que presque tous
  // les joueurs ont déjà (le cœur du build) ne dit rien de plus que la moyenne.
  let inter = 0
  let weight = 0
  let shareSum = 0
  let shared = 0
  let excluded = false
  for (const j of owned) {
    const grp = next.after?.[j]
    if (!grp) continue
    const w = Math.max(0, Math.min(1, 1 - grp.t / Math.max(1, next.n ?? grp.t)))
    const cell = grp.i?.[item]
    inter += w * (cell ? cell[1] : 0)
    weight += w
    if (grp.t >= 30) {
      shareSum += cell ? cell[2] : 0
      shared++
    }
    // (absent de la liste : moins de 5 achats après lui, alors qu'on en attendrait au moins 12.)
    if (!cell && grp.t >= 300 && b[2] >= 0.04) excluded = true
  }
  let ctxSum = 0
  let ctxWeight = 0
  for (const [x, w] of contexts) {
    const byItem = next.ctx?.[x]
    if (!byItem || !(w > 0)) continue
    ctxSum += w * (byItem[item]?.[1] ?? 0)
    ctxWeight += w
  }
  return {
    lift: b[1] + (weight >= 0.05 ? inter / weight : 0) + ctxSum / Math.max(1, ctxWeight),
    share: shared ? shareSum / shared : b[2],
    games: b[0],
    excluded
  }
}

/** Candidats après les objets possédés, du meilleur au moins bon (score = pente × (écart + γ × part)). */
export function rankNext(next, owned, contexts, model = DEFAULT_MODEL) {
  const out = []
  for (const item of Object.keys(next?.base ?? {})) {
    if (owned.includes(item)) continue
    const est = nextEstimate(next, item, owned, contexts)
    if (!est || est.excluded) continue
    out.push({ item, ...est, score: model.slope * (est.lift + model.gamma * est.share) })
  }
  return out.sort((a, b) => b.score - a.score)
}

// --- Backtest : les conseils de la veille face aux parties du jour ---------------------------

export function emptyNextBacktest() {
  return {
    n: 0,
    // Par poids de popularité : achats conformes au meilleur conseil / autres, [achats, victoires en plus].
    g: GAMMAS.map(() => ({ f: [0, 0], o: [0, 0] })),
    // Calibration : écart prévu de l'objet acheté (par rapport aux autres candidats) et victoires
    // en plus observées : [n, Σx, Σy, Σx², Σxy].
    cal: [0, 0, 0, 0, 0],
    // Ancien conseil (objets les plus construits selon le contexte), à avance égale.
    old: { f: [0, 0], o: [0, 0] },
    // Écart prévu de l'objet acheté, pour chaque poids : [achats, Σ écart prévu] des achats
    // conformes / autres. Comparé au gain observé, il dit si les écarts du conseil se retrouvent
    // dans les victoires (voir contrastSlope).
    gx: GAMMAS.map(() => ({ f: [0, 0], o: [0, 0] })),
    // Même mesure par rang (1 : 2e objet… 5 : 6e objet), pour chaque poids.
    rk: {}
  }
}

/**
 * Juge chaque achat du 3e au 6e objet d'une partie avec la méta de la veille : victoire en plus
 * (écart à l'attente selon l'avance), selon que l'objet acheté était le premier conseil ou non.
 * `oldRecommend(build, contexts, owned)` : ancien conseil (3 objets) pour comparaison.
 */
export function evaluateNext(meta, contexts, rec, bt, dd, oldRecommend) {
  const build = meta?.builds?.find((b) => b.id === rec.champ)
  const next = build?.next
  const curve = meta?.lead?.p
  if (!next || !curve) return false
  const names = (rec.items ?? []).map((id) => dd.items.get(Number(id))?.name ?? null)
  let counted = false
  for (const k of NEXT_RANKS) {
    const actual = names[k]
    const lead = rec.itemLead?.[k]
    const p = curve[k]?.[typeof lead === 'number' ? leadBucket(lead) : -1]
    if (!actual || typeof p !== 'number') continue
    const owned = names.slice(0, k).filter(Boolean)
    const st = STATE_CTX[rec.itemState?.[k]]
    const comp = contextsAt(contexts, rec, k).map((x) => [x, 1])
    const ctx = [...comp, ...(st ? [[st, 1]] : []), ...fedOf(rec, k).map((x) => [x, 1])]
    const ranked = rankNext(next, owned, ctx, { gamma: 0, slope: 1 })
    const mine = ranked.find((x) => x.item === actual)
    if (ranked.length < 3 || !mine) continue
    const ex = (rec.win ? 1 : 0) - p
    bt.n++
    counted = true
    let sw = 0
    let sp = 0
    for (const x of ranked) {
      sw += x.share
      sp += x.share * x.lift
    }
    const x = mine.lift - (sw > 0 ? sp / sw : 0)
    bt.gx ??= GAMMAS.map(() => ({ f: [0, 0], o: [0, 0] }))
    bt.rk ??= {}
    const byRank = (bt.rk[k] ??= GAMMAS.map(() => ({ f: [0, 0], o: [0, 0] })))
    // Conseil comme l'app : objets assez achetés par ce champion, objets face aux adversaires et
    // défense mesurée compris, selon la configuration que l'app utilise (meta.advice) ; le calcul
    // de calibration, lui, reste sur l'écart mesuré seul.
    const current = adviceOf(meta)
    const eligibleFor = (cfg) => {
      const extra = adviceExtra(meta, rec, k, contexts, dd, cfg)
      const list = ranked
        .filter((y) => y.games >= cfg.minItem)
        .map((y) => ({ ...y, extra: extra(y.item) }))
      if (!list.length) list.push({ ...ranked[0], extra: 0 })
      return list
    }
    const eligible = eligibleFor(ADVICE_VARIANTS[current])
    if (bt.since?.v !== NEXT_ADVICE || (bt.since.advice ?? 'complet') !== current)
      bt.since = {
        v: NEXT_ADVICE,
        advice: current,
        start: new Date().toISOString().slice(0, 10),
        g: GAMMAS.map(() => ({ f: [0, 0], o: [0, 0] }))
      }
    // Variantes, au poids de popularité de l'app, comparées au conseil de l'app sur cet achat.
    const gamma = meta?.nextModel?.gamma ?? DEFAULT_MODEL.gamma
    const pick = (list) => {
      let best = list[0]
      for (const y of list)
        if (y.lift + y.extra + gamma * y.share > best.lift + best.extra + gamma * best.share)
          best = y
      return best.item
    }
    if (bt.vx?.ref !== current) bt.vx = { ref: current, v: {} }
    const ref = pick(eligible) === actual ? 1 : 0
    for (const [name, cfg] of Object.entries(ADVICE_VARIANTS)) {
      if (name === current) continue
      const a = pick(eligibleFor(cfg)) === actual ? 1 : 0
      addPaired((bt.vx.v[name] ??= [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]), a, ref, ex)
    }
    GAMMAS.forEach((gamma, i) => {
      let best = eligible[0]
      for (const y of eligible)
        if (y.lift + y.extra + gamma * y.share > best.lift + best.extra + gamma * best.share)
          best = y
      const side = best.item === actual ? 'f' : 'o'
      const cell = bt.g[i][side]
      cell[0] += 1
      cell[1] += ex
      const sc = bt.since.g[i][side]
      sc[0] += 1
      sc[1] += ex
      // (même mesure pour chaque rang : le 2e objet a sa propre preuve.)
      const rc = byRank[i][side]
      rc[0] += 1
      rc[1] += ex
      const px = bt.gx[i][side]
      px[0] += 1
      px[1] = Math.round((px[1] + x) * 1e5) / 1e5
    })
    bt.cal[0] += 1
    bt.cal[1] += x
    bt.cal[2] += ex
    bt.cal[3] += x * x
    bt.cal[4] += x * ex
    // (ancien conseil : objets après le cœur seulement, comme son backtest d'origine.)
    if (oldRecommend && k >= 3) {
      const wanted = oldRecommend(build, st ? [...contexts, st] : contexts, owned)
      if (wanted.length >= 3) {
        const cell = wanted.includes(actual) ? bt.old.f : bt.old.o
        cell[0] += 1
        cell[1] += ex
      }
    }
  }
  return counted
}

/** Écart mesuré (score de l'objet suivant) à partir duquel un échange en fin de build est conseillé. */
export const SWAP_GAIN = 0.02

export function emptySwapBacktest() {
  // s : échange conseillé (f : l'objet conseillé a été acheté après une revente, d : autre échange,
  // k : rien changé) ; n : aucun échange conseillé (d : échange quand même, k : rien changé).
  // Chaque cellule : [parties, victoires en plus de l'attente au 5e objet].
  return { s: { f: [0, 0], d: [0, 0], k: [0, 0] }, n: { d: [0, 0], k: [0, 0] } }
}

/**
 * Échanges en fin de build, jugés avec la méta de la veille : au 5e objet légendaire, l'échange le
 * plus rentable d'après l'objet suivant (vendre un objet, hors deux premiers objets du cœur, en
 * acheter un autre, après les autres objets possédés et dans la partie à ce moment). Les joueurs
 * qui ont fait l'échange conseillé gagnent-ils plus que ceux qui n'ont rien changé ? À avance égale.
 */
export function evaluateSwap(meta, contexts, rec, bt, dd) {
  const build = meta?.builds?.find((b) => b.id === rec.champ)
  const next = build?.next
  const k = 4
  const lead = rec.itemLead?.[k]
  const p = meta?.lead?.p?.[k]?.[typeof lead === 'number' ? leadBucket(lead) : -1]
  if (!next || typeof p !== 'number' || (rec.items?.length ?? 0) < 5) return false
  const names = rec.items.slice(0, 5).map((id) => dd.items.get(Number(id))?.name)
  if (names.some((n) => !n)) return false
  const model = meta.nextModel ?? DEFAULT_MODEL
  const st = STATE_CTX[rec.itemState?.[k]]
  const ctx = [
    ...contextsAt(contexts, rec, k).map((x) => [x, 1]),
    ...(st ? [[st, 1]] : []),
    ...fedOf(rec, k).map((x) => [x, 1])
  ]
  const score = (e) => model.slope * (e.lift + model.gamma * e.share)
  let best = null
  for (const o of names.slice(2)) {
    const others = names.filter((x) => x !== o)
    const mine = nextEstimate(next, o, others, ctx)
    if (!mine) continue
    for (const cand of Object.keys(next.base)) {
      if (names.includes(cand)) continue
      const e = nextEstimate(next, cand, others, ctx)
      if (!e || e.excluded || e.games < NEXT_ITEM_MIN) continue
      const gain = score(e) - score(mine)
      if (!best || gain > best.gain) best = { buy: cand, gain }
    }
  }
  if (!best) return false
  const ex = (rec.win ? 1 : 0) - p
  const bought = rec.swap ? dd.items.get(Number(rec.swap.bought))?.name : null
  const cell =
    best.gain >= SWAP_GAIN
      ? bought === best.buy
        ? bt.s.f
        : rec.swap
          ? bt.s.d
          : bt.s.k
      : rec.swap
        ? bt.n.d
        : bt.n.k
  cell[0] += 1
  cell[1] += ex
  return true
}

/** Résumé publié (meta.backtest.swap). */
export function swapSummary(bt) {
  if (!bt) return null
  const c = ([n, s]) => ({ n, excess: n > 0 ? r4(s / n) : null })
  const total = bt.s.f[0] + bt.s.d[0] + bt.s.k[0] + bt.n.d[0] + bt.n.k[0]
  if (!total) return null
  return {
    decisions: total,
    suggested: { followed: c(bt.s.f), other: c(bt.s.d), kept: c(bt.s.k) },
    notSuggested: { swapped: c(bt.n.d), kept: c(bt.n.k) },
    // Conseil suivi moins rien changé, quand un échange était conseillé.
    gain: gainOf({ f: bt.s.f, o: bt.s.k })
  }
}

/** Gain mesuré : victoires en plus des achats conformes moins celles des autres, et son erreur. */
/** Cellule (suivi par la variante a, suivi par le conseil de l'app b) : [achats, Σ, Σ²]. */
function addPaired(cells, a, b, ex) {
  const c = cells[a * 2 + b]
  c[0] += 1
  c[1] = Math.round((c[1] + ex) * 1e4) / 1e4
  c[2] = Math.round((c[2] + ex * ex) * 1e4) / 1e4
}

/**
 * Variante comparée au conseil de l'app sur les mêmes achats : gain de chacun (victoires en plus
 * des achats conformes moins celles des autres) et écart des deux, avec son erreur type appariée
 * (les deux gains viennent des mêmes parties : leur écart est bien plus précis que chacun).
 */
export function pairedGap(cells) {
  const [c00, c01, c10, c11] = cells
  const nFv = c10[0] + c11[0]
  const nOv = c00[0] + c01[0]
  const nFr = c01[0] + c11[0]
  const nOr = c00[0] + c10[0]
  if (!(nFv > 0 && nOv > 0 && nFr > 0 && nOr > 0)) return null
  const mFv = (c10[1] + c11[1]) / nFv
  const mOv = (c00[1] + c01[1]) / nOv
  const mFr = (c01[1] + c11[1]) / nFr
  const mOr = (c00[1] + c10[1]) / nOr
  const gain = mFv - mOv
  const ref = mFr - mOr
  // Variance de l'écart par linéarisation : chaque achat compte selon sa cellule (a, b).
  let v = 0
  for (const [a, b, c] of [
    [0, 0, c00],
    [0, 1, c01],
    [1, 0, c10],
    [1, 1, c11]
  ]) {
    const al = (a ? 1 / nFv : -1 / nOv) - (b ? 1 / nFr : -1 / nOr)
    const be = (a ? -mFv / nFv : mOv / nOv) - (b ? -mFr / nFr : mOr / nOr)
    v += al * al * c[2] + 2 * al * be * c[1] + be * be * c[0]
  }
  return {
    decisions: c00[0] + c01[0] + c10[0] + c11[0],
    // Achats où la variante conseille autre chose que l'app.
    differs: r3((c01[0] + c10[0] + 0) / (c00[0] + c01[0] + c10[0] + c11[0])),
    gain: r4(gain),
    ref: r4(ref),
    diff: r4(gain - ref),
    se: r4(Math.sqrt(Math.max(0, v)))
  }
}

/**
 * Conseil de l'app pour toutes les métas : regroupe les comparaisons des variantes (pondérées par
 * leur précision) ; une variante remplace le conseil actuel seulement si elle gagne nettement plus
 * (écart moins deux erreurs types > 0) sur assez d'achats. Sinon, le conseil actuel est gardé (y
 * compris au changement de patch, quand les comparaisons repartent de zéro).
 */
export function chooseAdvice(metas, previous) {
  const current = ADVICE_VARIANTS[previous?.variant] ? previous.variant : 'complet'
  const pooled = {}
  for (const meta of metas) {
    const vx = meta?.backtest?.next?.variants
    if (!vx || (vx.ref ?? 'complet') !== current) continue
    for (const [name, g] of Object.entries(vx.vs ?? {})) {
      if (!g || !(g.se > 0)) continue
      const p = (pooled[name] ??= { w: 0, wd: 0, decisions: 0 })
      const w = 1 / (g.se * g.se)
      p.w += w
      p.wd += w * g.diff
      p.decisions += g.decisions
    }
  }
  const tests = {}
  let best = null
  for (const [name, p] of Object.entries(pooled)) {
    const diff = p.wd / p.w
    const se = Math.sqrt(1 / p.w)
    tests[name] = { diff: r4(diff), se: r4(se), decisions: p.decisions }
    if (p.decisions >= MIN_VARIANT_DECISIONS && diff - 2 * se > 0 && (!best || diff > best.diff))
      best = { name, diff }
  }
  const variant = best ? best.name : current
  return {
    variant,
    ...ADVICE_VARIANTS[variant],
    since:
      variant === current && previous?.since ? previous.since : new Date().toISOString().slice(0, 10),
    tests
  }
}

export function gainOf({ f, o }) {
  if (!(f[0] > 0) || !(o[0] > 0)) return null
  const gain = f[1] / f[0] - o[1] / o[0]
  return {
    followed: f[0],
    other: o[0],
    gain: r4(gain),
    se: r4(Math.sqrt(0.25 / f[0] + 0.25 / o[0]))
  }
}

/** Pente de calibration (victoires en plus par point d'écart prévu) et son erreur. */
function slopeOf(cal) {
  const [n, sx, sy, sxx, sxy] = cal
  if (n < 30) return null
  const vx = sxx - (sx * sx) / n
  if (!(vx > 0)) return null
  const slope = (sxy - (sx * sy) / n) / vx
  return { slope: r3(slope), se: r3(Math.sqrt(0.25 / vx)) }
}

/** Achats conformes et autres nécessaires pour juger les écarts prévus sur le gain observé. */
const MIN_CONTRAST = 1000

/**
 * Écart prévu entre les achats conformes au conseil et les autres (moyenne de l'écart prévu de
 * l'objet acheté), et pente « de décision » : gain observé ÷ écart prévu, avec son erreur. C'est
 * la question que pose l'app (suivre le conseil plutôt que les règles rapporte-t-il autant que
 * prévu ?), moins sensible que la pente de calibration aux objets rares aux écarts prévus extrêmes.
 */
export function contrastSlope(bt, i) {
  const px = bt?.gx?.[i]
  const g = gainOf(bt?.g?.[i] ?? { f: [0, 0], o: [0, 0] })
  if (!px || !g || px.f[0] < MIN_CONTRAST || px.o[0] < MIN_CONTRAST) return null
  const predicted = px.f[1] / px.f[0] - px.o[1] / px.o[0]
  if (!(predicted > 0.003)) return { predicted: r4(predicted) }
  return {
    predicted: r4(predicted),
    slope: r3(g.gain / predicted),
    // (slopeSe et non se : publiée à côté du gain et de son erreur type, voir nextBacktestSummary.)
    slopeSe: r3(g.se / predicted)
  }
}

/** Poids de popularité qui a le mieux réussi (celui de nextModel), avec son indice. */
function bestGamma(bt) {
  let best = null
  GAMMAS.forEach((gamma, i) => {
    const g = gainOf(bt.g[i])
    if (g && (!best || g.gain > best.gain)) best = { gamma, gain: g.gain, i }
  })
  return best
}

/** Résumé publié (meta.backtest.next). */
export function nextBacktestSummary(bt) {
  if (!bt?.n) return null
  const best = bestGamma(bt)
  // Gain par rang (2e au 6e objet) avec le poids retenu : '1' = 2e objet.
  const ranks = {}
  if (best)
    for (const [k, cells] of Object.entries(bt.rk ?? {})) {
      const g = gainOf(cells[best.i])
      if (g) ranks[k] = g
    }
  return {
    decisions: bt.n,
    ...(Object.keys(ranks).length ? { ranks } : {}),
    gammas: GAMMAS.map((gamma, i) => ({
      gamma,
      ...(gainOf(bt.g[i]) ?? {}),
      ...(contrastSlope(bt, i) ?? {})
    })),
    calibration: slopeOf(bt.cal),
    old: gainOf(bt.old),
    // Achats jugés depuis la dernière version du conseil, avec le poids retenu.
    ...(best && bt.since && gainOf(bt.since.g[best.i])
      ? {
          since: {
            v: bt.since.v,
            advice: bt.since.advice ?? 'complet',
            start: bt.since.start,
            ...gainOf(bt.since.g[best.i])
          }
        }
      : {}),
    // Variantes du conseil comparées à celui de l'app (ref), sur les mêmes achats.
    ...(bt.vx && Object.keys(bt.vx.v ?? {}).length
      ? {
          variants: {
            ref: bt.vx.ref,
            vs: Object.fromEntries(
              Object.entries(bt.vx.v)
                .map(([name, cells]) => [name, pairedGap(cells)])
                .filter(([, g]) => g)
            )
          }
        }
      : {})
  }
}

/**
 * Modèle utilisé par l'app (meta.nextModel) : poids de la popularité qui a le mieux réussi hors
 * échantillon, et pente de calibration des écarts (rapprochée de 1 selon son incertitude, bornée
 * entre 0 et 2). Valeurs par défaut tant que le backtest n'a pas assez de décisions.
 */
export function nextModel(bt) {
  if (!bt || bt.n < MIN_MODEL_DECISIONS) return { ...DEFAULT_MODEL, decisions: bt?.n ?? 0 }
  const best = bestGamma(bt)
  // Pente de décision (gain observé ÷ écart prévu) dès qu'elle est mesurée ; sinon, pente de
  // calibration de tous les achats. (Bot Master+, novembre 2026 : calibration 0,2 alors que le
  // conseil rapportait +2,9 points, ce qui réduisait son poids dans l'app à un tiers.)
  const contrast = best ? contrastSlope(bt, best.i) : null
  const cal =
    contrast?.slope !== undefined
      ? { slope: contrast.slope, se: contrast.slopeSe }
      : slopeOf(bt.cal)
  let slope = 1
  if (cal) {
    const wp = 1 / SLOPE_PRIOR_SD ** 2
    const wd = 1 / Math.max(1e-6, cal.se ** 2)
    slope = Math.max(0, Math.min(2, (wp + wd * cal.slope) / (wp + wd)))
  }
  return {
    gamma: best?.gamma ?? DEFAULT_MODEL.gamma,
    slope: r3(slope),
    measured: true,
    decisions: bt.n
  }
}

/**
 * Défense face à une menace, à avance égale. Quand un adversaire très en avance ou qui cause la
 * plupart de tes morts fait surtout des dégâts magiques (fedAp) ou physiques (fedAd), ou quand
 * l'équipe est en retard (behind) : les achats défensifs adaptés (résistance magique, armure ; en
 * retard, armure, RM ou PV) gagnent-ils plus que les autres achats faits dans la même situation ?
 * C'est la règle que l'app appliquait d'office (« priorité à la défense ») ; elle ne l'applique plus
 * que si cette mesure la confirme. state.defense : { contexte : { d, o : [achats, victoires en plus] } }.
 */
//
// Depuis le 1er décembre 2026, de même pour l'anti-soins (heal) : face à une équipe qui soigne
// beaucoup (contexte 'heal' de la partie), les objets anti-soins gagnent-ils plus que les autres
// achats ? L'app ne l'impose plus d'office : seulement si cette mesure le confirme.
const DEFENSE_OF = { fedAp: /m/, fedAd: /a/, behind: /[amh]/, heal: /g/ }

export function addDefense(state, rec, expect, contexts = []) {
  const items = rec.items ?? []
  const heal = contexts.includes('heal')
  for (let k = 1; k < items.length; k++) {
    const e = expect?.[k]
    if (typeof e !== 'number') continue
    const def = rec.itemDef?.[k] ?? ''
    const ctx = [
      ...fedOf(rec, k),
      ...(rec.itemState?.[k] === 'b' ? ['behind'] : []),
      ...(heal ? ['heal'] : [])
    ]
    for (const c of new Set(ctx)) {
      const re = DEFENSE_OF[c]
      if (!re) continue
      const d = (state.defense ??= {})[c] ??= { d: [0, 0], o: [0, 0] }
      const cell = re.test(def) ? d.d : d.o
      cell[0] += 1
      cell[1] = Math.round((cell[1] + (rec.win ? 1 : 0) - e) * 10000) / 10000
    }
  }
}

/** Résumé publié (meta.defense) : gain des achats défensifs adaptés sur les autres, par situation. */
export function defenseSummary(state) {
  const out = {}
  for (const [c, { d, o }] of Object.entries(state.defense ?? {})) {
    const g = gainOf({ f: d, o })
    if (g && d[0] >= 30 && o[0] >= 30) out[c] = g
  }
  return Object.keys(out).length ? out : null
}
