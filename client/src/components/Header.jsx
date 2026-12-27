export default function Header({ connection }) {
  return (
    <header className="topbar">
      <h1>
        KRIKBUZZ <span>LIVE</span>
      </h1>

      <div className="connection">
        <span className={connection === 'Live' ? 'live-dot' : 'offline-dot'} />
        <span aria-live="polite">{connection}</span>
      </div>
    </header>
  );
}
