import { useState } from 'react';
import Icon from './Icon.jsx';
import { passwordStrength, strengthTone } from '../lib/passwordReset.js';

/**
 * Password input with a show/hide control, Caps Lock hint and an optional
 * strength meter. Accepts the portal's own input class so each portal keeps
 * its original visual language.
 */
export default function PasswordField({
  id,
  value,
  onChange,
  placeholder,
  autoComplete,
  required = true,
  minLength,
  maxLength,
  className = 'form-input',
  label = 'password',
  showStrength = false,
  disabled = false,
  autoFocus = false,
  name,
}) {
  const [visible, setVisible] = useState(false);
  const [capsLock, setCapsLock] = useState(false);

  const trackCapsLock = (event) => {
    if (typeof event.getModifierState === 'function') {
      setCapsLock(event.getModifierState('CapsLock'));
    }
  };

  const strength = showStrength && value ? passwordStrength(value) : null;

  return (
    <>
      <div className="password-field">
        <input
          type={visible ? 'text' : 'password'}
          id={id}
          name={name}
          className={className}
          placeholder={placeholder}
          required={required}
          minLength={minLength}
          maxLength={maxLength}
          autoComplete={autoComplete}
          disabled={disabled}
          autoFocus={autoFocus}
          value={value}
          onChange={onChange}
          onKeyDown={trackCapsLock}
          onKeyUp={trackCapsLock}
          onBlur={() => setCapsLock(false)}
        />
        <button
          type="button"
          className="password-toggle-btn"
          aria-label={visible ? `Hide ${label}` : `Show ${label}`}
          aria-pressed={visible}
          title={visible ? `Hide ${label}` : `Show ${label}`}
          tabIndex={0}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setVisible((current) => !current)}
        >
          <Icon name={visible ? 'eyeOff' : 'eye'} size={17} />
        </button>
      </div>

      {capsLock && (
        <div className="password-caps-hint" role="status">
          <Icon name="alert" size={12} />
          <span>Caps Lock is on</span>
        </div>
      )}

      {strength && (
        <div className="password-strength" aria-live="polite">
          <div className="password-strength-bars" aria-hidden="true">
            {[1, 2, 3, 4].map((step) => (
              <span
                key={step}
                className={`password-strength-bar ${
                  step <= strength.score ? `is-filled ${strengthTone(strength.score)}` : ''
                }`}
              />
            ))}
          </div>
          <span className="password-strength-label">{strength.label}</span>
        </div>
      )}
    </>
  );
}

// Component: Input field with show/hide password toggle button for accessibility.

// End of PasswordField.jsx
