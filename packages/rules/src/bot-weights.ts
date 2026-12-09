/**
 * Every number the bot heuristic weighs, in one flat table so self-play tuning
 * can vary them. Keys are grouped by prefix: res_ resource worth, role_ card
 * worth, site_ influence targets, build_ facilities, main_ main-action ranks,
 * ent_ enterprises. See tools/tune-bot.ts for how the values are measured.
 */
export const DEFAULT_WEIGHTS = {
  res_rock: 1.1,
  res_ore: 1.5,
  res_iron: 1.7,
  res_cash: 0.4,
  res_prime: 6,
  res_score: 7,

  role_texas: 7,
  role_elysium: 7,
  role_liskarm: 6,
  role_tinman: 7,
  role_mountain: 7,
  role_mlynar: 9,
  role_cannott: 5,
  role_other: 5,
  /**
   * Rhodes operatives (干员特派), each by its own two sides rather than the
   * shared role_other: W places three and replaces two rivals; Kal'tsit
   * raises one enterprise twice or fires all its effects; Closure pays a
   * resource of each kind and an effect; Mudrock builds again; Passenger
   * takes four of a resource and a point; Dorothy only repositions;
   * SilverAsh and Eunectes trade on rivals and the city.
   */
  role_kaltsit: 8.5,
  role_mudrock: 7.5,
  role_w: 7,
  role_closure: 7,
  role_passenger: 7,
  role_silverash: 6,
  role_eunectes: 6,
  role_dorothy: 5.5,
  /** Extra worth of Mlynar and Mountain once enterprises are in play. */
  role_expansion: 4,
  "role_o-amiya": 6.55,
  "role_o-ceobe": 8,
  "role_o-muelsyse": 7,
  "role_o-swire": 6,
  "role_o-hellagur": 6,
  "role_o-jessica": 6,
  "role_o-gavial": 6,
  "role_o-lin": 5,
  "role_o-silence": 5,
  "role_o-flow-a": 5,
  "role_o-flow-b": 4,
  "role_o-flow-c": 5,

  /** Region where this seat ties or trails by one. */
  site_contest: 4,
  /** Region where this seat trails by two or more. */
  site_behind: 1,
  /** Region where this seat already leads by two or more. */
  site_ahead: 0,
  /** Penalty for a site that already holds this seat's influence. */
  site_own: 2,
  /**
   * Weight of the end-of-game region points one more piece would win or
   * secure there (see regionGain in bot-plans.ts).
   */
  site_region_gain: 2,
  /** City move or exploration to a site without a resource yet. */
  site_unexplored: 5,
  /**
   * Weight of what is still hidden in the explored tier for this player
   * count (see bot-map.ts), relative to an average basic resource.
   */
  explore_outlook: 2,
  harvest_empty: -10,

  build_points: 6,
  build_effect: 5,
  build_neighbour: 1.45,
  /**
   * Pattern points a build completes among the patterns in play this game
   * (see bot-patterns.ts). Held-out self-play: 0.424–0.430 from 6 to 15.
   */
  build_pattern: 8,
  /**
   * Per cell of the reserved layout for a seat's level II pattern route
   * (see reservedLayout in bot-patterns.ts), in shares of its score.
   */
  build_target: 6,

  main_build: 45,
  main_build_room: 8.19,
  main_build_full: -15,
  main_explore_early: 50,
  main_explore_late: 35,
  /** Last round that counts as early for exploration. */
  main_explore_until: 4,
  main_deploy_many: 30.46,
  main_deploy_few: 22,
  /** Markers above which deployment ranks high. */
  main_deploy_markers: 4,
  main_city_rich: 31,
  main_city_poor: 16.66,
  /** Ore needed for a city move to rank high. */
  main_city_ore: 6,
  main_shift: 20,
  /**
   * Steepness of the main-action response curves. A large value reproduces
   * a hard step at each threshold; smaller values blend gradually.
   */
  main_curve: 50,
  main_special: 46,
  /**
   * Pattern special actions by effect (see specialGains in bot-patterns.ts):
   * per extra main action, per free city move, per weighted resource paid,
   * and for shutting this seat's role for the round. Held-out self-play
   * (432 games): role block alone 0.466, extra actions with their cost
   * 0.470; free moves added nothing. A 16-generation retune on top of these
   * kept the rest of the weights (0.499 on 648 held-out games).
   */
  special_extra: 15,
  special_move: 0,
  special_cost: 1,
  special_role_block: 15,
  main_declare: 80,
  /**
   * A smaller pattern every placement of which would eat the reserved
   * layout; below ending the turn (-100) it waits for other cells.
   */
  declare_hold: -150,
  role_strategy: 65,
  role_both: 81.39,
  role_tactic: 60,
  /**
   * Crowded-map foresight (see bot-crowd.ts): keeping and recruiting roles
   * that remove influence, and raising companies that do, scaled by how
   * much this seat lacks them; and playing a removal side when a region is
   * one removal from flipping.
   */
  removal_role: 4,
  removal_company: 4,
  removal_use: 10,

  remove_opponent: 6,
  remove_own: -3,
  /**
   * Region points a removal or replacement moves (see removalSwing in
   * bot-crowd.ts): own gain plus rivals' loss shared among them.
   * Held-out self-play 0.455 at 2, 4 and 8 alike (432 games each).
   */
  remove_swing: 4,
  toll_self: 20,

  ent_level: 2,
  ent_bank: 7,
  ent_heide: 6,
  ent_rhine: 6,
  ent_rhodes: 6,
  ent_raythean: 5,
  ent_mama: 5,
  ent_other: 4,
};
export type BotWeights = typeof DEFAULT_WEIGHTS;
export type WeightKey = keyof BotWeights;

/**
 * Per-persona adjustments on top of DEFAULT_WEIGHTS, measured with
 * `node tools/tune-bot.ts --persona <name>`. Empty means the shared weights.
 */
export const PERSONA_WEIGHTS: Record<string, Partial<BotWeights>> = {
  // 180 held-out games: 0.636 → 0.596. Builder, company and conservative
  // runs found nothing that held up on held-out seeds.
  aggressive: { role_mountain: 6.64 },
};
