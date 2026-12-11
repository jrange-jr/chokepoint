export const DDRAGON_VERSION = "16.24.1";

const CHAMPION_DDRAGON_KEYS: Record<string, string> = {
  "Aurelion Sol": "AurelionSol",
  "Bel'Veth": "Belveth",
  "Cho'Gath": "Chogath",
  "Dr. Mundo": "DrMundo",
  "Jarvan IV": "JarvanIV",
  "Kai'Sa": "Kaisa",
  "Kha'Zix": "Khazix",
  "Kog'Maw": "KogMaw",
  "K'Sante": "KSante",
  LeBlanc: "Leblanc",
  "Lee Sin": "LeeSin",
  "Master Yi": "MasterYi",
  "Miss Fortune": "MissFortune",
  "Nunu & Willump": "Nunu",
  "Rek'Sai": "RekSai",
  "Renata Glasc": "Renata",
  "Tahm Kench": "TahmKench",
  "Twisted Fate": "TwistedFate",
  "Vel'Koz": "Velkoz",
  Wukong: "MonkeyKing",
  "Xin Zhao": "XinZhao",
};

export function getChampionDDragonKey(name: string): string {
  const mapped = CHAMPION_DDRAGON_KEYS[name];
  if (mapped) return mapped;
  return name.replace(/[^A-Za-z0-9]/g, "");
}

export function getChampionAvatarUrl(name: string): string {
  const key = getChampionDDragonKey(name);
  return `https://ddragon.leagueoflegends.com/cdn/${DDRAGON_VERSION}/img/champion/${key}.png`;
}

export function getItemIconUrl(itemId: string): string {
  return `https://ddragon.leagueoflegends.com/cdn/${DDRAGON_VERSION}/img/item/${itemId}.png`;
}
