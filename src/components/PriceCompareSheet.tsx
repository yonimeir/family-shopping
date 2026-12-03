import { useEffect, useMemo, useState } from 'react';
import type { AppState } from '../types';
import {
  compareShoppingList,
  loadPriceSnapshot,
  type ComparedItemRow,
  type PriceSnapshot,
} from '../lib/priceCompare';
import { formatQty } from '../lib/util';
import { IconTag, IconUndo } from './Icons';
import { RollingNumber, Sheet } from './ui';

interface Props {
  state: AppState;
  onClose: () => void;
}

function formatUpdatedAt(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('he-IL', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function fmtNis(n: number): string {
  return n.toFixed(1).replace(/\.0$/, '');
}

export function PriceCompareSheet({ state, onClose }: Props) {
  const [snapshot, setSnapshot] = useState<PriceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [includePromos, setIncludePromos] = useState(true);
  const [onlyRemaining, setOnlyRemaining] = useState(false);
  const [tab, setTab] = useState<'gaps' | 'all'>('gaps');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const hasPurchased = useMemo(
    () => Object.values(state.list).some((e) => e.qty > 0 && Boolean(e.purchasedAt)),
    [state.list],
  );

  const fetchSnapshot = (force = false) => {
    setLoading(true);
    setError(null);
    loadPriceSnapshot(force)
      .then((snap) => {
        setSnapshot(snap);
        setLoading(false);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'שגיאה בטעינת מחירים');
        setLoading(false);
      });
  };

  useEffect(() => {
    fetchSnapshot(false);
  }, []);

  const result = useMemo(() => {
    if (!snapshot) return null;
    return compareShoppingList(snapshot, state, { includePromos, onlyRemaining });
  }, [snapshot, state, includePromos, onlyRemaining]);

  const winner = result?.summaries[0];

  const renderRow = (row: ComparedItemRow) => {
    const isExpanded = expandedId === row.itemId;
    const bestCell = row.cells[row.bestBranchId];
    return (
      <div key={row.itemId} className="price-compare-item-card">
        <button
          type="button"
          className="price-compare-item-head"
          onClick={() => setExpandedId(isExpanded ? null : row.itemId)}
          aria-expanded={isExpanded}
        >
          <div className="price-compare-item-title">
            <span className="price-compare-item-name">{row.name}</span>
            <span className="price-compare-item-meta tabular-nums">
              {formatQty(row.qty, row.unit)} • {row.normUnitLabel}
              {!row.inAllBranches ? ' • השוואה חלקית' : ''}
            </span>
          </div>
          <div className="price-compare-item-metrics tabular-nums">
            <span className="price-compare-best-pill">
              {bestCell?.shortName} {fmtNis(row.bestCost)} ₪
            </span>
            {row.gap >= 0.5 && (
              <span className="price-compare-gap-badge">פער {fmtNis(row.gap)} ₪</span>
            )}
          </div>
        </button>

        {isExpanded && result && (
          <div className="price-compare-item-branches">
            {result.branches.map((br) => {
              const cell = row.cells[br.id];
              if (!cell) {
                return (
                  <div key={br.id} className="price-compare-branch-line is-missing">
                    <span className="price-compare-branch-line-name">{br.shortName}</span>
                    <span className="price-compare-branch-line-missing">לא זוהה בסניף</span>
                  </div>
                );
              }
              return (
                <div
                  key={br.id}
                  className={`price-compare-branch-line ${cell.isCheapest ? 'is-cheapest' : ''}`}
                >
                  <div className="price-compare-branch-line-info">
                    <div className="price-compare-branch-line-top">
                      <span className="price-compare-branch-line-name">{br.shortName}</span>
                      {cell.hasPromo && (
                        <span className="price-compare-promo-tag">
                          {cell.minQty && cell.minQty > 1 ? `מבצע (${cell.minQty}+)` : 'מבצע'}
                        </span>
                      )}
                    </div>
                    <span className="price-compare-branch-line-sub">
                      {cell.storeItemName} • {cell.packLabel} ({fmtNis(cell.rawUnitPrice)} ₪)
                    </span>
                    {cell.promoText && (
                      <span className="price-compare-branch-line-promo">{cell.promoText}</span>
                    )}
                  </div>
                  <div className="price-compare-branch-line-prices tabular-nums">
                    <span className="price-compare-line-cost">{fmtNis(cell.estimatedCost)} ₪</span>
                    <span className="price-compare-line-rate">
                      {cell.normRate.toFixed(2)} ₪ / {row.normUnitLabel}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <Sheet title="השוואת מחירים בסניפים" onClose={onClose} className="price-compare-sheet">
      <div className="price-compare-body">
        {loading && (
          <div className="price-compare-status">
            <div className="price-compare-spinner" aria-hidden="true" />
            <span>טוען מחירים ומבצעים מ-4 הסניפים...</span>
          </div>
        )}

        {!loading && error && (
          <div className="price-compare-error">
            <p>{error}</p>
            <button type="button" className="btn-secondary" onClick={() => fetchSnapshot(true)}>
              נסה שוב
            </button>
          </div>
        )}

        {!loading && !error && result && result.matchedItemCount === 0 && (
          <div className="price-compare-empty">
            <IconTag width={24} height={24} />
            <p>לא נמצאו פריטים ברשימה עם התאמה למחירון הסניפים.</p>
          </div>
        )}

        {!loading && !error && result && result.matchedItemCount > 0 && winner && (
          <>
            <div className="price-compare-hero">
              <div className="price-compare-hero-top">
                <span className="price-compare-hero-eyebrow">הסל המשתלם ביותר היום</span>
                <button
                  type="button"
                  className="price-compare-refresh-btn"
                  onClick={() => fetchSnapshot(true)}
                  aria-label="רענן נתוני מחירים"
                  title="רענן"
                >
                  <IconUndo width={14} height={14} />
                  <span>{formatUpdatedAt(result.updatedAt)}</span>
                </button>
              </div>
              <div className="price-compare-hero-main">
                <div>
                  <div className="price-compare-winner-name">{winner.branch.name}</div>
                  <div className="price-compare-hero-coverage tabular-nums">
                    {result.commonItemCount > 0
                      ? `על ${result.commonItemCount} מוצרים משותפים ל-4 הסניפים (מתוך ${result.totalListCount} ברשימה)`
                      : `מבוסס על ${result.matchedItemCount} מתוך ${result.totalListCount} מוצרים ברשימה`}
                  </div>
                </div>
                <div className="price-compare-winner-total tabular-nums">
                  <RollingNumber value={fmtNis(winner.commonTotal)} />
                  <span className="price-compare-currency">₪</span>
                </div>
              </div>
              {result.savingsVsWorst >= 1 && (
                <div className="price-compare-savings-bar tabular-nums">
                  <span>
                    חיסכון של <strong>{fmtNis(result.savingsVsSecond)} ₪</strong> מול המקום השני
                    {' '}•{' '}
                    <strong>{fmtNis(result.savingsVsWorst)} ₪</strong> מול הסניף היקר ביותר
                  </span>
                </div>
              )}
            </div>

            <div className="price-compare-controls">
              <button
                type="button"
                className={`price-compare-toggle ${includePromos ? 'is-active' : ''}`}
                onClick={() => setIncludePromos((v) => !v)}
                aria-pressed={includePromos}
              >
                <IconTag width={14} height={14} />
                <span>כולל מבצעים</span>
              </button>
              {hasPurchased && (
                <button
                  type="button"
                  className={`price-compare-toggle ${onlyRemaining ? 'is-active' : ''}`}
                  onClick={() => setOnlyRemaining((v) => !v)}
                  aria-pressed={onlyRemaining}
                >
                  <span>רק מה שנשאר לאסוף</span>
                </button>
              )}
            </div>

            <div className="price-compare-grid" role="list" aria-label="דירוג סניפים">
              {result.summaries.map((s, idx) => (
                <div
                  key={s.branch.id}
                  role="listitem"
                  className={`price-compare-branch-card ${s.isWinner ? 'is-winner' : ''}`}
                >
                  <div className="price-compare-branch-rank tabular-nums">#{idx + 1}</div>
                  <div className="price-compare-branch-name">{s.branch.name}</div>
                  <div className="price-compare-branch-price tabular-nums">
                    {fmtNis(s.commonTotal)} ₪
                  </div>
                  <div className="price-compare-branch-sub tabular-nums">
                    {s.isWinner ? (
                      <span className="is-best">הזול ביותר</span>
                    ) : (
                      <span>+{fmtNis(s.diffFromBest)} ₪</span>
                    )}
                    {s.promoCount > 0 && includePromos ? ` • ${s.promoCount} מבצעים` : ''}
                  </div>
                </div>
              ))}
            </div>

            <div className="price-compare-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'gaps'}
                className={`price-compare-tab ${tab === 'gaps' ? 'is-active' : ''}`}
                onClick={() => setTab('gaps')}
              >
                הפערים הגדולים ({result.topGaps.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'all'}
                className={`price-compare-tab ${tab === 'all' ? 'is-active' : ''}`}
                onClick={() => setTab('all')}
              >
                כל המוצרים ({result.rows.length})
              </button>
            </div>

            <div className="price-compare-list">
              {(tab === 'gaps' ? result.topGaps : result.rows).map(renderRow)}
              {tab === 'gaps' && result.topGaps.length === 0 && (
                <p className="price-compare-note">אין פערי מחיר מעל 0.5 ₪ בין הסניפים ברשימה זו.</p>
              )}
            </div>

            {result.unmatchedNames.length > 0 && (
              <div className="price-compare-unmatched">
                <div className="price-compare-unmatched-title">
                  מוצרים שלא נכללו בהשוואה ({result.unmatchedNames.length})
                </div>
                <div className="price-compare-unmatched-list">
                  {result.unmatchedNames.join(' • ')}
                </div>
              </div>
            )}

            <p className="price-compare-footnote">
              המחירים מנורמלים ל-100 גרם / 100 מ״ל / יחידה מתוך קובצי שקיפות המחירים הרשמיים
              (ללא מבצעי אשראי/קופונים אישיים).
            </p>
          </>
        )}
      </div>
    </Sheet>
  );
}
