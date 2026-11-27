'use client';
/**
 * Data Masking & PII Controls page.
 *
 * Manage masking policies, review PII distribution, and test scan rules.
 */

import { useState, useEffect } from 'react';
import { Eye, Shield, Lock, Fingerprint, AlertTriangle, Loader2 } from 'lucide-react';
import type { DashboardMaskingPolicy, DashboardPiiDistribution, DashboardMaskingStrategy } from '@/lib/api';
import { getMaskingPolicies, getPiiDistribution, getMaskingStrategies } from '@/lib/api';
import { apiFetch } from '@/lib/api/client';
import Header from '@/components/header';

// Default sample text for the PII scanner
const SAMPLE_TEXT = `{
  "user": {
    "name": "Jane Doe",
    "email": "jane.doe@example.com",
    "ssn": "123-45-6789",
    "phone": "555-867-5309"
  }
}`;

// ─── Helpers ─────────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: string }) {
  const m: Record<string, string> = {
    active: 'bg-green-500/20 text-green-400 border-green-500/30',
    disabled: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
    testing: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30',
  };
  return <span className={`px-2 py-0.5 rounded-full text-xs font-medium border ${m[status] ?? ''}`}>{status}</span>;
}

function StrategyBadge({ strategy }: { strategy: string }) {
  const m: Record<string, string> = {
    redact: 'bg-red-500/20 text-red-400 border-red-500/30',
    partial: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
    hash: 'bg-purple-500/20 text-purple-400 border-purple-500/30',
    tokenize: 'bg-green-500/20 text-green-400 border-green-500/30',
    generalize: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30',
    suppress: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
  };
  return <span className={`px-2 py-0.5 rounded-full text-xs font-medium border ${m[strategy] ?? ''}`}>{strategy}</span>;
}

// ─── Main Page ───────────────────────────────────────────────────────────────

export default function DataMaskingPage() {
  const [showScanner, setShowScanner] = useState(false);
  const [scanInput, setScanInput] = useState(SAMPLE_TEXT);
  const [scanOutput, setScanOutput] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [policies, setPolicies] = useState<DashboardMaskingPolicy[]>([]);
  const [piiDistribution, setPiiDistribution] = useState<DashboardPiiDistribution[]>([]);
  const [strategies, setStrategies] = useState<DashboardMaskingStrategy[]>([]);

  useEffect(() => {
    async function load() {
      const [pol, pii, strat] = await Promise.all([
        getMaskingPolicies(),
        getPiiDistribution(),
        getMaskingStrategies(),
      ]);
      setPolicies(pol);
      setPiiDistribution(pii);
      setStrategies(strat);
    }
    load().catch(() => { setError('Failed to load data masking configuration.'); }).finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin" style={{ color: 'var(--color-accent)' }} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <Header title="Data Masking & PII Controls" subtitle="Configure masking policies, audit PII exposure, and test data protection rules" />

      {/* Error */}
      {error && (
        <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 text-red-400 text-sm flex items-center justify-between">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="text-red-400/60 hover:text-red-400">✕</button>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Active Policies', value: policies.filter(p => p.status === 'active').length, icon: Shield },
          { label: 'PII Fields Detected', value: piiDistribution.reduce((a, d) => a + d.count, 0).toLocaleString(), icon: Fingerprint },
          { label: 'Strategies', value: strategies.length, icon: Lock },
          { label: 'Alerts', value: policies.filter(p => p.status === 'disabled').length, icon: AlertTriangle },
        ].map(k => (
          <div key={k.label} className="glass-card rounded-xl p-4">
            <p className="text-xs text-text-tertiary uppercase">{k.label}</p>
            <p className="text-2xl font-bold text-text-primary">{k.value}</p>
          </div>
        ))}
      </div>

      {/* Masking Policy Table */}
      <div className="glass-card rounded-2xl p-6">
        <div className="flex items-center gap-2 mb-4">
          <Eye className="w-5 h-5" style={{ color: 'var(--color-accent)' }} />
          <h2 className="text-lg font-semibold text-text-primary">Masking Policies</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-text-tertiary text-xs uppercase">
              <th scope="col" className="pb-3">Field Pattern</th><th scope="col" className="pb-3">PII Type</th><th scope="col" className="pb-3">Strategy</th><th scope="col" className="pb-3">Status</th><th scope="col" className="pb-3">Matches</th><th scope="col" className="pb-3">Last Triggered</th>
            </tr></thead>
            <tbody className="divide-y divide-white/5">
              {policies.map(p => (
                <tr key={p.id} className="hover:bg-white/5">
                  <td className="py-3 font-mono text-sm text-text-primary">{p.fieldPattern}</td>
                  <td className="py-3 text-text-secondary">{p.piiType}</td>
                  <td className="py-3"><StrategyBadge strategy={p.strategy} /></td>
                  <td className="py-3"><StatusBadge status={p.status} /></td>
                  <td className="py-3 text-text-primary font-semibold">{p.matchCount.toLocaleString()}</td>
                  <td className="py-3 text-text-secondary">{p.lastTriggered}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* PII Distribution */}
      <div className="glass-card rounded-2xl p-6">
        <div className="flex items-center gap-2 mb-4">
          <Fingerprint className="w-5 h-5" style={{ color: 'var(--color-accent)' }} />
          <h2 className="text-lg font-semibold text-text-primary">PII Type Distribution</h2>
        </div>
        {/* Bar */}
        <div className="flex h-4 rounded-full overflow-hidden mb-4">
          {piiDistribution.map(d => (
            <div key={d.type} className={`${d.color}`} style={{ width: `${d.percentage}%` }} title={`${d.type}: ${d.percentage}%`} />
          ))}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {piiDistribution.map(d => (
            <div key={d.type} className="flex items-center gap-2">
              <span className={`w-3 h-3 rounded-full ${d.color}`} />
              <span className="text-xs text-text-secondary">{d.type}</span>
              <span className="text-xs text-text-tertiary ml-auto">{d.percentage}%</span>
            </div>
          ))}
        </div>
      </div>

      {/* Strategy Cards */}
      <div className="glass-card rounded-2xl p-6">
        <div className="flex items-center gap-2 mb-4">
          <Lock className="w-5 h-5" style={{ color: 'var(--color-accent)' }} />
          <h2 className="text-lg font-semibold text-text-primary">Masking Strategies</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {strategies.map(s => (
            <div key={s.name} className="p-4 rounded-xl" style={{ background: 'var(--color-base)', border: '1px solid var(--color-border)' }}>
              <h3 className="text-sm font-semibold text-text-primary mb-1">{s.name}</h3>
              <p className="text-xs text-text-secondary mb-3">{s.description}</p>
              <div className="flex items-center gap-3 text-xs mb-2">
                {'reversible' in s && <span className={s.reversible ? 'text-green-400' : 'text-red-400'}>{s.reversible ? 'Reversible' : 'Irreversible'}</span>}
                {'performanceImpact' in s && <span className="text-text-tertiary">Perf: {String((s as { performanceImpact?: unknown }).performanceImpact)}</span>}
              </div>
              {s.example && (
                <div className="p-2 rounded-lg font-mono text-xs" style={{ background: 'var(--color-surface)' }}>
                  <span className="text-text-tertiary">{s.example.input}</span>
                  <span className="text-text-tertiary mx-2">→</span>
                  <span className="text-text-primary">{s.example.output}</span>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* PII Scanner */}
      <div className="glass-card rounded-2xl p-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5" style={{ color: 'var(--color-accent)' }} />
            <h2 className="text-lg font-semibold text-text-primary">PII Scanner</h2>
          </div>
          <button onClick={() => setShowScanner(!showScanner)}
            className="px-4 py-1.5 rounded-lg text-xs font-medium text-white"
            style={{ background: 'var(--color-accent)' }}>
            {showScanner ? 'Hide' : 'Open Scanner'}
          </button>
        </div>
        {showScanner && (
          <div className="space-y-4">
            <div>
              <p className="text-xs text-text-tertiary uppercase mb-2">Input Text</p>
              <textarea
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                rows={6}
                className="w-full p-3 rounded-lg text-xs font-mono text-text-secondary focus:outline-none focus:ring-2"
                style={{ background: 'var(--color-base)', border: '1px solid var(--color-border)' }}
                placeholder="Paste text containing PII to mask..."
                aria-label="Input text containing PII to mask"
              />
            </div>
            <button
              onClick={async () => {
                setScanning(true);
                try {
                  const result = await apiFetch<{ masked: string }>('/api/v1/data-masking/mask', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ text: scanInput, strategy: 'redact' }),
                  });
                  setScanOutput(result.masked);
                } catch {
                  setScanOutput('[Error: could not reach masking API]');
                } finally {
                  setScanning(false);
                }
              }}
              disabled={scanning || !scanInput.trim()}
              className="px-4 py-2 rounded-lg text-sm font-medium text-white"
              style={{ background: scanning ? 'var(--color-border)' : 'var(--color-accent)', opacity: scanning ? 0.6 : 1 }}
            >
              {scanning ? 'Scanning…' : 'Run Masking Scan'}
            </button>
            {scanOutput !== null && (
              <div>
                <p className="text-xs text-text-tertiary uppercase mb-2">Masked Output</p>
                <pre className="p-3 rounded-lg text-xs font-mono text-green-400 overflow-auto" style={{ background: 'var(--color-base)' }}>{scanOutput}</pre>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
