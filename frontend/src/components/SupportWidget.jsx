import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import api from '../lib/api.js';

const storageKey = (userId) => `zaykaa_support_conversation_${userId || 'guest'}`;

function readStoredConversationId(userId) {
  try {
    return localStorage.getItem(storageKey(userId));
  } catch {
    return null;
  }
}

function storeConversationId(userId, conversationId) {
  try {
    if (conversationId) {
      localStorage.setItem(storageKey(userId), conversationId);
    } else {
      localStorage.removeItem(storageKey(userId));
    }
  } catch {
    // storage can be unavailable
  }
}

/**
 * Floating support assistant available on every portal. The assistant is
 * provider-agnostic: when no AI key is configured it falls back to the built-in
 * guided rules, so the widget always answers. Complaints raised here are
 * verified against the linked order, never free-floating.
 */
export default function SupportWidget() {
  const { user, isAuthenticated } = useAuth();
  const [open, setOpen] = useState(false);
  const [booting, setBooting] = useState(false);
  const [sending, setSending] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const [conversation, setConversation] = useState(null);
  const [status, setStatus] = useState(null);
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const scrollRef = useRef(null);
  const inputRef = useRef(null);
  const ensureRef = useRef(null);

  const messages = conversation?.messages || [];
  const quickReplies = (conversation?.quickReplies || status?.quickReplies || []).slice(0, 5);
  const providerLabel =
    (conversation?.assistant || status)?.configured === true
      ? 'AI assistant'
      : 'Guided assistant';
  const canEscalate =
    user?.role !== 'admin' &&
    conversation?.status === 'open' &&
    conversation?.escalationSuggested === true;
  const persistedNotice =
    conversation?.status === 'escalated' && conversation?.escalation?.complaintId
      ? `Complaint ${conversation.escalation.complaintId} filed for review. You can track it from your complaints.`
      : '';
  const displayedNotice = notice || persistedNotice;

  const startConversation = useCallback(async () => {
    setBooting(true);
    setError('');
    try {
      const response = await api.startSupportConversation({});
      const next = response.data;
      setConversation(next);
      storeConversationId(user?.id, next.id);
      return next;
    } catch (err) {
      setError(err.message || 'Unable to start the assistant.');
      return null;
    } finally {
      setBooting(false);
    }
  }, [user?.id]);

  const ensureConversation = useCallback(async () => {
    // Guard against the open-effect and a fast first send racing each other
    // into two conversations.
    if (ensureRef.current) return ensureRef.current;

    const promise = (async () => {
      const stored = readStoredConversationId(user?.id);
      if (stored) {
        setBooting(true);
        try {
          const response = await api.getSupportConversation(stored);
          setConversation(response.data);
          return response.data;
        } catch (err) {
          // A stale id (expired database, reset demo) should not dead-end the widget.
          storeConversationId(user?.id, null);
          if (err.status !== 404 && err.status !== 403) {
            setError(err.message || 'Unable to load the conversation.');
          }
        } finally {
          setBooting(false);
        }
      }
      return startConversation();
    })();

    ensureRef.current = promise;
    try {
      return await promise;
    } finally {
      ensureRef.current = null;
    }
  }, [startConversation, user?.id]);

  useEffect(() => {
    if (!isAuthenticated) return;
    if (!open) return;
    if (conversation) return;
    ensureConversation();
  }, [conversation, ensureConversation, isAuthenticated, open]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    api
      .getSupportStatus()
      .then((response) => {
        if (!cancelled) setStatus(response.data);
      })
      .catch(() => {
        // The widget still works once a conversation starts.
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  useEffect(() => {
    if (!open) return;
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages.length, open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  if (!isAuthenticated) return null;

  const send = async (text) => {
    const message = String(text ?? input).trim();
    if (!message || sending) return;

    let active = conversation;
    if (!active) {
      active = await ensureConversation();
      if (!active) return;
    }

    setInput('');
    setError('');
    setNotice('');
    setSending(true);
    const optimistic = {
      id: `pending_${Date.now()}`,
      role: 'user',
      text: message,
      at: new Date().toISOString(),
    };
    setConversation((current) =>
      current ? { ...current, messages: [...(current.messages || []), optimistic] } : current
    );

    try {
      const response = await api.sendSupportMessage(active.id, message);
      setConversation(response.data);
    } catch (err) {
      setConversation((current) =>
        current
          ? {
              ...current,
              messages: (current.messages || []).filter((item) => item.id !== optimistic.id),
            }
          : current
      );
      setInput(message);
      setError(err.message || 'The assistant could not reply. Please try again.');
      if (err.code === 'CONVERSATION_FULL') {
        storeConversationId(user?.id, null);
        setConversation(null);
      }
    } finally {
      setSending(false);
    }
  };

  const escalate = async () => {
    if (!conversation || escalating) return;
    setEscalating(true);
    setError('');
    setNotice('');
    try {
      const response = await api.escalateSupportConversation(conversation.id, {});
      setConversation(response.data);
      setNotice(
        `Complaint ${response.complaint?.id || ''} filed for review. You can track it from your complaints.`
      );
    } catch (err) {
      setError(err.message || 'Unable to file the complaint.');
    } finally {
      setEscalating(false);
    }
  };

  const reset = async () => {
    storeConversationId(user?.id, null);
    setConversation(null);
    setNotice('');
    await startConversation();
  };

  const onKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };

  return (
    <div className="support-widget">
      {open && (
        <section
          className="support-panel"
          role="dialog"
          aria-label="Zaykaa support assistant"
          aria-modal="false"
        >
          <header className="support-panel-head">
            <div className="support-panel-title">
              <span className="support-avatar" aria-hidden="true">
                🌿
              </span>
              <div>
                <strong>Zaykaa Support</strong>
                <span className="support-mode">{providerLabel}</span>
              </div>
            </div>
            <div className="support-head-actions">
              {conversation && (
                <button
                  type="button"
                  className="support-icon-btn"
                  onClick={reset}
                  title="Start a new conversation"
                  aria-label="Start a new conversation"
                >
                  ↻
                </button>
              )}
              <button
                type="button"
                className="support-icon-btn"
                onClick={() => setOpen(false)}
                aria-label="Close support assistant"
              >
                ✕
              </button>
            </div>
          </header>

          <div className="support-messages" ref={scrollRef} aria-live="polite">
            {booting && messages.length === 0 && (
              <p className="support-hint">Connecting you to the assistant…</p>
            )}
            {messages.map((message) => (
              <div
                key={message.id}
                className={`support-message support-message-${message.role}`}
              >
                <p>{message.text}</p>
                {Array.isArray(message.suggestions) && message.suggestions.length > 0 && (
                  <div className="support-suggestions">
                    {message.suggestions.slice(0, 3).map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => send(suggestion)}
                        disabled={sending}
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {sending && (
              <div className="support-message support-message-assistant support-typing">
                <span />
                <span />
                <span />
                <span className="sr-only">Assistant is typing</span>
              </div>
            )}
          </div>

          {error && <p className="support-error" role="alert">{error}</p>}
          {displayedNotice && (
            <p className="support-notice" role="status">{displayedNotice}</p>
          )}

          {canEscalate && (
            <div className="support-escalate">
              <p>Need a person to review this?</p>
              <button type="button" onClick={escalate} disabled={escalating}>
                {escalating ? 'Filing complaint…' : 'File a verified complaint'}
              </button>
            </div>
          )}

          {messages.length > 0 && quickReplies.length > 0 && (
            <div className="support-quick-replies">
              {quickReplies.map((reply) => (
                <button
                  key={reply}
                  type="button"
                  onClick={() => send(reply)}
                  disabled={sending || conversation?.status === 'escalated'}
                >
                  {reply}
                </button>
              ))}
            </div>
          )}

          <form
            className="support-composer"
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            <label className="sr-only" htmlFor="support-message-input">
              Message the support assistant
            </label>
            <textarea
              id="support-message-input"
              ref={inputRef}
              rows={1}
              maxLength={1000}
              placeholder={
                conversation?.status === 'escalated'
                  ? 'Complaint filed — you can keep asking questions'
                  : 'Ask about orders, delivery, refunds…'
              }
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={onKeyDown}
              disabled={booting || sending}
            />
            <button
              type="submit"
              className="support-send"
              disabled={booting || sending || !input.trim()}
              aria-label="Send message"
            >
              ➤
            </button>
          </form>
          <p className="support-disclaimer">
            Answers use your order data only. Refunds and suspensions are decided by people, never
            by chat.
          </p>
        </section>
      )}

      <button
        type="button"
        className={`support-launcher ${open ? 'is-open' : ''}`}
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-label={open ? 'Hide support assistant' : 'Open support assistant'}
      >
        <span aria-hidden="true">{open ? '✕' : '💬'}</span>
        <span className="support-launcher-label">{open ? 'Close' : 'Support'}</span>
      </button>
    </div>
  );
}
