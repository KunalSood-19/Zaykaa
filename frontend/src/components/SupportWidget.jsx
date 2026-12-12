import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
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

const SupportUIContext = createContext(null);

/**
 * Holds the open state for the support panel so a header button can control it.
 */
export function SupportProvider({ children }) {
  const [open, setOpen] = useState(false);
  const openSupport = useCallback(() => setOpen(true), []);
  const closeSupport = useCallback(() => setOpen(false), []);
  const toggleSupport = useCallback(() => setOpen((current) => !current), []);
  const value = useMemo(
    () => ({ open, openSupport, closeSupport, toggleSupport }),
    [closeSupport, open, openSupport, toggleSupport]
  );
  return <SupportUIContext.Provider value={value}>{children}</SupportUIContext.Provider>;
}

export function useSupport() {
  const context = useContext(SupportUIContext);
  if (!context) throw new Error('useSupport must be used inside SupportProvider');
  return context;
}

function HeadphonesIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
      <path d="M4 14a2 2 0 0 1 2-2h1v5H6a2 2 0 0 1-2-2v-1Z" />
      <path d="M20 14a2 2 0 0 0-2-2h-1v5h1a2 2 0 0 0 2-2v-1Z" />
      <path d="M18 17v1a3 3 0 0 1-3 3h-2" />
    </svg>
  );
}

/**
 * Header action that opens the support assistant. Sits beside the account
 * control instead of floating over page content.
 */
export function SupportButton({ className = '' }) {
  const { isAuthenticated } = useAuth();
  const { open, toggleSupport } = useSupport();

  if (!isAuthenticated) return null;

  return (
    <button
      type="button"
      className={`support-header-btn ${className}`.trim()}
      onClick={toggleSupport}
      aria-label={open ? 'Close support assistant' : 'Open support assistant'}
      aria-expanded={open}
      aria-haspopup="dialog"
      title="Support"
      data-support-trigger="true"
    >
      <HeadphonesIcon />
    </button>
  );
}

/**
 * The support conversation panel. It is opened from a header button, so it no
 * longer floats over the bottom navigation.
 */
export default function SupportWidget() {
  const { user, isAuthenticated } = useAuth();
  const { open, closeSupport } = useSupport();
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
  const panelRef = useRef(null);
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
    if (!isAuthenticated) {
      closeSupport();
    }
  }, [closeSupport, isAuthenticated]);

  useEffect(() => {
    // Switching accounts must not leak the previous conversation into the panel.
    setConversation(null);
    setNotice('');
    setError('');
    setInput('');
  }, [user?.id]);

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

  useEffect(() => {
    if (!open) return undefined;

    const onPointerDown = (event) => {
      const panel = panelRef.current;
      if (panel && panel.contains(event.target)) return;
      if (event.target.closest?.('[data-support-trigger]')) return;
      closeSupport();
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') closeSupport();
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [closeSupport, open]);

  if (!isAuthenticated || !open) return null;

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
    <section
      ref={panelRef}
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
            onClick={closeSupport}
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
  );
}

// End of SupportWidget.jsx
