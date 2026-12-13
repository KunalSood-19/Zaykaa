import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';

/**
 * Landing page for Razorpay payments that redirect the whole tab (netbanking,
 * some UPI and wallet flows). Razorpay appends its signed fields to the
 * callback URL; we hand them to the server for verification before telling the
 * customer anything succeeded.
 */
export default function PaymentCallbackPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const started = useRef(false);

  const orderId = params.get('orderId') || '';
  const razorpayOrderId = params.get('razorpay_order_id') || '';
  const razorpayPaymentId = params.get('razorpay_payment_id') || '';
  const razorpaySignature = params.get('razorpay_signature') || '';
  const providerReason =
    params.get('error[description]') || params.get('error_description') || '';

  const [state, setState] = useState('verifying');
  const [message, setMessage] = useState('');
  const [order, setOrder] = useState(null);

  useEffect(() => {
    if (started.current) return undefined;

    if (!isAuthenticated) {
      setState('error');
      setMessage('Please sign in again to confirm this payment.');
      return undefined;
    }
    if (!orderId) {
      started.current = true;
      setState('error');
      setMessage('We could not tell which order this payment belongs to.');
      return undefined;
    }
    if (!razorpayPaymentId || !razorpaySignature) {
      started.current = true;
      setState('error');
      setMessage(
        providerReason ||
          'The payment was not completed. No money was captured and you can try again from My Orders.'
      );
      return undefined;
    }

    started.current = true;
    api
      .verifyPayment(orderId, {
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: razorpayPaymentId,
        razorpay_signature: razorpaySignature,
      })
      .then((result) => {
        setOrder(result?.order || null);
        setState('success');
      })
      .catch((err) => {
        setState('error');
        setMessage(
          err.message ||
            'We could not verify this payment. If money was deducted, it will be reconciled automatically.'
        );
      });

    return undefined;
  }, [isAuthenticated, orderId, razorpayOrderId, razorpayPaymentId, razorpaySignature, providerReason]);

  const total = Number(order?.pricing?.total);
  const totalLabel = Number.isFinite(total) ? `₹${total.toFixed(2)}` : '';

  return (
    <div className="content-view active-view" id="view-payment-callback">
      <section className="state-container" style={{ marginTop: '3rem' }} aria-live="polite">
        {state === 'verifying' && (
          <>
            <div className="state-icon" aria-hidden="true">
              ⏳
            </div>
            <h3 className="state-title">Confirming your payment…</h3>
            <p className="state-message">
              Please keep this page open while we verify the transaction with Razorpay.
            </p>
          </>
        )}

        {state === 'success' && (
          <>
            <div className="state-icon" aria-hidden="true">
              ✅
            </div>
            <h3 className="state-title">Payment successful</h3>
            <p className="state-message">
              {totalLabel
                ? `${totalLabel} was received and your order is confirmed.`
                : 'Your payment was received and your order is confirmed.'}
            </p>
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', justifyContent: 'center' }}>
              <button className="btn-primary" type="button" onClick={() => navigate('/orders', { replace: true })}>
                View My Orders
              </button>
              <button className="btn-secondary" type="button" onClick={() => navigate('/', { replace: true })}>
                Back to Home
              </button>
            </div>
          </>
        )}

        {state === 'error' && (
          <>
            <div className="state-icon" aria-hidden="true">
              ⚠️
            </div>
            <h3 className="state-title">Payment not confirmed</h3>
            <p className="state-message">{message}</p>
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', justifyContent: 'center' }}>
              <button className="btn-primary" type="button" onClick={() => navigate('/orders', { replace: true })}>
                Go to My Orders
              </button>
              <button className="btn-secondary" type="button" onClick={() => navigate('/', { replace: true })}>
                Back to Home
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

// End of PaymentCallbackPage.jsx

// Component View: Handles post-payment redirect verification and order status sync.
