import type { LevelBestRecord, LevelId, ScoreFeedEvent } from '../types';

const STORAGE_KEY = 'apex_circuit_records_v1';

export interface ScoreTrackerState {
  rawPoints: number;
  driftPoints: number;
  overtakes: number;
  lastPosition: number | null;
  lastOvertakeMs: number;
  popup: ScoreFeedEvent | null;
  popupTimer: number;
}

export function createScoreTracker(initialPosition: number): ScoreTrackerState {
  return {
    rawPoints: 0,
    driftPoints: 0,
    overtakes: 0,
    lastPosition: initialPosition,
    lastOvertakeMs: -5000,
    popup: null,
    popupTimer: 0,
  };
}

export function triggerScorePopup(tracker: ScoreTrackerState, label: string, points: number): void {
  tracker.popup = { label, points: Math.round(points) };
  tracker.popupTimer = 1.8;
}

export function updateScoreTracker(
  tracker: ScoreTrackerState,
  params: {
    dt: number;
    raceTimeMs: number;
    speedKmh: number;
    isDrifting: boolean;
    isOffTrack: boolean;
    inSlipstream: boolean;
    wrongWay: boolean;
    currentPosition: number;
    completedLap: boolean;
    hitWall: boolean;
    scoreMultiplier: number;
    driftBonusMult?: number;
  }
): void {
  const {
    dt,
    raceTimeMs,
    speedKmh,
    isDrifting,
    isOffTrack,
    inSlipstream,
    wrongWay,
    currentPosition,
    completedLap,
    hitWall,
    scoreMultiplier,
    driftBonusMult = 1.0,
  } = params;

  if (tracker.popupTimer > 0) {
    tracker.popupTimer = Math.max(0, tracker.popupTimer - dt);
    if (tracker.popupTimer === 0) {
      tracker.popup = null;
    }
  }

  // Pace points when driving cleanly forward above 90 km/h
  if (!wrongWay && !isOffTrack && speedKmh > 90) {
    const paceRate = ((speedKmh - 90) / 110) * 32;
    tracker.rawPoints += paceRate * dt;
  }

  // Slipstream drafting points
  if (!wrongWay && inSlipstream && speedKmh > 110) {
    tracker.rawPoints += 45 * dt;
  }

  // Drift skill combo (boosted in Drift Mod or Drift Coupe)
  if (!wrongWay && !hitWall && isDrifting && speedKmh > 65) {
    const earned = 160 * driftBonusMult * dt;
    tracker.rawPoints += earned;
    tracker.driftPoints += earned;
  }

  // Overtake bonus (debounced 1.2s so rubbing side-by-side doesn't double-count)
  if (
    tracker.lastPosition !== null &&
    currentPosition < tracker.lastPosition &&
    raceTimeMs > 2000 &&
    raceTimeMs - tracker.lastOvertakeMs > 1200
  ) {
    const spotsGained = tracker.lastPosition - currentPosition;
    const bonus = 250 * spotsGained;
    tracker.overtakes += spotsGained;
    tracker.rawPoints += bonus;
    tracker.lastOvertakeMs = raceTimeMs;
    triggerScorePopup(
      tracker,
      spotsGained > 1 ? `DOUBLE OVERTAKE!` : 'OVERTAKE!',
      bonus * scoreMultiplier
    );
  }
  tracker.lastPosition = currentPosition;

  // Lap completion bonus
  if (completedLap) {
    const lapBonus = 500;
    tracker.rawPoints += lapBonus;
    triggerScorePopup(tracker, 'LAP COMPLETE', lapBonus * scoreMultiplier);
  }
}

export function computeFinalRaceScore(
  tracker: ScoreTrackerState,
  position: number,
  scoreMultiplier: number,
  gotFastestLap: boolean
): number {
  const positionBonuses = [2500, 1500, 950, 550, 300];
  const posBonus = positionBonuses[Math.max(0, Math.min(positionBonuses.length - 1, position - 1))];
  const fastestBonus = gotFastestLap ? 400 : 0;
  return Math.round((tracker.rawPoints + posBonus + fastestBonus) * scoreMultiplier);
}

export function getScaledLiveScore(tracker: ScoreTrackerState, scoreMultiplier: number): number {
  return Math.round(tracker.rawPoints * scoreMultiplier);
}

export function loadLevelRecords(): Partial<Record<LevelId, LevelBestRecord>> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Partial<Record<LevelId, LevelBestRecord>>;
  } catch {
    return {};
  }
}

export function saveLevelRecord(
  levelId: LevelId,
  score: number,
  bestLapMs: number | null,
  position: number
): { record: LevelBestRecord; isNewBestScore: boolean } {
  const records = loadLevelRecords();
  const prev = records[levelId];
  const isNewBestScore = !prev || score > prev.bestScore;

  const updated: LevelBestRecord = {
    bestScore: Math.max(prev?.bestScore ?? 0, score),
    bestLapMs:
      bestLapMs !== null &&
      (prev?.bestLapMs === null || prev?.bestLapMs === undefined || bestLapMs < prev.bestLapMs)
        ? bestLapMs
        : (prev?.bestLapMs ?? null),
    bestPosition:
      prev?.bestPosition === null ||
      prev?.bestPosition === undefined ||
      position < prev.bestPosition
        ? position
        : prev.bestPosition,
  };

  records[levelId] = updated;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    }
  } catch {
    // Ignore storage quota / private mode failures
  }

  return { record: updated, isNewBestScore };
}
