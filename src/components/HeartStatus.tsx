import { useEffect, useState } from 'react';
import { Heart, Timer } from 'lucide-react';

type HeartStatusProps = { hearts: number; progress: number; next: number; compact?: boolean };

export function HeartStatus({ hearts, progress, next, compact = false }: HeartStatusProps) {
  const [pulse, setPulse] = useState(false);
  const minutes = next && hearts < 5 ? Math.max(0, Math.ceil((next - Date.now()) / 60000)) : 0;
  useEffect(() => {
    setPulse(true);
    const timer = window.setTimeout(() => setPulse(false), 420);
    return () => window.clearTimeout(timer);
  }, [hearts]);
  return <div className={compact ? 'heart-status compact' : 'heart-status'}>
    <div className="heart-row" aria-label={`${hearts} z 5 srdíček`}>
      {Array.from({length: 5}, (_, i) => <Heart key={i} size={compact ? 17 : 21} className={`${i < hearts ? 'heart-full' : 'heart-empty'} ${pulse && i === Math.max(0, hearts - 1) ? 'heart-pulse' : ''}`} fill={i < hearts ? 'currentColor' : 'none'} aria-hidden="true" />)}
      <strong>{hearts}/5</strong>
    </div>
    {!compact && <>
      <div className="heart-progress-label"><span>{hearts === 5 ? 'Všechna srdíčka doplněna' : `${progress}/5 správných odpovědí`}</span>{hearts < 5 && <span className="muted">k dalšímu srdíčku</span>}</div>
      {hearts < 5 && <div className="progress-track heart-progress" role="progressbar" aria-label="Postup k srdíčku" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={5}><span style={{width: `${progress * 20}%`}} /></div>}
      {hearts < 5 && <p className="heart-refill"><Timer size={14} /> {minutes ? `Další srdíčko za ${minutes} min` : 'Srdíčko se brzy obnoví'}</p>}
    </>}
  </div>;
}
