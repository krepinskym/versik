import { masteryLabel } from '@/lib/masteryLevels';
import './mastery.css';

export function MasteryBadge({ level }: { level: number }) {
  return <span data-mastery={level} className="pill mastery-chip">{masteryLabel(level)}</span>;
}
