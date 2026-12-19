/**
 * Trip cost simulator maths for Admin > Recce price management. A preview only: it prices a sample trip from the values on the
 * screen (saved or not), the same way the server prices a real claim (own-vehicle km, meals capped per day, nights capped per trip).
 */
export const SIM_MEALS = ["breakfast", "lunch", "dinner"] as const;

export interface SimRates {
  kmRate: number;
  breakfast: number;
  lunch: number;
  dinner: number;
  dailyFoodMax: number;
  stayPerNight: number;
  stayMaxAmount: number;
  foodMode?: string;
  foodFlatPerDay?: number;
  localBusPerDay?: number;
  busHomeLocalPerTrip?: number;
  /** By bus: bus + local running per km. Charged instead of kmRate, which is only for the own bike. */
  busLocalPerKm?: number;
  bikeMaxKm?: number;
  bikeKmBasis?: string;
}

export type SimMode = "OWN" | "BUS_LOCAL" | "HYBRID";
/** Mode buttons of the simulator: the person picks how the sample trip travels. */
export const SIM_MODES: [SimMode, string][] = [["BUS_LOCAL", "By bus"], ["OWN", "Own bike"], ["HYBRID", "Bus + bike"]];
export const SIM_TRAVEL_NAME: Record<SimMode, string> = { OWN: "own bike", BUS_LOCAL: "by bus", HYBRID: "bus + own bike" };
export interface SimInput { km: number; meals: number; nights: number; mode?: SimMode; localKm?: number }

export function simulateTrip(r: SimRates, input: SimInput) {
  const meals = Math.min(3, Math.max(0, Math.floor(input.meals)));
  const days = Math.max(1, input.nights + 1);
  const bikeLimit = (r.bikeMaxKm ?? 0) > 0 ? (r.bikeKmBasis === "DAY_TOTAL" ? r.bikeMaxKm! : r.bikeMaxKm! * 2) : Infinity;
  const mode: SimMode = input.mode ?? "BUS_LOCAL";
  const publicTransport = { label: `Public transport charges ${input.km} km × ₹${r.busLocalPerKm ?? 0}`, amount: input.km * (r.busLocalPerKm ?? 0) };
  // Same rule as the server: the bus stand ↔ office amount and the local travel per day are for a trip with a night away; a bus day trip pays only the public transport charges.
  const awayTrip = input.nights > 0;
  const homeLocal = awayTrip ? r.busHomeLocalPerTrip ?? 0 : 0;
  const travelParts: { label: string; amount: number }[] =
    mode === "OWN" ? [{ label: `Bike fuel ${input.km} km × ₹${r.kmRate}`, amount: input.km * r.kmRate }]
    : mode === "BUS_LOCAL" ? [publicTransport, ...(awayTrip ? [{ label: "Bus stand ↔ office", amount: homeLocal }, { label: `Local travel in the shop city ${days} day${days === 1 ? "" : "s"} × ₹${r.localBusPerDay ?? 0}`, amount: (r.localBusPerDay ?? 0) * days }] : [])]
    : [publicTransport, ...(awayTrip ? [{ label: "Bus stand ↔ office", amount: homeLocal }] : []), { label: `Local travel by own bike ${input.localKm ?? 0} km`, amount: (input.localKm ?? 0) * r.kmRate }];
  const travel = travelParts.reduce((a, p) => a + p.amount, 0);
  // The first N meals of the day are counted: 1 = breakfast, 2 = breakfast + lunch, 3 = all three.
  const mealParts = r.foodMode === "DAILY_FLAT" ? [] : SIM_MEALS.slice(0, meals).map((m) => ({ meal: m, amount: r[m] }));
  const foodRaw = r.foodMode === "DAILY_FLAT" ? r.foodFlatPerDay ?? 0 : mealParts.reduce((a, p) => a + p.amount, 0);
  const food = r.dailyFoodMax > 0 ? Math.min(foodRaw, r.dailyFoodMax) : foodRaw;
  const stayRaw = input.nights * r.stayPerNight;
  const stay = r.stayMaxAmount > 0 ? Math.min(stayRaw, r.stayMaxAmount) : stayRaw;
  // The own bike is not allowed beyond the limit (a person may still choose it in the plan, with a reason).
  const bikeBlocked = mode === "OWN" && input.km > bikeLimit;
  return { meals, mode, bikeBlocked, bikeLimit: bikeLimit === Infinity ? 0 : bikeLimit, travelParts, travel, mealParts, foodRaw, food, foodCapped: foodRaw > food + 0.005, stayRaw, stay, stayCapped: stayRaw > stay + 0.005, total: travel + food + stay };
}
