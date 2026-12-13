import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../../lib/api.js';
import { formatDateTime } from '../../../lib/format.js';
import { useRestaurantWorkspace } from '../RestaurantWorkspace.jsx';
import { showToast } from '../../../lib/toast.js';

const sorts = [
  ['recent', 'Newest'],
  ['highest', 'Highest rated'],
  ['lowest', 'Lowest rated'],
];

function Stars({ rating }) {
  return (
    <span className="restaurant-review-stars" aria-label={`${rating} out of 5`}>
      {'★'.repeat(rating)}
      <span className="is-empty">{'★'.repeat(5 - rating)}</span>
    </span>
  );
}

function ReviewRow({ review, onReplied }) {
  const [replyOpen, setReplyOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async () => {
    if (!message.trim()) {
      setError(new Error('Write a reply first'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.replyToReview(review.id, message.trim());
      setReplyOpen(false);
      setMessage('');
      showToast('Reply published', 'success');
      await onReplied();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="review-inbox-card">
      <div className="review-inbox-head">
        <div className="review-inbox-identity">
          <span className="review-avatar" aria-hidden="true">
            {review.reviewerName?.charAt(0) || 'Z'}
          </span>
          <div>
            <strong>{review.reviewerName}</strong>
            <span className="review-inbox-date">
              {formatDateTime(review.submittedAt)}
              {review.editedAt ? ' · edited' : ''}
            </span>
          </div>
        </div>
        <div className="review-inbox-rating">
          <Stars rating={review.rating} />
          <span className="review-verified-pill">Verified order</span>
        </div>
      </div>

      {review.comment && <p className="review-inbox-comment">{review.comment}</p>}

      {Array.isArray(review.tags) && review.tags.length > 0 && (
        <div className="review-tag-row">
          {review.tags.map((tag) => (
            <span className="review-tag is-static" key={tag}>
              {tag.replace(/-/g, ' ')}
            </span>
          ))}
        </div>
      )}

      {review.reply ? (
        <div className="review-reply">
          <span className="review-reply-author">Your reply · {formatDateTime(review.reply.createdAt)}</span>
          <p>{review.reply.message}</p>
          <span className="review-meta-line">Replies are permanent and cannot be deleted.</span>
        </div>
      ) : replyOpen ? (
        <div className="review-reply-form">
          <textarea
            className="form-input"
            rows={3}
            maxLength={600}
            placeholder="Thank the guest or explain what happened…"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            disabled={busy}
          />
          {error && <p className="form-error">{error.message}</p>}
          <div className="review-form-actions">
            <button
              type="button"
              className="btn-outline"
              onClick={() => setReplyOpen(false)}
              disabled={busy}
            >
              Cancel
            </button>
            <button type="button" className="btn-primary" onClick={submit} disabled={busy}>
              {busy ? 'Publishing…' : 'Publish reply'}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn-outline" onClick={() => setReplyOpen(true)}>
          Reply publicly
        </button>
      )}
    </article>
  );
}

export default function RestaurantReviewsPage() {
  const { restaurant, profileLoaded } = useRestaurantWorkspace();
  const [reviews, setReviews] = useState([]);
  const [summary, setSummary] = useState(null);
  const [sortBy, setSortBy] = useState('recent');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    if (!restaurant?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const response = await api.getRestaurantReviews(restaurant.id, {
        limit: 50,
        sortBy,
      });
      setReviews(Array.isArray(response.data) ? response.data : []);
      setSummary(response.summary || null);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [restaurant, sortBy]);

  useEffect(() => {
    load();
  }, [load]);

  const unanswered = useMemo(
    () => reviews.filter((review) => !review.reply).length,
    [reviews]
  );

  if (profileLoaded && !restaurant) {
    return (
      <div className="content-view active-view">
        <section className="state-container">
          <div className="state-icon">🏪</div>
          <h3 className="state-title">Create your restaurant profile first</h3>
          <p className="state-message">Reviews appear here once your kitchen is live.</p>
        </section>
      </div>
    );
  }

  return (
    <div className="content-view active-view">
      <section className="section-top-row">
        <div>
          <h1 className="section-heading">Guest Reviews</h1>
          <p className="orders-page-sub">
            Verified ratings from delivered orders. Reply once, publicly — replies cannot be deleted.
          </p>
        </div>
        <button type="button" className="btn-refresh-pill" onClick={load} disabled={loading}>
          Refresh
        </button>
      </section>

      <div className="review-summary-bar">
        <div className="review-summary-score">
          <strong>{summary ? Number(summary.rating).toFixed(1) : '—'}</strong>
          <div>
            <Stars rating={Math.round(summary?.rating || 0)} />
            <span>{summary?.ratingCount || 0} verified ratings</span>
          </div>
        </div>
        <div className="review-summary-counts">
          <div>
            <strong>{reviews.length}</strong>
            <span>shown</span>
          </div>
          <div>
            <strong>{unanswered}</strong>
            <span>awaiting reply</span>
          </div>
        </div>
        <div className="review-sort-group" role="group" aria-label="Sort reviews">
          {sorts.map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`order-filter-chip ${sortBy === value ? 'active' : ''}`}
              aria-pressed={sortBy === value}
              onClick={() => setSortBy(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {loading && (
        <div className="orders-skeleton-grid">
          <div className="order-skeleton-card shimmer" />
          <div className="order-skeleton-card shimmer" />
        </div>
      )}

      {!loading && error && (
        <div className="state-container">
          <div className="state-icon">⚠️</div>
          <h3 className="state-title">Unable to load reviews</h3>
          <p className="state-message">{error.message}</p>
          <button type="button" className="btn-primary" onClick={load}>
            Retry
          </button>
        </div>
      )}

      {!loading && !error && reviews.length === 0 && (
        <div className="state-container">
          <div className="state-icon">⭐</div>
          <h3 className="state-title">No reviews yet</h3>
          <p className="state-message">
            Ratings arrive automatically after customers receive their orders.
          </p>
        </div>
      )}

      {!loading && !error && reviews.length > 0 && (
        <div className="review-inbox-list">
          {reviews.map((review) => (
            <ReviewRow key={review.id} review={review} onReplied={load} />
          ))}
        </div>
      )}
    </div>
  );
}

// End of RestaurantReviewsPage.jsx

// Component View: Displays verified customer feedback and average rating breakdown.
