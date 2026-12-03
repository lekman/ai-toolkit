/**
 * Trips in the next four weeks, each with its weather from Open-Meteo: the
 * forecast when the trip starts within the forecast's reach, and otherwise
 * what the same dates were like in past years. Only the place's coordinates
 * and the dates are sent.
 */
import { spawnSync } from "node:child_process";

import { addDays } from "./model.ts";

/** A trip, written into the config by the skill from calendars and flight emails. */
export interface Trip {
  name: string;
  /** First and last day, YYYY-MM-DD. */
  from: string;
  to: string;
  latitude?: number;
  longitude?: number;
  /** Rows such as { label: "Out", text: "Mon 28 Dec, 12:25 from Luton" }. */
  details?: { label: string; text: string }[];
}

export interface TripWeather extends Trip {
  /** One sentence on the weather, or null when it could not be read. */
  weather: string | null;
}

/** How far ahead a trip is shown. */
export const TRAVEL_DAYS = 28;
/** How far ahead Open-Meteo forecasts. */
export const FORECAST_DAYS = 16;
/** How many past years make typical weather. */
const PAST_YEARS = 5;

export interface Daily {
  temperature_2m_max: (number | null)[];
  temperature_2m_min: (number | null)[];
  precipitation_sum: (number | null)[];
}

const mean = (values: (number | null)[]) => {
  const numbers = values.filter((v): v is number => typeof v === "number");
  return numbers.length
    ? numbers.reduce((a, b) => a + b, 0) / numbers.length
    : null;
};

/** One sentence from daily highs, lows and rain. A day with 1 mm or more counts as a rain day. */
export function summarise(
  days: Daily,
  kind: "Forecast" | "Typical",
  basis: string,
): string | null {
  const high = mean(days.temperature_2m_max);
  const low = mean(days.temperature_2m_min);
  if (high === null || low === null) return null;
  const rain = days.precipitation_sum.filter(
    (v): v is number => typeof v === "number",
  );
  const wet = rain.filter((v) => v >= 1).length;
  return `${kind}: highs about ${Math.round(high)}°C, lows about ${Math.round(low)}°C, rain on ${wet} of ${rain.length} days (${basis}).`;
}

/** The trips that start within four weeks of a day, or are under way on it. */
export function upcoming(
  trips: readonly Trip[] | undefined,
  day: string,
): Trip[] {
  return (trips ?? [])
    .filter((t) => t.to >= day && t.from <= addDays(day, TRAVEL_DAYS))
    .sort((a, b) => a.from.localeCompare(b.from));
}

function daily(
  host: string,
  trip: Trip,
  from: string,
  to: string,
): Daily | null {
  const url = `https://${host}?latitude=${trip.latitude}&longitude=${trip.longitude}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&start_date=${from}&end_date=${to}&timezone=auto`;
  const result = spawnSync("curl", ["-sf", "--max-time", "15", url], {
    encoding: "utf8",
  });
  if (result.status !== 0) return null;
  try {
    return (JSON.parse(result.stdout) as { daily?: Daily }).daily ?? null;
  } catch {
    return null;
  }
}

const shiftYears = (date: string, years: number) =>
  `${Number(date.slice(0, 4)) - years}${date.slice(4)}`;

/** A trip's weather: the forecast when all of it is in reach, else the same dates in past years. */
export function weather(trip: Trip, day: string): string | null {
  if (
    typeof trip.latitude !== "number" ||
    typeof trip.longitude !== "number" ||
    !Number.isFinite(trip.latitude) ||
    !Number.isFinite(trip.longitude) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(trip.from) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(trip.to)
  )
    return null;
  if (trip.to <= addDays(day, FORECAST_DAYS - 1)) {
    const from = trip.from < day ? day : trip.from;
    const found = daily("api.open-meteo.com/v1/forecast", trip, from, trip.to);
    return found ? summarise(found, "Forecast", "Open-Meteo forecast") : null;
  }
  const all: Daily = {
    temperature_2m_max: [],
    temperature_2m_min: [],
    precipitation_sum: [],
  };
  let years = 0;
  for (let back = 1; back <= PAST_YEARS + 1 && years < PAST_YEARS; back++) {
    const to = shiftYears(trip.to, back);
    // The archive ends a few days before today.
    if (to >= addDays(day, -7)) continue;
    const found = daily(
      "archive-api.open-meteo.com/v1/archive",
      trip,
      shiftYears(trip.from, back),
      to,
    );
    if (!found) continue;
    years++;
    all.temperature_2m_max.push(...found.temperature_2m_max);
    all.temperature_2m_min.push(...found.temperature_2m_min);
    all.precipitation_sum.push(...found.precipitation_sum);
  }
  return years
    ? summarise(
        all,
        "Typical",
        `the same dates in the last ${years} years, Open-Meteo history; too far ahead for a forecast`,
      )
    : null;
}

/** The upcoming trips with their weather. */
export const travel = (
  trips: readonly Trip[] | undefined,
  day: string,
): TripWeather[] =>
  upcoming(trips, day).map((trip) => ({
    ...trip,
    weather: weather(trip, day),
  }));
