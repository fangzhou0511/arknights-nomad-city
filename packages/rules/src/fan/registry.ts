// Registration order affects seeded games. Append new modules at the end.
import type { FanModule } from "./types.ts";
import { artificialBeach } from "./cards/artificial-beach.ts";
import { archetto } from "./cards/archetto.ts";
import { amiyaCaster } from "./cards/amiya-caster.ts";
import { amiyaMedic } from "./cards/amiya-medic.ts";
import { blackMarket } from "./cards/black-market.ts";
import { casterAgent } from "./cards/caster-agent.ts";
import { cityCannon } from "./cards/city-cannon.ts";
import { cityExpansion } from "./cards/city-expansion.ts";
import { commandAnnex } from "./cards/command-annex.ts";
import { executorAlter } from "./cards/executor-alter.ts";
import { fiammetta } from "./cards/fiammetta.ts";
import { improvedBurner } from "./cards/improved-burner.ts";
import { tradeStreet } from "./cards/trade-street.ts";
import { heidi } from "./cards/heidi.ts";
import { hoolheyak } from "./cards/hoolheyak.ts";
import { investmentZoning } from "./cards/investment-zoning.ts";
import { largePlatform } from "./cards/large-platform.ts";
import { mizuki } from "./cards/mizuki.ts";
import { officeTower } from "./cards/office-tower.ts";
import { pioneerInsurance } from "./cards/pioneer-insurance.ts";
import { proviso } from "./cards/proviso.ts";
import { smallPlatform } from "./cards/small-platform.ts";
import { theresa } from "./cards/theresa.ts";
import { vigil } from "./cards/vigil.ts";
import { warmie } from "./cards/warmie.ts";

import { emma } from "./cards/emma.ts";
import { ivan } from "./cards/ivan.ts";
import { babel } from "./cards/babel.ts";
export const FAN_MODULES: FanModule[] = [
  largePlatform,
  smallPlatform,
  cityExpansion,
  officeTower,
  blackMarket,
  cityCannon,
  commandAnnex,
  artificialBeach,
  heidi,
  hoolheyak,
  fiammetta,
  amiyaCaster,
  vigil,
  archetto,
  executorAlter,
  proviso,
  warmie,
  amiyaMedic,
  theresa,
  casterAgent,
  mizuki,
  investmentZoning,
  pioneerInsurance,
  improvedBurner,
  tradeStreet,
  emma,
  ivan,
  babel,
];
