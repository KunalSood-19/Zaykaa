import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../lib/api.js';
import { showToast } from '../../../lib/toast.js';
import {
  formatWhen,
  formatPaiseAsRupees,
  riskTone,
  subjectLabel,
  summariseCategories,
} from '../adminHelpers.js';

const TYPE_FILTERS = [
  { value: '', label: 'All accounts' },
  { value: 'restaurant', label: 'Restaurants' },
  { value: 'delivery', label: 'Delivery partners' },
  { value: 'customer', label: 'Customers' },
];

function SuspendForm({ dossier, onDone }) {
  const [durationDays, setDurationDays] = useState(7);
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (reason.trim().length < 10) {
      setError('A written reason of at least 10 characters is required.');
      return;
    }
    setSubmitting(true);
    try {
      await api.createAdminSuspension({
        subjectType: dossier.subjectType,
        subjectId: dossier.subjectId,
        reason: reason.trim(),
        notes: notes.trim(),
        durationDays: Number(durationDays),
      });
      showToast('Suspension issued with an evidence snapshot.', 'success');
      onDone();
    } catch (err) {
      setError(err.message || 'Could not create the suspension.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="admin-suspend-form" onSubmit={submit}>
      <h4 className="admin-subhead">Issue a suspension</h4>
      <p className="admin-muted">
        The dossier above is snapshotted into the record. The account keeps an appeal
        path and can still file complaints.
      </p>
      <div className="admin-form-row">
        <div className="form-group">
          <label className="form-label" htmlFor="suspension-days">
            Duration (days)
          </label>
          <input
            id="suspension-days"
            type="number"
            min={1}
            max={365}
            className="form-input"
            value={durationDays}
            onChange={(event) => setDurationDays(event.target.value)}
          />
        </div>
      </div>
      <div className="form-group">
        <label className="form-label" htmlFor="suspension-reason">
          Reason (shown to the account)
        </label>
        <input
          id="suspension-reason"
          className="form-input"
          placeholder="e.g. Repeated hygiene failures confirmed on review"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </div>
      <div className="form-group">
        <label className="form-label" htmlFor="suspension-notes">
          Internal notes (optional)
        </label>
        <textarea
          id="suspension-notes"
          className="form-textarea"
          rows={2}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
      </div>
      {error && <div className="error-banner" role="alert">{error}</div>}
      <button type="submit" className="btn btn-danger" disabled={submitting}>
        {submitting ? 'Issuing…' : 'Suspend account'}
      </button>
    </form>
  );
}

function DossierModal({ subjectType, subjectId, onClose, onChanged }) {
  const [dossier, setDossier] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.getAdminDossier(subjectType, subjectId);
      setDossier(response.data);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load the dossier.');
    } finally {
      setLoading(false);
    }
  }, [subjectType, subjectId]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="modal-backdrop active" role="dialog" aria-modal="true">
      <div className="modal-card admin-dossier-card">
        <div className="modal-header">
          <div>
            <h3 className="modal-title">{dossier?.displayName || 'Trust dossier'}</h3>
            <p className="admin-muted">{subjectLabel(subjectType)} · {subjectId}</p>
          </div>
          <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="modal-body admin-dossier-body">
          {loading && <p className="admin-loading">Loading evidence…</p>}
          {error && <div className="error-banner" role="alert">{error}</div>}

          {dossier && (
            <>
              <div className={`admin-risk-banner ${riskTone(dossier.risk?.level)}`}>
                <div>
                  <span className="admin-risk-level">{dossier.risk?.level || 'low'} risk</span>
                  <p>
                    Advisory only. {dossier.requiresAdminReview ? 'Admin review required.' : ''}{' '}
                    No automatic action is ever taken.
                  </p>
                </div>
                <ul>
                  {(dossier.risk?.reasons || []).map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </div>

              <div className="admin-dossier-grid">
                <div className="admin-dossier-panel">
                  <h4>Ratings</h4>
                  {subjectType === 'customer' ? (
                    <>
                      <p className="admin-big-number">
                        {dossier.ratings.trustRating || '—'}
                        <span>trust rating</span>
                      </p>
                      <p className="admin-muted">
                        {dossier.ratings.trustRatingCount || 0} private feedback entries
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="admin-big-number">
                        {dossier.ratings.rating || '—'}
                        <span>blended rating</span>
                      </p>
                      <p className="admin-muted">
                        {dossier.ratings.verifiedRating || 0} from{' '}
                        {dossier.ratings.verifiedRatingCount || 0} verified reviews ·{' '}
                        {dossier.ratings.ratingCount || 0} ratings total
                      </p>
                    </>
                  )}
                </div>

                <div className="admin-dossier-panel">
                  <h4>Complaints</h4>
                  <p className="admin-big-number">
                    {dossier.complaints.open}
                    <span>open</span>
                  </p>
                  <p className="admin-muted">
                    {dossier.complaints.total} total · {dossier.complaints.critical} critical
                  </p>
                  <ul className="admin-mini-list">
                    {summariseCategories(dossier.complaints.byCategory).map((row) => (
                      <li key={row.category}>
                        <span className="admin-capitalize">{row.category}</span>
                        <strong>{row.count}</strong>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="admin-dossier-panel">
                  <h4>Performance</h4>
                  <ul className="admin-mini-list">
                    <li><span>Orders</span><strong>{dossier.performance.orders}</strong></li>
                    <li><span>Delivered</span><strong>{dossier.performance.delivered}</strong></li>
                    <li><span>Cancelled</span><strong>{dossier.performance.cancelled}</strong></li>
                    <li><span>Rejected</span><strong>{dossier.performance.rejected}</strong></li>
                    <li>
                      <span>Cancellation rate</span>
                      <strong>{Math.round((dossier.performance.cancellationRate || 0) * 100)}%</strong>
                    </li>
                    <li>
                      <span>Delivered revenue</span>
                      <strong>{formatPaiseAsRupees(dossier.performance.revenuePaise)}</strong>
                    </li>
                  </ul>
                </div>
              </div>

              <h4 className="admin-subhead">Recent complaints</h4>
              {(dossier.complaints.recent || []).length === 0 ? (
                <p className="admin-muted">No complaints on record.</p>
              ) : (
                <ul className="admin-mini-timeline">
                  {dossier.complaints.recent.map((complaint) => (
                    <li key={complaint.id}>
                      <span className={`admin-chip severity-${complaint.severity}`}>
                        {complaint.severity}
                      </span>
                      <div>
                        <strong className="admin-capitalize">
                          {complaint.category.replaceAll('-', ' ')}
                        </strong>
                        <p>{complaint.description}</p>
                        <span className="admin-timeline-when">
                          {complaint.status} · {formatWhen(complaint.createdAt)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <h4 className="admin-subhead">Suspension history</h4>
              {dossier.suspensions.active ? (
                <div className="admin-active-suspension">
                  <strong>Active until {formatWhen(dossier.suspensions.active.endsAt)}</strong>
                  <p>{dossier.suspensions.active.reason}</p>
                  <p className="admin-muted">
                    Issued by {dossier.suspensions.active.createdByName || 'admin'} ·{' '}
                    {dossier.suspensions.active.durationDays} days
                  </p>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={async () => {
                      const reason = window.prompt('Reason for lifting this suspension:');
                      if (!reason || reason.trim().length < 5) return;
                      try {
                        await api.liftAdminSuspension(dossier.suspensions.active.id, reason.trim());
                        showToast('Suspension lifted and audited.', 'success');
                        load();
                        onChanged();
                      } catch (err) {
                        showToast(err.message || 'Could not lift the suspension.', 'error');
                      }
                    }}
                  >
                    Lift suspension
                  </button>
                </div>
              ) : (
                <p className="admin-muted">
                  No active suspension. {dossier.suspensions.total} historical record(s).
                </p>
              )}

              {(dossier.suspensions.history || []).length > 0 && (
                <ul className="admin-mini-timeline">
                  {dossier.suspensions.history.map((row) => (
                    <li key={row.id}>
                      <span className={`admin-chip status-${row.status}`}>{row.status}</span>
                      <div>
                        <strong>{row.reason}</strong>
                        <p>
                          {row.durationDays} days · issued by {row.createdByName || 'admin'}
                          {row.liftedByName ? ` · lifted by ${row.liftedByName}` : ''}
                        </p>
                        <span className="admin-timeline-when">
                          {formatWhen(row.createdAt)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {!dossier.suspensions.active && (
                <SuspendForm
                  dossier={dossier}
                  onDone={() => {
                    load();
                    onChanged();
                  }}
                />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AdminSubjectsPage() {
  const [subjects, setSubjects] = useState([]);
  const [type, setType] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [active, setActive] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.getAdminSubjects({ type: type || undefined, search: search || undefined });
      setSubjects(response.data || []);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load accounts.');
    } finally {
      setLoading(false);
    }
  }, [type, search]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <main className="page-view active admin-page">
      <section className="admin-page-head">
        <div>
          <h2>Accounts &amp; Trust Dossiers</h2>
          <p>
            Open an account to review its verified ratings, complaints, performance and
            suspension history before any decision.
          </p>
        </div>
      </section>

      <section className="admin-toolbar">
        <div className="admin-filter-group">
          {TYPE_FILTERS.map((filter) => (
            <button
              key={filter.value || 'all'}
              type="button"
              className={`admin-filter ${type === filter.value ? 'active' : ''}`}
              onClick={() => setType(filter.value)}
            >
              {filter.label}
            </button>
          ))}
        </div>
        <input
          type="search"
          className="form-input admin-inline-search"
          placeholder="Search by name or id"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </section>

      {error && <div className="error-banner" role="alert">{error}</div>}

      {!loading && subjects.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">🔎</div>
          <h3 className="empty-state-title">No accounts found</h3>
          <p className="empty-state-desc">Try a different filter or search term.</p>
        </div>
      ) : (
        <div className="admin-subject-grid">
          {subjects.map((subject) => (
            <button
              key={`${subject.subjectType}:${subject.subjectId}`}
              type="button"
              className={`admin-subject-card ${subject.activeSuspension ? 'is-suspended' : ''}`}
              onClick={() => setActive(subject)}
            >
              <div className="admin-subject-head">
                <span className="admin-chip">{subjectLabel(subject.subjectType)}</span>
                {subject.activeSuspension && <span className="admin-chip danger">Suspended</span>}
              </div>
              <strong className="admin-subject-name">{subject.name}</strong>
              <div className="admin-subject-meta">
                {subject.subjectType === 'customer' ? (
                  <span>Trust {subject.trustRating || '—'}</span>
                ) : (
                  <span>★ {subject.rating || '—'} ({subject.ratingCount || 0})</span>
                )}
                <span>{subject.openComplaints} open complaints</span>
              </div>
              <span className="admin-subject-cta">Open dossier →</span>
            </button>
          ))}
        </div>
      )}

      {active && (
        <DossierModal
          subjectType={active.subjectType}
          subjectId={active.subjectId}
          onClose={() => setActive(null)}
          onChanged={load}
        />
      )}
    </main>
  );
}

// Page: Account directory and evidence-first suspension workflow.
