import type { GameId } from "../lib/data";

/** Rummy formats. Points: one deal, settled per point. Pool: play deals until everyone else crosses 101/201. Deals: fixed number of deals, most chips wins. */
export type RummyMode = "points" | "pool101" | "pool201" | "deals";

export type Route =
  | { name: "home" }
  | { name: "games"; category?: "sports" | "card" | "casino" | "board" }
  | { name: "lobby"; game: GameId }
  | { name: "casino"; game: GameId }
  | { name: "cricket"; matchId?: string }
  | { name: "aviator" }
  | { name: "roulette" }
  | { name: "blackjack" }
  | { name: "plinko" }
  | { name: "jili" } // the JILI lobby (iGaming SoftAPI)
  | { name: "nine" } // 9Wickets live exchange (iGaming SoftAPI, transfer wallet)
  | { name: "jiliplay"; uid: string; title: string; demo?: boolean; provider?: "jili" | "matka" } // one JILI game (demo false: coins only); provider matka: Bharat Matka
  | { name: "stockmarket" }
  | { name: "abtable"; code: string } // Andar Bahar private table (invite code, up to 6 players)
  | { name: "cardtable"; game: GameId; table: string; buyIn: number; avoid?: string /* Switch table: not this one */ }
  | { name: "rummy"; table: string; buyIn: number; mode: RummyMode; deals?: number; cards?: 13 | 21; avoid?: string } // buyIn = point value (points) or entry fee; avoid = a table just left
  | { name: "board"; game: GameId; table: string; buyIn: number; players?: 2 | 4 } // Ludo: 2 or 4 players
  | { name: "wallet" }
  | { name: "addcash"; withdraw?: boolean } // "Get coins": coins come from your agent
  | { name: "txns" }
  | { name: "more" }
  | { name: "history" }
  | { name: "rg" }
  | { name: "help" }
  | { name: "settings" }
  | { name: "notifications" };

export interface Nav {
  push: (r: Route) => void;
  back: () => void;
  reset: (r: Route) => void;
  logout: () => void;
}
