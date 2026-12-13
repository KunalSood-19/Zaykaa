import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../lib/api.js';
import { showToast } from '../../../lib/toast.js';
import {
  APPEAL_STATUS_LABELS,
  formatWhen,
  subjectLabel,
} from '../adminHelpers.js';

function DecisionForm({ appeal, onDone }) {
  const [decision, setDecision] = useState('upheld');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (reason.trim().length < 5) {
      setError('A decision reason of at least 5 characters is required.');
      return;
    }
    setSubmitting(true);
    try {
      await api.decideAdminAppeal(appeal.appeal.id, {
        decision,
        reason: reason.trim(),
      });
      showToast(
        decision === 'overturned'
          ? 'Appeal overturned — suspension lifted.'
          : 'Appeal upheld — suspension stands.',
        'success'
      );
      onDone();
    } catch (err) {
      setError(err.message || 'Could not record the decision.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="admin-appeal-decision" onSubmit={submit}>
      <div className="admin-form-row">
        <div className="form-group">
          <label className="form-label" htmlFor={`decision-${appeal.appeal.id}`}>
            Decision
          </label>
          <select
            id={`decision-${appeal.appeal.id}`}
            className="form-select"
            value={decision}
            onChange={(event) => setDecision(event.target.value)}
          >
            <option value="upheld">Uphold suspension</option>
            <option value="overturned">Overturn and lift</option>
          </select>
        </div>
      </div>
      <div className="form-group">
        <label className="form-label" htmlFor={`reason-${appeal.appeal.id}`}>
          Decision reason
        </label>
        <textarea
          id={`reason-${appeal.appeal.id}`}
          className="form-textarea"
          rows={2}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </div>
      {error && <div className="error-banner" role="alert">{error}</div>}
      <button type="submit" className="btn btn-primary btn-sm" disabled={submitting}>
        {submitting ? 'Recording…' : 'Record decision'}
      </button>
    </form>
  );
}

export default function AdminAppealsPage() {
  const [appeals, setAppeals] = useState([]);
  const [status, setStatus] = useState('pending');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.getAdminAppeals({
        status: status === 'all' ? undefined : status,
        limit: 100,
      });
      setAppeals(response.data || []);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load appeals.');
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <main className="page-view active admin-page">
      <section className="admin-page-head">
        <div>
          <h2>Appeal Review</h2>
          <p>
            Every suspended account may appeal once. Overturning an appeal lifts the
            suspension immediately and is written to the audit log.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={load} disabled={loading}>
          {loading ? 'Refreshing…' : '↻ Refresh'}
        </button>
      </section>

      <section className="admin-toolbar">
        <div className="admin-filter-group">
          {[
            { value: 'pending', label: 'Awaiting review' },
            { value: 'upheld', label: 'Upheld' },
            { value: 'overturned', label: 'Overturned' },
            { value: 'all', label: 'All' },
          ].map((filter) => (
            <button
              key={filter.value}
              type="button"
              className={`admin-filter ${status === filter.value ? 'active' : ''}`}
              onClick={() => setStatus(filter.value)}
            >
              {filter.label}
            </button>
          ))}
        </div>
      </section>

      {error && <div className="error-banner" role="alert">{error}</div>}

      {!loading && appeals.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">⚖️</div>
          <h3 className="empty-state-title">No appeals in this view</h3>
          <p className="empty-state-desc">Nothing is waiting on a decision.</p>
        </div>
      ) : (
        <div className="admin-appeal-list">
          {appeals.map(({ appeal, suspension }) => (
            <article key={appeal.id} className="admin-appeal-card">
              <div className="admin-appeal-head">
                <div>
                  <span className="admin-chip">{subjectLabel(suspension.subjectType)}</span>
                  <h3>{suspension.subjectName}</h3>
                  <p className="admin-muted">
                    Suspended for {suspension.durationDays} days by{' '}
                    {suspension.createdByName || 'admin'} · {suspension.reason}
                  </p>
                </div>
                <span className={`admin-chip status-${appeal.status}`}>
                  {APPEAL_STATUS_LABELS[appeal.status]}
                </span>
              </div>

              <blockquote className="admin-appeal-message">
                “{appeal.message}”
                <cite>Submitted {formatWhen(appeal.submittedAt)}</cite>
              </blockquote>

              {appeal.status === 'pending' ? (
                <DecisionForm appeal={{ appeal }} onDone={load} />
              ) : (
                <div className="admin-appeal-outcome">
                  <strong className="admin-capitalize">{appeal.status}</strong> by{' '}
                  {appeal.decidedByName || 'admin'} · {formatWhen(appeal.decidedAt)}
                  {appeal.decisionReason && <p>{appeal.decisionReason}</p>}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </main>
  );
}

// Page: Appeal queue where overturning a decision restores access.

// Component View: Surfaces user suspension appeals for administrative review.
