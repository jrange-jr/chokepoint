#!/usr/bin/env node
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { getLiveBridgeCorsHeaders } from "./live-bridge-cors.mjs";

const PORT = Number(process.env.CHOKEPOINT_BRIDGE_PORT || 4141);
const HOST = "127.0.0.1";
const POLL_MS = 1500;
const DDRAGON_VERSION = "16.24.1";

const ROLES = ["TOP", "JGL", "MID", "BOT", "SUP"];
const CONSUMABLE_AND_TRINKET_IDS = new Set([
  2003, 2010, 2031, 2033, 2055, 2138, 2139, 2140, 3340, 3363, 3364,
]);

function normalizeRiotPosition(pos) {
  if (typeof pos !== "string") return null;
  const p = pos.trim().toLowerCase();
  if (p === "top") return "TOP";
  if (p === "jungle" || p === "jgl") return "JGL";
  if (p === "middle" || p === "mid") return "MID";
  if (p === "bottom" || p === "bot" || p === "adc") return "BOT";
  if (p === "utility" || p === "support" || p === "sup") return "SUP";
  return null;
}

function parseLcuLockfile(content) {
  if (typeof content !== "string") return null;
  const parts = content.trim().split(":");
  if (parts.length !== 5) return null;
  const [processName, pidStr, portStr, password, protocol] = parts;
  const pid = Number(pidStr);
  const port = Number(portStr);
  if (!processName || !Number.isInteger(pid) || !Number.isInteger(port) || !password) return null;
  return { processName, pid, port, password, protocol };
}

function findLockfile() {
  const candidates = [
    process.env.RIOT_LOCKFILE,
    "/Applications/League of Legends.app/Contents/LoL/lockfile",
    path.join(process.env.HOME || "", "Applications/League of Legends.app/Contents/LoL/lockfile"),
    "C:/Riot Games/League of Legends/lockfile",
  ].filter(Boolean);

  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const parsed = parseLcuLockfile(fs.readFileSync(p, "utf8"));
        if (parsed) return parsed;
      }
    } catch {
      // Ignore unreadable paths
    }
  }
  return null;
}

function fetchLocalHttpsJson(port, urlPath, authHeader) {
  return new Promise((resolve) => {
    const req = https.request(
      {
        hostname: "127.0.0.1",
        port,
        path: urlPath,
        method: "GET",
        rejectUnauthorized: false,
        timeout: 1200,
        headers: authHeader ? { Authorization: authHeader } : {},
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          resolve(null);
          return;
        }
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => {
          try {
            resolve(JSON.parse(body));
          } catch {
            resolve(null);
          }
        });
      }
    );
    req.on("error", () => resolve(null));
    req.on("timeout", () => {
      req.destroy();
      resolve(null);
    });
    req.end();
  });
}

function parseLcuSession(session, champIdToName) {
  if (!session || typeof session !== "object") return null;
  if (!Array.isArray(session.myTeam) && !Array.isArray(session.theirTeam)) return null;
  const myTeam = Array.isArray(session.myTeam) ? session.myTeam : [];
  const theirTeam = Array.isArray(session.theirTeam) ? session.theirTeam : [];
  const localSide = myTeam.some((p) => p.team === 2) ? "R" : "B";
  const oppSide = localSide === "B" ? "R" : "B";

  const cellSide = new Map();
  for (const p of myTeam) if (typeof p.cellId === "number") cellSide.set(p.cellId, localSide);
  for (const p of theirTeam) if (typeof p.cellId === "number") cellSide.set(p.cellId, oppSide);

  const flatActions = Array.isArray(session.actions) ? session.actions.flat() : [];
  const activeHoverByCell = new Map();
  const blueBansRaw = [];
  const redBansRaw = [];
  const pushBan = (side, champId) => {
    if (!champId || champId <= 0) return;
    const name = champIdToName.get(champId) || `Champ#${champId}`;
    const arr = side === "B" ? blueBansRaw : redBansRaw;
    if (!arr.includes(name) && arr.length < 5) arr.push(name);
  };

  for (const act of flatActions) {
    if (!act || typeof act !== "object") continue;
    if (act.type === "ban" && act.completed && typeof act.championId === "number") {
      pushBan(cellSide.get(act.actorCellId) || localSide, act.championId);
    } else if (act.type === "pick" && !act.completed && act.isInProgress && act.championId > 0) {
      activeHoverByCell.set(act.actorCellId, act.championId);
    }
  }
  for (const id of session.bans?.myTeamBans || []) pushBan(localSide, id);
  for (const id of session.bans?.theirTeamBans || []) pushBan(oppSide, id);

  const pad5 = (arr, fill) => {
    const out = arr.slice(0, 5);
    while (out.length < 5) out.push(fill());
    return out;
  };
  const mapTeam = (team) =>
    pad5(
      team.slice(0, 5).map((p, idx) => {
        const lockedId = p.championId > 0 ? p.championId : 0;
        const hoverId = lockedId === 0 ? activeHoverByCell.get(p.cellId) || p.championPickIntent || 0 : 0;
        const resolvedId = lockedId || hoverId;
        return {
          champ: resolvedId > 0 ? champIdToName.get(resolvedId) || `Champ#${resolvedId}` : null,
          role: normalizeRiotPosition(p.assignedPosition) || ROLES[idx] || null,
          playerName: (p.gameName || p.summonerName || "").trim() || undefined,
          hovering: lockedId === 0 && hoverId > 0,
        };
      }),
      () => ({ champ: null, role: null })
    );

  return {
    source: "lcu-champ-select",
    phase: session.timer?.phase || "CHAMP_SELECT",
    localSide,
    blueBans: pad5(blueBansRaw, () => null),
    redBans: pad5(redBansRaw, () => null),
    bluePicks: mapTeam(localSide === "B" ? myTeam : theirTeam),
    redPicks: mapTeam(localSide === "B" ? theirTeam : myTeam),
    updatedAt: new Date().toISOString(),
  };
}

function parseLiveClient(payload) {
  if (!payload || typeof payload !== "object" || !Array.isArray(payload.allPlayers) || !payload.gameData) {
    return null;
  }
  const blueTeam = [];
  const redTeam = [];
  for (const p of payload.allPlayers) {
    if (!p?.championName) continue;
    const items = (p.items || [])
      .filter((it) => it && typeof it.itemID === "number" && it.displayName && !it.consumable && !CONSUMABLE_AND_TRINKET_IDS.has(it.itemID))
      .map((it) => ({ id: String(it.itemID), name: it.displayName }));
    const entry = {
      champ: p.championName.trim(),
      summonerName: (p.riotIdGameName || p.summonerName || "").trim() || "Player",
      role: normalizeRiotPosition(p.position),
      level: typeof p.level === "number" ? p.level : 1,
      items,
    };
    if (p.team === "CHAOS") redTeam.push(entry);
    else blueTeam.push(entry);
  }
  const objectives = { dragons: 0, barons: 0, heralds: 0, voidgrubs: 0, turrets: 0 };
  for (const ev of payload.events?.Events || []) {
    if (ev?.EventName === "DragonKill") objectives.dragons += 1;
    else if (ev?.EventName === "BaronKill") objectives.barons += 1;
    else if (ev?.EventName === "HeraldKill") objectives.heralds += 1;
    else if (ev?.EventName === "HordeKill") objectives.voidgrubs += 1;
    else if (ev?.EventName === "TurretKilled") objectives.turrets += 1;
  }
  return {
    source: "live-client-2999",
    gameTimeSec: Math.round(Number(payload.gameData.gameTime) || 0),
    gameMode: String(payload.gameData.gameMode || "CLASSIC"),
    blueTeam,
    redTeam,
    objectives,
    updatedAt: new Date().toISOString(),
  };
}

async function loadChampionIdMap() {
  const map = new Map();
  try {
    const res = await fetch(`https://ddragon.leagueoflegends.com/cdn/${DDRAGON_VERSION}/data/en_US/champion.json`);
    if (res.ok) {
      const json = await res.json();
      for (const obj of Object.values(json.data || {})) {
        const keyNum = Number(obj.key);
        if (Number.isInteger(keyNum) && obj.name) map.set(keyNum, obj.name);
      }
      console.log(`[live-bridge] Loaded ${map.size} Riot champion IDs (DDragon ${DDRAGON_VERSION})`);
    }
  } catch {
    console.warn("[live-bridge] DDragon offline; falling back to numeric Champ#ID labels if needed.");
  }
  return map;
}

async function main() {
  const champIdToName = await loadChampionIdMap();
  const clients = new Set();
  let lastSnapshotJson = "";

  const server = http.createServer((req, res) => {
    const corsHeaders = getLiveBridgeCorsHeaders(req.headers.origin);
    if (!corsHeaders) {
      res.writeHead(403, { Vary: "Origin" });
      res.end("Origin not allowed");
      return;
    }
    if (req.method === "OPTIONS") {
      res.writeHead(204, corsHeaders);
      res.end();
      return;
    }

    if (req.url === "/health") {
      res.writeHead(200, { ...corsHeaders, "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, service: "chokepoint-live-bridge", port: PORT }));
      return;
    }

    if (req.url === "/events") {
      res.writeHead(200, {
        ...corsHeaders,
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      });
      res.write(": connected\n\n");
      if (lastSnapshotJson) {
        res.write(`event: sync\ndata: ${lastSnapshotJson}\n\n`);
      }
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return;
    }

    res.writeHead(404, corsHeaders);
    res.end("Not Found");
  });

  server.listen(PORT, HOST, () => {
    console.log(`[live-bridge] Listening on http://${HOST}:${PORT}/events (LCU lockfile + 127.0.0.1:2999)`);
  });

  setInterval(async () => {
    const lock = findLockfile();
    let draft = null;
    if (lock) {
      const auth = `Basic ${Buffer.from(`riot:${lock.password}`).toString("base64")}`;
      const session = await fetchLocalHttpsJson(lock.port, "/lol-champ-select/v1/session", auth);
      if (session) draft = parseLcuSession(session, champIdToName);
    }

    const liveRaw = await fetchLocalHttpsJson(2999, "/liveclientdata/allgamedata");
    const inGame = liveRaw ? parseLiveClient(liveRaw) : null;

    const payload = {
      connected: true,
      lcuDetected: Boolean(lock),
      liveClientDetected: Boolean(inGame),
      draft,
      inGame,
      timestamp: new Date().toISOString(),
    };
    const json = JSON.stringify(payload);
    lastSnapshotJson = json;
    if (clients.size > 0) {
      for (const client of clients) {
        client.write(`event: sync\ndata: ${json}\n\n`);
      }
    }
  }, POLL_MS);

  setInterval(() => {
    for (const client of clients) {
      client.write(": keepalive\n\n");
    }
  }, 15000);
}

main();
