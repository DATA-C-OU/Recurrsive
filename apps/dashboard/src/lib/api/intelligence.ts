/**
 * @module Intelligence API
 *
 * Forecasting, simulation, confidence, and what-if analysis.
 */

import { apiFetch } from './client';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ForecastData {
  currentScore: number;
  trend: 'improving' | 'declining' | 'stable';
  trendStrength: number;
  confidence: number;
  history: Array<{ date: string; score: number }>;
  forecast: Array<{ date: string; predicted: number; lowerBound: number; upperBound: number }>;
  targets: Array<{ target: number; daysToReach: number | null; reachable: boolean }>;
  regression: { slope: number; intercept: number; r2: number };
}

export interface EvolutionEvent {
  id: string;
  date: string;
  type: 'decision' | 'milestone' | 'incident' | 'experiment';
  title: string;
  description: string;
  outcome: string;
  healthImpact: number;
  learnings: string[];
}

export interface EvolutionData {
  events: EvolutionEvent[];
  trajectory: Array<{ date: string; score: number; event: string }>;
  currentScore: number;
  totalDecisions: number;
  totalMilestones: number;
  totalIncidents: number;
  totalExperiments: number;
  netHealthImpact: number;
  allLearnings: string[];
}

export interface WhatIfResult {
  currentScore: number;
  projectedScore: number;
  totalImpact: number;
  actions: Array<{
    id: string;
    type: string;
    description: string;
    impact: {
      healthScoreDelta: number;
      confidence: number;
      timeToRealize: string;
      affectedDimensions: string[];
    };
  }>;
  summary: {
    highestImpact: string | null;
    totalActions: number;
    avgConfidence: number;
    recommendation: string;
  };
}

export interface SimulationScenario {
  id: string;
  name: string;
  type: 'monte-carlo' | 'stress-test' | 'what-if' | 'chaos';
  status: 'completed' | 'running' | 'queued' | 'failed';
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
  impactScore: number;
  duration: string;
  createdAt: string;
  metrics: { label: string; value: string }[];
  timeline: { time: string; label: string; impact: number }[];
}

export interface ConfidenceData {
  brierScore: number;
  brierTrend: number;
  totalPredictions: number;
  accuracy: number;
  calibration: { predicted: string; count: number; actualRate: number; deviation: number }[];
  analyzerAccuracy: { name: string; accuracy: number; predictions: number }[];
  recentPredictions: { id: string; description: string; predicted: number; actual: boolean | null; date: string; source: string }[];
}

// ─── Server response shapes (for internal mapping) ──────────────────────────

/** Shape returned by `GET /api/v1/confidence/overview` after envelope unwrap. */
interface ServerOverviewResponse {
  totalPredictions: number;
  resolved: number;
  pending: number;
  overallBrierScore: number;
  overallAccuracy: number;
  calibrationCurve: {
    range: string;
    count: number;
    avgPredicted: number;
    actualRate: number;
    calibrationError: number;
  }[];
  analyzerScores: {
    analyzerId: string;
    totalPredictions: number;
    resolved: number;
    pending: number;
    brierScore: number;
    accuracy: number;
  }[];
  bestCalibrated: string | null;
  worstCalibrated: string | null;
}

/** Shape returned by `GET /api/v1/confidence/predictions` after envelope unwrap. */
interface ServerPrediction {
  id: string;
  analyzerId: string;
  findingId: string;
  description: string;
  predictedProbability: number;
  actualOutcome: boolean | null;
  severity: string;
  predictedAt: string;
  resolvedAt: string | null;
}

// ─── API ─────────────────────────────────────────────────────────────────────

/** Server-side simulation shape (differs from dashboard's SimulationScenario). */
interface ServerSimulation {
  id: string;
  name: string;
  description: string;
  type: string;
  parameters: Record<string, unknown>;
  status: string;
  results: {
    impactScore: number;
    riskLevel: string;
    findings: Array<{ area: string; impact: string; probability: number; recommendation: string }>;
    metrics: {
      estimatedLatencyChangeMs: number;
      estimatedErrorRateChange: number;
      estimatedCostChangePct: number;
      estimatedAvailabilityChange: number;
    };
    timeline: Array<{ timestamp: string; event: string; metric: string; value: number }>;
  } | null;
  createdAt: string;
  completedAt: string | null;
}

/** Map simulation type strings between server and dashboard. */
const SIM_TYPE_MAP: Record<string, SimulationScenario['type']> = {
  'traffic-replay': 'monte-carlo',
  'load-test': 'stress-test',
  'failure-injection': 'chaos',
  'dependency-change': 'what-if',
  'architecture-change': 'what-if',
};
