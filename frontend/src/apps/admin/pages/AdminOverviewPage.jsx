import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../lib/api.js';
import { formatWhen } from '../adminHelpers.js';

function StatCard({ label, value, hint, to, tone }) {
  const content = (
    <>
      <span className="admin-stat-label">{label}</span>
      <strong className={`admin-stat-value ${tone || ''}`}>{value}</strong>
      {hint && <span className="admin-stat-hint">{hint}</span>}
    </>
  );
  return to ? (
    <Link className="admin-stat-card" to={to}>
      {content}
    </Link>
  ) : (
    <div className="admin-stat-card">{content}</div>
  );
}

export default function AdminOverviewPage() {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.getAdminOverview();
      setOverview(response.data);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load the trust overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && !overview) {
    return (
      <main className="page-view active admin-page">
        <div className="admin-loading">Loading trust overview…</div>
      </main>
    );
  }

  if (error && !overview) {
    return (
      <main className="page-view active admin-page">
        <div className="error-banner" role="alert">{error}</div>
        <button type="button" className="btn btn-secondary" onClick={load}>
          Try again
        </button>
      </main>
    );
  }

  const data = overview || {};

  return (
    <main className="page-view active admin-page">
      <section className="admin-page-head">
        <div>
          <h2>Trust &amp; Safety Overview</h2>
          <p>
            Evidence-first moderation. Low ratings never suspend an account on their own —
            every action is reviewed, reasoned and audited.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={load} disabled={loading}>
          {loading ? 'Refreshing…' : '↻ Refresh'}
        </button>
      </section>

      <section className="admin-stat-grid">
        <StatCard
          label="Open complaints"
          value={data.complaints?.open ?? 0}
          hint={`${data.complaints?.total ?? 0} total on record`}
          to="/complaints"
          tone={(data.complaints?.open ?? 0) > 0 ? 'warn' : ''}
        />
        <StatCard
          label="Active suspensions"
          value={data.suspensions?.active ?? 0}
          hint={`${data.suspensions?.total ?? 0} issued all-time`}
          to="/suspensions"
          tone={(data.suspensions?.active ?? 0) > 0 ? 'danger' : ''}
        />
        <StatCard
          label="Appeals awaiting review"
          value={data.appeals?.pending ?? 0}
          hint={`${data.appeals?.total ?? 0} appeals filed`}
          to="/appeals"
          tone={(data.appeals?.pending ?? 0) > 0 ? 'warn' : ''}
        />
        <StatCard
          label="Accounts under watch"
          value={data.users?.suspended ?? 0}
          hint={`${data.users?.total ?? 0} registered accounts`}
          to="/subjects"
        />
      </section>

      <section className="admin-columns">
        <div className="admin-panel">
          <div className="admin-panel-head">
            <h3>Platform at a glance</h3>
          </div>
          <dl className="admin-fact-list">
            <div>
              <dt>Customers</dt>
              <dd>{data.users?.byRole?.customer ?? 0}</dd>
            </div>
            <div>
              <dt>Restaurants</dt>
              <dd>{data.users?.byRole?.restaurant ?? 0}</dd>
            </div>
            <div>
              <dt>Delivery partners</dt>
              <dd>{data.deliveryPartners ?? data.users?.byRole?.delivery ?? 0}</dd>
            </div>
            <div>
              <dt>Orders delivered</dt>
              <dd>{data.orders?.delivered ?? 0}</dd>
            </div>
            <div>
              <dt>Orders cancelled</dt>
              <dd>{data.orders?.cancelled ?? 0}</dd>
            </div>
            <div>
              <dt>Orders total</dt>
              <dd>{data.orders?.total ?? 0}</dd>
            </div>
          </dl>
        </div>

        <div className="admin-panel">
          <div className="admin-panel-head">
            <h3>Recent administrative actions</h3>
            <Link className="admin-inline-link" to="/audit">
              Full audit history →
            </Link>
          </div>
          {(data.recentAudit || []).length === 0 ? (
            <p className="admin-muted">No administrative actions recorded yet.</p>
          ) : (
            <ul className="admin-timeline">
              {data.recentAudit.map((entry) => (
                <li key={entry.id}>
                  <span className="admin-timeline-dot" aria-hidden="true" />
                  <div>
                    <strong>{entry.action.replaceAll('.', ' · ')}</strong>
                    <p>
                      {entry.actorName || 'System'} → {entry.targetType} {entry.targetId}
                    </p>
                    <span className="admin-timeline-when">{formatWhen(entry.createdAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="admin-policy-note">
        <strong>Moderation policy in force.</strong> Suspension requires verified ratings,
        complaints, performance and an explicit admin decision with a written reason and
        duration. Every suspended account keeps a live appeal path.
      </section>
    </main>
  );
}

// Page: Trust overview with live counters and the latest audit trail.

// Component View: Displays platform-wide order volume, revenue, and moderation counters.
