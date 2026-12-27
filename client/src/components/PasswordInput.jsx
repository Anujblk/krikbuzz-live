export default function PasswordInput({
  showPassword,
  onToggle,
  ...inputProps
}) {
  return (
    <div className="password-wrapper">
      <input
        {...inputProps}
        type={showPassword ? 'text' : 'password'}
      />

      <button
        type="button"
        className="password-toggle"
        onClick={onToggle}
        aria-label={showPassword ? 'Hide password' : 'Show password'}
        aria-pressed={showPassword}
      >
        {showPassword ? '🙈' : '👁'}
      </button>
    </div>
  );
}
