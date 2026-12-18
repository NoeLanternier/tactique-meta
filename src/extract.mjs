// Extraction des informations de build des deux junglers d'une partie classée.
import { legendaryOn, patchOf } from './ddragon.mjs'
import { stateOfLead } from './priors.mjs'

export const RANKED_SOLO = 420
/** Balises (données gratuitement, pas un choix de départ). */
const TRINKETS = new Set([3340, 3363, 3364, 3330])
const MIN_DURATION = 15 * 60 // en dessous : remake / abandon précoce, peu représentatif
const SKILLS = ['', 'Q', 'W', 'E', 'R']

/**
 * Formes de champion enregistrées par Riot dans chaque partie (championTransform) : à ce jour,
 * seul Kayn. 1 : Rhaast (forme rouge, que remplissent les dégâts aux champions de mêlée) ;
 * 2 : Assassin de l'ombre (forme bleue, dégâts aux champions à distance) ; 0 : pas de
 * transformation avant la fin de la partie. Chaque forme a son build.
 */
export const FORMS = { Kayn: { 1: 'slayer', 2: 'assassin' } }

/** Forme prise par le joueur dans la partie (null : champion sans forme, ou pas transformé). */
export function formOf(champ, p) {
  const forms = FORMS[champ]
  return forms ? (forms[Number(p?.championTransform)] ?? null) : null
}

/** Nombre d'adversaires à distance (portée d'attaque d'au moins 325, Data Dragon). */
export function rangedCount(foes, dd) {
  let n = 0
  for (const c of foes) if ((dd?.champRange?.get(c) ?? 0) >= 325) n++
  return n
}

/** Contrôle rapide avant de télécharger la timeline (qui coûte une requête de plus). */
export function precheck(match, patch) {
  const info = match?.info
  if (!info) return 'invalide'
  if (info.queueId !== RANKED_SOLO) return 'file'
  if (patchOf(info.gameVersion) !== patch) return 'ancien patch'
  if ((info.gameDuration ?? 0) < MIN_DURATION) return 'trop courte'
  const junglers = info.participants.filter((p) => p.teamPosition === 'JUNGLE')
  if (junglers.length !== 2) return 'postes'
  return 'ok'
}

function eventsByParticipant(timeline) {
  const map = new Map()
  for (const frame of timeline?.info?.frames ?? []) {
    for (const e of frame.events ?? []) {
      if (!e.participantId) continue
      if (!map.has(e.participantId)) map.set(e.participantId, [])
      map.get(e.participantId).push(e)
    }
  }
  for (const list of map.values()) list.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0))
  return map
}

/** Achats dans l'ordre avec leur minute, en tenant compte des annulations. */
function purchases(events) {
  const bought = []
  for (const e of events) {
    if (e.type === 'ITEM_PURCHASED') bought.push({ id: e.itemId, min: (e.timestamp ?? 0) / 60000 })
    else if (e.type === 'ITEM_UNDO' && e.beforeId > 0) {
      let idx = -1
      for (let i = bought.length - 1; i >= 0; i--)
        if (bought[i].id === e.beforeId) {
          idx = i
          break
        }
      if (idx >= 0) bought.splice(idx, 1)
    }
  }
  return bought
}

/**
 * Écart d'or entre l'équipe `team` et l'équipe adverse à une minute donnée, en part de l'or
 * adverse (0,1 = 10 % d'or en plus). Null sans chronologie.
 */
export function leadAt(timeline, teamOf, team, minute) {
  const frames = timeline?.info?.frames ?? []
  if (!frames.length) return null
  const frame = frames[Math.max(0, Math.min(frames.length - 1, Math.floor(minute)))]
  let mine = 0
  let theirs = 0
  for (const [pid, pf] of Object.entries(frame?.participantFrames ?? {})) {
    const gold = Number(pf?.totalGold) || 0
    if (teamOf.get(Number(pid)) === team) mine += gold
    else theirs += gold
  }
  return theirs > 0 && mine > 0 ? (mine - theirs) / theirs : null
}

/**
 * Écart d'or du joueur face à son adversaire direct (même poste) à une minute donnée, en part de
 * l'or de l'adversaire. Null sans adversaire ou sans chronologie.
 */
export function selfLeadAt(timeline, pid, oppPid, minute) {
  const frames = timeline?.info?.frames ?? []
  if (!frames.length || !oppPid) return null
  const frame = frames[Math.max(0, Math.min(frames.length - 1, Math.floor(minute)))]
  const mine = Number(frame?.participantFrames?.[pid]?.totalGold) || 0
  const theirs = Number(frame?.participantFrames?.[oppPid]?.totalGold) || 0
  return mine > 0 && theirs > 0 ? Math.round(((mine - theirs) / theirs) * 1000) / 1000 : null
}

/** Le joueur est-il mort dans les `window` minutes avant cet instant ? */
export function diedBefore(timeline, pid, minute, window = 3) {
  for (const frame of timeline?.info?.frames ?? [])
    for (const e of frame.events ?? []) {
      if (e.type !== 'CHAMPION_KILL' || e.victimId !== pid) continue
      const t = (e.timestamp ?? 0) / 60000
      if (t <= minute && t > minute - window) return true
    }
  return false
}

/**
 * Adversaire très en avance à une minute donnée : celui qui a le plus d'or, s'il en a au moins 30 %
 * de plus que la moyenne de son équipe (lui compris) et 1 500 pièces d'or de plus. Renvoie son
 * identifiant de participant, ou null.
 */
export function fedAt(timeline, teamOf, team, minute) {
  const frames = timeline?.info?.frames ?? []
  if (!frames.length) return null
  const frame = frames[Math.max(0, Math.min(frames.length - 1, Math.floor(minute)))]
  const foes = []
  for (const [pid, pf] of Object.entries(frame?.participantFrames ?? {}))
    if (teamOf.get(Number(pid)) !== team) foes.push([Number(pid), Number(pf?.totalGold) || 0])
  if (foes.length < 5) return null
  const mean = foes.reduce((t, [, g]) => t + g, 0) / foes.length
  const [pid, gold] = foes.sort((a, b) => b[1] - a[1])[0]
  return mean > 0 && gold >= 1.3 * mean && gold - mean >= 1500 ? pid : null
}

/**
 * État des adversaires à une minute donnée, d'après la chronologie : pour chacun, [champion, or
 * dépensé, valeur des statistiques magiques, valeur des statistiques physiques (dégâts, critiques,
 * vitesse d'attaque), chances de critique] de ses objets légendaires et bottes achetés jusque-là
 * (mêmes valeurs en or que l'app). Sert à mesurer chaque achat dans la partie telle qu'elle était à
 * ce moment (une Miss Fortune létalité n'est pas une équipe critique), comme l'app la voit en partie.
 */
export function foesAt(timeline, foes, bought, minute, dd, champOf) {
  const frames = timeline?.info?.frames ?? []
  const frame = frames[Math.max(0, Math.min(frames.length - 1, Math.floor(minute)))]
  return foes.map((f) => {
    const pf = frame?.participantFrames?.[String(f.participantId)]
    const spent = pf ? Math.max(0, (Number(pf.totalGold) || 0) - (Number(pf.currentGold) || 0)) : 0
    let ap = 0
    let ad = 0
    let crit = 0
    for (const b of bought.get(f.participantId) ?? []) {
      if (b.min > minute) break
      const s = dd.items.get(b.id)?.stats ?? {}
      ap += (s.FlatMagicDamageMod ?? 0) * 20
      ad +=
        (s.FlatPhysicalDamageMod ?? 0) * 35 +
        (s.FlatCritChanceMod ?? 0) * 4000 +
        (s.PercentAttackSpeedMod ?? 0) * 2500
      crit += s.FlatCritChanceMod ?? 0
    }
    return [champOf(f), Math.round(spent), Math.round(ap), Math.round(ad), Math.round(crit * 100) / 100]
  })
}

/** Sorts d'invocateur adverses mesurés (identifiants Riot) : Purge, Fatigue, Embrasement. */
const SETUP_SPELLS = { 1: 'cleanse', 3: 'exhaust', 14: 'ignite' }
/**
 * Clés de voûte adverses, par effet : soins (Conquérant, Jeu de jambes, Poigne), vitesse
 * d'attaque (Tempo mortel, Pluie de lames, Attaque soutenue), burst (Électrocution, Moisson
 * noire, Comète arcanique, Premier coup), résistance (Poigne, Répercussion, Gardien).
 */
const KEYSTONE_TAGS = {
  8010: ['ksHeal'],
  8021: ['ksHeal'],
  8437: ['ksHeal', 'ksTank'],
  8008: ['ksAs'],
  9923: ['ksAs'],
  8005: ['ksAs'],
  8112: ['ksBurst'],
  8128: ['ksBurst'],
  8229: ['ksBurst'],
  8369: ['ksBurst'],
  8439: ['ksTank'],
  8465: ['ksTank']
}
/** Nombre d'adversaires à partir duquel le sort ou la clé de voûte compte. */
export const SETUP_MIN = {
  cleanse: 1,
  exhaust: 1,
  ignite: 2,
  ksHeal: 2,
  ksAs: 1,
  ksBurst: 2,
  ksTank: 2
}

/**
 * Sorts d'invocateur et clés de voûte adverses ('#cleanse', '#ksHeal'…), connus dès le début de la
 * partie (l'API en jeu les donne à l'app) : mesurés comme les objets adverses.
 */
export function setupTagsOf(foes) {
  const count = {}
  for (const f of foes) {
    const seen = new Set()
    for (const id of [f.summoner1Id, f.summoner2Id]) {
      const t = SETUP_SPELLS[Number(id)]
      if (t) seen.add(t)
    }
    const keystone = Number(f.perks?.styles?.[0]?.selections?.[0]?.perk)
    for (const t of KEYSTONE_TAGS[keystone] ?? []) seen.add(t)
    for (const t of seen) count[t] = (count[t] ?? 0) + 1
  }
  return Object.keys(SETUP_MIN)
    .filter((t) => (count[t] ?? 0) >= SETUP_MIN[t])
    .map((t) => `#${t}`)
}

/**
 * Échange en fin de build : après le 5e objet légendaire, revente d'un objet légendaire suivie,
 * dans les 5 minutes, de l'achat d'un autre. { sold, bought, min } ou null.
 */
export function swapOf(events, timed, fullMin, isFinal) {
  if (typeof fullMin !== 'number') return null
  for (const e of events) {
    const t = (e.timestamp ?? 0) / 60000
    if (e.type !== 'ITEM_SOLD' || t < fullMin || !isFinal(e.itemId)) continue
    const buy = timed.find((b) => b.min >= t && b.min <= t + 5 && isFinal(b.id) && b.id !== e.itemId)
    if (buy) return { sold: e.itemId, bought: buy.id, min: Math.round(t * 10) / 10 }
  }
  return null
}

/**
 * Caractéristiques des objets adverses présentes à une minute donnée ('#antiheal', '#armor'…) :
 * objets légendaires achetés jusque-là par les adversaires, mêmes seuils que pour la fin de partie
 * (FOE_TRAIT_MIN). C'est ce que l'app voit en partie au moment d'un achat.
 */
export function tagsAt(foes, bought, minute, dd, isFinal) {
  const count = {}
  for (const f of foes) {
    for (const b of bought.get(f.participantId) ?? []) {
      if (b.min > minute) break
      if (!isFinal(b.id)) continue
      for (const t of dd.items.get(b.id)?.traits ?? []) count[t] = (count[t] ?? 0) + 1
    }
  }
  return FOE_TRAITS.filter((t) => (count[t] ?? 0) >= FOE_TRAIT_MIN[t]).map((t) => `#${t}`)
}

/**
 * Moment des bottes (bottes de niveau 2) par rapport aux objets légendaires : 'early' avant le 1er,
 * 'first' entre le 1er et le 2e, 'later' après le 2e (ou jamais, avec au moins deux objets). Null
 * si la partie est trop courte pour le savoir.
 */
export function bootsTiming(bootsMin, legendaryMin) {
  const [l1, l2] = legendaryMin
  if (typeof bootsMin === 'number') {
    if (typeof l1 !== 'number') return null
    if (bootsMin < l1) return 'early'
    if (typeof l2 !== 'number' || bootsMin < l2) return typeof l2 === 'number' ? 'first' : null
    return 'later'
  }
  return typeof l2 === 'number' ? 'later' : null
}

/**
 * Caractéristiques d'un objet adverse qui changent la valeur de nos objets : anti-soins, dégâts en
 * % des PV, boucliers, protections contre les contrôles et le burst (stase, bouclier anti-sort,
 * purge), pénétration, résistances, vol de vie. Déduites de la description Data Dragon.
 */
export const FOE_TRAITS = [
  'antiheal',
  'pctHp',
  'shield',
  'antiCc',
  'armorPen',
  'magicPen',
  'armor',
  'mr',
  'lifesteal',
  'crit'
]
/** Nombre d'objets adverses (fin de partie) à partir duquel la caractéristique compte. */
export const FOE_TRAIT_MIN = {
  antiheal: 1,
  pctHp: 2,
  shield: 2,
  antiCc: 2,
  armorPen: 2,
  magicPen: 2,
  armor: 3,
  mr: 3,
  lifesteal: 2,
  // Critiques : au moins 3 objets critiques chez l'adversaire (un vrai tireur critique).
  crit: 3
}

/** Caractéristiques adverses d'une partie : '#antiheal', '#pctHp'… */
export function foeTagsOf(foes, dd, mapId = 11) {
  const count = {}
  for (const f of foes) {
    for (let i = 0; i <= 5; i++) {
      const it = dd.items.get(Number(f[`item${i}`]))
      if (!legendaryOn(it, mapId)) continue
      for (const t of it.traits ?? []) count[t] = (count[t] ?? 0) + 1
    }
  }
  return FOE_TRAITS.filter((t) => (count[t] ?? 0) >= FOE_TRAIT_MIN[t]).map((t) => `#${t}`)
}

/** Ordre de montée des compétences : ordre dans lequel Q, W et E atteignent leur rang maximal. */
export function skillOrder(events) {
  const points = { Q: 0, W: 0, E: 0 }
  const maxedAt = {}
  let step = 0
  for (const e of events) {
    if (e.type !== 'SKILL_LEVEL_UP' || e.levelUpType === 'EVOLVE') continue
    const key = SKILLS[e.skillSlot]
    if (!key || key === 'R') continue
    step++
    points[key]++
    if (points[key] === 5 && maxedAt[key] === undefined) maxedAt[key] = step
  }
  const total = points.Q + points.W + points.E
  if (total < 9) return null
  return ['Q', 'W', 'E']
    .sort((a, b) => (maxedAt[a] ?? 1000 - points[a]) - (maxedAt[b] ?? 1000 - points[b]))
    .join('>')
}

/**
 * Repères de jeu d'un jungler : farm, or et niveau à 10/15 min, minute des deux premiers objets
 * légendaires, participation aux éliminations, vision et balises de contrôle.
 */
export function benchOf(info, p, timeline, events, dd, mapId = 11) {
  const frames = timeline?.info?.frames ?? []
  const at = (min) => frames[min]?.participantFrames?.[String(p.participantId)] ?? null
  const cs = (f) =>
    f ? (Number(f.minionsKilled) || 0) + (Number(f.jungleMinionsKilled) || 0) : null
  const f10 = at(10)
  const f15 = at(15)
  const legendaryTimes = []
  const seen = new Set()
  for (const e of events) {
    if (e.type !== 'ITEM_PURCHASED' || seen.has(e.itemId)) continue
    if (!legendaryOn(dd.items.get(e.itemId), mapId)) continue
    seen.add(e.itemId)
    legendaryTimes.push((e.timestamp ?? 0) / 60000)
    if (legendaryTimes.length === 2) break
  }
  const minutes = (info.gameDuration ?? 0) / 60
  const teamKills = info.participants
    .filter((x) => x.teamId === p.teamId)
    .reduce((s, x) => s + (Number(x.kills) || 0), 0)
  return {
    cs10: cs(f10),
    cs15: cs(f15),
    gold15: f15 ? Number(f15.totalGold) || 0 : null,
    level15: f15 ? Number(f15.level) || 0 : null,
    firstItem: legendaryTimes[0] ?? null,
    secondItem: legendaryTimes[1] ?? null,
    kp: teamKills > 0 ? ((Number(p.kills) || 0) + (Number(p.assists) || 0)) / teamKills : null,
    visionPerMin: minutes > 0 ? (Number(p.visionScore) || 0) / minutes : null,
    controlWardsPer10:
      minutes > 0 ? ((Number(p.visionWardsBoughtInGame) || 0) / minutes) * 10 : null
  }
}

/** Voie d'un point de la carte (coordonnées 0-15000, base bleue en bas à gauche). */
export function laneOf(pos) {
  if (!pos || typeof pos.x !== 'number' || typeof pos.y !== 'number') return null
  const { x, y } = pos
  if (Math.abs(x - y) < 2200) return 'mid'
  if (x < 3200 || y > 11800) return 'top'
  if (x > 11800 || y < 3200) return 'bot'
  return 'jungle'
}

/**
 * Combats entre les deux junglers : chaque élimination de l'un où l'autre a participé (auteur ou
 * assistant). won : notre jungler a gagné l'échange. Minute arrondie au dixième.
 */
export function junglerDuels(timeline, me, foe) {
  const out = []
  if (!me || !foe) return out
  for (const frame of timeline?.info?.frames ?? []) {
    for (const e of frame.events ?? []) {
      if (e.type !== 'CHAMPION_KILL') continue
      const involved = (pid) => e.killerId === pid || (e.assistingParticipantIds ?? []).includes(pid)
      const min = Math.round(((e.timestamp ?? 0) / 60000) * 10) / 10
      if (e.victimId === foe && involved(me)) out.push({ min, won: true })
      else if (e.victimId === me && involved(foe)) out.push({ min, won: false })
    }
  }
  return out
}

/**
 * Adversaire qui cause la plupart des morts récentes d'un joueur à une minute donnée, calculé comme
 * l'app en partie (deathFocus) : 1 par mort dont il est l'auteur, 0,5 par assistance, une mort
 * comptant moitié moins toutes les 10 minutes ; il faut l'équivalent de deux morts. Renvoie son
 * identifiant de participant si sa part atteint 50 %, sinon null.
 */
export function killerFocusAt(timeline, me, minute, foeIds) {
  const deaths = []
  for (const frame of timeline?.info?.frames ?? []) {
    for (const e of frame.events ?? []) {
      if (e.type !== 'CHAMPION_KILL' || e.victimId !== me) continue
      const t = (e.timestamp ?? 0) / 60000
      if (t <= minute) deaths.push([t, e.killerId, e.assistingParticipantIds ?? []])
    }
  }
  if (!deaths.length) return null
  const recency = (t) => 0.5 ** (Math.max(0, minute - t) / 10)
  let total = 0
  const share = new Map()
  const add = (pid, x) => {
    if (foeIds.has(pid)) share.set(pid, (share.get(pid) ?? 0) + x)
  }
  for (const [t, killer, assists] of deaths) {
    const r = recency(t)
    total += r
    add(killer, r)
    for (const a of assists) add(a, 0.5 * r)
  }
  let best = null
  for (const [pid, x] of share) {
    const f = x / Math.max(total, 2)
    if (!best || f > best[1]) best = [pid, f]
  }
  return best && best[1] >= 0.5 ? best[0] : null
}

/**
 * Statistiques défensives d'un objet : 'a' armure, 'm' résistance magique, 'h' PV ; et 'g' pour un
 * objet anti-soins (Blessures graves), mesuré de la même façon face aux équipes qui soignent.
 */
export function defenseOf(item) {
  const s = item?.stats ?? {}
  return (
    ((s.FlatArmorMod ?? 0) > 0 ? 'a' : '') +
    ((s.FlatSpellBlockMod ?? 0) > 0 ? 'm' : '') +
    ((s.FlatHPPoolMod ?? 0) > 0 ? 'h' : '') +
    ((item?.traits ?? []).includes('antiheal') ? 'g' : '')
  )
}

/**
 * Début de partie d'un jungler : côté de la carte où il est à 2 minutes (premier camp) et sa
 * première participation à une élimination (minute, voie).
 */
export function openingOf(timeline, pid) {
  const frames = timeline?.info?.frames ?? []
  const pos = frames[2]?.participantFrames?.[String(pid)]?.position
  const side = pos && typeof pos.x === 'number' ? (pos.y > pos.x ? 'top' : 'bot') : null
  let first = null
  for (const frame of frames) {
    for (const e of frame.events ?? []) {
      if (e.type !== 'CHAMPION_KILL') continue
      if (e.killerId !== pid && !(e.assistingParticipantIds ?? []).includes(pid)) continue
      first = { min: Math.round(((e.timestamp ?? 0) / 60000) * 10) / 10, lane: laneOf(e.position) }
      break
    }
    if (first) break
  }
  return { side, first }
}

/**
 * @returns {{ champ: string, win: boolean, runeSig: string|null, core: number[], later: number[],
 *   boots: number|null, pet: number|null, skills: string|null, enemyJungler: string|null,
 *   allies: string[], enemies: string[], items: number[], itemMin: number[], foeTags: string[] }[]}
 * `allies` : les 4 autres champions de l'équipe ; `enemies` : les 4 adversaires hors jungler ;
 * `items` / `itemMin` : les 6 premiers objets légendaires et la minute de leur achat ;
 * `foeTags` : caractéristiques des objets adverses (voir FOE_TRAITS).
 */
/** Postes Riot (teamPosition) → clés des métas. */
export const ROLE_OF_POSITION = {
  TOP: 'top',
  JUNGLE: 'jungle',
  MIDDLE: 'mid',
  BOTTOM: 'bot',
  UTILITY: 'support'
}
export const ROLES = Object.values(ROLE_OF_POSITION)

/** Junglers d'une partie (voir extractPlayers). */
export function extractJunglers(match, timeline, dd) {
  return extractPlayers(match, timeline, dd, ['jungle'])
}

/**
 * Joueurs d'une partie aux postes demandés. `enemyJungler` : l'adversaire direct (le jungler
 * adverse pour un jungler, le joueur d'en face sur la même voie sinon) ; `enemies` : les autres
 * adversaires.
 */
export function extractPlayers(match, timeline, dd, roles = ROLES) {
  const info = match.info
  const events = eventsByParticipant(timeline)
  const teamOf = new Map(info.participants.map((x) => [Number(x.participantId), x.teamId]))
  // Faille de l'invocateur : ses objets finaux.
  const mapId = 11
  const isFinal = (id) => legendaryOn(dd.items.get(id), mapId)
  // Objets légendaires et bottes achetés par chaque joueur, dans l'ordre (état des adversaires à
  // chaque achat, voir foesAt).
  const bigBuys = new Map()
  for (const x of info.participants) {
    const list = purchases(events.get(x.participantId) ?? []).filter((b) => {
      const it = dd.items.get(b.id)
      return !it?.evolvesFrom && (isFinal(b.id) || it?.isBoots)
    })
    bigBuys.set(x.participantId, list)
  }
  const records = []
  const wanted = (x) => roles.includes(ROLE_OF_POSITION[x.teamPosition])
  for (const p of info.participants.filter(wanted)) {
    const role = ROLE_OF_POSITION[p.teamPosition]
    const jungle = role === 'jungle'
    const champ = dd.champById.get(p.championId) ?? p.championName
    const styles = p.perks?.styles ?? []
    const primary = styles.find((s) => s.description === 'primaryStyle') ?? styles[0]
    const sub = styles.find((s) => s.description === 'subStyle') ?? styles[1]
    const sp = p.perks?.statPerks ?? {}
    let runeSig = null
    if (primary && sub && primary.selections?.length === 4 && sub.selections?.length === 2) {
      const perks = [...primary.selections, ...sub.selections].map((s) => s.perk)
      runeSig = `${primary.style}|${perks.join(',')}|${sub.style}|${sp.offense},${sp.flex},${sp.defense}`
    }

    // (une évolution, Étreinte du séraphin…, n'est pas un achat : seule la forme achetée compte.)
    const timed = purchases(events.get(p.participantId) ?? []).filter(
      (b) => !dd.items.get(b.id)?.evolvesFrom
    )
    const bought = timed.map((b) => b.id)
    const legendaries = []
    const legendaryMin = []
    for (const b of timed) {
      if (isFinal(b.id) && !legendaries.includes(b.id)) {
        legendaries.push(b.id)
        legendaryMin.push(Math.round(b.min * 10) / 10)
      }
    }
    const bootsBuy = timed.find((b) => dd.items.get(b.id)?.isBoots) ?? null
    const boots = bootsBuy?.id ?? null
    const pet = jungle ? (bought.find((id) => dd.items.get(id)?.isPet) ?? null) : null
    // Objets de départ : achats de la première minute et demie (familier, anneau de Doran…).
    const start = timed
      .filter((b) => b.min < 1.5 && !TRINKETS.has(b.id))
      .map((b) => b.id)
      .sort((a, b) => a - b)

    // Contexte adverse réellement observé dans cette partie (dégâts, soins, résistance, contrôles).
    const foes = info.participants.filter((x) => x.teamId !== p.teamId)
    const sum = (f) => foes.reduce((acc, x) => acc + (Number(x[f]) || 0), 0)
    const enemyJungler = foes.find((x) => x.teamPosition === p.teamPosition)
    const champOf = (x) => dd.champById.get(x.championId) ?? x.championName
    // Composition des deux équipes (synergies avec les alliés, affrontements avec les adversaires).
    const allies = info.participants
      .filter((x) => x.teamId === p.teamId && x.participantId !== p.participantId)
      .map(champOf)
    const enemies = foes.filter((x) => x !== enemyJungler).map(champOf)

    const myEvents = events.get(p.participantId) ?? []
    const foeIds = new Set(foes.map((x) => Number(x.participantId)))
    // Sorts et clés de voûte adverses (connus dès le début de la partie).
    const setup = setupTagsOf(foes)
    records.push({
      role,
      champ,
      // Forme (Kayn) et nombre d'adversaires à distance, qui décide surtout de la forme.
      ...(FORMS[champ]
        ? { form: formOf(champ, p), rangedFoes: rangedCount(foes.map(champOf), dd) }
        : {}),
      bench: benchOf(info, p, timeline, myEvents, dd),
      win: Boolean(p.win),
      runeSig,
      core: legendaries.slice(0, 3),
      later: legendaries.slice(3, 6),
      items: legendaries.slice(0, 6),
      itemMin: legendaryMin.slice(0, 6),
      // État de la partie à chaque achat : en avance ('a'), à égalité ('e'), en retard ('b') ; et
      // écart d'or exact entre les équipes (part de l'or adverse), pour la victoire attendue.
      itemState: legendaryMin
        .slice(0, 6)
        .map((min) => stateOfLead(leadAt(timeline, teamOf, p.teamId, min))),
      itemLead: legendaryMin.slice(0, 6).map((min) => {
        const lead = leadAt(timeline, teamOf, p.teamId, min)
        return lead === null ? null : Math.round(lead * 1000) / 1000
      }),
      // Situation du joueur lui-même à chaque achat : son or face à son adversaire direct, et s'il
      // vient de mourir (3 dernières minutes). Avec l'écart d'or des équipes, elle fixe la victoire
      // attendue : un objet qu'on s'offre quand tout va bien n'en tire plus d'avantage.
      itemSelf: legendaryMin
        .slice(0, 6)
        .map((min) => selfLeadAt(timeline, p.participantId, enemyJungler?.participantId, min)),
      itemDied: legendaryMin.slice(0, 6).map((min) => diedBefore(timeline, p.participantId, min)),
      // Objets adverses présents à chaque achat (anti-soins, armure…), comme l'app les voit en partie.
      itemTags: legendaryMin
        .slice(0, 6)
        .map((min) => [...tagsAt(foes, bigBuys, min, dd, isFinal), ...setup]),
      // Échange en fin de build (vendre un objet légendaire, en acheter un autre).
      swap: swapOf(myEvents, timed, legendaryMin[4], isFinal),
      // Adversaires à chaque achat (objets et or dépensé), pour les contextes au moment de l'achat.
      itemFoes: legendaryMin.slice(0, 6).map((min) => foesAt(timeline, foes, bigBuys, min, dd, champOf)),
      // Adversaire qui cause la plupart de tes morts récentes à chaque achat (champion) ; l'adversaire
      // très en avance se lit dans itemFoes (or dépensé, voir threatContexts).
      itemFocus: legendaryMin.slice(0, 6).map((min) => {
        const pid = killerFocusAt(timeline, p.participantId, min, foeIds)
        const x = pid ? foes.find((q) => Number(q.participantId) === pid) : null
        return x ? champOf(x) : null
      }),
      // Statistiques défensives de chaque objet acheté (armure, RM, PV), pour mesurer la défense.
      itemDef: legendaries.slice(0, 6).map((id) => defenseOf(dd.items.get(id))),
      boots,
      bootsT: bootsTiming(bootsBuy?.min, legendaryMin),
      pet,
      start: start.length ? start.join(',') : null,
      // Sorts d'invocateur (paire triée, ex. « 4,14 » : Saut éclair + Embrasement).
      spells:
        Number(p.summoner1Id) > 0 && Number(p.summoner2Id) > 0
          ? [Number(p.summoner1Id), Number(p.summoner2Id)].sort((a, b) => a - b).join(',')
          : null,
      skills: skillOrder(events.get(p.participantId) ?? []),
      enemyJungler: enemyJungler ? champOf(enemyJungler) : null,
      allies,
      enemies,
      // Objets adverses de fin de partie qui changent la valeur des nôtres.
      foeTags: [...foeTagsOf(foes, dd, mapId), ...setup],
      // Combats contre le jungler adverse et début de partie (côté, première élimination).
      duels: junglerDuels(timeline, p.participantId, enemyJungler?.participantId),
      opening: jungle ? openingOf(timeline, p.participantId) : null,
      enemy: {
        minutes: (info.gameDuration ?? 0) / 60,
        phys: sum('physicalDamageDealtToChampions'),
        magic: sum('magicDamageDealtToChampions'),
        heal: sum('totalHeal'),
        tank: sum('damageSelfMitigated') + sum('totalDamageTaken'),
        cc: sum('timeCCingOthers')
      }
    })
  }
  return records
}

/**
 * Profil mesuré de chacun des 10 joueurs d'une partie (tous postes) : sert à connaître le vrai
 * profil de chaque champion (part de dégâts magiques, résistance, contrôles, soins, boucliers…).
 */
/** Champions bannis d'une partie (les deux équipes). */
export function bansOf(match, dd) {
  const out = []
  for (const team of match.info?.teams ?? [])
    for (const b of team.bans ?? []) {
      const champ = b?.championId > 0 ? dd.champById.get(b.championId) : null
      if (champ) out.push(champ)
    }
  return out
}

export function extractProfiles(match, dd) {
  const info = match.info
  const minutes = (info.gameDuration ?? 0) / 60
  return info.participants.map((p) => {
    let crit = 0
    let as = 0
    // Part magique des statistiques offensives des objets (valeur en or approximative, comme
    // l'app) : sert à repérer en partie un build qui s'écarte du build habituel du champion.
    let apVal = 0
    let adVal = 0
    for (let i = 0; i <= 6; i++) {
      const it = dd.items.get(p[`item${i}`])
      if (!it?.isLegendary) continue
      if (it.stats?.FlatCritChanceMod) crit++
      if (it.stats?.PercentAttackSpeedMod) as++
      const s = it.stats ?? {}
      apVal += (s.FlatMagicDamageMod ?? 0) * 20
      adVal +=
        (s.FlatPhysicalDamageMod ?? 0) * 35 +
        (s.FlatCritChanceMod ?? 0) * 4000 +
        (s.PercentAttackSpeedMod ?? 0) * 2500
    }
    const n = (f) => Number(p[f]) || 0
    return {
      champ: dd.champById.get(p.championId) ?? p.championName,
      minutes,
      phys: n('physicalDamageDealtToChampions'),
      magic: n('magicDamageDealtToChampions'),
      heal: n('totalHeal'),
      shield: n('totalDamageShieldedOnTeammates'),
      tank: n('damageSelfMitigated') + n('totalDamageTaken'),
      cc: n('timeCCingOthers'),
      crit,
      as,
      itemAp: apVal + adVal > 0 ? apVal / (apVal + adVal) : null
    }
  })
}
