import { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  CalendarDays,
  Clock,
  Radio,
  RefreshCw,
  Users,
} from 'lucide-react';
import { formatExactTime, formatRelativeTime } from '../lib/formatTime';
import type { TrafficStats } from '../types';

interface TrafficMonitorProps {
  stats: TrafficStats | null;
  loading: boolean;
  pendingCount: number;
  onlineCount: number;
  onRefresh: () => void;
}

type ChartRange = '14d' | '30d' | 'monthly';

function formatShortDay(isoDay: string): string {
  const parts = isoDay.split('-');
  if (parts.length !== 3) return isoDay;
  return `${parts[1]}/${parts[2]}`;
}

function formatShortMonth(isoMonth: string): string {
  const [y, m] = isoMonth.split('-');
  if (!y || !m) return isoMonth;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, 1));
  return new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' }).format(date);
}

export function TrafficMonitor({
  stats,
  loading,
  pendingCount,
  onlineCount,
  onRefresh,
}: TrafficMonitorProps) {
  const [range, setRange] = useState<ChartRange>('14d');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const chartPoints = useMemo(() => {
    if (!stats) return [];
    if (range === 'monthly') {
      return stats.monthly.map((m) => ({
        key: m.month,
        label: formatShortMonth(m.month),
        fullLabel: m.month,
        visits: Number(m.visits) || 0,
        unique: Number(m.unique_visitors) || 0,
      }));
    }
    const slice = range === '14d' ? stats.daily.slice(-14) : stats.daily;
    return slice.map((d) => ({
      key: d.day,
      label: formatShortDay(d.day),
      fullLabel: d.day,
      visits: Number(d.visits) || 0,
      unique: Number(d.unique_visitors) || 0,
    }));
  }, [stats, range]);

  const maxVisits = useMemo(
    () => Math.max(1, ...chartPoints.map((p) => p.visits)),
    [chartPoints],
  );

  const activePoint =
    hoveredIdx !== null && chartPoints[hoveredIdx]
      ? chartPoints[hoveredIdx]
      : chartPoints[chartPoints.length - 1] ?? null;

  return (
    <section aria-label="Real-time traffic monitor" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="stats-grid">
        <div
          className="stat-tile"
          style={{ borderColor: 'var(--accent-border)', background: 'var(--accent-soft)' }}
        >
          <div className="stat-label" style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--accent)' }}>
            <Radio size={13} /> Online Now
          </div>
          <div className="stat-value" style={{ color: 'var(--accent)' }}>
            {onlineCount}
          </div>
          <div className="stat-sub">Live active visitor tabs</div>
        </div>

        <div className="stat-tile">
          <div className="stat-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Activity size={13} /> Today&apos;s Visits
          </div>
          <div className="stat-value">{stats ? stats.today_visits.toLocaleString() : '—'}</div>
          <div className="stat-sub">
            {stats ? `${stats.today_unique.toLocaleString()} unique visitors` : 'UTC day'}
          </div>
        </div>

        <div className="stat-tile">
          <div className="stat-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <CalendarDays size={13} /> Monthly Visits
          </div>
          <div className="stat-value">{stats ? stats.month_visits.toLocaleString() : '—'}</div>
          <div className="stat-sub">
            {stats ? `${stats.month_unique.toLocaleString()} unique this month` : 'Current UTC month'}
          </div>
        </div>

        <div className="stat-tile">
          <div className="stat-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Users size={13} /> Total Visits
          </div>
          <div className="stat-value">{stats ? stats.total_visits.toLocaleString() : '—'}</div>
          <div className="stat-sub">
            {stats ? `${stats.total_unique.toLocaleString()} unique all-time` : 'Recorded in Postgres'}
          </div>
        </div>

        <div
          className="stat-tile"
          style={
            pendingCount > 0
              ? { borderColor: 'var(--pin-border)', background: 'var(--pin-soft)' }
              : undefined
          }
        >
          <div className="stat-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Clock size={13} /> Pending Approvals
          </div>
          <div
            className="stat-value"
            style={pendingCount > 0 ? { color: 'var(--pin)' } : undefined}
          >
            {pendingCount}
          </div>
          <div className="stat-sub">
            {pendingCount > 0 ? 'Waiting for review' : 'Queue is clear'}
          </div>
        </div>
      </div>

      <div className="card chart-card">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 15 }}>
              <BarChart3 size={16} style={{ color: 'var(--accent)' }} />
              <span>Real-Time Traffic Monitor</span>
            </div>
            <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
              {activePoint
                ? `${activePoint.fullLabel}: ${activePoint.visits} visit${activePoint.visits === 1 ? '' : 's'} (${activePoint.unique} unique)`
                : 'Live Postgres traffic data (UTC)'}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div className="filter-tabs" role="tablist" aria-label="Traffic range">
              <button
                type="button"
                role="tab"
                aria-selected={range === '14d'}
                className={`filter-tab ${range === '14d' ? 'active' : ''}`}
                onClick={() => {
                  setRange('14d');
                  setHoveredIdx(null);
                }}
              >
                Daily (14d)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={range === '30d'}
                className={`filter-tab ${range === '30d' ? 'active' : ''}`}
                onClick={() => {
                  setRange('30d');
                  setHoveredIdx(null);
                }}
              >
                Daily (30d)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={range === 'monthly'}
                className={`filter-tab ${range === 'monthly' ? 'active' : ''}`}
                onClick={() => {
                  setRange('monthly');
                  setHoveredIdx(null);
                }}
              >
                Monthly (12m)
              </button>
            </div>

            <button
              type="button"
              className="btn btn-sm"
              disabled={loading}
              onClick={onRefresh}
              title="Refresh live traffic stats"
            >
              <RefreshCw size={13} />
              <span>{loading ? 'Loading...' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {chartPoints.length === 0 ? (
          <div className="muted" style={{ fontSize: 13, padding: '20px 0' }}>
            {loading ? 'Loading real-time traffic statistics...' : 'No recorded visits yet.'}
          </div>
        ) : (
          <div
            className="bar-chart"
            style={{
              gridTemplateColumns: `repeat(${chartPoints.length}, minmax(0, 1fr))`,
            }}
          >
            {chartPoints.map((point, idx) => {
              const pct = point.visits === 0 ? 0 : Math.max(10, Math.round((point.visits / maxVisits) * 100));
              const showLabel =
                range !== '30d' || idx % 5 === 0 || idx === chartPoints.length - 1;
              return (
                <div
                  key={point.key}
                  className="bar-col"
                  title={`${point.fullLabel}: ${point.visits} visits (${point.unique} unique)`}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                >
                  {point.visits > 0 && <span className="bar-count">{point.visits}</span>}
                  {point.visits > 0 && (
                    <div
                      className="bar-fill"
                      style={{
                        height: `${pct}%`,
                        opacity: hoveredIdx === idx ? 1 : 0.85,
                      }}
                    />
                  )}
                  <span className="bar-label">{showLabel ? point.label : ''}</span>
                </div>
              );
            })}
          </div>
        )}

        {stats && stats.recent_visits && stats.recent_visits.length > 0 && (
          <div className="visit-stream" aria-label="Recent live visits">
            <div style={{ fontSize: 12, fontWeight: 600 }} className="muted">
              Latest Recorded Page Visits (Live Stream)
            </div>
            {stats.recent_visits.slice(0, 6).map((v) => (
              <div key={v.id} className="visit-stream-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="badge badge-mono">{v.visit_path}</span>
                  <span className="muted mono">visitor:{v.visitor_tag}</span>
                </div>
                <span className="timestamp" title={formatExactTime(v.visited_at)}>
                  {formatRelativeTime(v.visited_at)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
