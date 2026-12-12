#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import {
  createTeamBehavioralAccumulator,
  getTeamGoldSnapshotAt14,
  recordComfortPick,
  recordGoldDeficitResult,
  summarizeTeamBehavior,
} from "./grid-behavioral-stats.mjs";

const ROOT = process.cwd();
const GRID_DIR = path.resolve(ROOT, "../stl-hackathon-2026-grid-starter/lol");
const CSV_PATH = path.join(GRID_DIR, "series.csv");
const OUT_PATH = path.join(ROOT, "src/data/grid-aggregates.json");

const WORLD_ATLAS_ID = "8ab7ac32-702d-3c63-8dea-be07300d075e";
const CONTROL_WARD_ID = "7b101664-c419-37d5-94a8-7f6143c2bce6";
const JUNGLE_ITEM_RE = /(gustwalker|mosstomper|scorchclaw)/i;
const ROLES = ["TOP", "JGL", "MID", "BOT", "SUP"];
const SHOWCASE_IDS = new Set(["3000378", "3000374", "2796222"]);
const DDRAGON_VERSION = "16.24.1";
const UNSEEN_CHAMPIONS = [
  "Akshan", "Bel'Veth", "Briar", "Evelynn", "Fizz", "Heimerdinger", "Illaoi",
  "Katarina", "Kayle", "Kayn", "Master Yi", "Nunu & Willump", "Rengar",
  "Samira", "Shaco", "Teemo", "Vel'Koz",
];
const DDRAGON_ID_FALLBACKS = {
  "bel'veth": "Belveth",
  "master yi": "MasterYi",
  "nunu & willump": "Nunu",
  "vel'koz": "Velkoz",
};
const AP_CHAMPIONS = new Set([
  "akali", "amumu", "anivia", "annie", "aurelion sol", "aurora", "azir", "brand", "cassiopeia",
  "diana", "elise", "evelynn", "fiddlesticks", "fizz", "galio", "gragas", "gwen",
  "heimerdinger", "hwei", "karthus", "kassadin", "katarina", "kennen", "leblanc", "lillia",
  "lissandra", "lulu", "lux", "mel", "mordekaiser", "morgana", "nami", "neeko", "nidalee",
  "orianna", "rumble", "ryze", "seraphine", "singed", "soraka", "swain", "sylas", "syndra",
  "taliyah", "teemo", "veigar", "vel'koz", "vex", "vladimir", "xerath", "yuumi", "zilean",
  "zoe", "zyra",
]);
const MIXED_DAMAGE_CHAMPIONS = new Set([
  "corki", "ezreal", "kai'sa", "kayle", "kog'maw", "shaco", "twitch", "varus", "volibear", "yone", "zeri",
]);
const AD_CHAMPIONS = new Set(["jhin", "miss fortune"]);
const ENCHANTER_CHAMPIONS = new Set([
  "janna", "karma", "lulu", "milio", "nami", "renata glasc", "seraphine", "soraka", "yuumi",
]);
const ENGAGE_SUPPORTS = new Set([
  "alistar", "blitzcrank", "nautilus", "leona", "rell", "rakan", "thresh",
]);
const CURATED_FLEX_EXCLUSIONS = new Map([["anivia", new Set(["TOP"])]]);
const EXCLUDED_ITEM_NAME_RE =
  /Quest Reward|Ward|Potion|Elixir|Biscuit|Lens|Farsight|Totem|Doran|Cull|Dark Seal|World Atlas|Runic Compass|Bounty of Worlds/i;

async function fetchDDragonCompletedItems(fallbackItems = new Map()) {
  const map = new Map(fallbackItems);
  try {
    const res = await fetch(`https://ddragon.leagueoflegends.com/cdn/${DDRAGON_VERSION}/data/en_US/item.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    for (const [id, it] of Object.entries(json.data || {})) {
      if (!it.maps || !it.maps["11"]) continue;
      const numId = Number(id);
      if (!Number.isFinite(numId) || numId >= 100000) continue;
      if (it.requiredChampion || it.requiredAlly === "Ornn") continue;
      const tags = it.tags || [];
      if (
        tags.includes("Boots") ||
        tags.includes("Trinket") ||
        tags.includes("Consumable") ||
        tags.includes("Vision") ||
        tags.includes("Jungle")
      ) {
        continue;
      }
      const totalGold = it.gold?.total || 0;
      const into = it.into || [];
      if (totalGold < 2000 || into.length > 0) continue;
      if (!it.name || EXCLUDED_ITEM_NAME_RE.test(it.name)) continue;

      const key = it.name.toLowerCase();
      const existing = map.get(key);
      if (
        !existing ||
        (it.gold?.purchasable && !existing.purchasable) ||
        (Boolean(it.gold?.purchasable) === existing.purchasable && numId < Number(existing.id))
      ) {
        map.set(key, {
          id: String(id),
          name: it.name,
          purchasable: Boolean(it.gold?.purchasable),
        });
      }
    }
    console.log(`Loaded ${map.size} completed Summoner's Rift items from DDragon ${DDRAGON_VERSION}`);
  } catch (err) {
    console.warn(`Warning: Failed to fetch DDragon item.json (${err?.message || err}); coreItems will be empty.`);
  }
  return map;
}

async function fetchDDragonChampionProfiles(fallbackProfiles = new Map()) {
  const map = new Map(fallbackProfiles);
  try {
    const res = await fetch(`https://ddragon.leagueoflegends.com/cdn/${DDRAGON_VERSION}/data/en_US/champion.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    for (const obj of Object.values(json.data || {})) {
      if (!obj?.name) continue;
      const tags = Array.isArray(obj.tags) ? obj.tags : [];
      const attack = Number(obj.info?.attack ?? 5);
      const defense = Number(obj.info?.defense ?? 5);
      const magic = Number(obj.info?.magic ?? 5);
      const lowerName = obj.name.toLowerCase();
      const inferredDamageType = magic >= attack + 2 ? "AP" : attack >= magic + 2 ? "AD" : "MIXED";
      const damageType = AP_CHAMPIONS.has(lowerName)
        ? "AP"
        : MIXED_DAMAGE_CHAMPIONS.has(lowerName)
          ? "MIXED"
          : inferredDamageType;
      const isFrontline =
        tags.includes("Tank") || (tags.includes("Fighter") && defense >= 5);
      map.set(lowerName, {
        name: obj.name,
        ddragonId: obj.id,
        ddragonKey: String(obj.key),
        ddragonVersion: DDRAGON_VERSION,
        title: obj.title,
        damageType,
        isFrontline,
      });
    }
    console.log(`Loaded ${map.size} champion damage/frontline profiles from DDragon ${DDRAGON_VERSION}`);
  } catch (err) {
    console.warn(`Warning: Failed to fetch DDragon champion.json (${err?.message || err}); using fallback profiles.`);
  }
  return map;
}

const ARCHETYPE_PROFILES = {
  // [engage, rangePoke, scaling, earlySkirmish, pickDisrupt] in [0, 1]
  // Heuristic baseline enriched by real GRID earlyGD/lateWR/killSectors
  Engage: [0.9, 0.2, 0.45, 0.75, 0.75],
  Skirmish: [0.65, 0.3, 0.5, 0.9, 0.6],
  Control: [0.35, 0.8, 0.75, 0.45, 0.7],
  Hypercarry: [0.15, 0.75, 0.95, 0.35, 0.25],
  Utility: [0.55, 0.55, 0.55, 0.6, 0.8],
  Bruiser: [0.7, 0.2, 0.55, 0.8, 0.5],
};

function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    // series_id,event,stage,scheduled_start,teams,file
    const parts = line.split(",");
    if (parts.length < 6) continue;
    rows.push({
      seriesId: parts[0].trim(),
      event: parts[1].trim(),
      stage: parts[2].trim(),
      scheduledStart: parts[3].trim(),
      teams: parts[4].trim(),
      file: path.basename(parts[5].trim()),
    });
  }
  return rows;
}

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

function round3(v) {
  return Math.round(v * 1000) / 1000;
}

function computeHoldoutBacktest(games) {
  const chronological = [...games].sort(
    (a, b) => a.scheduledStart.localeCompare(b.scheduledStart) || a.seriesId.localeCompare(b.seriesId) || a.seq - b.seq
  );
  const training = chronological.filter((game) => game.patch.startsWith("15."));
  const holdout = chronological.filter((game) => game.patch.startsWith("16."));
  const championHistory = new Map();
  let trainBlueWins = 0;
  let trainGames = 0;
  const trainingRows = [];
  const historyRate = (champ) => {
    const record = championHistory.get(champ);
    return record ? (record.wins + 8) / (record.games + 16) : 0.5;
  };
  const featureFor = (game) => {
    const blue = game.teams.find((team) => team.side === "B");
    const red = game.teams.find((team) => team.side === "R");
    const blueStrength = (blue?.players || []).reduce((sum, player) => sum + historyRate(player.char), 0);
    const redStrength = (red?.players || []).reduce((sum, player) => sum + historyRate(player.char), 0);
    return { feature: blueStrength - redStrength, blueWon: Boolean(blue?.won) };
  };
  for (const game of training) {
    const row = featureFor(game);
    trainingRows.push(row);
    trainGames += 1;
    if (row.blueWon) trainBlueWins += 1;
    for (const team of game.teams) {
      for (const player of team.players) {
        if (!player.char) continue;
        const record = championHistory.get(player.char) || { games: 0, wins: 0 };
        record.games += 1;
        if (team.won) record.wins += 1;
        championHistory.set(player.char, record);
      }
    }
  }

  const sidePrior = (trainBlueWins + 1) / (trainGames + 2);
  const sideLogit = Math.log(sidePrior / (1 - sidePrior));
  let championScale = 0;
  for (let iteration = 0; iteration < 800; iteration += 1) {
    let gradient = 0;
    for (const row of trainingRows) {
      const probability = 1 / (1 + Math.exp(-(sideLogit + championScale * row.feature)));
      gradient += (probability - Number(row.blueWon)) * row.feature;
    }
    championScale -= 0.02 * (gradient / Math.max(1, trainingRows.length) + championScale * 0.02);
    championScale = Math.max(-2, Math.min(2, championScale));
  }

  const score = (probabilities, outcomes) => {
    const count = Math.max(1, outcomes.length);
    let brier = 0;
    let logLoss = 0;
    for (let i = 0; i < outcomes.length; i += 1) {
      const p = Math.max(1e-7, Math.min(1 - 1e-7, probabilities[i]));
      const y = Number(outcomes[i]);
      brier += (p - y) ** 2;
      logLoss -= y * Math.log(p) + (1 - y) * Math.log(1 - p);
    }
    return { brier: round3(brier / count), logLoss: round3(logLoss / count) };
  };
  const outcomes = [];
  const modelProbabilities = [];
  for (const game of holdout) {
    const row = featureFor(game);
    outcomes.push(row.blueWon);
    modelProbabilities.push(1 / (1 + Math.exp(-(sideLogit + championScale * row.feature))));
  }
  const baseline = Array(holdout.length).fill(sidePrior);
  return {
    modelName: "15.x chronological champion prior",
    trainingPatch: "15.x",
    holdoutPatch: "16.x",
    trainingGames: training.length,
    holdoutGames: holdout.length,
    sideBaselineBlueWinRate: round3(sidePrior),
    fittedChampionScale: round3(championScale),
    model: score(modelProbabilities, outcomes),
    sideBaseline: score(baseline, outcomes),
    brierImprovement: round3(score(baseline, outcomes).brier - score(modelProbabilities, outcomes).brier),
    logLossImprovement: round3(score(baseline, outcomes).logLoss - score(modelProbabilities, outcomes).logLoss),
  };
}

function isOutsideFountain(pos) {
  if (!pos || typeof pos.x !== "number" || typeof pos.y !== "number") return false;
  const inBlue = pos.x < 1500 && pos.y < 1500;
  const inRed = pos.x > 13300 && pos.y > 13300;
  return !inBlue && !inRed;
}

// Classify (x, y) on 14800x14800 Summoner's Rift into 5 tactical sectors:
// TOP_LANE, MID_LANE, BOT_LANE, TOP_RIVER, BOT_RIVER
function classifySector(pos) {
  if (!pos) return "MID_LANE";
  const { x, y } = pos;
  const diff = y - x;
  const sum = x + y;
  if (diff > 3200) return "TOP_LANE";
  if (diff < -3200) return "BOT_LANE";
  // Along river diagonal (x + y near 14800)
  if (Math.abs(sum - 14800) < 3600) {
    if (y > x + 900) return "TOP_RIVER";
    if (x > y + 900) return "BOT_RIVER";
  }
  return "MID_LANE";
}

function laneScoresFromPos(positions) {
  const scores = { TOP: 0, JGL: 0, MID: 0, BOT: 0, SUP: 0 };
  if (!positions.length) return scores;
  let topC = 0;
  let midC = 0;
  let botC = 0;
  for (const p of positions) {
    const diff = p.y - p.x;
    if (diff > 2800) topC += 1;
    else if (diff < -2800) botC += 1;
    else if (Math.abs(p.x + p.y - 14800) < 2800 && Math.abs(diff) < 2200) midC += 1;
  }
  const n = positions.length;
  scores.TOP = (topC / n) * 4;
  scores.MID = (midC / n) * 4;
  scores.BOT = (botC / n) * 3.5;
  scores.SUP = (botC / n) * 2.8;
  return scores;
}

// Optimal 1-to-1 assignment over 5 players x 5 roles (5! = 120 permutations)
function assignTeamRoles(playerList, playerConsensus) {
  const k = Math.min(5, playerList.length);
  const scoreMatrix = playerList.slice(0, 5).map((p) => {
    const s = { TOP: 0, JGL: 0, MID: 0, BOT: 0, SUP: 0 };
    if (p.isSupItem) s.SUP += 12;
    if (p.isJglItem) s.JGL += 10;
    if (p.jglCamps >= 2) s.JGL += 6 + Math.min(4, p.jglCamps * 0.5);
    if (p.isLowestNW && !p.isJglItem) s.SUP += 5;

    const posScores = laneScoresFromPos(p.earlyPos);
    for (const r of ROLES) s[r] += posScores[r];

    const cons = playerConsensus.get(p.name);
    if (cons) {
      for (const r of ROLES) {
        s[r] += (cons[r] || 0) * 0.35;
      }
    }
    return s;
  });

  let bestPerm = [0, 1, 2, 3, 4];
  let bestScore = -Infinity;
  const used = [false, false, false, false, false];
  const curr = new Array(5).fill(0);

  function dfs(idx, acc) {
    if (idx === k) {
      if (acc > bestScore) {
        bestScore = acc;
        bestPerm = [...curr];
      }
      return;
    }
    for (let rIdx = 0; rIdx < 5; rIdx += 1) {
      if (used[rIdx]) continue;
      used[rIdx] = true;
      curr[idx] = rIdx;
      dfs(idx + 1, acc + scoreMatrix[idx][ROLES[rIdx]]);
      used[rIdx] = false;
    }
  }
  dfs(0, 0);

  return playerList.map((p, idx) => ({
    ...p,
    role: idx < 5 ? ROLES[bestPerm[idx]] : ROLES[idx % 5],
  }));
}

async function main() {
  if (process.argv.includes("--relabel")) {
    const aggregate = JSON.parse(fs.readFileSync(OUT_PATH, "utf8"));
    for (const champion of aggregate.champions) {
      const lowerName = champion.name.toLowerCase();
      if (AP_CHAMPIONS.has(lowerName)) champion.damageType = "AP";
      else if (MIXED_DAMAGE_CHAMPIONS.has(lowerName)) champion.damageType = "MIXED";
      else if (AD_CHAMPIONS.has(lowerName)) champion.damageType = "AD";
      const roleEntries = Object.entries(champion.roleCounts || {});
      const roleCount = champion.games || 0;
      const secondaryRoles = roleCount === 0
        ? [...ROLES]
        : roleEntries
          .filter(([role, count]) =>
            count >= 4 &&
            (count / roleCount >= 0.15 || count >= 10) &&
            !CURATED_FLEX_EXCLUSIONS.get(lowerName)?.has(role)
          )
          .map(([role]) => role);
      champion.flexRoles = [...new Set([champion.primaryRole || "MID", ...secondaryRoles])];
    }
    const latestTeamForPlayer = new Map();
    for (const team of aggregate.teams) {
      for (const player of team.players) {
        const current = latestTeamForPlayer.get(player.name);
        if (!current || (player.lastPlayedDate || "") > current.date) {
          latestTeamForPlayer.set(player.name, { teamName: team.name, date: player.lastPlayedDate || "" });
        }
      }
    }
    for (const team of aggregate.teams) {
      for (const player of team.players) {
        player.latestTeamName = latestTeamForPlayer.get(player.name)?.teamName;
        player.isStarter = false;
      }
      const starterByRole = new Map();
      for (const role of ROLES) {
        const candidates = team.players.filter(
          (player) => player.role === role && player.latestTeamName === team.name
        );
        const selected = [...candidates].sort((a, b) =>
          (b.lastPlayedDate || "").localeCompare(a.lastPlayedDate || "") ||
          b.games - a.games ||
          a.name.localeCompare(b.name)
        )[0];
        if (selected) starterByRole.set(role, selected.name);
      }
      for (const player of team.players) {
        player.isStarter = starterByRole.get(player.role) === player.name;
      }
    }
    fs.writeFileSync(OUT_PATH, `${JSON.stringify(aggregate)}\n`);
    console.log(`Relabeled ${aggregate.champions.length} champions and active team starters in the existing aggregate; raw GRID files were not read.`);
    return;
  }

  if (!fs.existsSync(CSV_PATH)) {
    throw new Error(`GRID CSV not found at ${CSV_PATH}`);
  }
  const cachedItems = new Map();
  const cachedProfiles = new Map();
  if (fs.existsSync(OUT_PATH)) {
    try {
      const prev = JSON.parse(fs.readFileSync(OUT_PATH, "utf8"));
      for (const c of prev.champions || []) {
        if (c.name && c.damageType) {
          cachedProfiles.set(c.name.toLowerCase(), {
            name: c.name,
            damageType: c.damageType,
            isFrontline: Boolean(c.isFrontline),
            ddragonId: c.ddragonId,
            ddragonKey: c.ddragonKey,
            ddragonVersion: c.ddragonVersion,
          });
        }
        for (const it of c.coreItems || []) {
          if (it?.name && it?.id) {
            cachedItems.set(it.name.toLowerCase(), {
              id: String(it.id),
              name: it.name,
              purchasable: true,
            });
          }
        }
      }
    } catch {
      // Ignore malformed previous cache
    }
  }
  const ddCompletedItemsByName = await fetchDDragonCompletedItems(cachedItems);
  const ddChampionProfiles = await fetchDDragonChampionProfiles(cachedProfiles);
  const seriesRows = parseCsv(fs.readFileSync(CSV_PATH, "utf8"));
  console.log(`Compiling ${seriesRows.length} GRID LoL series...`);

  const itemIdToName = new Map();
  const reversalsHandled = { banReversals: 0, pickReversals: 0, itemReversals: 0 };
  const parsedGames = [];
  const playerRoleVotes = new Map(); // playerName -> { TOP, JGL, MID, BOT, SUP }
  const showcaseRaw = new Map();

  let c9SeriesCount = 0;
  let minDate = "9999";
  let maxDate = "0000";

  for (const row of seriesRows) {
    const zstPath = path.join(GRID_DIR, row.file);
    if (!fs.existsSync(zstPath)) continue;

    if (row.teams.includes("Cloud9")) c9SeriesCount += 1;
    const d = row.scheduledStart.slice(0, 10);
    if (d < minDate) minDate = d;
    if (d > maxDate) maxDate = d;

    const rawText = zlib.zstdDecompressSync(fs.readFileSync(zstPath)).toString("utf8");
    const lines = rawText.trim().split("\n");

    // Per-game accumulators keyed by sequenceNumber
    const gameData = new Map();
    let lastSeriesState = null;

    const ensureGame = (seq) => {
      if (!gameData.has(seq)) {
        gameData.set(seq, {
          seq,
          draftEvents: [], // LIFO reversal-safe
          itemsByPlayer: new Map(), // playerName -> Array<{id, name}> (<= 300s for Signal A)
          fullItemPurchases: new Map(), // playerName -> Array<{id, name}> (full game)
          itemUndoStack: new Map(),
          jglCamps: new Map(), // playerName -> count <= 600s
          earlyPos: new Map(), // playerName -> [{x,y}] 90..300s
          earlyKills: [], // { playerName, teamId, pos, clock, isAssist? } <= 840s
          cwPlacements: [], // { playerName, teamId, pos, clock } <= 900s
          levels: new Map(), // playerName -> maxLevel
          snap10: null,
          snap14: null,
          goldAt14: null,
          goldAt14Clock: null,
          objectives: {
            voidgrubs: [],
            dragons: [],
            firstVoidgrubTeamId: null,
            firstDragonTeamId: null,
            riftHerald: [],
            baron: [],
            atakhan: [],
            turretPlates: [], // Deduplicated team-level Outer T1 plates
            turretPlatesAllTiers: [], // Deduplicated team-level T1-T3 plates (16.x includes T2/T3)
            scuttlers: [],
            firstTower: null,
          },
          patch: null,
          duration: 0,
          teams: null,
        });
      }
      return gameData.get(seq);
    };

    for (const line of lines) {
      if (!line) continue;
      let rec;
      try {
        rec = JSON.parse(line);
      } catch {
        continue;
      }
      for (const ev of rec.events || []) {
        const sState = ev.seriesState;
        if (sState) lastSeriesState = sState;
        const games = sState?.games;
        const activeG = games && games.length ? games[games.length - 1] : null;
        const seq = activeG?.sequenceNumber || 1;
        const g = ensureGame(seq);
        const clock = activeG?.clock?.currentSeconds || 0;

        if (activeG?.titleVersion?.name) g.patch = activeG.titleVersion.name;
        if (clock > g.duration) g.duration = clock;

        // Track itemId -> name globally
        if (ev.target?.type === "item" && ev.target?.id && ev.target?.state?.name) {
          itemIdToName.set(ev.target.id, ev.target.state.name);
        }

        // Draft events with LIFO ! reversals
        if (
          ev.type === "team-banned-character" ||
          ev.type === "team-!banned-character" ||
          ev.type === "team-picked-character" ||
          ev.type === "team-!picked-character"
        ) {
          const isRev = ev.type.includes("!");
          const kind = ev.type.includes("ban") ? "ban" : "pick";
          const side = ev.actor?.state?.side === "blue" ? "B" : "R";
          const charName = ev.target?.state?.name?.trim();
          if (charName) {
            if (!isRev) {
              g.draftEvents.push({ side, kind, characterId: charName });
            } else {
              if (kind === "ban") reversalsHandled.banReversals += 1;
              else reversalsHandled.pickReversals += 1;
              for (let idx = g.draftEvents.length - 1; idx >= 0; idx -= 1) {
                const dEv = g.draftEvents[idx];
                if (dEv.side === side && dEv.kind === kind && dEv.characterId === charName) {
                  g.draftEvents.splice(idx, 1);
                  break;
                }
              }
            }
          }
        }

        // Item purchase & !purchased-item reversals
        if (ev.type === "player-purchased-item" || ev.type === "player-!purchased-item") {
          const pName = ev.actor?.state?.name?.trim();
          const itemId = ev.target?.id;
          const itemName = ev.target?.state?.name || itemIdToName.get(itemId) || itemId;
          if (pName && itemId) {
            if (ev.type === "player-purchased-item") {
              if (!g.fullItemPurchases.has(pName)) g.fullItemPurchases.set(pName, []);
              g.fullItemPurchases.get(pName).push({ id: itemId, name: itemName });
              if (clock <= 300) {
                if (!g.itemsByPlayer.has(pName)) g.itemsByPlayer.set(pName, []);
                g.itemsByPlayer.get(pName).push({ id: itemId, name: itemName });
              }
            } else {
              reversalsHandled.itemReversals += 1;
              const fullList = g.fullItemPurchases.get(pName);
              if (fullList) {
                for (let idx = fullList.length - 1; idx >= 0; idx -= 1) {
                  if (fullList[idx].id === itemId) {
                    fullList.splice(idx, 1);
                    break;
                  }
                }
              }
              if (clock <= 300) {
                const list = g.itemsByPlayer.get(pName);
                if (list) {
                  for (let idx = list.length - 1; idx >= 0; idx -= 1) {
                    if (list[idx].id === itemId) {
                      list.splice(idx, 1);
                      break;
                    }
                  }
                }
              }
            }
          }
        }

        // Control Ward placement via player-lost-item outside fountain
        if (
          ev.type === "player-lost-item" &&
          ev.target?.id === CONTROL_WARD_ID &&
          clock <= 900
        ) {
          const pName = ev.actor?.state?.name?.trim();
          const teamId = ev.actor?.state?.teamId;
          const pos = ev.actor?.state?.game?.position;
          if (pName && isOutsideFountain(pos)) {
            g.cwPlacements.push({ playerName: pName, teamId, pos, clock });
          }
        }

        // Jungle camp kills <= 600s
        if (
          (ev.type === "player-killed-BTierNPC" || ev.type === "player-killed-ATierNPC") &&
          clock <= 600
        ) {
          const pName = ev.actor?.state?.name?.trim();
          if (pName) g.jglCamps.set(pName, (g.jglCamps.get(pName) || 0) + 1);
        }

        // Pre-5:00 positions (90..300s)
        if (clock >= 90 && clock <= 300 && ev.actor?.state?.game?.position) {
          const pName = ev.actor?.state?.name?.trim();
          const pos = ev.actor.state.game.position;
          if (pName && isOutsideFountain(pos)) {
            if (!g.earlyPos.has(pName)) g.earlyPos.set(pName, []);
            g.earlyPos.get(pName).push(pos);
          }
        }

        // Level tracking
        if (ev.type === "player-completed-increaseLevel") {
          const pName = ev.actor?.state?.name?.trim();
          const cnt = ev.target?.state?.completionCount;
          if (pName && typeof cnt === "number") {
            g.levels.set(pName, Math.max(g.levels.get(pName) || 1, 1 + cnt));
          }
        }

        // Early kills <= 840s
        if (ev.type === "player-killed-player" && clock <= 840) {
          const pName = ev.actor?.state?.name?.trim();
          const teamId = ev.actor?.state?.teamId;
          const pos = ev.actor?.state?.game?.position;
          if (pName && pos) {
            g.earlyKills.push({ playerName: pName, teamId, pos, clock });
          }
        }

        // Objective timings + first Voidgrubs/Dragon team attribution
        if (ev.type === "player-completed-slayVoidGrub") {
          g.objectives.voidgrubs.push(clock);
          if (g.objectives.firstVoidgrubTeamId === null && ev.actor?.state?.teamId) {
            g.objectives.firstVoidgrubTeamId = ev.actor.state.teamId;
          }
        } else if (ev.type === "player-completed-slayDragon") {
          g.objectives.dragons.push(clock);
          if (g.objectives.firstDragonTeamId === null && ev.actor?.state?.teamId) {
            g.objectives.firstDragonTeamId = ev.actor.state.teamId;
          }
        }
        else if (ev.type === "player-completed-slayRiftHerald") g.objectives.riftHerald.push(clock);
        else if (ev.type === "player-completed-slayBaron") g.objectives.baron.push(clock);
        else if (/Atakhan/i.test(ev.type)) g.objectives.atakhan.push(clock);
        else {
          const plateMatch = ev.type.match(/^team-completed-destroyTurretPlate(Top|Mid|Bot)(\d)?$/);
          if (plateMatch) {
            const tier = plateMatch[2];
            g.objectives.turretPlatesAllTiers.push(clock);
            if (!tier || tier === "1") {
              g.objectives.turretPlates.push(clock);
            }
          } else if (ev.type.startsWith("player-completed-slayRiftScuttler")) {
            g.objectives.scuttlers.push(clock);
          } else if (ev.type === "player-destroyed-tower" && g.objectives.firstTower === null) {
            g.objectives.firstTower = clock;
          }
        }

        // 10m and 14m netWorth + level snapshots
        if (activeG?.teams && clock >= 600 && !g.snap10) {
          g.snap10 = {};
          for (const t of activeG.teams) {
            for (const p of t.players || []) {
              const pName = p.name?.trim();
              if (pName) {
                g.snap10[pName] = {
                  nw: p.netWorth || 0,
                  lvl: g.levels.get(pName) || 1,
                };
              }
            }
          }
        }
        if (activeG?.teams && clock >= 840 && !g.snap14) {
          g.snap14 = {};
          for (const t of activeG.teams) {
            for (const p of t.players || []) {
              const pName = p.name?.trim();
              if (pName) {
                g.snap14[pName] = {
                  nw: p.netWorth || 0,
                  lvl: g.levels.get(pName) || 1,
                };
              }
            }
          }
        }
        if (clock >= 810 && clock <= 870 && (!g.goldAt14Clock || Math.abs(clock - 840) < Math.abs(g.goldAt14Clock - 840))) {
          const snapshot = getTeamGoldSnapshotAt14(activeG);
          if (snapshot) {
            g.goldAt14 = snapshot;
            g.goldAt14Clock = clock;
          }
        }
      }
    }

    // Finalize games from lastSeriesState
    const finalGames = lastSeriesState?.games || [];
    const showcaseGames = [];

    // Detect whether this series enforces Hard Fearless (zero repeated picks across games in series)
    let isFearlessSeries = true;
    const seenInSeriesCheck = new Set();
    for (const fgCheck of finalGames) {
      if (!fgCheck.teams || fgCheck.teams.length !== 2) continue;
      if (!fgCheck.finished && (fgCheck.clock?.currentSeconds || 0) < 300) continue;
      const gChars = fgCheck.teams
        .flatMap((t) => (t.players || []).map((p) => p.character?.name?.trim()))
        .filter(Boolean);
      if (gChars.some((ch) => seenInSeriesCheck.has(ch))) {
        isFearlessSeries = false;
        break;
      }
      for (const ch of gChars) seenInSeriesCheck.add(ch);
    }
    const seriesPriorBurned = [];

    for (const fg of finalGames) {
      const seq = fg.sequenceNumber;
      const g = gameData.get(seq);
      if (!g || !fg.teams || fg.teams.length !== 2) continue;
      if (!fg.finished && (fg.clock?.currentSeconds || 0) < 300) continue;

      const patch = fg.titleVersion?.name || g.patch || "16.17";
      const duration = fg.clock?.currentSeconds || g.duration || 0;

      // Prefer fg.draftActions if present and 20 actions, else g.draftEvents
      let draftActions = [];
      if (Array.isArray(fg.draftActions) && fg.draftActions.length > 0) {
        const teamSideMap = new Map(fg.teams.map((t) => [t.id, t.side === "blue" ? "B" : "R"]));
        draftActions = fg.draftActions.map((da) => ({
          side: teamSideMap.get(da.drafter?.id) || "B",
          kind: da.type === "ban" ? "ban" : "pick",
          characterId: da.draftable?.name?.trim() || "",
        }));
      } else {
        draftActions = g.draftEvents;
      }

      const teamsInfo = fg.teams.map((t) => {
        const tName = t.name?.trim() || "Unknown";
        const side = t.side === "blue" ? "B" : "R";
        const players = (t.players || []).map((p) => {
          const pName = p.name?.trim() || "Unknown";
          const charName = p.character?.name?.trim() || "";
          const items = g.itemsByPlayer.get(pName) || [];
          const isSupItem = items.some(
            (it) => it.id === WORLD_ATLAS_ID || /world atlas/i.test(it.name || "")
          );
          const isJglItem = items.some((it) => JUNGLE_ITEM_RE.test(it.name || ""));
          const nw10 = g.snap10?.[pName]?.nw ?? p.netWorth ?? 0;
          const nw14 = g.snap14?.[pName]?.nw ?? p.netWorth ?? 0;
          const lvl10 = g.snap10?.[pName]?.lvl ?? 1;
          const lvl14 = g.snap14?.[pName]?.lvl ?? 1;

          // Extract deduplicated completed Core Items (preferring final inventory, fallback to fullItemPurchases)
          const rawInv = Array.isArray(p.inventory?.items) && p.inventory.items.length > 0
            ? p.inventory.items
            : (g.fullItemPurchases.get(pName) || []);
          const coreItems = [];
          const seenItemIds = new Set();
          for (const it of rawInv) {
            const itName = it?.name?.trim();
            if (!itName) continue;
            const dd = ddCompletedItemsByName.get(itName.toLowerCase());
            if (dd && !seenItemIds.has(dd.id)) {
              seenItemIds.add(dd.id);
              coreItems.push({ id: dd.id, name: dd.name });
            }
          }

          return {
            id: p.id,
            name: pName,
            char: charName,
            isSupItem,
            isJglItem,
            jglCamps: g.jglCamps.get(pName) || 0,
            earlyPos: g.earlyPos.get(pName) || [],
            nw10,
            nw14,
            lvl10,
            lvl14,
            isLowestNW: false,
            coreItems,
          };
        });

        // Mark lowest 10m netWorth player on team
        if (players.length > 0) {
          let minIdx = 0;
          for (let i = 1; i < players.length; i += 1) {
            if (players[i].nw10 < players[minIdx].nw10) minIdx = i;
          }
          players[minIdx].isLowestNW = true;
        }

        // Accumulate Pass-1 role votes for player consensus
        for (const p of players) {
          if (!playerRoleVotes.has(p.name)) {
            playerRoleVotes.set(p.name, { TOP: 0, JGL: 0, MID: 0, BOT: 0, SUP: 0 });
          }
          const v = playerRoleVotes.get(p.name);
          if (p.isSupItem) v.SUP += 3;
          else if (p.isJglItem || p.jglCamps >= 2) v.JGL += 3;
          else {
            const ls = laneScoresFromPos(p.earlyPos);
            let bestR = "MID";
            let bestVal = -1;
            for (const r of ["TOP", "MID", "BOT"]) {
              if (ls[r] > bestVal) {
                bestVal = ls[r];
                bestR = r;
              }
            }
            if (bestVal > 0.5) v[bestR] += 1;
          }
        }

        return {
          id: t.id,
          name: tName,
          side,
          won: Boolean(t.won),
          players,
        };
      });

      const gamePriorBurned = isFearlessSeries ? [...seriesPriorBurned] : [];
      if (isFearlessSeries) {
        for (const t of teamsInfo) {
          for (const p of t.players) {
            if (p.char && !seriesPriorBurned.includes(p.char)) {
              seriesPriorBurned.push(p.char);
            }
          }
        }
      }

      const gameRec = {
        seriesId: row.seriesId,
        event: row.event,
        stage: row.stage,
        scheduledStart: row.scheduledStart,
        seq,
        patch,
        duration,
        firstPickSide: draftActions.find((action) => action.kind === "ban" || action.kind === "pick")?.side === "R" ? "red" : "blue",
        priorBurned: gamePriorBurned,
        draftActions,
        teams: teamsInfo,
        earlyKills: g.earlyKills,
        cwPlacements: g.cwPlacements,
        objectives: g.objectives,
        goldAt14: g.goldAt14,
      };
      parsedGames.push(gameRec);
      if (SHOWCASE_IDS.has(row.seriesId)) showcaseGames.push(gameRec);
    }

    if (SHOWCASE_IDS.has(row.seriesId)) {
      showcaseRaw.set(row.seriesId, {
        seriesId: row.seriesId,
        event: row.event,
        stage: row.stage,
        scheduledStart: row.scheduledStart,
        teamsLabel: row.teams,
        games: showcaseGames,
      });
    }
  }

  // Pass 2: Assign deterministic bijective roles + measure coverage
  let totalPlayerGames = 0;
  let signalACount = 0;
  let signalBCount = 0;
  let consensusAgreementCount = 0;

  for (const g of parsedGames) {
    for (const t of g.teams) {
      const assigned = assignTeamRoles(t.players, playerRoleVotes);
      t.players = assigned;
      for (const p of assigned) {
        totalPlayerGames += 1;
        if (p.isSupItem || p.isJglItem || p.jglCamps >= 2) signalACount += 1;
        if (p.earlyPos.length > 0) signalBCount += 1;
        const votes = playerRoleVotes.get(p.name);
        if (votes) {
          let topVoteRole = p.role;
          let maxV = -1;
          for (const r of ROLES) {
            if (votes[r] > maxV) {
              maxV = votes[r];
              topVoteRole = r;
            }
          }
          if (topVoteRole === p.role) consensusAgreementCount += 1;
        }
      }
    }
  }

  // Aggregate Patch Objectives (15.x vs 16.x)
  const patchBuckets = { "15.x": [], "16.x": [] };
  for (const g of parsedGames) {
    const major = g.patch.startsWith("15") ? "15.x" : "16.x";
    patchBuckets[major].push(g);
  }
  const summarizePatch = (gamesList) => {
    const grubFirst = [];
    const dragonFirst = [];
    const heraldFirst = [];
    const baronFirst = [];
    const atakhanFirst = [];
    const plateClocks = [];
    const firstTowerClocks = [];
    let grubTotal = 0;
    let dragonTotal = 0;
    let atakhanTotal = 0;
    let plateTotal = 0;
    let plateAllTiersTotal = 0;
    for (const g of gamesList) {
      const o = g.objectives;
      if (o.voidgrubs.length) {
        grubFirst.push(Math.min(...o.voidgrubs));
        grubTotal += o.voidgrubs.length;
      }
      if (o.dragons.length) {
        dragonFirst.push(Math.min(...o.dragons));
        dragonTotal += o.dragons.length;
      }
      if (o.riftHerald.length) heraldFirst.push(Math.min(...o.riftHerald));
      if (o.baron.length) baronFirst.push(Math.min(...o.baron));
      if (o.atakhan.length) {
        atakhanFirst.push(Math.min(...o.atakhan));
        atakhanTotal += o.atakhan.length;
      }
      if (o.turretPlates.length) {
        plateClocks.push(...o.turretPlates);
        plateTotal += o.turretPlates.length;
      }
      if (o.turretPlatesAllTiers.length) {
        plateAllTiersTotal += o.turretPlatesAllTiers.length;
      }
      if (o.firstTower !== null) firstTowerClocks.push(o.firstTower);
    }
    const n = gamesList.length || 1;
    return {
      games: gamesList.length,
      voidgrubs: { medianClockSec: median(grubFirst), avgPerGame: round1(grubTotal / n) },
      dragons: { medianClockSec: median(dragonFirst), avgPerGame: round1(dragonTotal / n) },
      riftHerald: { medianClockSec: median(heraldFirst) },
      baron: { medianClockSec: median(baronFirst) },
      atakhan: { count: atakhanTotal, medianClockSec: median(atakhanFirst) },
      turretPlates: {
        avgPerGame: round1(plateTotal / n),
        allTiersAvgPerGame: round1(plateAllTiersTotal / n),
        medianClockSec: median(plateClocks),
      },
      firstTower: { medianClockSec: median(firstTowerClocks) },
    };
  };

  const patchObjectives = {
    "15.x": summarizePatch(patchBuckets["15.x"]),
    "16.x": summarizePatch(patchBuckets["16.x"]),
  };

  // Aggregate Champions, Duos, Matchups, Fearless Shift, Teams
  const champMap = new Map();
  const duoMap = new Map();
  const matchupMap = new Map();
  const teamMap = new Map();

  const ensureChamp = (name) => {
    if (!champMap.has(name)) {
      champMap.set(name, {
        name,
        games: 0,
        wins: 0,
        bans: 0,
        roleCounts: { TOP: 0, JGL: 0, MID: 0, BOT: 0, SUP: 0 },
        p1BlindGames: 0,
        p1BlindWins: 0,
        p1BlindByRole: Object.fromEntries(ROLES.map((role) => [role, { games: 0, wins: 0 }])),
        p2CounterGames: 0,
        p2CounterWins: 0,
        openAtPhase2: 0,
        bannedInPhase2: 0,
        firstSeenDate: "9999-99-99",
        gd10Sum: 0,
        gd14Sum: 0,
        lvld10Sum: 0,
        lvld14Sum: 0,
        g12Games: 0,
        g12Wins: 0,
        g35Games: 0,
        g35Wins: 0,
        games15: 0,
        wins15: 0,
        games16: 0,
        wins16: 0,
        earlySectors: { TOP_LANE: 0, TOP_RIVER: 0, MID_LANE: 0, BOT_RIVER: 0, BOT_LANE: 0 },
        cwSectors: { TOP_LANE: 0, TOP_RIVER: 0, MID_LANE: 0, BOT_RIVER: 0, BOT_LANE: 0 },
        coreItemCounts: new Map(), // itemId -> { id, name, count }
      });
    }
    return champMap.get(name);
  };

  const ensureTeam = (name) => {
    if (!teamMap.has(name)) {
      teamMap.set(name, {
        name,
        games: 0,
        wins: 0,
        g12Games: 0,
        g12Wins: 0,
        g35Games: 0,
        g35Wins: 0,
        phase1Bans: new Map(),
        phase2Bans: new Map(),
        pickCounts: new Map(), // champ -> { champ, role, count, wins }
        byGame: new Map(), // seq (1..5) -> { games, wins, champs: Set<string> }
        firstGrubsWon: 0,
        firstGrubsTotal: 0,
        firstDragonsWon: 0,
        firstDragonsTotal: 0,
        behavioralTendencies: createTeamBehavioralAccumulator(),
        playerChampionHistory: new Set(),
        earlySectors: { TOP_LANE: 0, TOP_RIVER: 0, MID_LANE: 0, BOT_RIVER: 0, BOT_LANE: 0 },
        players: new Map(), // playerName -> { roleCounts, gd14Sum, gd14Games, pool: Map<champ, {games, wins, p1Blind}> }
      });
    }
    return teamMap.get(name);
  };

  const fsShift = {
    g12: { games: 0, blueWins: 0, durSum: 0, kills14Sum: 0, champs: new Set() },
    g35: { games: 0, blueWins: 0, durSum: 0, kills14Sum: 0, champs: new Set() },
    byGame: new Map(), // seq (1..5) -> { games, blueWins, durSum, kills14Sum, champs: Set<string> }
  };

  const orderedGames = [...parsedGames].sort(
    (a, b) =>
      a.scheduledStart.localeCompare(b.scheduledStart) ||
      a.seriesId.localeCompare(b.seriesId) ||
      a.seq - b.seq
  );

  for (const g of orderedGames) {
    const isLateGame = g.seq >= 3;
    const bucket = isLateGame ? fsShift.g35 : fsShift.g12;
    bucket.games += 1;
    bucket.durSum += g.duration;
    bucket.kills14Sum += g.earlyKills.length;

    const seqNum = Math.min(5, Math.max(1, g.seq || 1));
    if (!fsShift.byGame.has(seqNum)) {
      fsShift.byGame.set(seqNum, { games: 0, blueWins: 0, durSum: 0, kills14Sum: 0, champs: new Set() });
    }
    const gBucket = fsShift.byGame.get(seqNum);
    gBucket.games += 1;
    gBucket.durSum += g.duration;
    gBucket.kills14Sum += g.earlyKills.length;

    const blueT = g.teams.find((t) => t.side === "B");
    if (blueT?.won) {
      bucket.blueWins += 1;
      gBucket.blueWins += 1;
    }

    // Draft action attribution
    const pickOrderMap = new Map(); // charName -> pickIdx (1..10)
    let pickSeq = 0;
    let banSeq = 0;
    for (const da of g.draftActions) {
      if (!da.characterId) continue;
      if (da.kind === "ban") {
        banSeq += 1;
        const c = ensureChamp(da.characterId);
        c.bans += 1;
        if (g.scheduledStart && g.scheduledStart < c.firstSeenDate) {
          c.firstSeenDate = g.scheduledStart;
        }
        const t = g.teams.find((tm) => tm.side === da.side);
        if (t) {
          const tm = ensureTeam(t.name);
          const bm = banSeq <= 6 ? tm.phase1Bans : tm.phase2Bans;
          bm.set(da.characterId, (bm.get(da.characterId) || 0) + 1);
        }
      } else {
        pickSeq += 1;
        pickOrderMap.set(da.characterId, pickSeq);
      }
    }

    // Role lookup for opponents
    const roleOpp = new Map();
    for (const t of g.teams) {
      for (const p of t.players) {
        if (!roleOpp.has(p.role)) roleOpp.set(p.role, []);
        roleOpp.get(p.role).push({ side: t.side, won: t.won, p });
      }
    }

    // Player-champion stats
    const pNameToChar = new Map();
    for (const t of g.teams) {
      const tm = ensureTeam(t.name);
      tm.games += 1;
      if (t.won) tm.wins += 1;
      if (isLateGame) {
        tm.g35Games += 1;
        if (t.won) tm.g35Wins += 1;
      } else {
        tm.g12Games += 1;
        if (t.won) tm.g12Wins += 1;
      }
      if (g.goldAt14) {
        const teamGold = g.goldAt14.find((entry) => entry.teamId === t.id);
        const opponentGold = g.goldAt14.find((entry) => entry.teamId !== t.id);
        if (teamGold && opponentGold) {
          recordGoldDeficitResult(
            tm.behavioralTendencies,
            teamGold.totalGold - opponentGold.totalGold,
            t.won
          );
        }
      }
      if (!tm.byGame.has(seqNum)) {
        tm.byGame.set(seqNum, { games: 0, wins: 0, champs: new Set() });
      }
      const tmGame = tm.byGame.get(seqNum);
      tmGame.games += 1;
      if (t.won) tmGame.wins += 1;
      if (g.objectives.firstVoidgrubTeamId) {
        tm.firstGrubsTotal += 1;
        if (g.objectives.firstVoidgrubTeamId === t.id) tm.firstGrubsWon += 1;
      }
      if (g.objectives.firstDragonTeamId) {
        tm.firstDragonsTotal += 1;
        if (g.objectives.firstDragonTeamId === t.id) tm.firstDragonsWon += 1;
      }

      const byRole = {};
      for (const p of t.players) {
        if (!p.char) continue;
        const historyKey = `${p.name}|${p.char}`;
        recordComfortPick(
          tm.behavioralTendencies,
          g.seq,
          tm.playerChampionHistory.has(historyKey)
        );
        tm.playerChampionHistory.add(historyKey);
        byRole[p.role] = p;
        pNameToChar.set(p.name, p.char);
        bucket.champs.add(p.char);
        gBucket.champs.add(p.char);
        tmGame.champs.add(p.char);

        if (!tm.pickCounts.has(p.char)) {
          tm.pickCounts.set(p.char, { champ: p.char, role: p.role, count: 0, wins: 0 });
        }
        const pk = tm.pickCounts.get(p.char);
        pk.count += 1;
        if (t.won) pk.wins += 1;

        const c = ensureChamp(p.char);
        c.games += 1;
        if (g.patch.startsWith("15.")) {
          c.games15 += 1;
          if (t.won) c.wins15 += 1;
        } else {
          c.games16 += 1;
          if (t.won) c.wins16 += 1;
        }
        if (g.scheduledStart && g.scheduledStart < c.firstSeenDate) {
          c.firstSeenDate = g.scheduledStart;
        }
        if (t.won) c.wins += 1;
        c.roleCounts[p.role] = (c.roleCounts[p.role] || 0) + 1;
        for (const it of p.coreItems || []) {
          if (!c.coreItemCounts.has(it.id)) {
            c.coreItemCounts.set(it.id, { id: it.id, name: it.name, count: 0 });
          }
          c.coreItemCounts.get(it.id).count += 1;
        }

        const pIdx = pickOrderMap.get(p.char) || 5;
        const isP1Blind = pIdx <= 6;
        if (isP1Blind) {
          c.p1BlindGames += 1;
          if (t.won) c.p1BlindWins += 1;
          c.p1BlindByRole[p.role].games += 1;
          if (t.won) c.p1BlindByRole[p.role].wins += 1;
        } else {
          c.p2CounterGames += 1;
          if (t.won) c.p2CounterWins += 1;
        }

        if (isLateGame) {
          c.g35Games += 1;
          if (t.won) c.g35Wins += 1;
        } else {
          c.g12Games += 1;
          if (t.won) c.g12Wins += 1;
        }

        // Opposing laner diffs
        const oppPair = roleOpp.get(p.role) || [];
        const opp = oppPair.find((x) => x.side !== t.side)?.p;
        if (opp) {
          c.gd10Sum += p.nw10 - opp.nw10;
          c.gd14Sum += p.nw14 - opp.nw14;
          c.lvld10Sum += p.lvl10 - opp.lvl10;
          c.lvld14Sum += p.lvl14 - opp.lvl14;

          // Role matchup
          const mKey = `${p.role}|${p.char}|${opp.char}`;
          if (!matchupMap.has(mKey)) {
            matchupMap.set(mKey, {
              role: p.role,
              a: p.char,
              b: opp.char,
              games: 0,
              wins: 0,
              gd10Sum: 0,
              gd14Sum: 0,
            });
          }
          const mm = matchupMap.get(mKey);
          mm.games += 1;
          if (t.won) mm.wins += 1;
          mm.gd10Sum += p.nw10 - opp.nw10;
          mm.gd14Sum += p.nw14 - opp.nw14;
        }

        // Team player pool + real GD@14 tracking
        if (!tm.players.has(p.name)) {
          tm.players.set(p.name, {
            name: p.name,
            roleCounts: { TOP: 0, JGL: 0, MID: 0, BOT: 0, SUP: 0 },
            lastPlayedDate: g.scheduledStart,
            gd14Sum: 0,
            gd14Games: 0,
            pool: new Map(),
          });
        }
        const tp = tm.players.get(p.name);
        if (g.scheduledStart > tp.lastPlayedDate) tp.lastPlayedDate = g.scheduledStart;
        tp.roleCounts[p.role] += 1;
        if (opp) {
          tp.gd14Sum += p.nw14 - opp.nw14;
          tp.gd14Games += 1;
        }
        if (!tp.pool.has(p.char)) {
          tp.pool.set(p.char, { champ: p.char, games: 0, wins: 0, p1BlindGames: 0 });
        }
        const cp = tp.pool.get(p.char);
        cp.games += 1;
        if (t.won) cp.wins += 1;
        if (isP1Blind) cp.p1BlindGames += 1;
      }

      // 2v2 Duos: MID+JGL, BOT+SUP, and TOP+JGL
      const addDuo = (pairType, p1, p2) => {
        if (!p1?.char || !p2?.char) return;
        const dKey = `${pairType}|${p1.char}|${p2.char}`;
        if (!duoMap.has(dKey)) {
          duoMap.set(dKey, {
            rolePair: pairType,
            a: p1.char,
            b: p2.char,
            games: 0,
            wins: 0,
            gd14Sum: 0,
            topRiver: 0,
            botRiver: 0,
          });
        }
        const dd = duoMap.get(dKey);
        dd.games += 1;
        if (t.won) dd.wins += 1;
        const opp1 = (roleOpp.get(p1.role) || []).find((x) => x.side !== t.side)?.p;
        const opp2 = (roleOpp.get(p2.role) || []).find((x) => x.side !== t.side)?.p;
        if (opp1 && opp2) {
          dd.gd14Sum += p1.nw14 - opp1.nw14 + (p2.nw14 - opp2.nw14);
        }
        // Early river presence
        for (const ek of g.earlyKills) {
          if (ek.playerName === p1.name || ek.playerName === p2.name) {
            const sec = classifySector(ek.pos);
            if (sec === "TOP_RIVER" || sec === "TOP_LANE") dd.topRiver += 1;
            else if (sec === "BOT_RIVER" || sec === "BOT_LANE") dd.botRiver += 1;
          }
        }
      };
      addDuo("MID_JGL", byRole.MID, byRole.JGL);
      addDuo("BOT_SUP", byRole.BOT, byRole.SUP);
      addDuo("TOP_JGL", byRole.TOP, byRole.JGL);
    }

    // Early kills & Control Wards -> Champ & Team spatial sectors
    for (const ek of g.earlyKills) {
      const ch = pNameToChar.get(ek.playerName);
      const sec = classifySector(ek.pos);
      if (ch && champMap.has(ch)) champMap.get(ch).earlySectors[sec] += 1;
      const t = g.teams.find((tm) => tm.id === ek.teamId);
      if (t && teamMap.has(t.name)) teamMap.get(t.name).earlySectors[sec] += 1;
    }
    for (const cw of g.cwPlacements) {
      const ch = pNameToChar.get(cw.playerName);
      const sec = classifySector(cw.pos);
      if (ch && champMap.has(ch)) champMap.get(ch).cwSectors[sec] += 1;
    }
  }

  // Exact 20-step Phase-2 Ban Risk pass across all compiled GRID games:
  // A champion is `openAtPhase2` in game `g` when game `g` reaches Phase-2 Bans (Bans 4-5),
  // the champion was active in pro play by `g.scheduledStart`, and it was neither Fearless-burned
  // in an earlier game of that series nor banned/picked during Phase 1 (Bans 1-3 & Picks 1-3).
  for (const profile of ddChampionProfiles.values()) {
    if (profile.name && !champMap.has(profile.name)) ensureChamp(profile.name);
  }
  for (const champName of UNSEEN_CHAMPIONS) {
    if (!champMap.has(champName)) ensureChamp(champName);
  }
  const allKnownChamps = [...champMap.values()].filter((c) => c.games >= 1 || c.bans >= 1);
  for (const g of parsedGames) {
    if (!Array.isArray(g.draftActions) || g.draftActions.length < 13) continue;
    let banSeq = 0;
    let pickSeq = 0;
    const unavailableEnteringP2 = new Set(g.priorBurned || []);
    const bannedInP2ThisGame = new Set();

    for (const da of g.draftActions) {
      const ch = da.characterId;
      if (!ch) continue;
      if (da.kind === "ban") {
        banSeq += 1;
        if (banSeq <= 6) {
          unavailableEnteringP2.add(ch);
        } else if (banSeq <= 10) {
          if (!unavailableEnteringP2.has(ch)) {
            bannedInP2ThisGame.add(ch);
          }
        }
      } else {
        pickSeq += 1;
        // Phase 1 picks occur before Ban #7
        if (banSeq < 7 && pickSeq <= 6) {
          unavailableEnteringP2.add(ch);
        }
      }
    }

    if (banSeq < 7) continue; // Game draft log did not include Phase-2 bans

    for (const c of allKnownChamps) {
      if (g.scheduledStart && c.firstSeenDate && g.scheduledStart < c.firstSeenDate) continue;
      if (!unavailableEnteringP2.has(c.name)) {
        c.openAtPhase2 += 1;
        if (bannedInP2ThisGame.has(c.name)) {
          c.bannedInPhase2 += 1;
        }
      }
    }
  }

  // Build final sorted Champions array (idx 0..N-1)
  const champions = [...champMap.values()]
    .sort((a, b) => b.games + b.bans - (a.games + a.bans) || a.name.localeCompare(b.name))
    .slice(0, 192)
    .map((c, idx) => {
      const g = c.games || 1;
      const sortedRoles = Object.entries(c.roleCounts).sort((a, b) => b[1] - a[1]);
      const primaryRole = c.games > 0 ? sortedRoles[0][0] : "MID";
      const flexRoles = c.games > 0
        ? sortedRoles
          .filter(([role, count]) =>
            count >= 4 &&
            (count / c.games >= 0.15 || count >= 10) &&
            !CURATED_FLEX_EXCLUSIONS.get(c.name.toLowerCase())?.has(role)
          )
          .map(([role]) => role)
        : [...ROLES];
      if (!flexRoles.includes(primaryRole)) flexRoles.unshift(primaryRole);

      const fallbackId = DDRAGON_ID_FALLBACKS[c.name.toLowerCase()] || c.name.replace(/[^A-Za-z0-9]/g, "");
      const ddProf = ddChampionProfiles.get(c.name.toLowerCase()) || {
        name: c.name,
        ddragonId: fallbackId,
        ddragonKey: "",
        ddragonVersion: DDRAGON_VERSION,
        title: "",
        damageType: primaryRole === "MID" ? "AP" : primaryRole === "BOT" ? "AD" : "MIXED",
        isFrontline: primaryRole === "TOP" || primaryRole === "SUP",
      };
      const lowerName = c.name.toLowerCase();
      const damageType = AP_CHAMPIONS.has(lowerName)
        ? "AP"
        : MIXED_DAMAGE_CHAMPIONS.has(lowerName)
          ? "MIXED"
          : AD_CHAMPIONS.has(lowerName)
            ? "AD"
          : ddProf.damageType;

      const avgGD14 = Math.round(c.gd14Sum / g);
      const g12Wr = c.g12Games ? c.g12Wins / c.g12Games : 0.5;
      const g35Wr = c.g35Games ? c.g35Wins / c.g35Games : g12Wr;
      const lateWrDelta = round3(g35Wr - g12Wr);

      // Derive 5-axis profile & concise 2-word subtitle from real role + stats
      let baseProfile = ARCHETYPE_PROFILES.Skirmish;
      let subtitle = "Skirmish Flex";
      if (ENCHANTER_CHAMPIONS.has(c.name.toLowerCase())) {
        baseProfile = ARCHETYPE_PROFILES.Utility;
        subtitle = "Enchanter / Peel";
      } else if (ENGAGE_SUPPORTS.has(c.name.toLowerCase())) {
        baseProfile = ARCHETYPE_PROFILES.Engage;
        subtitle = "Engage";
      } else if (primaryRole === "SUP") {
        baseProfile = avgGD14 > 0 ? ARCHETYPE_PROFILES.Engage : ARCHETYPE_PROFILES.Utility;
        subtitle = avgGD14 > 0 ? "Engage Pick" : "Peel Utility";
      } else if (primaryRole === "BOT") {
        baseProfile = c.p1BlindGames > c.p2CounterGames ? ARCHETYPE_PROFILES.Control : ARCHETYPE_PROFILES.Hypercarry;
        subtitle = c.p1BlindGames > c.p2CounterGames ? "Lane Tempo" : "Late Carry";
      } else if (primaryRole === "MID") {
        baseProfile = avgGD14 > 150 ? ARCHETYPE_PROFILES.Control : ARCHETYPE_PROFILES.Skirmish;
        subtitle = avgGD14 > 150 ? "Zone Control" : "Side Roam";
      } else if (primaryRole === "JGL") {
        baseProfile = c.earlySectors.TOP_RIVER + c.earlySectors.BOT_RIVER > c.games ? ARCHETYPE_PROFILES.Engage : ARCHETYPE_PROFILES.Skirmish;
        subtitle = avgGD14 > 0 ? "Early Pathing" : "Teamfight Engage";
      } else if (primaryRole === "TOP") {
        baseProfile = flexRoles.length > 1 ? ARCHETYPE_PROFILES.Bruiser : ARCHETYPE_PROFILES.Engage;
        subtitle = avgGD14 > 120 ? "Side Pressure" : "Frontline Anchor";
      }

      return {
        idx,
        name: c.name,
        games: c.games,
        wins: c.wins,
        games15: c.games15,
        wins15: c.wins15,
        games16: c.games16,
        wins16: c.wins16,
        bans: c.bans,
        roleCounts: c.roleCounts,
        primaryRole,
        flexRoles,
        p1BlindGames: c.p1BlindGames,
        p1BlindWins: c.p1BlindWins,
        p1BlindByRole: c.p1BlindByRole,
        p2CounterGames: c.p2CounterGames,
        p2CounterWins: c.p2CounterWins,
        openAtPhase2: c.openAtPhase2,
        bannedInPhase2: c.bannedInPhase2,
        avgGD10: Math.round(c.gd10Sum / g),
        avgGD14,
        avgLvlD10: round3(c.lvld10Sum / g),
        avgLvlD14: round3(c.lvld14Sum / g),
        lateWrDelta,
        earlySectors: c.earlySectors,
        cwSectors: c.cwSectors,
        coreItems: [...c.coreItemCounts.values()]
          .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
          .slice(0, 3),
        damageType,
        isFrontline: ddProf.isFrontline,
        ddragonId: ddProf.ddragonId || fallbackId,
        ddragonKey: ddProf.ddragonKey || "",
        ddragonVersion: ddProf.ddragonVersion || DDRAGON_VERSION,
        title: ddProf.title || "",
        archetype5: baseProfile,
        subtitle,
      };
    });

  const allDuoRows = [...duoMap.values()]
    .filter((d) => d.games >= 4)
    .sort((a, b) => b.games - a.games || a.a.localeCompare(b.a) || a.b.localeCompare(b.b));
  const duos = allDuoRows
    .slice(0, 1000)
    .map((d) => {
      const totRiv = d.topRiver + d.botRiver || 1;
      return {
        rolePair: d.rolePair,
        a: d.a,
        b: d.b,
        games: d.games,
        wins: d.wins,
        avgGD14: Math.round(d.gd14Sum / d.games),
        topRiverRate: round3(d.topRiver / totRiv),
        botRiverRate: round3(d.botRiver / totRiv),
      };
    });

  const allMatchupRows = [...matchupMap.values()]
    .filter((m) => m.games >= 4)
    .sort((a, b) => b.games - a.games || a.role.localeCompare(b.role) || a.a.localeCompare(b.a) || a.b.localeCompare(b.b));
  const matchups = allMatchupRows
    .slice(0, 1800)
    .map((m) => ({
      role: m.role,
      a: m.a,
      b: m.b,
      games: m.games,
      wins: m.wins,
      avgGD10: Math.round(m.gd10Sum / m.games),
      avgGD14: Math.round(m.gd14Sum / m.games),
    }));

  const showcasePlayerNames = new Set();
  for (const s of showcaseRaw.values()) {
    for (const g of s.games) {
      for (const t of g.teams) {
        for (const p of t.players) {
          if (p.name) showcasePlayerNames.add(p.name);
        }
      }
    }
  }

  const priorityTeams = new Set([
    "Cloud9 Kia",
    "LYON",
    "Team Liquid Alienware",
    "FlyQuest",
  ]);
  const latestTeamForPlayer = new Map();
  for (const team of teamMap.values()) {
    for (const player of team.players.values()) {
      const current = latestTeamForPlayer.get(player.name);
      if (!current || player.lastPlayedDate > current.date) {
        latestTeamForPlayer.set(player.name, { teamName: team.name, date: player.lastPlayedDate });
      }
    }
  }
  const teams = [...teamMap.values()]
    .filter((t) => priorityTeams.has(t.name) || t.games >= 12)
    .sort((a, b) => (priorityTeams.has(b.name) ? 1 : 0) - (priorityTeams.has(a.name) ? 1 : 0) || b.games - a.games)
    .slice(0, 28)
    .map((t) => {
      const mappedPlayers = [...t.players.values()].map((p) => {
        const primaryRole = Object.entries(p.roleCounts).sort((a, b) => b[1] - a[1])[0][0];
        const totalG = Object.values(p.roleCounts).reduce((a, b) => a + b, 0);
        return {
          name: p.name,
          role: primaryRole,
          games: totalG,
          lastPlayedDate: p.lastPlayedDate,
          latestTeamName: latestTeamForPlayer.get(p.name)?.teamName,
          isStarter: false,
          avgGD14: Math.round(p.gd14Sum / Math.max(1, p.gd14Games)),
          pool: [...p.pool.values()]
            .sort((a, b) => b.games - a.games)
            .slice(0, 10),
        };
      });

      const selectedPlayers = [];
      for (const r of ROLES) {
        const rolePlayers = mappedPlayers
          .filter((p) => p.role === r)
          .sort((a, b) =>
            Number(b.latestTeamName === t.name) - Number(a.latestTeamName === t.name) ||
            b.lastPlayedDate.localeCompare(a.lastPlayedDate) ||
            b.games - a.games
          );
        if (rolePlayers.length > 0) {
          if (rolePlayers[0].latestTeamName === t.name) rolePlayers[0].isStarter = true;
          selectedPlayers.push(rolePlayers[0]);
          const second = rolePlayers[1];
          if (
            second &&
            (showcasePlayerNames.has(second.name) || second.games >= Math.max(15, Math.floor(t.games * 0.2)))
          ) {
            selectedPlayers.push(second);
          }
        }
      }

      return {
        name: t.name,
        games: t.games,
        wins: t.wins,
        g12WinRate: round3(t.g12Games ? t.g12Wins / t.g12Games : 0.5),
        g35WinRate: round3(t.g35Games ? t.g35Wins / t.g35Games : 0.5),
        behavioralTendencies: summarizeTeamBehavior(t.behavioralTendencies),
        phase1Bans: [...t.phase1Bans.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 6)
          .map(([champ, count]) => ({ champ, count })),
        phase2Bans: [...t.phase2Bans.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10)
          .map(([champ, count]) => ({ champ, count })),
        topRepeatedPicks: [...t.pickCounts.values()]
          .sort((a, b) => b.count - a.count || b.wins - a.wins)
          .slice(0, 6),
        fearlessByGame: [1, 2, 3, 4, 5]
          .map((gNum) => {
            const gb = t.byGame.get(gNum);
            return {
              game: gNum,
              games: gb?.games || 0,
              wins: gb?.wins || 0,
              uniqueChamps: gb?.champs.size || 0,
            };
          })
          .filter((x) => x.games > 0),
        earlyObjectives: {
          firstVoidgrubsPct: round1((t.firstGrubsWon / Math.max(1, t.firstGrubsTotal)) * 100),
          firstVoidgrubsN: t.firstGrubsTotal,
          firstDragonPct: round1((t.firstDragonsWon / Math.max(1, t.firstDragonsTotal)) * 100),
          firstDragonN: t.firstDragonsTotal,
        },
        earlySectors: t.earlySectors,
        players: selectedPlayers.slice(0, 9),
      };
    });

  // Format Showcase Series cleanly
  const showcaseSeries = ["3000378", "3000374", "2796222"]
    .map((sid) => showcaseRaw.get(sid))
    .filter(Boolean)
    .map((s) => {
      const cumulativeBurned = [];
      return {
        seriesId: s.seriesId,
        event: s.event,
        stage: s.stage,
        scheduledStart: s.scheduledStart,
        teamsLabel: s.teamsLabel,
        games: s.games.map((g) => {
          const priorBurned = [...cumulativeBurned];
          const gPicks = g.teams.flatMap((t) => t.players.map((p) => p.char)).filter(Boolean);
          for (const ch of gPicks) {
            if (!cumulativeBurned.includes(ch)) cumulativeBurned.push(ch);
          }
          return {
            seq: g.seq,
            patch: g.patch,
            duration: g.duration,
            firstPickSide: g.firstPickSide,
            priorBurned,
            draftActions: g.draftActions,
            teams: g.teams.map((t) => ({
              name: t.name,
              side: t.side,
              won: t.won,
              players: t.players.map((p) => ({
                name: p.name,
                role: p.role,
                char: p.char,
                nw14: p.nw14,
              })),
            })),
          };
        }),
      };
    });

  const patchLabels = [...new Set(parsedGames.map((game) => game.patch).filter(Boolean))]
    .sort((a, b) => Number(a.split(".")[0]) - Number(b.split(".")[0]) || Number(a.split(".")[1]) - Number(b.split(".")[1]));
  const games15Count = parsedGames.filter((game) => game.patch.startsWith("15.")).length;
  const games16Count = parsedGames.filter((game) => game.patch.startsWith("16.")).length;
  const holdoutBacktest = computeHoldoutBacktest(parsedGames);

  const payload = {
    meta: {
      seriesCount: seriesRows.length,
      gamesCount: parsedGames.length,
      c9SeriesCount,
      patchRange: `${patchLabels[0] || "unknown"}–${patchLabels.at(-1) || "unknown"}`,
      latestPatch: patchLabels.at(-1) || "unknown",
      patchGames: { "15.x": games15Count, "16.x": games16Count },
      patch15Share: round3(games15Count / Math.max(1, parsedGames.length)),
      patch16Share: round3(games16Count / Math.max(1, parsedGames.length)),
      patchRecencyWeights: { "15.x": 0.5, "16.x": 1 },
      dateRange: `${minDate}..${maxDate}`,
      goldAt14SnapshotGames: parsedGames.filter((game) => game.goldAt14).length,
      goldAt14SnapshotWindowSec: [810, 870],
      duoRowsAvailable: allDuoRows.length,
      duoRowsTruncated: Math.max(0, allDuoRows.length - duos.length),
      matchupRowsAvailable: allMatchupRows.length,
      matchupRowsTruncated: Math.max(0, allMatchupRows.length - matchups.length),
      backtest: holdoutBacktest,
      compiledAt: new Date().toISOString(),
      roleInference: {
        totalPlayerGames,
        signalACoveragePct: round1((signalACount / (totalPlayerGames || 1)) * 100),
        signalBCoveragePct: round1((signalBCount / (totalPlayerGames || 1)) * 100),
        consensusAgreementPct: round1((consensusAgreementCount / (totalPlayerGames || 1)) * 100),
      },
      reversalsHandled,
    },
    patchObjectives,
    fearlessShift: {
      g12: {
        games: fsShift.g12.games,
        uniqueChamps: fsShift.g12.champs.size,
        blueWinRate: round3(fsShift.g12.blueWins / (fsShift.g12.games || 1)),
        avgDurationSec: Math.round(fsShift.g12.durSum / (fsShift.g12.games || 1)),
        avgEarlyKills14: round1(fsShift.g12.kills14Sum / (fsShift.g12.games || 1)),
      },
      g35: {
        games: fsShift.g35.games,
        uniqueChamps: fsShift.g35.champs.size,
        blueWinRate: round3(fsShift.g35.blueWins / (fsShift.g35.games || 1)),
        avgDurationSec: Math.round(fsShift.g35.durSum / (fsShift.g35.games || 1)),
        avgEarlyKills14: round1(fsShift.g35.kills14Sum / (fsShift.g35.games || 1)),
      },
      byGame: [1, 2, 3, 4, 5].map((gNum) => {
        const gb = fsShift.byGame.get(gNum) || { games: 0, blueWins: 0, durSum: 0, kills14Sum: 0, champs: new Set() };
        return {
          game: gNum,
          games: gb.games,
          uniqueChamps: gb.champs.size,
          burnedAvg: (gNum - 1) * 10,
          blueWinRate: round3(gb.blueWins / (gb.games || 1)),
          avgDurationSec: Math.round(gb.durSum / (gb.games || 1)),
          avgEarlyKills14: round1(gb.kills14Sum / (gb.games || 1)),
        };
      }),
    },
    champions,
    duos,
    matchups,
    teams,
    showcaseSeries,
  };

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  const jsonStr = JSON.stringify(payload);
  fs.writeFileSync(OUT_PATH, jsonStr);
  const kb = (Buffer.byteLength(jsonStr, "utf8") / 1024).toFixed(1);
  console.log(`Wrote ${OUT_PATH} (${kb} KB)`);
  console.log("Meta:", JSON.stringify(payload.meta));
  console.log("PatchObjectives:", JSON.stringify(payload.patchObjectives));
  console.log("FearlessShift:", JSON.stringify(payload.fearlessShift));
}

main();
