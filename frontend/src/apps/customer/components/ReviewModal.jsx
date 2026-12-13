import { useEffect, useState } from 'react';
import { api } from '../../../lib/api.js';
import Icon from '../../../components/Icon.jsx';
import { formatDateTime } from '../../../lib/format.js';

const REVIEW_TAGS = [
  ['tasty', 'Tasty'],
  ['fresh', 'Fresh'],
  ['value-for-money', 'Value for money'],
  ['fast-delivery', 'Fast delivery'],
  ['well-packaged', 'Well packaged'],
  ['polite-staff', 'Polite staff'],
  ['portion-size', 'Good portion'],
  ['late-delivery', 'Late delivery'],
  ['cold-food', 'Cold food'],
  ['missing-items', 'Missing items'],
  ['poor-packaging', 'Poor packaging'],
  ['hygiene', 'Hygiene concern'],
];

function StarPicker({ value, onChange, disabled }) {
  return (
    <div className="review-star-picker" role="radiogroup" aria-label="Rating out of five">
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          role="radio"
          aria-checked={value === star}
          aria-label={`${star} star${star === 1 ? '' : 's'}`}
          className={`review-star ${value >= star ? 'is-filled' : ''}`}
          disabled={disabled}
          onClick={() => onChange(star)}
        >
          ★
        </button>
      ))}
    </div>
  );
}

function StarDisplay({ value }) {
  return (
    <span className="review-star-display" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <span key={star} className={value >= star ? 'is-filled' : ''}>
          ★
        </span>
      ))}
    </span>
  );
}

function SubjectReviewCard({ subject, onSaved }) {
  const existing = subject.review;
  const [editing, setEditing] = useState(false);
  const [rating, setRating] = useState(existing?.rating || 0);
  const [comment, setComment] = useState(existing?.comment || '');
  const [tags, setTags] = useState(existing?.tags || []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    setRating(existing?.rating || 0);
    setComment(existing?.comment || '');
    setTags(existing?.tags || []);
  }, [existing?.id, existing?.rating, existing?.comment, existing?.tags]);

  const toggleTag = (tag) => {
    setTags((current) =>
      current.includes(tag) ? current.filter((value) => value !== tag) : [...current, tag].slice(0, 5)
    );
  };

  const submit = async () => {
    if (!rating) {
      setError(new Error('Choose a star rating first'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (existing) {
        await api.updateReview(existing.id, { rating, comment, tags });
      } else {
        await api.createReview({
          orderId: subject.orderId,
          subjectType: subject.subjectType,
          rating,
          comment,
          tags,
        });
      }
      setEditing(false);
      await onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const showForm = !existing || editing;

  return (
    <section className="review-subject-card">
      <header className="review-subject-head">
        <div>
          <span className="review-subject-eyebrow">{subject.label}</span>
          <h4 className="review-subject-name">{subject.subjectName}</h4>
        </div>
        {existing && !editing && (
          <span className="review-verified-pill">
            <span aria-hidden="true">✓</span> Verified order
          </span>
        )}
      </header>

      {existing && !editing && (
        <div className="review-existing">
          <StarDisplay value={existing.rating} />
          {existing.comment && <p className="review-existing-comment">{existing.comment}</p>}
          {Array.isArray(existing.tags) && existing.tags.length > 0 && (
            <div className="review-tag-row">
              {existing.tags.map((tag) => (
                <span key={tag} className="review-tag is-static">
                  {REVIEW_TAGS.find(([value]) => value === tag)?.[1] || tag}
                </span>
              ))}
            </div>
          )}
          {existing.editedAt && (
            <p className="review-meta-line">Edited {formatDateTime(existing.editedAt)}</p>
          )}
          {existing.reply && (
            <div className="review-reply">
              <span className="review-reply-author">{existing.reply.authorName} replied</span>
              <p>{existing.reply.message}</p>
            </div>
          )}
          {existing.canEdit && (
            <button
              type="button"
              className="btn-outline btn-review-edit"
              onClick={() => setEditing(true)}
            >
              Edit review
            </button>
          )}
        </div>
      )}

      {showForm && (
        <div className="review-form">
          {!existing && (
            <p className="review-form-hint">
              Only you and this order qualify — reviews are tied to a delivered order.
            </p>
          )}
          <StarPicker value={rating} onChange={setRating} disabled={busy} />
          <textarea
            className="form-input review-comment-input"
            rows={3}
            maxLength={1000}
            placeholder="What stood out? (optional)"
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            disabled={busy}
          />
          <div className="review-tag-row" role="group" aria-label="Review tags">
            {REVIEW_TAGS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`review-tag ${tags.includes(value) ? 'is-selected' : ''}`}
                aria-pressed={tags.includes(value)}
                onClick={() => toggleTag(value)}
                disabled={busy}
              >
                {label}
              </button>
            ))}
          </div>
          {error && <p className="form-error">{error.message}</p>}
          <div className="review-form-actions">
            {editing && (
              <button
                type="button"
                className="btn-outline"
                onClick={() => setEditing(false)}
                disabled={busy}
              >
                Cancel
              </button>
            )}
            <button type="button" className="btn-primary" onClick={submit} disabled={busy || !rating}>
              {busy ? 'Saving…' : existing ? 'Save changes' : 'Submit review'}
            </button>
          </div>
          {existing && (
            <p className="review-meta-line">
              Editable until {formatDateTime(existing.editDeadline)}. Reviews are never deleted.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

export default function ReviewModal({ orderId, onClose }) {
  const [eligibility, setEligibility] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = async () => {
    setLoading(true);
    try {
      const response = await api.getReviewEligibility(orderId);
      setEligibility(response.data);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!orderId) return undefined;
    document.body.style.overflow = 'hidden';
    load();
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, onClose]);

  if (!orderId) return null;

  const subjects = (eligibility?.subjects || []).map((subject) => ({
    ...subject,
    orderId,
  }));

  return (
    <div
      className="modal-backdrop open"
      role="dialog"
      aria-modal="true"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-card review-modal-card">
        <div className="modal-header">
          <div>
            <h3 className="modal-restaurant-title">Rate your order</h3>
            <p className="review-modal-sub">
              Verified reviews from delivered orders only. One review per participant.
            </p>
          </div>
          <button className="modal-close-btn" type="button" aria-label="Close reviews" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>

        <div className="modal-body-scroll review-modal-body">
          {loading && (
            <div className="state-overlay" style={{ position: 'static' }}>
              <div className="spinner" />
              <span>Checking your review options…</span>
            </div>
          )}

          {!loading && error && (
            <div className="state-overlay error" style={{ position: 'static' }}>
              <span style={{ fontSize: '2rem' }}>⚠️</span>
              <span>{error.message || 'Unable to load reviews.'}</span>
              <button type="button" className="btn-primary" onClick={load}>
                Retry
              </button>
            </div>
          )}

          {!loading && !error && eligibility && !eligibility.delivered && (
            <div className="review-locked">
              <span aria-hidden="true">🕒</span>
              <h4>Ratings open after delivery</h4>
              <p>Once this order is delivered you can rate the restaurant and your delivery partner.</p>
            </div>
          )}

          {!loading && !error && eligibility?.delivered && subjects.length === 0 && (
            <div className="review-locked">
              <span aria-hidden="true">🍽️</span>
              <h4>Nothing to rate yet</h4>
              <p>There is no reviewable participant on this order.</p>
            </div>
          )}

          {!loading && !error && subjects.length > 0 && (
            <div className="review-subject-list">
              {subjects.map((subject) => (
                <SubjectReviewCard
                  key={subject.subjectType}
                  subject={subject}
                  onSaved={load}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// End of ReviewModal.jsx

// Component: Interactive star-rating and comment form for completed orders.
